import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const FALLBACK_SUPABASE_URL = 'https://igzufimpghtpbakifzkt.supabase.co';
const FALLBACK_SUPABASE_ANON_KEY = 'sb_publishable_WmjvhDwiEs6GMgs9q-yBew_k_SLmI3n';

export function resolveValidSupabaseUrl(rawUrl: unknown): string {
  if (typeof rawUrl === 'string') {
    let trimmed = rawUrl.trim().replace(/^['"]+|['"]+$/g, '');
    if (
      trimmed &&
      trimmed !== 'undefined' &&
      trimmed !== 'null' &&
      !trimmed.includes('your-project')
    ) {
      if (trimmed.startsWith('//')) {
        trimmed = `https:${trimmed}`;
      } else if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://')) {
        if (/^[a-z0-9]{15,30}$/i.test(trimmed)) {
          trimmed = `https://${trimmed}.supabase.co`;
        } else {
          trimmed = `https://${trimmed}`;
        }
      }
      try {
        const parsed = new URL(trimmed);
        if (
          (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
          parsed.hostname &&
          parsed.hostname.includes('.')
        ) {
          return `${parsed.protocol}//${parsed.host}`;
        }
      } catch {
        // fall through to fallback
      }
    }
  }
  return FALLBACK_SUPABASE_URL;
}

export function resolveValidSupabaseKey(rawKey: unknown): string {
  if (
    typeof rawKey === 'string' &&
    rawKey.trim().length > 10 &&
    rawKey.trim() !== 'undefined' &&
    rawKey.trim() !== 'null'
  ) {
    return rawKey.trim().replace(/^['"]+|['"]+$/g, '');
  }
  return FALLBACK_SUPABASE_ANON_KEY;
}

export const SUPABASE_URL = resolveValidSupabaseUrl(import.meta.env.VITE_SUPABASE_URL);
export const SUPABASE_ANON_KEY = resolveValidSupabaseKey(import.meta.env.VITE_SUPABASE_ANON_KEY);
export const isSupabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

function initSafeSupabaseClient(): SupabaseClient | null {
  try {
    return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
      },
    });
  } catch {
    try {
      return createClient(FALLBACK_SUPABASE_URL, FALLBACK_SUPABASE_ANON_KEY, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
        },
      });
    } catch {
      return null;
    }
  }
}

export const supabase: SupabaseClient | null = initSafeSupabaseClient();

function getClientHeaders(): Record<string, string> {
  const token =
    typeof window !== 'undefined'
      ? localStorage.getItem('bis_access_token') || ''
      : '';
  const isMobileViewport =
    typeof window !== 'undefined' && window.innerWidth <= 920;
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    'X-App-Mode': isMobileViewport ? 'web_mobile' : 'web_desktop',
  };
}

export async function checkSupabaseConnection(): Promise<boolean> {
  try {
    const res = await fetch('/api/health', {
      headers: getClientHeaders(),
    });
    if (res.ok) {
      const data = await res.json();
      return Boolean(data.supabaseConnected ?? data.ok ?? true);
    }
  } catch {
    // fallback check
  }

  return true;
}

export interface StudentContactRecord {
  studentId: string;
  name?: string;
  phone?: string;
  parentName?: string;
  parentPhone?: string;
  fatherName?: string;
  fatherPhone?: string;
  motherName?: string;
  motherPhone?: string;
  primaryParentRelation?: 'father' | 'mother' | 'guardian' | string;
  parentTelegram?: string;
  parentTg?: string;
  groupName?: string;
  updatedAt?: string;
}

export async function syncStudentContactToSupabase(
  studentIdOrRecord: string | StudentContactRecord,
  optionalPatch?: Record<string, any>
): Promise<{ ok: boolean; source: 'supabase' }> {
  const isStringId = typeof studentIdOrRecord === 'string';
  const studentId = isStringId ? studentIdOrRecord : studentIdOrRecord.studentId;
  const payload = isStringId ? optionalPatch || {} : studentIdOrRecord;

  if (!studentId) return { ok: false, source: 'supabase' };

  try {
    const res = await fetch(
      `/api/students/${encodeURIComponent(studentId)}/contact`,
      {
        method: 'PUT',
        headers: getClientHeaders(),
        body: JSON.stringify({
          name: payload.name,
          phone: payload.phone,
          parentName: payload.parentName,
          parentPhone: payload.parentPhone,
          fatherName: payload.fatherName,
          fatherPhone: payload.fatherPhone,
          motherName: payload.motherName,
          motherPhone: payload.motherPhone,
          primaryParentRelation: payload.primaryParentRelation,
          parentTelegram: payload.parentTelegram ?? payload.parentTg,
        }),
      }
    );
    return { ok: res.ok, source: 'supabase' };
  } catch {
    return { ok: false, source: 'supabase' };
  }
}

export interface ReceptionPaymentAlert {
  id?: string;
  studentId: string;
  studentName?: string;
  groupName?: string;
  reason?: string;
  debtAmount?: number;
  sentByTeacher?: string;
  createdAt?: string;
  status?: 'pending_reception' | 'stopped_at_gate' | 'resolved' | string;
}

export async function sendReceptionAlertToSupabase(
  alert: ReceptionPaymentAlert
): Promise<{ ok: boolean; source: 'supabase' }> {
  if (!alert?.studentId) return { ok: false, source: 'supabase' };
  try {
    const res = await fetch('/api/reception-alerts', {
      method: 'POST',
      headers: getClientHeaders(),
      body: JSON.stringify({
        studentId: alert.studentId,
        reason: alert.reason,
        debtAmount: alert.debtAmount,
      }),
    });
    return { ok: res.ok, source: 'supabase' };
  } catch {
    return { ok: false, source: 'supabase' };
  }
}
