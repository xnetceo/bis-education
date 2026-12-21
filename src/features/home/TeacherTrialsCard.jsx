import React, { useCallback, useEffect, useState } from 'react';
import { CalendarCheck, CheckCircle2, XCircle, Phone } from 'lucide-react';
import { useToast } from '../../shared/hooks/useToast';
import { resolveApiUrl } from '../../shared/utils/apiBase';

export default function TeacherTrialsCard() {
  const { toast } = useToast();
  const [items, setItems] = useState([]);
  const [busyId, setBusyId] = useState('');

  const getToken = () => {
    try {
      return (
        localStorage.getItem('bis_access_token') ||
        sessionStorage.getItem('bis_access_token') ||
        ''
      );
    } catch {
      return '';
    }
  };

  const load = useCallback(async () => {
    try {
      const token = getToken();
      const resp = await fetch(resolveApiUrl('/api/teacher/trials'), {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const data = await resp.json().catch(() => ({}));
      if (resp.ok && Array.isArray(data.items)) {
        setItems(data.items.filter((t) => t.status !== 'enrolled' && t.status !== 'declined'));
      }
    } catch {
      // silent
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const mark = async (id, attended) => {
    setBusyId(id);
    try {
      const token = getToken();
      const resp = await fetch(resolveApiUrl(`/api/teacher/trials/${encodeURIComponent(id)}/attendance`), {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ attended }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || data?.ok === false) {
        toast.error(data?.error || "Saqlab bo'lmadi.");
        return;
      }
      toast.success(data?.message || 'Sinov davomati saqlandi.', { force: true });
      load();
    } catch {
      toast.error("Server bilan aloqa uzildi.");
    } finally {
      setBusyId('');
    }
  };

  if (items.length === 0) return null;

  return (
    <section
      className="rounded-2xl p-4 space-y-3"
      style={{
        background: 'var(--bg-card)',
        border: '1px solid var(--border)',
        color: 'var(--text-main)',
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <CalendarCheck size={16} style={{ color: 'var(--accent-primary, #4F46E5)' }} />
          <span>Biriktirilgan sinov darslari ({items.length})</span>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
        {items.slice(0, 6).map((t) => (
          <div
            key={t.id}
            className="rounded-xl p-3 flex flex-col justify-between gap-2.5"
            style={{
              background: 'var(--bg-subtle)',
              border: '1px solid var(--border)',
            }}
          >
            <div className="min-w-0">
              <div className="text-xs font-semibold truncate">{t.studentName}</div>
              <div className="text-[11px] mt-0.5 tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                {t.groupCode || 'Guruhsiz'} · {t.trialDate} {t.trialTime}
              </div>
              {t.studentPhone && (
                <a
                  href={`tel:${t.studentPhone}`}
                  className="text-[11px] mt-0.5 inline-flex items-center gap-1 underline"
                  style={{ color: 'var(--accent-primary, #4F46E5)' }}
                >
                  <Phone size={10} /> {t.studentPhone}
                </a>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={busyId === t.id}
                onClick={() => mark(t.id, true)}
                className="flex-1 h-8 rounded-lg text-[11px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                style={{
                  background: t.attendedTrial === true ? '#10B981' : 'var(--bg-card)',
                  color: t.attendedTrial === true ? '#FFFFFF' : '#10B981',
                  border: '1px solid rgba(16,185,129,0.4)',
                }}
              >
                <CheckCircle2 size={12} /> Keldi
              </button>
              <button
                type="button"
                disabled={busyId === t.id}
                onClick={() => mark(t.id, false)}
                className="flex-1 h-8 rounded-lg text-[11px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                style={{
                  background: t.attendedTrial === false ? '#EF4444' : 'var(--bg-card)',
                  color: t.attendedTrial === false ? '#FFFFFF' : '#EF4444',
                  border: '1px solid rgba(239,68,68,0.4)',
                }}
              >
                <XCircle size={12} /> Kelmadi
              </button>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

