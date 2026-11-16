import crypto from 'node:crypto';
import type { DatabaseSchema, TeacherProfile } from './db.js';
import {
  PRIMARY_TEACHER_UUID,
  SECONDARY_TEACHER_UUID,
  isStudentDebtor,
  computeStudentPaymentLessonsMeta,
} from '../src/features/finance/financeUtils.js';

export interface SupabaseEnvCredentials {
  baseUrl: string;
  serviceRoleKey: string;
  anonKey: string;
}

let cachedCreds: SupabaseEnvCredentials | null = null;

export function normalizeSupabaseBaseUrl(rawUrl?: string | null): string {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  let candidate = trimmed;
  if (candidate.startsWith('//')) {
    candidate = `https:${candidate}`;
  } else if (!candidate.startsWith('http://') && !candidate.startsWith('https://')) {
    candidate = `https://${candidate}`;
  }
  try {
    const parsed = new URL(candidate);
    if (parsed.hostname) {
      return `${parsed.protocol}//${parsed.host}`;
    }
  } catch {
    // ignore invalid URL
  }
  return '';
}

export function resolveSupabaseCredentials(): SupabaseEnvCredentials {
  if (cachedCreds && cachedCreds.serviceRoleKey && cachedCreds.baseUrl) {
    return cachedCreds;
  }

  const rawUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
  const srk = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const anon = (process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '').trim();

  const baseUrl = normalizeSupabaseBaseUrl(rawUrl);
  cachedCreds = {
    baseUrl,
    serviceRoleKey: srk || anon,
    anonKey: anon || srk,
  };
  return cachedCreds;
}

export function deterministicUuidFromKey(namespaceKey: string): string {
  const clean = String(namespaceKey || '').trim();
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(clean)) {
    return clean.toLowerCase();
  }
  if (clean === '202601') return PRIMARY_TEACHER_UUID;
  if (clean === '202602') return SECONDARY_TEACHER_UUID;
  const hash = crypto.createHash('sha256').update(`bis-supabase-v1:${clean}`).digest('hex');
  return [
    hash.slice(0, 8),
    hash.slice(8, 12),
    `4${hash.slice(13, 16)}`,
    `a${hash.slice(17, 20)}`,
    hash.slice(20, 32),
  ].join('-');
}

export async function supabaseRestFetch(
  pathAndQuery: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
    body?: unknown;
    prefer?: string;
  } = {}
): Promise<{ ok: boolean; status: number; data: any }> {
  const creds = resolveSupabaseCredentials();
  if (!creds.baseUrl || !creds.serviceRoleKey) {
    return { ok: false, status: 0, data: null };
  }
  const cleanPath = pathAndQuery.startsWith('/') ? pathAndQuery.slice(1) : pathAndQuery;
  const url = `${creds.baseUrl}/rest/v1/${cleanPath}`;
  const headers: Record<string, string> = {
    apikey: creds.serviceRoleKey,
    Authorization: `Bearer ${creds.serviceRoleKey}`,
    'Content-Type': 'application/json',
  };
  if (options.prefer) {
    headers.Prefer = options.prefer;
  }
  try {
    const res = await fetch(url, {
      method: options.method || 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
    const text = await res.text();
    let parsed: any = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = text;
    }
    return { ok: res.ok, status: res.status, data: parsed };
  } catch (err: any) {
    return { ok: false, status: 0, data: err?.message || 'network_error' };
  }
}

export async function uploadObjectToSupabaseBucket(
  bucket: string,
  objectPath: string,
  bodyBufferOrString: Buffer | string,
  contentType = 'application/json'
): Promise<{ ok: boolean; publicUrl: string }> {
  const creds = resolveSupabaseCredentials();
  const cleanObjectPath = objectPath.replace(/^\/+/, '');
  const publicUrl = `${creds.baseUrl}/storage/v1/object/public/${bucket}/${cleanObjectPath}`;
  if (!creds.baseUrl || !creds.serviceRoleKey) {
    return { ok: false, publicUrl };
  }

  try {
    const res = await fetch(`${creds.baseUrl}/storage/v1/object/${bucket}/${cleanObjectPath}`, {
      method: 'POST',
      headers: {
        apikey: creds.serviceRoleKey,
        Authorization: `Bearer ${creds.serviceRoleKey}`,
        'Content-Type': contentType,
        'x-upsert': 'true',
      },
      body: bodyBufferOrString,
    });
    return { ok: res.ok, publicUrl };
  } catch {
    return { ok: false, publicUrl };
  }
}

export async function uploadAvatarDataUrlToSupabase(
  userUuid: string,
  dataUrl: string
): Promise<string> {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) {
    return dataUrl || '';
  }
  const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
  if (!match) return dataUrl;
  const mimeType = match[1];
  const base64Data = match[2];
  const ext = mimeType.includes('jpeg') || mimeType.includes('jpg') ? 'jpg' : 'png';
  const buffer = Buffer.from(base64Data, 'base64');
  const cleanUuid = deterministicUuidFromKey(userUuid);
  const objectPath = `${cleanUuid}/avatar.${ext}`;
  const uploaded = await uploadObjectToSupabaseBucket(
    'bis-avatars',
    objectPath,
    buffer,
    mimeType
  );
  if (uploaded.ok) {
    await supabaseRestFetch(`users?user_id=eq.${cleanUuid}`, {
      method: 'PATCH',
      body: { avatar_gcs_url: uploaded.publicUrl, updated_at: new Date().toISOString() },
    });
    return uploaded.publicUrl;
  }
  return dataUrl;
}

export function buildMultiRoleReceptionOverview(db: DatabaseSchema) {
  const allStudents = db.students || [];
  const allGroups = db.groups || [];
  const todayIso = new Date().toISOString().slice(0, 10);

  const presentStudents = allStudents.filter((s) => s.att === 'present');
  const absentStudents = allStudents.filter((s) => s.att === 'absent');
  const lateStudents = allStudents.filter((s) => s.att === 'late');
  const debtorStudents = allStudents.filter((s) => isStudentDebtor(s, todayIso));

  const studentResults = allStudents.map((s) => {
    const grp = allGroups.find((g) => g.id === s.group);
    const paymentMeta = computeStudentPaymentLessonsMeta(s, grp);
    return {
      studentId: s.id,
      studentUuid: deterministicUuidFromKey(`student:${s.id}`),
      name: s.name,
      group: s.group,
      room: grp?.room || '1-xona',
      lessonTime: grp?.time || '14:00 – 15:30',
      phone: s.phone,
      fatherName: s.fatherName || s.parentName || '',
      fatherPhone: s.fatherPhone || s.parentPhone || '',
      motherName: s.motherName || '',
      motherPhone: s.motherPhone || '',
      parentTg: s.parentTg || '',
      attendanceToday: s.att || 'present',
      attendanceReason: s.attReason || '',
      attendanceMarkedCount: s.attMarkedCount || 0,
      ratingPct: s.rating,
      hwDone: s.hwDone,
      weakTopic: s.weak || '',
      coins: s.coins || 0,
      paymentStatus: s.paymentStatus,
      remainingLessons: paymentMeta.remainingLessons,
      remainingLessonsLabel: paymentMeta.lessonsBadgeText,
      dueDateDisplay: paymentMeta.dueDisplay,
      overdueDays: paymentMeta.overdueDays,
      overdueLabel: paymentMeta.overdueLabel,
      teacherId: s.teacherId || PRIMARY_TEACHER_UUID,
    };
  });

  const teacherSummaries = Object.values(db.teachersById || {}).map((t: TeacherProfile) => {
    const tGroups = allGroups.filter(
      (g) =>
        g.teacherId === t.id ||
        (t.id === PRIMARY_TEACHER_UUID && g.teacherId === '202601') ||
        (t.id === '202601' && g.teacherId === PRIMARY_TEACHER_UUID)
    );
    const tStudents = allStudents.filter(
      (s) =>
        s.teacherId === t.id ||
        (t.id === PRIMARY_TEACHER_UUID && s.teacherId === '202601') ||
        (t.id === '202601' && s.teacherId === PRIMARY_TEACHER_UUID)
    );
    const grossPaid = tGroups.reduce((acc, g) => acc + (g.paidCount || 0) * (g.price || 500000), 0);
    const shareRate = (t.sharePct || 50) / 100;
    const teacherNetShare = Math.round(grossPaid * shareRate);
    const centerNetShare = Math.max(0, grossPaid - teacherNetShare);

    return {
      teacherId: t.id,
      teacherUuid: deterministicUuidFromKey(t.id),
      name: t.name,
      phone: t.phone,
      telegram: t.telegram,
      cardNumber: t.cardNumber || '',
      branch: t.branch,
      sharePct: t.sharePct || 50,
      notificationsEnabled: Boolean(t.notificationsEnabled),
      notifyBeforeMinutes: Number(t.notifyBeforeMinutes || 15),
      groupsCount: tGroups.length,
      studentsCount: tStudents.length,
      presentCount: tStudents.filter((s) => s.att === 'present').length,
      absentCount: tStudents.filter((s) => s.att === 'absent').length,
      lateCount: tStudents.filter((s) => s.att === 'late').length,
      debtorsCount: tStudents.filter((s) => isStudentDebtor(s, todayIso)).length,
      grossPaidRevenue: grossPaid,
      teacherNetShare,
      centerNetShare,
    };
  });

  return {
    generatedAt: new Date().toISOString(),
    centerSummary: {
      totalStudentsCount: allStudents.length,
      presentCount: presentStudents.length,
      absentCount: absentStudents.length,
      lateCount: lateStudents.length,
      debtorCount: debtorStudents.length,
      activeGateAlertsCount: (db.receptionGateAlerts || []).length,
      activeSupportTicketsCount: (db.supportDispatchQueue || []).length,
    },
    teacherSummaries,
    receptionGateAlerts: db.receptionGateAlerts || [],
    supportDispatchQueue: db.supportDispatchQueue || [],
    studentResults,
  };
}

export async function syncDatabaseToSupabase(_db: DatabaseSchema): Promise<void> {
  // No-op: One-way sync and schema-abusing column writes are disabled.
  // The Go backend (/backend) communicates directly with Supabase PostgreSQL as Single Source of Truth.
}

export async function getSupabaseLiveDiagnostics() {
  const creds = resolveSupabaseCredentials();
  const [usersRes, groupsRes, enrollmentsRes, recordsRes, ticketsRes, kpiRes] = await Promise.all([
    supabaseRestFetch('users?select=user_id,full_name,role,phone&limit=30'),
    supabaseRestFetch('groups?select=group_id,group_code,level,room_number,lesson_start_time'),
    supabaseRestFetch('group_enrollments?select=enrollment_id,status_tag,payment_status,paid_until_date'),
    supabaseRestFetch('lesson_student_records?select=record_id,attendance,activity_grade_1_5'),
    supabaseRestFetch('support_and_reception_tickets?select=ticket_id,ticket_type,status,weak_topic_title'),
    supabaseRestFetch('teacher_kpi_and_leaderboard?select=kpi_id,teacher_id,total_kpi_pct,ranking_position'),
  ]);

  return {
    ok: usersRes.ok,
    supabaseUrl: creds.baseUrl,
    bridgeMode: 'go-clean-architecture-backend',
    counts: {
      users: Array.isArray(usersRes.data) ? usersRes.data.length : 0,
      groups: Array.isArray(groupsRes.data) ? groupsRes.data.length : 0,
      enrollments: Array.isArray(enrollmentsRes.data) ? enrollmentsRes.data.length : 0,
      lessonRecords: Array.isArray(recordsRes.data) ? recordsRes.data.length : 0,
      receptionAndSupportTickets: Array.isArray(ticketsRes.data) ? ticketsRes.data.length : 0,
      teacherKpiRows: Array.isArray(kpiRes.data) ? kpiRes.data.length : 0,
    },
    sampleUsers: Array.isArray(usersRes.data) ? usersRes.data.slice(0, 6) : [],
    sampleGroups: Array.isArray(groupsRes.data) ? groupsRes.data : [],
  };
}
