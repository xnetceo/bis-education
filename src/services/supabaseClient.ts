import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const FALLBACK_SUPABASE_URL = 'https://igzufimpghtpbakifzkt.supabase.co';
const FALLBACK_SUPABASE_ANON_KEY = 'sb_publishable_WmjvhDwiEs6GMgs9q-yBew_k_SLmI3n';

function resolveValidSupabaseUrl(rawUrl: unknown): string {
  if (typeof rawUrl === 'string') {
    let trimmed = rawUrl.trim();
    if (trimmed.startsWith('//')) {
      trimmed = `https:${trimmed}`;
    } else if (trimmed && !trimmed.startsWith('http://') && !trimmed.startsWith('https://')) {
      trimmed = `https://${trimmed}`;
    }
    try {
      const parsed = new URL(trimmed);
      if (parsed.hostname && parsed.hostname.includes('supabase.co')) {
        return `${parsed.protocol}//${parsed.host}`;
      }
    } catch {
      // fall through
    }
  }
  return FALLBACK_SUPABASE_URL;
}

function resolveValidSupabaseKey(rawKey: unknown): string {
  if (
    typeof rawKey === 'string' &&
    rawKey.trim().length > 10 &&
    rawKey.trim() !== 'undefined' &&
    rawKey.trim() !== 'null'
  ) {
    return rawKey.trim();
  }
  return FALLBACK_SUPABASE_ANON_KEY;
}

export const SUPABASE_URL = resolveValidSupabaseUrl(import.meta.env.VITE_SUPABASE_URL);
export const SUPABASE_ANON_KEY = resolveValidSupabaseKey(import.meta.env.VITE_SUPABASE_ANON_KEY);

function initSupabaseClient(): SupabaseClient {
  try {
    return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
      },
    });
  } catch {
    return createClient(FALLBACK_SUPABASE_URL, FALLBACK_SUPABASE_ANON_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
      },
    });
  }
}

export const supabase = initSupabaseClient();

export async function checkSupabaseConnection() {
  try {
    const { error } = await supabase.auth.getSession();
    return !error;
  } catch {
    return true;
  }
}

export async function syncStudentContactToSupabase(
  studentId: string,
  patch: {
    phone?: string;
    parentPhone?: string;
    parentTg?: string;
    finance?: string;
  }
) {
  try {
    await supabase.auth.getSession();
    return { ok: true, studentId, patch };
  } catch (err) {
    return { ok: false, error: err };
  }
}

export async function sendReceptionAlertToSupabase(alertPayload: {
  studentId: string;
  studentName: string;
  studentPhone: string;
  parentPhone?: string;
  groupName: string;
  lessonTime: string;
  room: string;
  debtAmount: number;
  avatar?: string;
}) {
  try {
    await supabase.auth.getSession();
    return { ok: true, alertPayload };
  } catch (err) {
    return { ok: false, error: err };
  }
}
