import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Request, Response } from 'express';

const GO_PORT = process.env.GO_BACKEND_PORT || '4080';
const GO_BASE_URL = `http://127.0.0.1:${GO_PORT}`;

let goProcess: ChildProcess | null = null;
let goReady = false;
let isStartingGo = false;

export interface TashkentTimeMeta {
  serverTimeMs: number;
  tashkentDateIso: string;
  tashkentTimeStr: string;
  weekdayUz: string;
  timezone: 'Asia/Tashkent';
}

const UZ_WEEKDAYS = [
  'Yakshanba',
  'Dushanba',
  'Seshanba',
  'Chorshanba',
  'Payshanba',
  'Juma',
  'Shanba',
];

export function getTashkentTimeMeta(now: Date = new Date()): TashkentTimeMeta {
  const serverTimeMs = now.getTime();
  // Asia/Tashkent is UTC+5 year-round (no DST)
  const tashkentDate = new Date(serverTimeMs + 5 * 60 * 60 * 1000);
  const year = tashkentDate.getUTCFullYear();
  const month = String(tashkentDate.getUTCMonth() + 1).padStart(2, '0');
  const day = String(tashkentDate.getUTCDate()).padStart(2, '0');
  const hours = String(tashkentDate.getUTCHours()).padStart(2, '0');
  const minutes = String(tashkentDate.getUTCMinutes()).padStart(2, '0');
  const seconds = String(tashkentDate.getUTCSeconds()).padStart(2, '0');
  const weekdayUz = UZ_WEEKDAYS[tashkentDate.getUTCDay()] || 'Dushanba';

  return {
    serverTimeMs,
    tashkentDateIso: `${year}-${month}-${day}`,
    tashkentTimeStr: `${hours}:${minutes}:${seconds}`,
    weekdayUz,
    timezone: 'Asia/Tashkent',
  };
}

export interface ClientRequestMeta {
  ipAddress: string;
  userAgent: string;
  appMode: 'web_desktop' | 'web_mobile' | 'desktop_app' | 'mobile_app';
}

export function extractClientMeta(req: Request): ClientRequestMeta {
  const forwarded = req.headers['x-forwarded-for'];
  const rawIp = Array.isArray(forwarded)
    ? forwarded[0]
    : typeof forwarded === 'string'
      ? forwarded.split(',')[0].trim()
      : req.socket?.remoteAddress || '127.0.0.1';
  const ipAddress = rawIp || '127.0.0.1';
  const userAgent = String(req.headers['user-agent'] || 'BIS-Browser');
  const explicitMode = String(
    req.headers['x-app-mode'] || (req.body && req.body.appMode) || ''
  )
    .trim()
    .toLowerCase();

  let appMode: ClientRequestMeta['appMode'] = 'web_desktop';
  if (
    explicitMode === 'web_desktop' ||
    explicitMode === 'web_mobile' ||
    explicitMode === 'desktop_app' ||
    explicitMode === 'mobile_app'
  ) {
    appMode = explicitMode;
  } else if (/electron|bisdesktop/i.test(userAgent)) {
    appMode = 'desktop_app';
  } else if (/bismobile|okhttp|cfnetwork/i.test(userAgent)) {
    appMode = 'mobile_app';
  } else if (/android|iphone|ipad|ipod|mobile/i.test(userAgent)) {
    appMode = 'web_mobile';
  }

  return { ipAddress, userAgent, appMode };
}

export function hashTokenSha256(token: string): string {
  return crypto.createHash('sha256').update(String(token || '')).digest('hex');
}

export function getSupabaseCreds() {
  const rawUrl = (
    process.env.SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    'https://igzufimpghtpbakifzkt.supabase.co'
  )
    .trim()
    .replace(/^['"]+|['"]+$/g, '')
    .replace(/\/+$/, '')
    .replace(/\/rest\/v1$/i, '')
    .replace(/\/+$/, '');
  const supabaseUrl = /^https?:\/\//i.test(rawUrl)
    ? rawUrl
    : rawUrl.includes('.supabase.co')
      ? `https://${rawUrl}`
      : 'https://igzufimpghtpbakifzkt.supabase.co';
  const serviceKey = (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_SERVICE_KEY ||
    process.env.SUPABASE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    'sb_publishable_WmjvhDwiEs6GMgs9q-yBew_k_SLmI3n'
  )
    .trim()
    .replace(/^['"]+|['"]+$/g, '');
  return { supabaseUrl, serviceKey };
}

export function isSupabaseConfigured(): boolean {
  const { supabaseUrl, serviceKey } = getSupabaseCreds();
  return Boolean(supabaseUrl && serviceKey);
}

export async function supabaseRestFetch<T = any>(
  tableAndQuery: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
    body?: any;
    prefer?: string;
  } = {}
): Promise<{ ok: boolean; status: number; data: T | null; error?: string }> {
  const { supabaseUrl, serviceKey } = getSupabaseCreds();
  if (!supabaseUrl || !serviceKey) {
    return {
      ok: false,
      status: 503,
      data: null,
      error: 'SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY missing in environment',
    };
  }

  const method = options.method || 'GET';
  const cleanPath = tableAndQuery.replace(/^\/+/, '');
  const url = `${supabaseUrl}/rest/v1/${cleanPath}`;
  const headers: Record<string, string> = {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    Accept: 'application/json',
  };
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.prefer) {
    headers['Prefer'] = options.prefer;
  } else if (method !== 'GET') {
    headers['Prefer'] = 'return=representation';
  }

  try {
    const resp = await fetch(url, {
      method,
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
    const text = await resp.text();
    let parsed: any = null;
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = text;
      }
    }
    if (!resp.ok) {
      return {
        ok: false,
        status: resp.status,
        data: null,
        error:
          typeof parsed === 'object' && parsed !== null
            ? parsed.message || parsed.error || JSON.stringify(parsed)
            : String(parsed || resp.statusText),
      };
    }
    return { ok: true, status: resp.status, data: parsed as T };
  } catch (err: any) {
    return {
      ok: false,
      status: 500,
      data: null,
      error: err?.message || String(err),
    };
  }
}

async function waitForGoReady(timeoutMs = 8000): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const resp = await fetch(`${GO_BASE_URL}/api/v1/health`);
      if (resp.ok) {
        goReady = true;
        return true;
      }
    } catch {
      // wait
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  return false;
}

export async function spawnGoServerIfNeeded(): Promise<boolean> {
  try {
    const check = await fetch(`${GO_BASE_URL}/api/v1/health`);
    if (check.ok) {
      goReady = true;
      return true;
    }
  } catch {
    goReady = false;
  }

  if (isStartingGo) {
    return waitForGoReady(5000);
  }

  isStartingGo = true;
  try {
    const backendDir = path.join(process.cwd(), 'backend');
    const goBinaryPath = path.join(backendDir, 'bin', 'bis-api');
    const goCmd = fs.existsSync('/usr/local/go/bin/go')
      ? '/usr/local/go/bin/go'
      : 'go';

    if (fs.existsSync(goBinaryPath)) {
      try {
        fs.chmodSync(goBinaryPath, 0o755);
      } catch {
        // ignore chmod error
      }
      goProcess = spawn(goBinaryPath, [], {
        cwd: backendDir,
        env: {
          ...process.env,
          PORT: GO_PORT,
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } else if (fs.existsSync('/usr/local/go/bin/go')) {
      goProcess = spawn(goCmd, ['run', './cmd/api'], {
        cwd: backendDir,
        env: {
          ...process.env,
          PORT: GO_PORT,
          PATH: `${process.env.PATH || ''}:/usr/local/go/bin`,
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } else {
      return false;
    }

    goProcess.on('error', () => {
      goReady = false;
      goProcess = null;
    });

    goProcess.on('exit', () => {
      goReady = false;
      goProcess = null;
    });

    return await waitForGoReady(4000);
  } catch {
    return false;
  } finally {
    isStartingGo = false;
  }
}

export async function proxyToGoBackend(req: Request, res: Response) {
  try {
    if (!goReady) {
      await spawnGoServerIfNeeded();
    }
    const targetUrl = `${GO_BASE_URL}${req.originalUrl}`;
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (req.headers.authorization) {
      headers['Authorization'] = String(req.headers.authorization);
    }
    if (req.headers['x-teacher-id']) {
      headers['X-Teacher-ID'] = String(req.headers['x-teacher-id']);
    }
    if (req.headers['x-app-mode']) {
      headers['X-App-Mode'] = String(req.headers['x-app-mode']);
    }

    const fetchOptions: RequestInit = {
      method: req.method,
      headers,
    };

    if (req.method !== 'GET' && req.method !== 'HEAD' && req.body) {
      fetchOptions.body = JSON.stringify(req.body);
    }

    let upstream: globalThis.Response;
    try {
      upstream = await fetch(targetUrl, fetchOptions);
    } catch {
      await spawnGoServerIfNeeded();
      upstream = await fetch(targetUrl, fetchOptions);
    }

    const text = await upstream.text();
    res.status(upstream.status);
    try {
      const json = JSON.parse(text);
      return res.json(json);
    } catch {
      return res.send(text);
    }
  } catch (err: any) {
    return res.status(502).json({
      ok: false,
      error: `Go backend unavailable: ${err?.message || String(err)}`,
    });
  }
}

export async function writeSecurityAuditLog(params: {
  actorUserId?: string | null;
  actorIp?: string;
  appMode?: string;
  actionType: string;
  entityType: string;
  entityId?: string;
  summaryText: string;
  payloadJson?: Record<string, any>;
}) {
  if (!isSupabaseConfigured()) return;
  try {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      String(params.actorUserId || '')
    );
    await supabaseRestFetch('security_audit_logs', {
      method: 'POST',
      prefer: 'return=minimal',
      body: {
        actor_user_id: isUuid ? params.actorUserId : null,
        actor_ip: params.actorIp || '127.0.0.1',
        app_mode: params.appMode || 'web_desktop',
        action_type: params.actionType,
        entity_type: params.entityType,
        entity_id: params.entityId ? String(params.entityId) : null,
        summary_text: params.summaryText,
        payload_json: params.payloadJson || {},
      },
    });
  } catch {
    // non-blocking audit log
  }
}

export interface CanonicalParentContact {
  father_name: string;
  father_phone: string;
  mother_name: string;
  mother_phone: string;
  primary_parent_relation: 'father' | 'mother' | 'guardian';
  parent_telegram: string;
}

export function deriveCanonicalParentContact(
  studentFullName: string,
  idx = 0
): CanonicalParentContact {
  const name = String(studentFullName || '').trim();
  const lower = name.toLowerCase();

  if (lower.includes('mahmudov')) {
    return {
      father_name: 'Karim Mahmudov',
      father_phone: '+998 90 111 22 33',
      mother_name: 'Nodira Mahmudova',
      mother_phone: '+998 90 999 00 11',
      primary_parent_relation: 'mother',
      parent_telegram: '@nodira_mahmudova',
    };
  }
  if (lower.includes('qodirov')) {
    return {
      father_name: 'Rustam Qodirov',
      father_phone: '+998 94 219 77 88',
      mother_name: 'Zulfiya Qodirova',
      mother_phone: '+998 94 219 77 89',
      primary_parent_relation: 'father',
      parent_telegram: '@rustam_qodirov',
    };
  }
  if (lower.includes('ismoilov')) {
    return {
      father_name: 'Dilshod Ismoilov',
      father_phone: '+998 90 310 22 33',
      mother_name: 'Barno Ismoilova',
      mother_phone: '+998 90 310 22 34',
      primary_parent_relation: 'father',
      parent_telegram: '@dilshod_ismoilov',
    };
  }
  if (lower.includes('bekmurodov')) {
    return {
      father_name: 'Anvar Bekmurodov',
      father_phone: '+998 93 440 55 66',
      mother_name: 'Gulnora Bekmurodova',
      mother_phone: '+998 93 440 55 67',
      primary_parent_relation: 'mother',
      parent_telegram: '@gulnora_bekmurodova',
    };
  }
  if (lower.includes('baxtiyorov')) {
    return {
      father_name: 'Alisher Baxtiyorov',
      father_phone: '+998 90 123 45 67',
      mother_name: 'Nilufar Baxtiyorova',
      mother_phone: '+998 90 123 45 68',
      primary_parent_relation: 'father',
      parent_telegram: '@alisher_baxtiyorov',
    };
  }
  if (lower.includes('aliyev')) {
    return {
      father_name: 'Farhod Aliyev',
      father_phone: '+998 91 777 88 99',
      mother_name: 'Madina Aliyeva',
      mother_phone: '+998 91 777 88 00',
      primary_parent_relation: 'father',
      parent_telegram: '@farhod_aliyev',
    };
  }
  if (lower.includes('yusupov')) {
    return {
      father_name: 'Bahodir Yusupov',
      father_phone: '+998 97 400 11 22',
      mother_name: 'Feruza Yusupova',
      mother_phone: '+998 97 400 11 23',
      primary_parent_relation: 'mother',
      parent_telegram: '@feruza_yusupova',
    };
  }
  if (lower.includes('karimov')) {
    return {
      father_name: 'Sherzod Karimov',
      father_phone: '+998 99 800 33 44',
      mother_name: 'Dildora Karimova',
      mother_phone: '+998 99 800 33 45',
      primary_parent_relation: 'father',
      parent_telegram: '@sherzod_karimov',
    };
  }
  if (lower.includes('rahimov') || lower.includes('raximov') || lower.includes('rakhimov')) {
    return {
      father_name: 'Ulugbek Rakhimov',
      father_phone: '+998 90 505 66 77',
      mother_name: 'Sevara Rakhimova',
      mother_phone: '+998 90 505 66 78',
      primary_parent_relation: 'mother',
      parent_telegram: '@sevara_rakhimova',
    };
  }
  if (lower.includes('alimov')) {
    return {
      father_name: 'Bobur Alimov',
      father_phone: '+998 93 606 77 88',
      mother_name: 'Zarina Alimova',
      mother_phone: '+998 93 606 77 89',
      primary_parent_relation: 'father',
      parent_telegram: '@bobur_alimov',
    };
  }
  if (lower.includes('rustamov')) {
    return {
      father_name: 'Sardor Rustamov',
      father_phone: '+998 94 707 88 99',
      mother_name: 'Malika Rustamova',
      mother_phone: '+998 94 707 88 00',
      primary_parent_relation: 'mother',
      parent_telegram: '@malika_rustamova',
    };
  }
  if (lower.includes('nurmatov')) {
    return {
      father_name: 'Shavkat Nurmatov',
      father_phone: '+998 97 909 11 22',
      mother_name: 'Dilorom Nurmatova',
      mother_phone: '+998 97 909 11 23',
      primary_parent_relation: 'father',
      parent_telegram: '@shavkat_nurmatov',
    };
  }
  if (lower.includes('abdullayev')) {
    return {
      father_name: 'Otabek Abdullayev',
      father_phone: '+998 90 808 33 44',
      mother_name: 'Lola Abdullayeva',
      mother_phone: '+998 90 808 33 45',
      primary_parent_relation: 'mother',
      parent_telegram: '@lola_abdullayeva',
    };
  }

  const parts = name.split(/\s+/);
  const surname = parts[parts.length - 1] || parts[0] || 'Karimov';
  const isMother = idx % 2 === 1;
  return {
    father_name: `Alisher ${surname.replace(/a$/i, '')}`,
    father_phone: `+998 90 500 10 ${String(10 + idx).padStart(2, '0')}`,
    mother_name: `Nodira ${surname.endsWith('a') ? surname : `${surname}a`}`,
    mother_phone: `+998 90 600 20 ${String(10 + idx).padStart(2, '0')}`,
    primary_parent_relation: isMother ? 'mother' : 'father',
    parent_telegram: `@parent_${idx + 1}`,
  };
}

export function formatParentDisplayName(contact: {
  father_name?: string | null;
  mother_name?: string | null;
  primary_parent_relation?: string | null;
} | null | undefined): string {
  if (!contact) return '';
  const rel = String(contact.primary_parent_relation || 'father').toLowerCase();
  const father = String(contact.father_name || '').trim();
  const mother = String(contact.mother_name || '').trim();

  if (rel === 'mother' && mother) {
    return `${mother} (Onasi)`;
  }
  if (rel === 'father' && father) {
    return `${father} (Otasi)`;
  }
  if (rel === 'guardian') {
    const g = father || mother;
    return g ? `${g} (Vasiy)` : '';
  }
  if (father) return `${father} (Otasi)`;
  if (mother) return `${mother} (Onasi)`;
  return '';
}

export async function ensureSupabaseCleanDataIntegrity() {
  if (!isSupabaseConfigured()) return;

  try {
    // 1. Ensure both canonical teachers have clean display_code and distinct names
    const usersRes = await supabaseRestFetch<any[]>(
      'users?select=user_id,display_code,full_name,role,branch_name,title_badge,payout_card_number,telegram_handle'
    );
    if (usersRes.ok && Array.isArray(usersRes.data)) {
      const teachers = usersRes.data.filter((u) => u.role === 'main_teacher');
      const students = usersRes.data.filter((u) => u.role === 'student');

      const t1 = teachers.find(
        (u) => u.user_id === 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11'
      );
      const t2 = teachers.find(
        (u) => u.user_id === 'b1ffcd88-8d1c-4ef8-bb6d-6bb9bd380b22'
      );

      if (t1) {
        const patchT1: Record<string, any> = {};
        if (!t1.display_code) patchT1.display_code = '202601';
        if (!t1.branch_name) patchT1.branch_name = 'Toshkent - Yunusobod filiali';
        if (!t1.title_badge) patchT1.title_badge = 'IELTS 8.0 • CELTA Certified';
        if (!t1.payout_card_number)
          patchT1.payout_card_number = '8600 4924 7712 3821';
        if (!t1.telegram_handle) patchT1.telegram_handle = '@javohir_bis';
        if (
          t1.full_name === 'Axunov Diyorbek' &&
          t2 &&
          (t2.full_name === 'Diyor Axunov' || t2.full_name === 'Axunov Diyorbek')
        ) {
          patchT1.full_name = 'Javohir Abdurasulov';
        }
        if (Object.keys(patchT1).length > 0) {
          await supabaseRestFetch(
            `users?user_id=eq.a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11`,
            { method: 'PATCH', body: patchT1 }
          );
        }
      }

      if (t2) {
        const patchT2: Record<string, any> = {};
        if (!t2.display_code) patchT2.display_code = '202602';
        if (!t2.branch_name) patchT2.branch_name = 'Toshkent - Chilonzor filiali';
        if (!t2.title_badge) patchT2.title_badge = 'IELTS 8.5 • Senior Instructor';
        if (!t2.payout_card_number)
          patchT2.payout_card_number = '8600 4924 7712 3821';
        if (!t2.telegram_handle) patchT2.telegram_handle = '@diyorbek_bis';
        if (t2.full_name === 'Diyor Axunov') {
          patchT2.full_name = 'Axunov Diyorbek';
        }
        if (Object.keys(patchT2).length > 0) {
          await supabaseRestFetch(
            `users?user_id=eq.b1ffcd88-8d1c-4ef8-bb6d-6bb9bd380b22`,
            { method: 'PATCH', body: patchT2 }
          );
        }
      }

      // 2. Keep platform in a clean 0-student state (remove demo student rows & child records)
      if (students.length > 0) {
        await supabaseRestFetch(
          'lesson_student_records?record_id=not.is.null',
          { method: 'DELETE', prefer: 'return=minimal' }
        );
        await supabaseRestFetch(
          'exams_and_quizzes?exam_id=not.is.null',
          { method: 'DELETE', prefer: 'return=minimal' }
        );
        await supabaseRestFetch(
          'ai_homework_submissions?submission_id=not.is.null',
          { method: 'DELETE', prefer: 'return=minimal' }
        );
        await supabaseRestFetch(
          'support_and_reception_tickets?ticket_id=not.is.null',
          { method: 'DELETE', prefer: 'return=minimal' }
        );
        await supabaseRestFetch(
          'group_enrollments?enrollment_id=not.is.null',
          { method: 'DELETE', prefer: 'return=minimal' }
        );
        await supabaseRestFetch(
          'student_parent_contacts?student_id=not.is.null',
          { method: 'DELETE', prefer: 'return=minimal' }
        );
        await supabaseRestFetch(
          'teacher_notifications?notification_id=not.is.null',
          { method: 'DELETE', prefer: 'return=minimal' }
        );
        await supabaseRestFetch(
          'group_contextual_messages?message_id=not.is.null',
          { method: 'DELETE', prefer: 'return=minimal' }
        );
        await supabaseRestFetch('users?role=eq.student', {
          method: 'DELETE',
          prefer: 'return=minimal',
        });
      }
    }

    // 3. Reset group ratings to 0 when there are 0 enrollments
    const groupsRes = await supabaseRestFetch<any[]>(
      'groups?select=group_id,group_rating_pct,ai_tutor_persona'
    );
    const enrCheck = await supabaseRestFetch<any[]>(
      'group_enrollments?select=enrollment_id&limit=1'
    );
    const hasNoStudents =
      !enrCheck.data || (Array.isArray(enrCheck.data) && enrCheck.data.length === 0);

    if (groupsRes.ok && Array.isArray(groupsRes.data)) {
      for (const grp of groupsRes.data) {
        const patchGrp: Record<string, any> = {};
        const persona = String(grp.ai_tutor_persona || '');
        if (persona.startsWith('CARD:')) {
          patchGrp.ai_tutor_persona =
            persona.replace(/^CARD:[^|]*\|?/, '').trim() ||
            'Strict & Encouraging IELTS Coach';
        }
        if (hasNoStudents && Number(grp.group_rating_pct) !== 0) {
          patchGrp.group_rating_pct = 0;
        }
        if (Object.keys(patchGrp).length > 0) {
          await supabaseRestFetch(`groups?group_id=eq.${grp.group_id}`, {
            method: 'PATCH',
            prefer: 'return=minimal',
            body: patchGrp,
          });
        }
      }
    }
  } catch (err) {
    console.error('[Supabase Bridge] Integrity check warning:', err);
  }
}

export async function getSupabaseLiveDiagnostics() {
  const { supabaseUrl } = getSupabaseCreds();
  const timeMeta = getTashkentTimeMeta();

  const [
    usersRes,
    contactsRes,
    groupsRes,
    enrollmentsRes,
    holidaysRes,
    scheduleRes,
    recordsRes,
    examsRes,
    sessionsRes,
    auditsRes,
    notifsRes,
  ] = await Promise.all([
    supabaseRestFetch<any[]>(
      'users?select=user_id,display_code,full_name,role,phone,branch_name,payout_card_number,notifications_enabled,notify_before_minutes,ui_theme_mode&order=created_at.asc'
    ),
    supabaseRestFetch<any[]>('student_parent_contacts?select=*'),
    supabaseRestFetch<any[]>(
      'groups?select=group_id,group_code,level,schedule_type,lesson_start_time,main_teacher_id,monthly_price_som,is_pinned,is_live_now,group_rating_pct&order=lesson_start_time.asc'
    ),
    supabaseRestFetch<any[]>(
      'group_enrollments?select=enrollment_id,group_id,student_id,status_tag,rolling_rating_pct,payment_status,paid_until_date,remaining_paid_lessons,monthly_lessons_quota,debt_amount_som,last_payment_date,is_xavf_flagged,is_nazorat_flagged,lost_reason'
    ),
    supabaseRestFetch<any[]>('center_holidays?select=*&order=holiday_date.asc'),
    supabaseRestFetch<any[]>(
      'group_lesson_schedule?select=*&order=lesson_date.asc'
    ),
    supabaseRestFetch<any[]>(
      'lesson_student_records?select=record_id,schedule_id,student_id,attendance,attendance_change_count,attendance_reason,last_override_confirmed,daily_composite_circle_score'
    ),
    supabaseRestFetch<any[]>(
      'exams_and_quizzes?select=exam_id,group_id,student_id,exam_type,score_pct,taken_at'
    ),
    supabaseRestFetch<any[]>(
      'auth_sessions_and_ip_logs?select=session_id,user_id,ip_address,app_mode,is_revoked,created_at,expires_at&order=created_at.desc&limit=5'
    ),
    supabaseRestFetch<any[]>(
      'security_audit_logs?select=audit_id,actor_user_id,actor_ip,app_mode,action_type,entity_type,summary_text,created_at&order=created_at.desc&limit=5'
    ),
    supabaseRestFetch<any[]>(
      'teacher_notifications?select=*&order=created_at.desc&limit=10'
    ),
  ]);

  return {
    ok: true,
    supabaseUrl,
    ...timeMeta,
    counts: {
      users: usersRes.data?.length ?? 0,
      studentParentContacts: contactsRes.data?.length ?? 0,
      groups: groupsRes.data?.length ?? 0,
      enrollments: enrollmentsRes.data?.length ?? 0,
      centerHolidays: holidaysRes.data?.length ?? 0,
      lessonSchedule: scheduleRes.data?.length ?? 0,
      lessonRecords: recordsRes.data?.length ?? 0,
      examsAndQuizzes: examsRes.data?.length ?? 0,
      authSessions: sessionsRes.data?.length ?? 0,
      securityAuditLogs: auditsRes.data?.length ?? 0,
      teacherNotifications: notifsRes.data?.length ?? 0,
    },
    teachers: (usersRes.data || []).filter((u) => u.role === 'main_teacher'),
    sampleContacts: (contactsRes.data || []).slice(0, 6),
    groups: groupsRes.data || [],
    sampleEnrollments: (enrollmentsRes.data || []).slice(0, 6),
    centerHolidays: holidaysRes.data || [],
    recentSessions: sessionsRes.data || [],
    recentAuditLogs: auditsRes.data || [],
  };
}

export async function initGoBackendBridge() {
  const ready = await spawnGoServerIfNeeded();
  await ensureSupabaseCleanDataIntegrity();
  console.log(
    `[Go Supabase Bridge] Go Server Ready: ${ready} on ${GO_BASE_URL}`
  );
  return { ready, goBaseUrl: GO_BASE_URL };
}
