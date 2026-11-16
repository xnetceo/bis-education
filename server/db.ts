import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  DEFAULT_TEACHER_PROFILE,
  INITIAL_GROUPS,
  INITIAL_STUDENTS,
  INITIAL_NOTIFICATIONS,
  INITIAL_COINS_LOG,
} from '../src/features/platform/mockData.js';
import {
  type StudentRecord,
  type GroupRecord,
  type DbUserRecord,
  type ReceptionGateAlert,
  type SupportDispatchTicket,
  STRICT_TEACHER_ID,
  PRIMARY_TEACHER_UUID,
  SECONDARY_TEACHER_UUID,
  resolveCanonicalTeacherId,
  verifyUserCredentials,
  getTodayIsoDate,
  formatIsoToDisplayDate,
  parseDueDateIso,
  computeNextPaymentDateIso,
  computeAnchoredNextPaymentDateIso,
  isStudentDebtor,
  recomputeGroupsFromStudents,
  buildReceptionGateAlert,
  getDebtorStudents,
  buildSupportDispatchTicket,
  syncAutoWeakTickets,
} from '../src/features/finance/financeUtils.js';
import {
  syncDatabaseToSupabase,
  uploadAvatarDataUrlToSupabase,
  deterministicUuidFromKey,
} from './supabaseBridge.js';

export interface TeacherProfile {
  id: string;
  uuid?: string;
  name: string;
  phone: string;
  role: string;
  branch: string;
  telegram: string;
  bio: string;
  sharePct: number;
  cardNumber?: string;
  notificationsEnabled?: boolean;
  notifyBeforeMinutes?: number;
  avatar: string;
}

export interface SessionRecord {
  token: string;
  teacherId: string;
  createdAt: string;
  expiresAt: string;
}

export interface NotificationEntry {
  id: string;
  teacherId?: string;
  studentId: string;
  name: string;
  avatar: string;
  icon: string;
  tag: string;
  tagColor: string;
  time: string;
  read: boolean;
  text: string;
}

export interface CoinsLogEntry {
  teacherId?: string;
  name: string;
  group: string;
  amount: string;
  reason: string;
  time: string;
}

export interface TeacherAuditEntry {
  id: string;
  teacherId: string;
  actionType: 'write' | 'delete';
  entityType: string;
  entityId: string;
  summary: string;
  createdAt: string;
}

export interface DatabaseSchema {
  version: number;
  users: DbUserRecord[];
  sessions: SessionRecord[];
  teachersById: Record<string, TeacherProfile>;
  teacher: TeacherProfile;
  groups: GroupRecord[];
  students: StudentRecord[];
  receptionGateAlerts: Array<ReceptionGateAlert & { teacherId?: string }>;
  supportDispatchQueue: Array<SupportDispatchTicket & { teacherId?: string }>;
  teacherAuditLog: TeacherAuditEntry[];
  notifications: NotificationEntry[];
  coinsLog: CoinsLogEntry[];
  updatedAt: string;
}

export interface ScopedPlatformState {
  teacher: TeacherProfile;
  groups: GroupRecord[];
  students: StudentRecord[];
  receptionGateAlerts: Array<ReceptionGateAlert & { teacherId?: string }>;
  supportDispatchQueue: Array<SupportDispatchTicket & { teacherId?: string }>;
  notifications: NotificationEntry[];
  coinsLog: CoinsLogEntry[];
  updatedAt: string;
}

const DB_VERSION = 11;
const LEGACY_STOCK_TEACHER_AVATAR =
  'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=160&auto=format&fit=crop&q=80';
const DATA_DIR = path.resolve(process.cwd(), 'server', 'data');
const DB_FILE_PATH = path.join(DATA_DIR, 'bis_database.json');

const SEED_USERS: DbUserRecord[] = [
  {
    id: STRICT_TEACHER_ID,
    uuid: PRIMARY_TEACHER_UUID,
    password: 'Xalilulloh09@',
    name: 'Javohir Abdurasulov',
    phone: '+998 90 123 45 67',
    role: 'staff',
    email: 'javohir@bis-school.uz',
    avatar: DEFAULT_TEACHER_PROFILE.avatar,
    branch: DEFAULT_TEACHER_PROFILE.branch,
    telegram: DEFAULT_TEACHER_PROFILE.telegram,
    bio: DEFAULT_TEACHER_PROFILE.bio,
    sharePct: 50,
    cardNumber: '8600 4924 7712 3821',
    notificationsEnabled: false,
    notifyBeforeMinutes: 10,
    createdAt: '2024-01-01T00:00:00.000Z',
  },
  {
    id: SECONDARY_TEACHER_UUID,
    uuid: SECONDARY_TEACHER_UUID,
    password: 'Xalilulloh09@',
    name: 'Diyor Axunov',
    phone: '+998 90 555 22 11',
    role: 'staff',
    email: 'diyor@bis-school.uz',
    avatar: '',
    branch: 'Chilonzor Bosh Filiali',
    telegram: '@diyor_axunov_bis',
    bio: 'General English & IELTS Instructor',
    sharePct: 50,
    cardNumber: '8600 5512 9081 4410',
    notificationsEnabled: false,
    notifyBeforeMinutes: 10,
    createdAt: '2024-01-01T00:00:00.000Z',
  },
];

function nowTimeHHMM(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

const SEED_STUDENT_CONTACT_MAP = new Map(
  (INITIAL_STUDENTS as StudentRecord[]).map((s) => [s.id, s])
);

function normalizeStudentPaymentFields(
  student: StudentRecord,
  todayIso = getTodayIsoDate()
): StudentRecord {
  const seed = SEED_STUDENT_CONTACT_MAP.get(student.id);
  const hydratedStudent: StudentRecord = {
    ...student,
    fatherName: student.fatherName || seed?.fatherName || '',
    fatherPhone: student.fatherPhone || seed?.fatherPhone || '',
    motherName: student.motherName || seed?.motherName || '',
    motherPhone: student.motherPhone || seed?.motherPhone || '',
    attMarkedCount: Number(student.attMarkedCount || 0),
  };

  const overdueOrUnpaid = isStudentDebtor(hydratedStudent, todayIso);
  const price = Number(hydratedStudent.price) || 500000;
  const dueIso =
    hydratedStudent.dueDate ||
    hydratedStudent.nextPaymentDate ||
    (overdueOrUnpaid ? todayIso : computeNextPaymentDateIso());

  if (overdueOrUnpaid) {
    const nextFin =
      hydratedStudent.finance === 'black' || hydratedStudent.finance === 'pending'
        ? hydratedStudent.finance
        : 'pending';
    return {
      ...hydratedStudent,
      teacherId: resolveCanonicalTeacherId(hydratedStudent.teacherId),
      finance: nextFin,
      paymentStatus: 'unpaid',
      debt: typeof hydratedStudent.debt === 'number' && hydratedStudent.debt > 0 ? hydratedStudent.debt : price,
      nextPaymentDate: hydratedStudent.nextPaymentDate || dueIso,
      dueDate: hydratedStudent.dueDate || dueIso,
    };
  }

  return {
    ...hydratedStudent,
    teacherId: resolveCanonicalTeacherId(hydratedStudent.teacherId),
    finance: hydratedStudent.finance === 'shield' ? 'shield' : 'paid',
    paymentStatus: 'paid',
    debt: 0,
    nextPaymentDate: hydratedStudent.nextPaymentDate || dueIso,
    dueDate: hydratedStudent.dueDate || dueIso,
  };
}

function buildTeacherProfileFromUser(user: DbUserRecord): TeacherProfile {
  const cleanAvatar =
    user.avatar === LEGACY_STOCK_TEACHER_AVATAR ? '' : (user.avatar ?? '');
  const resolvedUuid =
    user.uuid ||
    (user.id === STRICT_TEACHER_ID ? PRIMARY_TEACHER_UUID : deterministicUuidFromKey(user.id));
  return {
    id: user.id,
    uuid: resolvedUuid,
    name: user.name,
    phone: user.phone,
    role: "O'qituvchi",
    branch: user.branch || 'Chilonzor Bosh Filiali',
    telegram: user.telegram || `@${user.id}_bis`,
    bio: user.bio || 'BIS English School',
    sharePct: user.sharePct || 50,
    cardNumber: user.cardNumber || '8600 4924 7712 3821',
    notificationsEnabled: Boolean(user.notificationsEnabled),
    notifyBeforeMinutes: Number(user.notifyBeforeMinutes || 10),
    avatar: cleanAvatar,
  };
}

function createSeedDatabase(): DatabaseSchema {
  const teacherId = STRICT_TEACHER_ID;
  const students = (structuredClone(INITIAL_STUDENTS) as StudentRecord[]).map((s) =>
    normalizeStudentPaymentFields({ ...s, teacherId, attMarkedCount: 0 })
  );
  const groups = recomputeGroupsFromStudents(
    (structuredClone(INITIAL_GROUPS) as GroupRecord[]).map((g) => ({
      ...g,
      teacherId,
    })),
    students
  );
  const teacher: TeacherProfile = {
    ...structuredClone(DEFAULT_TEACHER_PROFILE),
    id: teacherId,
    uuid: PRIMARY_TEACHER_UUID,
    cardNumber: '8600 4924 7712 3821',
    notificationsEnabled: false,
    notifyBeforeMinutes: 10,
  };
  const secondaryTeacher = buildTeacherProfileFromUser(SEED_USERS[1]);
  const supportDispatchQueue = syncAutoWeakTickets(students, groups, teacher, []).map((t) => ({
    ...t,
    teacherId,
  }));
  const notifications = (structuredClone(INITIAL_NOTIFICATIONS) as NotificationEntry[]).map(
    (n) => ({ ...n, teacherId })
  );
  const coinsLog = (structuredClone(INITIAL_COINS_LOG) as CoinsLogEntry[]).map((c) => ({
    ...c,
    teacherId,
  }));

  return {
    version: DB_VERSION,
    users: structuredClone(SEED_USERS),
    sessions: [],
    teachersById: {
      [teacherId]: teacher,
      [PRIMARY_TEACHER_UUID]: teacher,
      [SECONDARY_TEACHER_UUID]: secondaryTeacher,
    },
    teacher,
    groups,
    students,
    receptionGateAlerts: [],
    supportDispatchQueue,
    teacherAuditLog: [],
    notifications,
    coinsLog,
    updatedAt: new Date().toISOString(),
  };
}

let cachedDb: DatabaseSchema | null = null;

function migrateLegacyV8Database(parsed: any): DatabaseSchema | null {
  if (
    !parsed ||
    !Array.isArray(parsed.groups) ||
    !Array.isArray(parsed.students) ||
    parsed.students.length === 0 ||
    !parsed.students[0]?.parentName
  ) {
    return null;
  }

  const seedStudentMap = new Map(
    (INITIAL_STUDENTS as StudentRecord[]).map((st) => [st.id, st])
  );
  const seedGroupMap = new Map(
    (INITIAL_GROUPS as GroupRecord[]).map((gr) => [gr.id, gr])
  );
  const todayIso = getTodayIsoDate();

  const migratedStudents: StudentRecord[] = parsed.students.map((st: StudentRecord) => {
    const seed = seedStudentMap.get(st.id);
    const tid = st.teacherId || STRICT_TEACHER_ID;
    let nextPaymentDate = st.nextPaymentDate || st.dueDate;
    let nextPaid = st.nextPaid;

    // Migrate old v8 October-authored paid dates ('05.11.2026') so seeded paid students stay paid
    if (
      parsed.version < 9 &&
      (st.finance === 'paid' || st.finance === 'shield') &&
      seed &&
      !st.nextPaymentDate
    ) {
      nextPaymentDate = seed.nextPaymentDate;
      nextPaid = seed.nextPaid;
    }

    const merged: StudentRecord = {
      ...(seed || {}),
      ...st,
      teacherId: tid,
      nextPaid: nextPaid || st.nextPaid,
      ...(nextPaymentDate ? { nextPaymentDate, dueDate: nextPaymentDate } : {}),
      ...(Array.isArray(st.wrongAnswers) && st.wrongAnswers.length > 0
        ? {}
        : seed?.wrongAnswers
        ? { wrongAnswers: structuredClone(seed.wrongAnswers) }
        : {}),
      ...(st.appeal === undefined && seed?.appeal !== undefined
        ? { appeal: seed.appeal }
        : {}),
    };
    return normalizeStudentPaymentFields(merged, todayIso);
  });

  const migratedGroups: GroupRecord[] = parsed.groups.map((g: GroupRecord) => {
    const seedGrp = seedGroupMap.get(g.id);
    return {
      ...(seedGrp || {}),
      ...g,
      teacherId: g.teacherId || STRICT_TEACHER_ID,
      isPinned: g.isPinned ?? seedGrp?.isPinned ?? false,
    };
  });

  const rawUsers: DbUserRecord[] =
    Array.isArray(parsed.users) && parsed.users.length > 0
      ? parsed.users
      : structuredClone(SEED_USERS);

  const users: DbUserRecord[] = rawUsers.map((u: DbUserRecord) => ({
    ...u,
    uuid:
      u.uuid ||
      (u.id === STRICT_TEACHER_ID ? PRIMARY_TEACHER_UUID : deterministicUuidFromKey(u.id)),
    cardNumber: u.cardNumber || '8600 4924 7712 3821',
    notificationsEnabled: Boolean(u.notificationsEnabled),
    notifyBeforeMinutes: Number(u.notifyBeforeMinutes || 10),
    avatar: u.avatar === LEGACY_STOCK_TEACHER_AVATAR ? '' : (u.avatar ?? ''),
  }));

  for (const seedU of SEED_USERS) {
    if (!users.some((u) => u.id === seedU.id || u.uuid === seedU.uuid)) {
      users.push(structuredClone(seedU));
    }
  }

  const rawPrimaryAvatar = parsed.teacher?.avatar ?? '';
  const primaryTeacher: TeacherProfile = {
    ...DEFAULT_TEACHER_PROFILE,
    ...(parsed.teacher || {}),
    id: STRICT_TEACHER_ID,
    uuid: PRIMARY_TEACHER_UUID,
    role: "O'qituvchi",
    avatar:
      rawPrimaryAvatar === LEGACY_STOCK_TEACHER_AVATAR ? '' : rawPrimaryAvatar,
    sharePct:
      parsed.teacher?.sharePct === 52 || !parsed.teacher?.sharePct
        ? 50
        : parsed.teacher.sharePct,
    cardNumber: parsed.teacher?.cardNumber || '8600 4924 7712 3821',
    notificationsEnabled: Boolean(parsed.teacher?.notificationsEnabled),
    notifyBeforeMinutes: Number(parsed.teacher?.notifyBeforeMinutes || 10),
    telegram:
      parsed.teacher?.telegram === '@javohir_ielts_bis'
        ? '@javohir_teacher_bis'
        : parsed.teacher?.telegram || DEFAULT_TEACHER_PROFILE.telegram,
  };

  const teachersById: Record<string, TeacherProfile> = {
    ...(parsed.teachersById || {}),
    [STRICT_TEACHER_ID]: primaryTeacher,
    [PRIMARY_TEACHER_UUID]: primaryTeacher,
  };
  for (const u of users) {
    if (!teachersById[u.id]) {
      teachersById[u.id] = buildTeacherProfileFromUser(u);
    }
    if (u.uuid && !teachersById[u.uuid]) {
      teachersById[u.uuid] = teachersById[u.id];
    }
  }

  const supportDispatchQueue = (
    Array.isArray(parsed.supportDispatchQueue)
      ? parsed.supportDispatchQueue
      : syncAutoWeakTickets(migratedStudents, migratedGroups, primaryTeacher, [])
  ).map((t: any) => ({ ...t, teacherId: resolveCanonicalTeacherId(t.teacherId) }));

  const receptionGateAlerts = (
    Array.isArray(parsed.receptionGateAlerts) ? parsed.receptionGateAlerts : []
  ).map((a: any) => ({ ...a, teacherId: resolveCanonicalTeacherId(a.teacherId) }));

  const notifications = (
    Array.isArray(parsed.notifications)
      ? parsed.notifications
      : structuredClone(INITIAL_NOTIFICATIONS)
  ).map((n: any) => ({ ...n, teacherId: resolveCanonicalTeacherId(n.teacherId) }));

  const coinsLog = (
    Array.isArray(parsed.coinsLog)
      ? parsed.coinsLog
      : structuredClone(INITIAL_COINS_LOG)
  ).map((c: any) => ({ ...c, teacherId: resolveCanonicalTeacherId(c.teacherId) }));

  const teacherAuditLog: TeacherAuditEntry[] = Array.isArray(parsed.teacherAuditLog)
    ? parsed.teacherAuditLog
    : [];

  const sessions: SessionRecord[] = Array.isArray(parsed.sessions)
    ? parsed.sessions.filter(
        (s: SessionRecord) => !s.expiresAt || s.expiresAt > new Date().toISOString()
      )
    : [];

  return {
    version: DB_VERSION,
    users,
    sessions,
    teachersById,
    teacher: primaryTeacher,
    groups: recomputeGroupsFromStudents(migratedGroups, migratedStudents, todayIso),
    students: migratedStudents,
    receptionGateAlerts,
    supportDispatchQueue,
    teacherAuditLog,
    notifications,
    coinsLog,
    updatedAt: new Date().toISOString(),
  };
}

export function loadDatabase(): DatabaseSchema {
  if (cachedDb) {
    const todayIso = getTodayIsoDate();
    cachedDb.students = cachedDb.students.map((s) =>
      normalizeStudentPaymentFields(s, todayIso)
    );
    cachedDb.groups = recomputeGroupsFromStudents(cachedDb.groups, cachedDb.students, todayIso);
    return cachedDb;
  }

  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (fs.existsSync(DB_FILE_PATH)) {
      const raw = fs.readFileSync(DB_FILE_PATH, 'utf-8');
      const parsed = JSON.parse(raw);
      const migrated = migrateLegacyV8Database(parsed);
      if (migrated) {
        if (parsed.version !== DB_VERSION) {
          return saveDatabase(migrated);
        }
        cachedDb = migrated;
        syncDatabaseToSupabase(cachedDb).catch(() => {});
        return cachedDb;
      }
    }
  } catch {
    // Re-seed if file is missing or corrupted
  }

  const seeded = createSeedDatabase();
  return saveDatabase(seeded);
}

export function saveDatabase(db: DatabaseSchema): DatabaseSchema {
  const todayIso = getTodayIsoDate();
  db.students = db.students.map((s) => normalizeStudentPaymentFields(s, todayIso));
  db.groups = recomputeGroupsFromStudents(db.groups, db.students, todayIso);
  db.updatedAt = new Date().toISOString();
  cachedDb = db;
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(DB_FILE_PATH, JSON.stringify(db, null, 2), 'utf-8');
  } catch {
    // ignore fs errors on read-only mounts
  }
  syncDatabaseToSupabase(db).catch(() => {});
  return db;
}

export function getTeacherProfileFromDb(
  db: DatabaseSchema,
  teacherId: string
): TeacherProfile {
  const tid = resolveCanonicalTeacherId(teacherId);
  if (db.teachersById?.[tid]) {
    return {
      ...db.teachersById[tid],
      uuid:
        db.teachersById[tid].uuid ||
        (tid === STRICT_TEACHER_ID ? PRIMARY_TEACHER_UUID : deterministicUuidFromKey(tid)),
    };
  }
  const matchedUser = db.users.find(
    (u) => u.id === tid || u.uuid?.toLowerCase() === tid.toLowerCase()
  );
  if (matchedUser) {
    const profile = buildTeacherProfileFromUser(matchedUser);
    db.teachersById[tid] = profile;
    return profile;
  }
  return {
    ...DEFAULT_TEACHER_PROFILE,
    id: tid,
    uuid: tid === STRICT_TEACHER_ID ? PRIMARY_TEACHER_UUID : deterministicUuidFromKey(tid),
    name: `Ustoz ${tid}`,
    cardNumber: '8600 4924 7712 3821',
    notificationsEnabled: false,
    notifyBeforeMinutes: 10,
  };
}

export function getScopedStateForTeacher(
  teacherId = STRICT_TEACHER_ID
): ScopedPlatformState {
  const db = loadDatabase();
  const tid = resolveCanonicalTeacherId(teacherId);
  const teacher = getTeacherProfileFromDb(db, tid);
  const students = db.students.filter(
    (s) => resolveCanonicalTeacherId(s.teacherId) === tid
  );
  const groups = recomputeGroupsFromStudents(
    db.groups.filter((g) => resolveCanonicalTeacherId(g.teacherId) === tid),
    students
  );

  return {
    teacher,
    groups,
    students,
    receptionGateAlerts: db.receptionGateAlerts.filter(
      (a) => resolveCanonicalTeacherId(a.teacherId) === tid
    ),
    supportDispatchQueue: db.supportDispatchQueue.filter(
      (t) => resolveCanonicalTeacherId(t.teacherId) === tid
    ),
    notifications: db.notifications.filter(
      (n) => resolveCanonicalTeacherId(n.teacherId) === tid
    ),
    coinsLog: db.coinsLog.filter(
      (c) => resolveCanonicalTeacherId(c.teacherId) === tid
    ),
    updatedAt: db.updatedAt,
  };
}

export function getDatabaseState(teacherId = STRICT_TEACHER_ID): ScopedPlatformState {
  return getScopedStateForTeacher(teacherId);
}

// ==================== AUTH & SESSIONS ====================

export function authenticateTeacherInDb(
  identifier: string,
  password: string
): {
  accessToken: string;
  refreshToken: string;
  user: Omit<DbUserRecord, 'password'>;
} | null {
  const db = loadDatabase();
  const safeUser = verifyUserCredentials(db.users, identifier, password);
  if (!safeUser) return null;

  const canonicalTid = resolveCanonicalTeacherId(safeUser.id);
  const accessToken = `bis-tok-${crypto.randomBytes(24).toString('hex')}`;
  const refreshToken = `bis-ref-${crypto.randomBytes(24).toString('hex')}`;
  const now = Date.now();
  const expiresAt = new Date(now + 1000 * 60 * 60 * 24 * 30).toISOString();

  db.sessions = [
    ...db.sessions.filter((s) => s.expiresAt > new Date(now).toISOString()).slice(-50),
    {
      token: accessToken,
      teacherId: canonicalTid,
      createdAt: new Date(now).toISOString(),
      expiresAt,
    },
  ];
  if (!db.teachersById[canonicalTid]) {
    db.teachersById[canonicalTid] = buildTeacherProfileFromUser({
      ...safeUser,
      id: canonicalTid,
      password: '',
    });
  }
  saveDatabase(db);

  return {
    accessToken,
    refreshToken,
    user: {
      ...safeUser,
      id: canonicalTid,
      uuid:
        safeUser.uuid ||
        (canonicalTid === STRICT_TEACHER_ID
          ? PRIMARY_TEACHER_UUID
          : deterministicUuidFromKey(canonicalTid)),
    },
  };
}

export function getUserBySessionTokenInDb(
  token: string
): Omit<DbUserRecord, 'password'> | null {
  if (!token) return null;
  const db = loadDatabase();
  const nowIso = new Date().toISOString();
  const session = db.sessions.find((s) => s.token === token && s.expiresAt > nowIso);
  if (!session) return null;
  const canonicalTid = resolveCanonicalTeacherId(session.teacherId);
  const user = db.users.find(
    (u) => resolveCanonicalTeacherId(u.id) === canonicalTid
  );
  if (!user) return null;
  const { password: _pwd, ...safeUser } = user;
  const profile = db.teachersById[canonicalTid];
  if (profile) {
    safeUser.name = profile.name || safeUser.name;
    safeUser.phone = profile.phone || safeUser.phone;
    safeUser.avatar = profile.avatar || safeUser.avatar;
    safeUser.cardNumber = profile.cardNumber || safeUser.cardNumber;
    safeUser.notificationsEnabled =
      profile.notificationsEnabled ?? safeUser.notificationsEnabled;
    safeUser.notifyBeforeMinutes =
      profile.notifyBeforeMinutes ?? safeUser.notifyBeforeMinutes;
  }
  safeUser.uuid =
    safeUser.uuid ||
    (canonicalTid === STRICT_TEACHER_ID
      ? PRIMARY_TEACHER_UUID
      : deterministicUuidFromKey(canonicalTid));
  return safeUser;
}

export function revokeSessionTokenInDb(token: string): void {
  if (!token) return;
  const db = loadDatabase();
  const next = db.sessions.filter((s) => s.token !== token);
  if (next.length !== db.sessions.length) {
    db.sessions = next;
    saveDatabase(db);
  }
}

export function changeTeacherPasswordInDb(
  teacherId: string,
  currentPassword: string,
  newPassword: string
): { ok: boolean; message: string } {
  const tid = resolveCanonicalTeacherId(teacherId);
  const cur = String(currentPassword || '');
  const next = String(newPassword || '');

  if (!next || next.length < 6) {
    return {
      ok: false,
      message: "Yangi parol kamida 6 ta belgidan iborat bo'lishi kerak.",
    };
  }

  const db = loadDatabase();
  const userIdx = db.users.findIndex((u) => resolveCanonicalTeacherId(u.id) === tid);
  if (userIdx === -1) {
    return { ok: false, message: 'Foydalanuvchi topilmadi.' };
  }

  if (db.users[userIdx].password !== cur) {
    return { ok: false, message: "Joriy parol noto'g'ri kiritildi." };
  }

  db.users[userIdx] = {
    ...db.users[userIdx],
    password: next,
  };
  saveDatabase(db);
  return { ok: true, message: 'Parol muvaffaqiyatli yangilandi.' };
}

// ==================== GROUPS CRUD ====================

export function createGroupInDb(
  teacherId: string,
  payload: Partial<GroupRecord>
): { db: DatabaseSchema; group: GroupRecord } {
  const db = loadDatabase();
  const tid = resolveCanonicalTeacherId(teacherId);
  const id = (payload.id || payload.name || `GRP-${Date.now().toString().slice(-4)}`)
    .trim()
    .toUpperCase();
  const newGroup: GroupRecord = {
    id,
    teacherId: tid,
    sortMin: Number(payload.sortMin) || 840,
    name: (payload.name || id).trim(),
    level: (payload.level || 'Pre-Intermediate').trim(),
    room: (payload.room || '1-xona').trim(),
    sched: payload.sched || 'odd',
    daysList: Array.isArray(payload.daysList)
      ? payload.daysList
      : ['Dushanba', 'Chorshanba', 'Juma'],
    daysUz: (payload.daysUz || 'Dushanba – Chorshanba – Juma').trim(),
    time: (payload.time || '14:00 – 15:30').trim(),
    price: Number(payload.price) || 500000,
    paidCount: 0,
    unpaidCount: 0,
    rating: 0,
    attPct: 0,
    hwPct: 0,
    isLive: false,
    isPinned: Boolean(payload.isPinned),
    chartPts: [70, 72, 74, 75],
    skills: [80, 78, 75, 72, 70],
  };
  db.groups = [...db.groups, newGroup];
  saveDatabase(db);
  return { db, group: newGroup };
}

export function updateGroupInDb(
  teacherId: string,
  groupId: string,
  patch: Partial<GroupRecord>
): DatabaseSchema {
  const db = loadDatabase();
  const tid = resolveCanonicalTeacherId(teacherId);
  db.groups = db.groups.map((g) => {
    if (g.id !== groupId || resolveCanonicalTeacherId(g.teacherId) !== tid) return g;
    return {
      ...g,
      ...(patch.name !== undefined ? { name: String(patch.name).trim() } : {}),
      ...(patch.level !== undefined ? { level: String(patch.level).trim() } : {}),
      ...(patch.room !== undefined ? { room: String(patch.room).trim() } : {}),
      ...(patch.time !== undefined ? { time: String(patch.time).trim() } : {}),
      ...(patch.daysUz !== undefined ? { daysUz: String(patch.daysUz).trim() } : {}),
      ...(patch.sched !== undefined ? { sched: patch.sched } : {}),
      ...(Array.isArray(patch.daysList) ? { daysList: patch.daysList } : {}),
      ...(patch.price !== undefined ? { price: Number(patch.price) || g.price } : {}),
      ...(patch.isPinned !== undefined ? { isPinned: Boolean(patch.isPinned) } : {}),
      ...(patch.isLive !== undefined ? { isLive: Boolean(patch.isLive) } : {}),
    };
  });
  return saveDatabase(db);
}

export function toggleGroupPinInDb(teacherId: string, groupId: string): DatabaseSchema {
  const db = loadDatabase();
  const tid = resolveCanonicalTeacherId(teacherId);
  db.groups = db.groups.map((g) =>
    g.id === groupId && resolveCanonicalTeacherId(g.teacherId) === tid
      ? { ...g, isPinned: !g.isPinned }
      : g
  );
  return saveDatabase(db);
}

export function deleteGroupInDb(teacherId: string, groupId: string): DatabaseSchema {
  const db = loadDatabase();
  const tid = resolveCanonicalTeacherId(teacherId);
  db.groups = db.groups.filter(
    (g) => !(g.id === groupId && resolveCanonicalTeacherId(g.teacherId) === tid)
  );
  return saveDatabase(db);
}

export function toggleGroupLiveInDb(
  groupId: string,
  teacherId = STRICT_TEACHER_ID
): DatabaseSchema {
  const db = loadDatabase();
  const tid = resolveCanonicalTeacherId(teacherId);
  db.groups = db.groups.map((g) =>
    g.id === groupId && resolveCanonicalTeacherId(g.teacherId) === tid
      ? { ...g, isLive: !g.isLive }
      : g
  );
  return saveDatabase(db);
}

export function markGroupPresentInDb(
  groupId: string,
  teacherId = STRICT_TEACHER_ID
): DatabaseSchema {
  const db = loadDatabase();
  const tid = resolveCanonicalTeacherId(teacherId);
  const updatedAt = new Date().toISOString();
  const timeStr = nowTimeHHMM();
  const todayIso = getTodayIsoDate();

  db.students = db.students.map((s) => {
    if (resolveCanonicalTeacherId(s.teacherId) !== tid) return s;
    if ((s.group === groupId || groupId === 'all') && s.finance !== 'black') {
      const prevHist = Array.isArray(s.attendanceHistory) ? s.attendanceHistory : [];
      return {
        ...s,
        att: 'present',
        attReason: '',
        attTime: timeStr,
        attUpdatedAt: updatedAt,
        attMarkedCount: Math.max(1, (s.attMarkedCount || 0) + 1),
        attendanceHistory: [
          { att: 'present', reason: '', time: timeStr, date: todayIso, updatedAt },
          ...prevHist,
        ].slice(0, 30),
      };
    }
    return s;
  });
  return saveDatabase(db);
}

// ==================== STUDENTS CRUD, CONTACTS, ATTENDANCE, PAYMENTS ====================

export function createStudentInDb(
  teacherId: string,
  payload: Partial<StudentRecord>
): { db: DatabaseSchema; student: StudentRecord } {
  const db = loadDatabase();
  const tid = resolveCanonicalTeacherId(teacherId);
  const id = payload.id || `S-${Date.now().toString().slice(-4)}`;
  const price = Number(payload.price) || 500000;
  const dueIso = payload.dueDate || payload.nextPaymentDate || computeNextPaymentDateIso();
  const isPaid = payload.finance === 'paid' || payload.paymentStatus === 'paid';

  const newStudent: StudentRecord = normalizeStudentPaymentFields({
    id,
    teacherId: tid,
    name: (payload.name || "Yangi o'quvchi").trim(),
    parentName: (payload.parentName || '').trim(),
    group:
      payload.group ||
      db.groups.find((g) => resolveCanonicalTeacherId(g.teacherId) === tid)?.id ||
      'ENG-512',
    phone: (payload.phone || '').trim(),
    parentPhone: (payload.parentPhone || '').trim(),
    parentTg: (payload.parentTg || '').trim(),
    avatar:
      payload.avatar ||
      'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=100&auto=format&fit=crop&q=80',
    status: payload.isNew ? 'new_trial' : 'active',
    finance: isPaid ? 'paid' : payload.finance || 'pending',
    paymentStatus: isPaid ? 'paid' : 'unpaid',
    debt: isPaid ? 0 : price,
    price,
    lastPaid: isPaid ? formatIsoToDisplayDate(getTodayIsoDate()) : "To'lov kutilmoqda",
    nextPaid: isPaid ? formatIsoToDisplayDate(dueIso) : `Qarzdor (${price.toLocaleString()} so'm)`,
    nextPaymentDate: dueIso,
    dueDate: dueIso,
    rating: Number(payload.rating ?? 75),
    weak: payload.weak || '',
    hwDone: Boolean(payload.hwDone ?? true),
    att: payload.att || 'present',
    attReason: '',
    attMarkedCount: 0,
    act: Number(payload.act ?? 4),
    coins: Number(payload.coins ?? 0),
    isNew: Boolean(payload.isNew),
  });

  db.students = [...db.students, newStudent];
  saveDatabase(db);
  return { db, student: newStudent };
}

export function updateStudentInDb(
  teacherId: string,
  studentId: string,
  patch: Partial<StudentRecord>
): DatabaseSchema {
  const db = loadDatabase();
  const tid = resolveCanonicalTeacherId(teacherId);
  const cleanTg =
    patch.parentTg !== undefined ? patch.parentTg.trim() : undefined;
  const formattedTg =
    cleanTg !== undefined
      ? cleanTg && !cleanTg.startsWith('@') && !cleanTg.startsWith('http')
        ? `@${cleanTg}`
        : cleanTg
      : undefined;

  db.students = db.students.map((s) => {
    if (s.id !== studentId || resolveCanonicalTeacherId(s.teacherId) !== tid) return s;
    const nextPrice = patch.price !== undefined ? Number(patch.price) || s.price : s.price;
    const updated: StudentRecord = {
      ...s,
      ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
      ...(patch.parentName !== undefined ? { parentName: patch.parentName.trim() } : {}),
      ...(patch.fatherName !== undefined ? { fatherName: patch.fatherName.trim() } : {}),
      ...(patch.fatherPhone !== undefined ? { fatherPhone: patch.fatherPhone.trim() } : {}),
      ...(patch.motherName !== undefined ? { motherName: patch.motherName.trim() } : {}),
      ...(patch.motherPhone !== undefined ? { motherPhone: patch.motherPhone.trim() } : {}),
      ...(patch.phone !== undefined ? { phone: patch.phone.trim() } : {}),
      ...(patch.parentPhone !== undefined
        ? { parentPhone: patch.parentPhone.trim() }
        : patch.fatherPhone !== undefined
        ? { parentPhone: patch.fatherPhone.trim() }
        : patch.motherPhone !== undefined && !s.fatherPhone
        ? { parentPhone: patch.motherPhone.trim() }
        : {}),
      ...(formattedTg !== undefined ? { parentTg: formattedTg } : {}),
      ...(patch.group !== undefined ? { group: patch.group } : {}),
      ...(patch.rating !== undefined ? { rating: Number(patch.rating) } : {}),
      ...(Array.isArray(patch.scores) ? { scores: patch.scores } : {}),
      ...(patch.hwDone !== undefined ? { hwDone: Boolean(patch.hwDone) } : {}),
      ...(patch.coins !== undefined ? { coins: Number(patch.coins) } : {}),
      ...(patch.weak !== undefined ? { weak: patch.weak } : {}),
      ...(patch.price !== undefined ? { price: nextPrice } : {}),
      ...(patch.finance !== undefined ? { finance: patch.finance } : {}),
      ...(patch.paymentStatus !== undefined ? { paymentStatus: patch.paymentStatus } : {}),
      ...(patch.debt !== undefined ? { debt: Number(patch.debt) } : {}),
      ...(patch.nextPaymentDate !== undefined ? { nextPaymentDate: patch.nextPaymentDate } : {}),
      ...(patch.dueDate !== undefined ? { dueDate: patch.dueDate } : {}),
      ...(patch.nextPaid !== undefined ? { nextPaid: patch.nextPaid } : {}),
      ...(patch.lastPaid !== undefined ? { lastPaid: patch.lastPaid } : {}),
      ...(patch.isNew !== undefined ? { isNew: Boolean(patch.isNew) } : {}),
      ...(patch.isPotentialFail !== undefined
        ? { isPotentialFail: Boolean(patch.isPotentialFail) }
        : {}),
      ...(patch.isWatchlist !== undefined ? { isWatchlist: Boolean(patch.isWatchlist) } : {}),
    };
    return normalizeStudentPaymentFields(updated);
  });

  return saveDatabase(db);
}

export function updateStudentContactInDb(
  studentId: string,
  patch: {
    name?: string;
    parentName?: string;
    fatherName?: string;
    fatherPhone?: string;
    motherName?: string;
    motherPhone?: string;
    phone?: string;
    parentPhone?: string;
    parentTg?: string;
  },
  teacherId = STRICT_TEACHER_ID
): DatabaseSchema {
  return updateStudentInDb(teacherId, studentId, patch);
}

export function updateStudentAttendanceInDb(
  studentId: string,
  att: string,
  attReason = '',
  teacherId = STRICT_TEACHER_ID
): DatabaseSchema {
  const db = loadDatabase();
  const tid = resolveCanonicalTeacherId(teacherId);
  const updatedAt = new Date().toISOString();
  const timeStr = nowTimeHHMM();
  const todayIso = getTodayIsoDate();
  const cleanReason = String(attReason || '').trim();

  db.students = db.students.map((s) => {
    if (s.id !== studentId || resolveCanonicalTeacherId(s.teacherId) !== tid) return s;
    const prevHist = Array.isArray(s.attendanceHistory) ? s.attendanceHistory : [];
    const nextCount = (s.attMarkedCount || 0) + 1;
    const entry = {
      att,
      reason: cleanReason,
      time: timeStr,
      date: todayIso,
      updatedAt,
    };
    return {
      ...s,
      att,
      attReason: cleanReason,
      attTime: timeStr,
      attUpdatedAt: updatedAt,
      attMarkedCount: nextCount,
      attendanceHistory: [entry, ...prevHist].slice(0, 30),
    };
  });
  return saveDatabase(db);
}

export function updateStudentActivityInDb(
  studentId: string,
  act: number,
  timeStr = '14:10',
  teacherId = STRICT_TEACHER_ID
): DatabaseSchema {
  const db = loadDatabase();
  const tid = resolveCanonicalTeacherId(teacherId);
  const target = db.students.find(
    (s) => s.id === studentId && resolveCanonicalTeacherId(s.teacherId) === tid
  );
  db.students = db.students.map((s) =>
    s.id === studentId && resolveCanonicalTeacherId(s.teacherId) === tid
      ? { ...s, act, coins: act === 5 ? (s.coins || 0) + 5 : s.coins }
      : s
  );
  if (target && act === 5) {
    db.coinsLog = [
      {
        teacherId: tid,
        name: target.name,
        group: target.group,
        amount: '+5',
        reason: 'Darsda 5 faollik bahosi uchun',
        time: timeStr,
      },
      ...db.coinsLog,
    ];
  }
  return saveDatabase(db);
}

export function addStudentCoinsInDb(
  studentId: string,
  delta: number,
  reason = "Ustoz rag'batlantirishi",
  timeStr = '14:10',
  teacherId = STRICT_TEACHER_ID
): DatabaseSchema {
  const db = loadDatabase();
  const tid = resolveCanonicalTeacherId(teacherId);
  const target = db.students.find(
    (s) => s.id === studentId && resolveCanonicalTeacherId(s.teacherId) === tid
  );
  db.students = db.students.map((s) =>
    s.id === studentId && resolveCanonicalTeacherId(s.teacherId) === tid
      ? { ...s, coins: (s.coins || 0) + delta }
      : s
  );
  if (target) {
    db.coinsLog = [
      {
        teacherId: tid,
        name: target.name,
        group: target.group,
        amount: `+${delta}`,
        reason,
        time: timeStr,
      },
      ...db.coinsLog,
    ];
  }
  return saveDatabase(db);
}

export function recordStudentPaymentInDb(
  teacherId: string,
  studentId: string,
  payload: { amount?: number; nextPaymentDate?: string } = {}
): { db: DatabaseSchema; student: StudentRecord | null } {
  const db = loadDatabase();
  const tid = resolveCanonicalTeacherId(teacherId);
  const todayIso = getTodayIsoDate();
  const lastPaidDisplay = formatIsoToDisplayDate(todayIso);

  let updatedStudent: StudentRecord | null = null;
  db.students = db.students.map((s) => {
    if (s.id !== studentId || resolveCanonicalTeacherId(s.teacherId) !== tid) return s;
    const paidPrice = Number(payload.amount) || s.price || 500000;
    const existingDueIso = parseDueDateIso(s);
    const nextDueIso =
      payload.nextPaymentDate && /^\d{4}-\d{2}-\d{2}$/.test(payload.nextPaymentDate)
        ? payload.nextPaymentDate
        : computeAnchoredNextPaymentDateIso(existingDueIso, todayIso);
    const nextPaidDisplay = formatIsoToDisplayDate(nextDueIso);
    updatedStudent = {
      ...s,
      finance: 'paid',
      paymentStatus: 'paid',
      debt: 0,
      price: paidPrice,
      lastPaid: lastPaidDisplay,
      lastPaymentDate: todayIso,
      nextPaid: nextPaidDisplay,
      nextPaymentDate: nextDueIso,
      dueDate: nextDueIso,
      status: s.status === 'black_list' ? 'active' : s.status,
    };
    return updatedStudent;
  });

  if (updatedStudent) {
    // Automatically clear active reception gate alerts for this student once paid
    db.receptionGateAlerts = db.receptionGateAlerts.filter(
      (a) => !(a.studentId === studentId && resolveCanonicalTeacherId(a.teacherId) === tid)
    );
  }

  return { db: saveDatabase(db), student: updatedStudent };
}

export function createReceptionAlertInDb(
  studentId: string,
  timeStr = '14:00',
  teacherId = STRICT_TEACHER_ID
): { db: DatabaseSchema; alert: ReceptionGateAlert | null } {
  const db = loadDatabase();
  const tid = resolveCanonicalTeacherId(teacherId);
  const student = db.students.find(
    (s) => s.id === studentId && resolveCanonicalTeacherId(s.teacherId) === tid
  );
  if (!student) return { db, alert: null };
  const groupObj =
    db.groups.find(
      (g) => g.id === student.group && resolveCanonicalTeacherId(g.teacherId) === tid
    ) || db.groups[0];
  const alertObj = {
    ...buildReceptionGateAlert(student, groupObj, timeStr),
    teacherId: tid,
  };

  db.receptionGateAlerts = [
    alertObj,
    ...db.receptionGateAlerts.filter(
      (a) => !(a.studentId === student.id && resolveCanonicalTeacherId(a.teacherId) === tid)
    ),
  ];

  db.notifications = [
    {
      id: `N-GATE-${Date.now()}`,
      teacherId: tid,
      studentId: student.id,
      name: student.name,
      avatar: student.avatar,
      icon: '🚪',
      tag: `Qabulxonaga yuborildi • ${groupObj?.time || '14:00'}`,
      tagColor: '#334155',
      time: timeStr,
      read: false,
      text: `${student.name} (${student.phone}, Ota-onasi: ${student.parentName}) — dars vaqti ${groupObj?.time || '14:00'} (1-xona). To'lov qilinmagani sababli qabulxona eshikda to'xtatib qoladi.`,
    },
    ...db.notifications,
  ];

  return { db: saveDatabase(db), alert: alertObj };
}

export function createBatchReceptionAlertsInDb(
  timeStr = '14:00',
  teacherId = STRICT_TEACHER_ID
): { db: DatabaseSchema; alerts: ReceptionGateAlert[] } {
  const db = loadDatabase();
  const tid = resolveCanonicalTeacherId(teacherId);
  const scopedStudents = db.students.filter(
    (s) => resolveCanonicalTeacherId(s.teacherId) === tid
  );
  const debtors = getDebtorStudents(scopedStudents);
  const createdAlerts = debtors.map((student) => {
    const groupObj =
      db.groups.find(
        (g) => g.id === student.group && resolveCanonicalTeacherId(g.teacherId) === tid
      ) || db.groups[0];
    return {
      ...buildReceptionGateAlert(student, groupObj, timeStr),
      teacherId: tid,
    };
  });
  const existingIds = new Set(createdAlerts.map((a) => a.studentId));
  db.receptionGateAlerts = [
    ...createdAlerts,
    ...db.receptionGateAlerts.filter(
      (a) =>
        !(existingIds.has(a.studentId) && resolveCanonicalTeacherId(a.teacherId) === tid)
    ),
  ];
  return { db: saveDatabase(db), alerts: createdAlerts };
}

export function saveTeacherProfileInDb(
  patch: Partial<TeacherProfile>,
  teacherId = STRICT_TEACHER_ID
): DatabaseSchema {
  const db = loadDatabase();
  const tid = resolveCanonicalTeacherId(teacherId);
  const current = getTeacherProfileFromDb(db, tid);
  const resolvedUuid =
    current.uuid ||
    (tid === STRICT_TEACHER_ID ? PRIMARY_TEACHER_UUID : deterministicUuidFromKey(tid));
  const updated: TeacherProfile = {
    ...current,
    ...patch,
    id: tid,
    uuid: resolvedUuid,
  };
  db.teachersById[tid] = updated;
  db.teachersById[resolvedUuid] = updated;
  if (tid === STRICT_TEACHER_ID) {
    db.teacher = updated;
  }
  db.users = db.users.map((u) =>
    resolveCanonicalTeacherId(u.id) === tid
      ? {
          ...u,
          uuid: resolvedUuid,
          name: updated.name,
          phone: updated.phone,
          avatar: updated.avatar,
          branch: updated.branch,
          telegram: updated.telegram,
          bio: updated.bio,
          cardNumber: updated.cardNumber,
          notificationsEnabled: updated.notificationsEnabled,
          notifyBeforeMinutes: updated.notifyBeforeMinutes,
        }
      : u
  );

  if (patch.avatar && patch.avatar.startsWith('data:image/')) {
    uploadAvatarDataUrlToSupabase(resolvedUuid, patch.avatar).catch(() => {});
  }

  return saveDatabase(db);
}

export function toggleStudentFlagInDb(
  studentId: string,
  flagType: 'xavf' | 'nazorat',
  reason?: string,
  teacherId = STRICT_TEACHER_ID
): DatabaseSchema {
  const db = loadDatabase();
  const tid = resolveCanonicalTeacherId(teacherId);
  const field = flagType === 'xavf' ? 'isPotentialFail' : 'isWatchlist';
  let toggledOn = false;
  const teacherProfile = getTeacherProfileFromDb(db, tid);

  db.students = db.students.map((s) => {
    if (s.id !== studentId || resolveCanonicalTeacherId(s.teacherId) !== tid) return s;
    toggledOn = !Boolean(s[field]);
    return {
      ...s,
      [field]: toggledOn,
      ...(flagType === 'nazorat' && reason ? { watchlistReason: reason } : {}),
    };
  });

  const target = db.students.find(
    (s) => s.id === studentId && resolveCanonicalTeacherId(s.teacherId) === tid
  );
  if (target) {
    if (toggledOn) {
      const grp = db.groups.find(
        (g) => g.id === target.group && resolveCanonicalTeacherId(g.teacherId) === tid
      );
      const alreadyPending = db.supportDispatchQueue.some(
        (t) =>
          resolveCanonicalTeacherId(t.teacherId) === tid &&
          t.studentId === target.id &&
          t.triggerType === flagType &&
          t.status !== 'resolved'
      );
      if (!alreadyPending) {
        db.supportDispatchQueue = [
          {
            ...buildSupportDispatchTicket({
              student: target,
              group: grp,
              teacher: teacherProfile,
              triggerType: flagType,
              reason,
            }),
            teacherId: tid,
          },
          ...db.supportDispatchQueue,
        ];
      }
    } else {
      db.supportDispatchQueue = db.supportDispatchQueue.filter(
        (t) =>
          !(
            resolveCanonicalTeacherId(t.teacherId) === tid &&
            t.studentId === target.id &&
            t.triggerType === flagType &&
            t.status === 'pending'
          )
      );
    }
  }

  return saveDatabase(db);
}

export function dispatchSupportTicketInDb(
  payload: {
    studentId: string;
    triggerType?: SupportDispatchTicket['triggerType'];
    reason?: string;
    unitCode?: string;
    latestScore?: number;
    assignedSlot?: string;
  },
  teacherId = STRICT_TEACHER_ID
): { db: DatabaseSchema; ticket: SupportDispatchTicket | null } {
  const db = loadDatabase();
  const tid = resolveCanonicalTeacherId(teacherId);
  const student = db.students.find(
    (s) => s.id === payload.studentId && resolveCanonicalTeacherId(s.teacherId) === tid
  );
  if (!student) return { db, ticket: null };
  const grp = db.groups.find(
    (g) => g.id === student.group && resolveCanonicalTeacherId(g.teacherId) === tid
  );
  const teacherProfile = getTeacherProfileFromDb(db, tid);
  const ticket = {
    ...buildSupportDispatchTicket({
      student,
      group: grp,
      teacher: teacherProfile,
      triggerType: payload.triggerType || 'manual_support',
      reason: payload.reason,
      unitCode: payload.unitCode,
      latestScore: payload.latestScore,
      assignedSlot: payload.assignedSlot,
    }),
    teacherId: tid,
  };
  db.supportDispatchQueue = [ticket, ...db.supportDispatchQueue];
  return { db: saveDatabase(db), ticket };
}

export function updateSupportTicketStatusInDb(
  ticketId: string,
  status: SupportDispatchTicket['status'],
  teacherId = STRICT_TEACHER_ID
): DatabaseSchema {
  const db = loadDatabase();
  const tid = resolveCanonicalTeacherId(teacherId);
  db.supportDispatchQueue = db.supportDispatchQueue.map((t) =>
    t.id === ticketId && resolveCanonicalTeacherId(t.teacherId) === tid
      ? { ...t, status }
      : t
  );
  return saveDatabase(db);
}

export function recordTeacherActionInDb(params: {
  teacherId?: string;
  actionType: 'write' | 'delete';
  entityType: string;
  entityId: string;
  summary: string;
}): ScopedPlatformState {
  const db = loadDatabase();
  const resolvedTeacherId = resolveCanonicalTeacherId(params.teacherId);
  const entry: TeacherAuditEntry = {
    id: `ACT-${Date.now()}`,
    teacherId: resolvedTeacherId,
    actionType: params.actionType,
    entityType: params.entityType,
    entityId: params.entityId,
    summary: params.summary,
    createdAt: new Date().toISOString(),
  };
  const current = Array.isArray(db.teacherAuditLog) ? db.teacherAuditLog : [];
  db.teacherAuditLog = [entry, ...current].slice(0, 200);
  saveDatabase(db);
  return getScopedStateForTeacher(resolvedTeacherId);
}

export function deleteStudentFromDb(
  studentId: string,
  teacherId = STRICT_TEACHER_ID
): { state: ScopedPlatformState; removed: StudentRecord | null } {
  const db = loadDatabase();
  const tid = resolveCanonicalTeacherId(teacherId);
  const target =
    db.students.find(
      (s) => s.id === studentId && resolveCanonicalTeacherId(s.teacherId) === tid
    ) || null;
  if (!target) return { state: getScopedStateForTeacher(tid), removed: null };
  db.students = db.students.filter(
    (s) => !(s.id === studentId && resolveCanonicalTeacherId(s.teacherId) === tid)
  );
  db.supportDispatchQueue = db.supportDispatchQueue.filter(
    (t) =>
      !(
        resolveCanonicalTeacherId(t.teacherId) === tid &&
        t.studentId === studentId &&
        t.status === 'pending'
      )
  );
  saveDatabase(db);
  return {
    state: recordTeacherActionInDb({
      teacherId: tid,
      actionType: 'delete',
      entityType: 'student',
      entityId: studentId,
      summary: `${target.name} guruhdan chiqarildi`,
    }),
    removed: target,
  };
}

export function restoreStudentInDb(
  student: StudentRecord,
  index = 0,
  teacherId = STRICT_TEACHER_ID
): ScopedPlatformState {
  const db = loadDatabase();
  const tid = resolveCanonicalTeacherId(teacherId);
  if (
    !db.students.some(
      (s) => s.id === student.id && resolveCanonicalTeacherId(s.teacherId) === tid
    )
  ) {
    const next = [...db.students];
    next.splice(
      Math.min(Math.max(0, index), next.length),
      0,
      normalizeStudentPaymentFields({ ...student, teacherId: tid })
    );
    db.students = next;
    saveDatabase(db);
  }
  return recordTeacherActionInDb({
    teacherId: tid,
    actionType: 'write',
    entityType: 'student_restore',
    entityId: student.id,
    summary: `${student.name} guruhga qayta tiklandi`,
  });
}
