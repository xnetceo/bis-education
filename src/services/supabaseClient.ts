import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined) || '';
const supabaseAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) || '';

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
      },
    })
  : null;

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

export async function checkSupabaseConnection(): Promise<{
  connected: boolean;
  mode: 'supabase' | 'backend-postgres';
  serverTimeMs?: number;
  tashkentDateIso?: string;
  tashkentTimeStr?: string;
}> {
  try {
    const res = await fetch('/api/health', {
      headers: getClientHeaders(),
    });
    if (res.ok) {
      const data = await res.json();
      return {
        connected: Boolean(data.supabaseConnected ?? true),
        mode: 'supabase',
        serverTimeMs: data.serverTimeMs,
        tashkentDateIso: data.tashkentDateIso,
        tashkentTimeStr: data.tashkentTimeStr,
      };
    }
  } catch {
    // fallback check
  }

  return { connected: false, mode: 'backend-postgres' };
}

export interface StudentContactRecord {
  studentId: string;
  name: string;
  phone: string;
  parentName?: string;
  parentPhone?: string;
  fatherName?: string;
  fatherPhone?: string;
  motherName?: string;
  motherPhone?: string;
  primaryParentRelation?: 'father' | 'mother' | 'guardian' | string;
  parentTelegram?: string;
  groupName: string;
  updatedAt: string;
}

export async function syncStudentContactToSupabase(
  record: StudentContactRecord
): Promise<{ ok: boolean; source: 'supabase' }> {
  const res = await fetch(
    `/api/students/${encodeURIComponent(record.studentId)}/contact`,
    {
      method: 'PUT',
      headers: getClientHeaders(),
      body: JSON.stringify({
        name: record.name,
        phone: record.phone,
        parentName: record.parentName,
        parentPhone: record.parentPhone,
        fatherName: record.fatherName,
        fatherPhone: record.fatherPhone,
        motherName: record.motherName,
        motherPhone: record.motherPhone,
        primaryParentRelation: record.primaryParentRelation,
        parentTelegram: record.parentTelegram,
      }),
    }
  );
  return { ok: res.ok, source: 'supabase' };
}

export interface ReceptionPaymentAlert {
  id: string;
  studentId: string;
  studentName: string;
  groupName: string;
  reason: string;
  debtAmount: number;
  sentByTeacher: string;
  createdAt: string;
  status: 'pending_reception' | 'stopped_at_gate' | 'resolved';
}

export async function sendReceptionAlertToSupabase(
  alert: ReceptionPaymentAlert
): Promise<{ ok: boolean; source: 'supabase' }> {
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
}
