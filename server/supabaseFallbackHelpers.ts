/**
 * Pure helpers & Supabase REST transport shared by BIS direct Supabase fallback modules.
 * Matches live PostgreSQL ENUMs and schema conventions from backend/internal/platform/helpers.go.
 */
import crypto from 'node:crypto';
import { executePgRest, isPgFallbackAvailable } from './pgFallback.ts';

export interface SupabaseConfig {
  url: string;
  serviceKey: string;
  anonKey: string;
}

export interface TashkentTimeMeta {
  serverTimeMs: number;
  tashkentDateIso: string;
  tashkentTimeStr: string;
  weekdayUz: string;
  weekdayNum: number;
  timezone: string;
}

export interface ScheduleInfo {
  dbEnum: string;
  daysUz: string;
  daysList: string[];
  sched: string;
  cat: string;
}

export interface UnmarkedAttendanceSummary {
  unmarkedCount: number;
  unmarkedNames: string[];
  totalStudents: number;
  markedCount: number;
  reminderText: string;
}

export interface LessonPlanMeta {
  unitCode: string;
  topic: string;
  bookTitle: string;
  pagesRange: string;
  vocabCount: number;
  homework: string;
  lessonTime: string;
  notes: string;
  isExtra: boolean;
}

export const WEEKDAYS_UZ = [
  'Yakshanba',
  'Dushanba',
  'Seshanba',
  'Chorshanba',
  'Payshanba',
  'Juma',
  'Shanba',
];

const UZ_MONTHS_SHORT = [
  'Yan',
  'Fev',
  'Mar',
  'Apr',
  'May',
  'Iyn',
  'Iyl',
  'Avg',
  'Sen',
  'Okt',
  'Noy',
  'Dek',
];

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const PLAN_META_PREFIX = '<!--BIS_PLAN_META:';

export function isUUID(s: unknown): boolean {
  return UUID_RE.test(strVal(s));
}

export function strVal(v: unknown): string {
  if (v === null || v === undefined) return '';
  return String(v).trim();
}

export function numVal(v: unknown, def = 0): number {
  if (v === null || v === undefined || v === '') return def;
  const n = Number(v);
  return Number.isFinite(n) ? n : def;
}

export function boolVal(v: unknown, def = false): boolean {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'string') {
    if (v.toLowerCase() === 'true') return true;
    if (v.toLowerCase() === 'false') return false;
  }
  return def;
}

export function firstNonEmpty(...vals: unknown[]): string {
  for (const v of vals) {
    const s = strVal(v);
    if (s) return s;
  }
  return '';
}

export function nullIfEmpty(v: unknown): string | null {
  const s = strVal(v);
  return s ? s : null;
}

export function stringSliceVal(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.map((item) => strVal(item)).filter(Boolean);
}

export function digitsOnly(raw: unknown): string {
  return String(raw || '').replace(/\D+/g, '');
}

export function sha256Hex(val: string): string {
  return crypto.createHash('sha256').update(val).digest('hex');
}

export function randomHexToken(prefix: string, byteLen: number): string {
  return `${prefix}${crypto.randomBytes(byteLen).toString('hex')}`;
}

function cleanEnvSecret(raw: unknown): string {
  return String(raw || '')
    .trim()
    .replace(/^['"]+|['"]+$/g, '')
    .replace(/^Bearer\s+/i, '')
    .replace(/[\r\n]+/g, '')
    .trim();
}

export function buildSupabaseAuthHeaders(
  apiKey: string,
  extraHeaders?: Record<string, string>
): Record<string, string> {
  const key = cleanEnvSecret(apiKey);
  const headers: Record<string, string> = {
    apikey: key,
    Accept: 'application/json',
  };
  // Legacy JWT keys (eyJ...) require Authorization: Bearer <jwt>;
  // New opaque Supabase keys (sb_secret_... / sb_publishable_...) are passed via apikey only.
  if (key && !key.startsWith('sb_')) {
    headers.Authorization = `Bearer ${key}`;
  }
  if (extraHeaders) {
    Object.assign(headers, extraHeaders);
  }
  return headers;
}

export function isPlaceholderEnvValue(raw: unknown): boolean {
  const val = cleanEnvSecret(raw);
  if (!val) return true;
  if (/\[[A-Z0-9_\s-]+\]/i.test(val)) return true;
  if (/^<[^>]+>$/.test(val)) return true;
  if (/^(?:your[-_]|replace[-_]?me|placeholder|changeme|example)/i.test(val)) return true;
  if (/(?:project[-_]?ref|your[-_]?supabase|your[-_]?password)/i.test(val)) return true;
  return false;
}

function firstRealEnvSecret(...candidates: unknown[]): string {
  for (const candidate of candidates) {
    const cleaned = cleanEnvSecret(candidate);
    if (cleaned && !isPlaceholderEnvValue(cleaned)) {
      return cleaned;
    }
  }
  return '';
}

export function resolveDirectSupabaseConfig(env: NodeJS.ProcessEnv = process.env): SupabaseConfig {
  let rawUrl = firstRealEnvSecret(
    env.SUPABASE_URL,
    env.VITE_SUPABASE_URL,
    env.NEXT_PUBLIC_SUPABASE_URL
  );
  if (rawUrl && !rawUrl.startsWith('http://') && !rawUrl.startsWith('https://')) {
    rawUrl = `https://${rawUrl.replace(/^\/+/, '')}`;
  }
  rawUrl = rawUrl.replace(/\/+$/, '');
  const idx = rawUrl.indexOf('.supabase.co');
  if (idx !== -1) {
    rawUrl = rawUrl.slice(0, idx + '.supabase.co'.length);
  }
  const serviceKey = firstRealEnvSecret(
    env.SUPABASE_SERVICE_ROLE_KEY,
    env.SUPABASE_SECRET_KEY,
    env.SUPABASE_KEY
  );
  const anonKey = firstRealEnvSecret(env.SUPABASE_ANON_KEY, env.VITE_SUPABASE_ANON_KEY);
  return { url: rawUrl, serviceKey: serviceKey || anonKey, anonKey: anonKey || serviceKey };
}

export function hasServerDatabaseWriteAccess(env: NodeJS.ProcessEnv = process.env): boolean {
  if (isPgFallbackAvailable(env)) return true;
  const cfg = resolveDirectSupabaseConfig(env);
  const realServiceKey = firstRealEnvSecret(
    env.SUPABASE_SERVICE_ROLE_KEY,
    env.SUPABASE_SECRET_KEY,
    env.SUPABASE_KEY
  );
  return Boolean(cfg.url && realServiceKey);
}

export function getTashkentTimeMeta(now = new Date()): TashkentTimeMeta {
  const shifted = new Date(now.getTime() + 5 * 60 * 60 * 1000);
  const iso = shifted.toISOString();
  const wd = shifted.getUTCDay();
  return {
    serverTimeMs: now.getTime(),
    tashkentDateIso: iso.slice(0, 10),
    tashkentTimeStr: iso.slice(11, 19),
    weekdayUz: WEEKDAYS_UZ[wd] || 'Dushanba',
    weekdayNum: wd,
    timezone: 'Asia/Tashkent',
  };
}

export function extractHHMM(isoStr: unknown): string {
  const s = strVal(isoStr);
  if (!s) return getTashkentTimeMeta().tashkentTimeStr.slice(0, 5);
  const d = new Date(s);
  if (!Number.isNaN(d.getTime())) {
    const shifted = new Date(d.getTime() + 5 * 60 * 60 * 1000);
    return shifted.toISOString().slice(11, 16);
  }
  const m = s.match(/(\d{2}:\d{2})/);
  return m ? m[1] : getTashkentTimeMeta().tashkentTimeStr.slice(0, 5);
}

export function mapLevelInputToDB(raw: string): { dbEnum: string; displayLabel: string } {
  const low = strVal(raw).toLowerCase();
  if (low.includes('a1') || low.includes('beginner') || low.includes('kids')) {
    return { dbEnum: 'A1_beginner', displayLabel: 'Beginner' };
  }
  if (low.includes('a2') || low.includes('elementary')) {
    return { dbEnum: 'A2_elementary', displayLabel: 'Elementary' };
  }
  if (low.includes('pre') || low === 'b1' || low === 'b1_pre_intermediate') {
    return { dbEnum: 'B1_pre_intermediate', displayLabel: 'Pre-Intermediate' };
  }
  if (low.includes('upper') || low.includes('b2') || low.includes('c1')) {
    return { dbEnum: 'B2_upper_intermediate', displayLabel: 'Upper-Intermediate' };
  }
  if (low.includes('b1_plus') || low.includes('intermediate')) {
    return { dbEnum: 'B1_plus_intermediate', displayLabel: 'Intermediate' };
  }
  if (low.includes('ielts_foundation') || low.includes('foundation')) {
    return { dbEnum: 'IELTS_band_7_plus', displayLabel: 'IELTS Foundation' };
  }
  if (low.includes('ielts')) {
    return { dbEnum: 'IELTS_band_7_plus', displayLabel: 'IELTS' };
  }
  return { dbEnum: 'B1_pre_intermediate', displayLabel: 'Pre-Intermediate' };
}

export function mapScheduleInputToDB(raw: string, customDays: string[] = []): ScheduleInfo {
  const low = strVal(raw).toLowerCase();
  const cleanCustom = customDays.map((d) => strVal(d)).filter(Boolean);
  if (cleanCustom.length > 0) {
    const joined = cleanCustom.join(' – ');
    if (cleanCustom.length >= 5) {
      return {
        dbEnum: 'daily_1h',
        daysUz: joined,
        daysList: cleanCustom,
        sched: 'Har kuni',
        cat: 'every',
      };
    }
    let evenHits = 0;
    let oddHits = 0;
    for (const d of cleanCustom) {
      const dl = d.toLowerCase();
      if (['seshanba', 'sesh', 'payshanba', 'pay', 'shanba', 'shan'].includes(dl)) evenHits++;
      else if (['dushanba', 'dush', 'chorshanba', 'chor', 'juma', 'jum'].includes(dl)) oddHits++;
    }
    if (evenHits > oddHits) {
      return {
        dbEnum: 'even_days_1_5h',
        daysUz: joined,
        daysList: cleanCustom,
        sched: 'Juft',
        cat: 'even',
      };
    }
    return {
      dbEnum: 'odd_days_1_5h',
      daysUz: joined,
      daysList: cleanCustom,
      sched: 'Toq',
      cat: 'odd',
    };
  }

  if (
    low.includes('even') ||
    low.includes('tue') ||
    low.includes('juft') ||
    low.includes('sesh') ||
    low.includes('se-pa-sha')
  ) {
    return {
      dbEnum: 'even_days_1_5h',
      daysUz: 'Seshanba – Payshanba – Shanba',
      daysList: ['Seshanba', 'Payshanba', 'Shanba'],
      sched: 'Juft',
      cat: 'even',
    };
  }
  if (low.includes('daily') || low.includes('every') || low.includes('har')) {
    return {
      dbEnum: 'daily_1h',
      daysUz: 'Har kuni (Dush–Shan)',
      daysList: ['Dushanba', 'Seshanba', 'Chorshanba', 'Payshanba', 'Juma', 'Shanba'],
      sched: 'Har kuni',
      cat: 'every',
    };
  }
  return {
    dbEnum: 'odd_days_1_5h',
    daysUz: 'Dushanba – Chorshanba – Juma',
    daysList: ['Dushanba', 'Chorshanba', 'Juma'],
    sched: 'Toq',
    cat: 'odd',
  };
}

export function parseLessonTimeRange(
  raw: string,
  defaultDurationMin = 90
): { startDB: string; startHHMM: string; endDB: string; durationMin: number; sortMin: number } {
  const defDur = defaultDurationMin > 0 ? defaultDurationMin : 90;
  const matches = Array.from(strVal(raw).matchAll(/(\d{1,2}):(\d{2})/g));
  if (matches.length === 0) {
    return {
      startDB: '14:00:00',
      startHHMM: '14:00',
      endDB: '15:30:00',
      durationMin: defDur,
      sortMin: 14 * 60,
    };
  }
  let sh = Number(matches[0][1]);
  let sm = Number(matches[0][2]);
  if (!Number.isFinite(sh) || sh < 0 || sh > 23) sh = 14;
  if (!Number.isFinite(sm) || sm < 0 || sm > 59) sm = 0;
  const startMin = sh * 60 + sm;
  let dur = defDur;
  if (matches.length >= 2) {
    const eh = Number(matches[1][1]);
    const em = Number(matches[1][2]);
    if (Number.isFinite(eh) && eh >= 0 && eh <= 23 && Number.isFinite(em) && em >= 0 && em <= 59) {
      const endMin = eh * 60 + em;
      if (endMin > startMin && endMin - startMin <= 360) {
        dur = endMin - startMin;
      }
    }
  }
  const endTotal = (startMin + dur) % (24 * 60);
  const eh = Math.floor(endTotal / 60);
  const em = endTotal % 60;
  const startHHMM = `${String(sh).padStart(2, '0')}:${String(sm).padStart(2, '0')}`;
  return {
    startDB: `${startHHMM}:00`,
    startHHMM,
    endDB: `${String(eh).padStart(2, '0')}:${String(em).padStart(2, '0')}:00`,
    durationMin: dur,
    sortMin: startMin,
  };
}

export function formatTimeRangeDisplay(
  startDB: string,
  durationMin = 90
): { range: string; startHHMM: string; sortMin: number } {
  const parsed = parseLessonTimeRange(startDB, durationMin);
  const endHHMM = parsed.endDB.slice(0, 5);
  return {
    range: `${parsed.startHHMM} – ${endHHMM}`,
    startHHMM: parsed.startHHMM,
    sortMin: parsed.sortMin,
  };
}

export function normalizeAttendanceForDB(raw: string): string {
  switch (strVal(raw).toLowerCase()) {
    case 'absent':
    case 'kelmadi':
      return 'absent';
    case 'late':
    case 'kechikdi':
      return 'late';
    case 'excused':
    case 'excused_support':
    case 'sababli':
      return 'excused_support';
    default:
      return 'present';
  }
}

export function normalizeAttendanceForUI(dbVal: string): string {
  switch (strVal(dbVal).toLowerCase()) {
    case 'absent':
      return 'absent';
    case 'late':
      return 'late';
    case 'excused_support':
    case 'excused':
      return 'excused';
    case 'present':
      return 'present';
    default:
      return 'unmarked';
  }
}

export function buildUnmarkedSummary(
  totalStudents: number,
  unmarkedNames: string[]
): UnmarkedAttendanceSummary {
  const cleanNames = unmarkedNames.filter(Boolean);
  const unmarkedCount = cleanNames.length;
  const markedCount = Math.max(0, totalStudents - unmarkedCount);
  let reminderText = '';
  if (unmarkedCount > 0) {
    const preview = cleanNames.slice(0, 3);
    const suffix = unmarkedCount > 3 ? ` va yana ${unmarkedCount - 3} nafar` : '';
    reminderText = `Eslatma: ${unmarkedCount} ta o'quvchining davomati hali belgilanmagan (${preview.join(', ')}${suffix}).`;
  }
  return {
    unmarkedCount,
    unmarkedNames: cleanNames,
    totalStudents,
    markedCount,
    reminderText,
  };
}

export function decodeLibraryMeta(rawDesc: string): { desc: string; meta: Record<string, any> } {
  const s = String(rawDesc || '');
  const markers = ['\n<!--BIS_LIB_META:', '\n<!--BIS_META:'];
  for (const marker of markers) {
    const idx = s.indexOf(marker);
    if (idx === -1) continue;
    const end = s.lastIndexOf('-->');
    const jsonStr =
      end > idx + marker.length ? s.slice(idx + marker.length, end).trim() : s.slice(idx + marker.length).trim();
    try {
      const parsed = JSON.parse(jsonStr);
      return { desc: s.slice(0, idx).trim(), meta: parsed && typeof parsed === 'object' ? parsed : {} };
    } catch {
      return { desc: s.slice(0, idx).trim(), meta: {} };
    }
  }
  return { desc: s, meta: {} };
}

export function encodeLessonPlanContext(meta: LessonPlanMeta): string {
  return JSON.stringify(meta);
}

export function decodeLessonPlanContext(raw: string): LessonPlanMeta | null {
  const s = strVal(raw);
  if (!s) return null;
  const stripped = s.startsWith(PLAN_META_PREFIX) ? s.slice(PLAN_META_PREFIX.length) : s;
  const cleaned = stripped.endsWith('-->') ? stripped.slice(0, -3) : stripped;
  try {
    const parsed = JSON.parse(cleaned);
    if (parsed && typeof parsed === 'object') {
      return {
        unitCode: strVal(parsed.unitCode),
        topic: strVal(parsed.topic),
        bookTitle: strVal(parsed.bookTitle),
        pagesRange: strVal(parsed.pagesRange),
        vocabCount: numVal(parsed.vocabCount, 0),
        homework: strVal(parsed.homework),
        lessonTime: strVal(parsed.lessonTime),
        notes: strVal(parsed.notes),
        isExtra: boolVal(parsed.isExtra, false),
      };
    }
  } catch {
    // ignore malformed meta
  }
  return null;
}

export function computeTeacherPayoutAmount(grossSom: number, refundedSom: number, sharePct: number): number {
  const net = Math.max(0, grossSom - refundedSom);
  const pct = Math.min(100, Math.max(0, sharePct));
  return Math.round((net * pct) / 100);
}

export function formatFullDisplayDateUz(iso: string): string {
  const clean = strVal(iso);
  if (clean.length < 10) return '—';
  const m = clean.slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return clean;
  const year = Number(m[1]);
  const monthIdx = Number(m[2]) - 1;
  const day = Number(m[3]);
  const monthLabel = UZ_MONTHS_SHORT[monthIdx] || m[2];
  return `${day}-${monthLabel}, ${year}`;
}

export function formatParentDisplayName(fatherName: string, motherName: string, primaryRel: string): string {
  const rel = strVal(primaryRel).toLowerCase();
  const father = strVal(fatherName);
  const mother = strVal(motherName);
  if (rel === 'mother' && mother) return `${mother} (Onasi)`;
  if (rel === 'father' && father) return `${father} (Otasi)`;
  if (rel === 'guardian') {
    const g = father || mother;
    if (g) return `${g} (Vasiy)`;
  }
  if (father) return `${father} (Otasi)`;
  if (mother) return `${mother} (Onasi)`;
  return '';
}

export function isMissingColumnErr(errText: string): boolean {
  const low = strVal(errText).toLowerCase();
  return low.includes('pgrst204') || low.includes('42703') || low.includes('column') && low.includes('does not exist');
}

export function isMissingTableErr(errText: string): boolean {
  const low = strVal(errText).toLowerCase();
  if (!low) return false;
  if (low.includes('pgrst205') || low.includes('42p01') || low.includes('could not find the table')) {
    return true;
  }
  if (low.includes('relation') && low.includes('does not exist') && !low.includes('column')) {
    return true;
  }
  return false;
}

const MISSING_TABLE_TTL_MS = 10 * 60 * 1000;
const missingTableCache = new Map<string, number>();

export function extractTableNameFromRelPath(relPath: string): string {
  const clean = strVal(relPath).replace(/^\/+/, '');
  const qIdx = clean.indexOf('?');
  const tablePart = (qIdx >= 0 ? clean.slice(0, qIdx) : clean).trim().toLowerCase();
  if (!tablePart || tablePart.startsWith('rpc/')) return '';
  return tablePart;
}

export function markTableMissing(tableName: string, nowMs = Date.now()): void {
  const clean = strVal(tableName).toLowerCase();
  if (!clean) return;
  const alreadyCached = missingTableCache.has(clean);
  missingTableCache.set(clean, nowMs + MISSING_TABLE_TTL_MS);
  if (!alreadyCached) {
    console.warn(
      `[Supabase Hygiene] Table "public.${clean}" is missing in Supabase; pausing REST queries to it for 10 min (apply backend/migrations/017_supabase_hygiene_and_perf_indexes.sql).`
    );
  }
}

export function isTableMarkedMissing(tableName: string, nowMs = Date.now()): boolean {
  const clean = strVal(tableName).toLowerCase();
  if (!clean) return false;
  const exp = missingTableCache.get(clean);
  if (!exp) return false;
  if (nowMs >= exp) {
    missingTableCache.delete(clean);
    return false;
  }
  return true;
}

export function clearMissingTableCache(tableName = ''): void {
  if (!tableName) {
    missingTableCache.clear();
    return;
  }
  missingTableCache.delete(strVal(tableName).toLowerCase());
}

export interface SbRestResult<T = any> {
  ok: boolean;
  status: number;
  data: T | null;
  errorText: string;
}

/**
 * Translates a real Supabase/PostgREST failure into an honest HTTP status code
 * and clear Uzbek error message (while logging the full error server-side).
 */
export function formatSupabaseError(
  result: { status: number; errorText?: string; errText?: string },
  fallbackMsg: string
): { httpStatus: number; message: string } {
  const raw = strVal(result.errorText ?? result.errText);
  const low = raw.toLowerCase();

  let parsedMsg = '';
  let parsedCode = '';
  try {
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed === 'object') {
      parsedCode = strVal(parsed.code);
      parsedMsg = firstNonEmpty(parsed.message, parsed.details, parsed.hint);
    }
  } catch {
    parsedMsg = raw;
  }

  if (parsedCode === '23505' || low.includes('23505') || low.includes('duplicate key')) {
    return { httpStatus: 409, message: "Bu ma'lumot bazada allaqachon mavjud." };
  }
  if (parsedCode === '23503' || low.includes('23503') || low.includes('foreign key')) {
    return { httpStatus: 400, message: "Bog'langan yozuv bazada topilmadi." };
  }
  if (parsedCode === '23502' || low.includes('23502') || low.includes('not-null')) {
    return { httpStatus: 400, message: "Majburiy maydon to'ldirilmagan." };
  }
  if (parsedCode === '22P02' || low.includes('22p02') || low.includes('invalid input syntax')) {
    return { httpStatus: 400, message: "Kiritilgan qiymat formati noto'g'ri." };
  }
  if (result.status === 403 || parsedCode === '42501' || low.includes('row-level security') || low.includes('permission denied')) {
    return { httpStatus: 403, message: "Ushbu amalni bajarishga ruxsat yo'q." };
  }
  if (isMissingTableErr(raw)) {
    return { httpStatus: 503, message: "Ma'lumotlar bazasida kerakli jadval topilmadi." };
  }
  if (result.status === 503 || result.status === 0 || low.includes('network') || low.includes('timeout') || low.includes('fetch failed')) {
    return { httpStatus: 503, message: "Ma'lumotlar bazasi bilan aloqa uzildi. Qayta urinib ko'ring." };
  }

  const httpStatus = result.status >= 400 && result.status < 600 ? result.status : 500;
  return {
    httpStatus,
    message: fallbackMsg || (parsedMsg ? `Xatolik: ${parsedMsg.slice(0, 140)}` : "Saqlashda xatolik yuz berdi."),
  };
}

/**
 * Verifies that a Supabase write succeeded. If it failed, logs the exact PostgREST error
 * server-side and immediately responds with an honest HTTP error JSON payload.
 * Returns true if the write succeeded, false if an error response was sent.
 */
export function sbWriteOrFail(
  res: { status: (code: number) => { json: (body: any) => any }; headersSent?: boolean },
  result: SbRestResult<any>,
  contextLabel: string,
  fallbackMsg: string
): boolean {
  if (result.ok) return true;
  console.error(
    `[Supabase Write Error] ${contextLabel} (status=${result.status}): ${strVal(result.errorText).slice(0, 400)}`
  );
  if (!res.headersSent) {
    const { httpStatus, message } = formatSupabaseError(result, fallbackMsg);
    res.status(httpStatus).json({ ok: false, error: message });
  }
  return false;
}

let cachedRejectedServiceKey = '';
let lastSupabaseTransportMode: 'service_rest' | 'direct_postgres' | 'anon_rest' | 'unconfigured' = 'unconfigured';

export function getSupabaseTransportMode() {
  return lastSupabaseTransportMode;
}

export async function sbRest<T = any>(
  method: string,
  relPath: string,
  body?: unknown,
  prefer?: string
): Promise<SbRestResult<T>> {
  const tableName = extractTableNameFromRelPath(relPath);
  if (tableName && isTableMarkedMissing(tableName)) {
    return {
      ok: false,
      status: 404,
      data: null,
      errorText: `{"code":"PGRST205","message":"Table public.${tableName} is not migrated yet (circuit-breaker cached)"}`,
    };
  }

  const cfg = resolveDirectSupabaseConfig();
  const hasPg = isPgFallbackAvailable();
  if (!cfg.url && !hasPg) {
    lastSupabaseTransportMode = 'unconfigured';
    return { ok: false, status: 503, data: null, errorText: 'Supabase sozlanmagan' };
  }

  let reqBody: string | undefined;
  if (body !== undefined) {
    reqBody = JSON.stringify(body);
  }

  const serviceKeyUsable =
    Boolean(cfg.url) &&
    Boolean(cfg.serviceKey) &&
    cfg.serviceKey !== cfg.anonKey &&
    cfg.serviceKey !== cachedRejectedServiceKey;

  if (serviceKeyUsable) {
    const headers: Record<string, string> = buildSupabaseAuthHeaders(cfg.serviceKey);
    if (prefer) headers.Prefer = prefer;
    if (reqBody !== undefined) headers['Content-Type'] = 'application/json';
    try {
      const resp = await fetch(`${cfg.url}/rest/v1/${relPath}`, {
        method,
        headers,
        body: reqBody,
        signal: AbortSignal.timeout(9000),
      });
      const text = await resp.text().catch(() => '');
      if (resp.ok) {
        lastSupabaseTransportMode = 'service_rest';
        if (!text) return { ok: true, status: resp.status, data: null, errorText: '' };
        try {
          return { ok: true, status: resp.status, data: JSON.parse(text) as T, errorText: '' };
        } catch {
          return { ok: true, status: resp.status, data: null, errorText: '' };
        }
      }
      if (resp.status === 401 && /invalid api key|invalid jwt/i.test(text)) {
        cachedRejectedServiceKey = cfg.serviceKey;
        console.warn('[Supabase REST] SUPABASE_SERVICE_ROLE_KEY rejected (401); switching to direct PostgreSQL fallback.');
      } else {
        if (tableName && (resp.status === 404 || isMissingTableErr(text))) {
          markTableMissing(tableName);
        }
        return { ok: false, status: resp.status, data: null, errorText: text };
      }
    } catch (err: any) {
      if (!hasPg) {
        return {
          ok: false,
          status: 503,
          data: null,
          errorText: String(err?.message || err || 'Network error'),
        };
      }
    }
  }

  // Prefer direct PostgreSQL via DATABASE_URL whenever serviceKey is unavailable/rejected
  // because anonKey is filtered by RLS and returns 0 rows on protected tables like public.users.
  if (hasPg) {
    const pgRes = await executePgRest<T>(method, relPath, body, prefer);
    if (pgRes.ok || pgRes.status !== 503) {
      lastSupabaseTransportMode = 'direct_postgres';
      if (!pgRes.ok && tableName && (pgRes.status === 404 || isMissingTableErr(pgRes.errorText))) {
        markTableMissing(tableName);
      }
      return pgRes;
    }
    console.warn(`[PG Fallback Error] ${method} ${relPath.split('?')[0]}: ${pgRes.errorText.slice(0, 180)}`);
  }

  // Last resort: try anonKey if present (works for public/RLS-open endpoints)
  if (cfg.url && cfg.anonKey) {
    const headers: Record<string, string> = buildSupabaseAuthHeaders(cfg.anonKey);
    if (prefer) headers.Prefer = prefer;
    if (reqBody !== undefined) headers['Content-Type'] = 'application/json';
    try {
      const resp = await fetch(`${cfg.url}/rest/v1/${relPath}`, {
        method,
        headers,
        body: reqBody,
        signal: AbortSignal.timeout(9000),
      });
      const text = await resp.text().catch(() => '');
      if (!resp.ok) {
        if (tableName && (resp.status === 404 || isMissingTableErr(text))) {
          markTableMissing(tableName);
        }
        return { ok: false, status: resp.status, data: null, errorText: text };
      }
      lastSupabaseTransportMode = 'anon_rest';
      if (!text) return { ok: true, status: resp.status, data: null, errorText: '' };
      try {
        return { ok: true, status: resp.status, data: JSON.parse(text) as T, errorText: '' };
      } catch {
        return { ok: true, status: resp.status, data: null, errorText: '' };
      }
    } catch (err: any) {
      return {
        ok: false,
        status: 503,
        data: null,
        errorText: String(err?.message || err || 'Network error'),
      };
    }
  }

  return { ok: false, status: 503, data: null, errorText: 'Supabase ulanishi topilmadi' };
}

export async function sbOptionalGet(relPath: string): Promise<any[]> {
  const res = await sbRest<any[]>('GET', relPath);
  if (!res.ok && !isMissingTableErr(res.errorText)) {
    console.warn(`[Supabase Optional Read Warning] ${relPath.split('?')[0]} (status=${res.status}): ${res.errorText.slice(0, 200)}`);
  }
  return res.ok && Array.isArray(res.data) ? res.data : [];
}
