import React, { useCallback, useEffect, useState } from 'react';
import { Monitor, Smartphone, ShieldCheck, LogOut, Loader2, RefreshCw } from 'lucide-react';
import { resolveApiUrl } from '../utils/apiBase';
import { getStoredAccessToken } from '../utils/avatar';
import { useToast } from '../hooks/useToast';

function fmtSessionTime(iso) {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('uz-UZ', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return String(iso).slice(0, 16);
  }
}

export default function ActiveSessionsCard({ compact = false }) {
  const { toast } = useToast();
  const [sessions, setSessions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');
  const [revokingAll, setRevokingAll] = useState(false);

  const loadSessions = useCallback(async () => {
    setLoading(true);
    try {
      const token = getStoredAccessToken();
      const res = await fetch(resolveApiUrl('/api/auth/sessions'), {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && Array.isArray(data?.items)) {
        setSessions(data.items);
      }
    } catch {
      // silent
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  const revokeOne = async (sessionId) => {
    setBusyId(sessionId);
    try {
      const token = getStoredAccessToken();
      const res = await fetch(resolveApiUrl(`/api/auth/sessions/${encodeURIComponent(sessionId)}`), {
        method: 'DELETE',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.ok === false) {
        toast.error(data?.error || 'Sessiyani yakunlab bo‘lmadi.');
        return;
      }
      setSessions((prev) => prev.filter((s) => s.sessionId !== sessionId));
      toast.success('Sessiya yakunlandi', { force: true });
    } catch {
      toast.error('Server bilan aloqa uzildi.');
    } finally {
      setBusyId('');
    }
  };

  const revokeOthers = async () => {
    setRevokingAll(true);
    try {
      const token = getStoredAccessToken();
      const res = await fetch(resolveApiUrl('/api/auth/sessions/revoke-others'), {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.ok === false) {
        toast.error(data?.error || 'Boshqa sessiyalarni yakunlab bo‘lmadi.');
        return;
      }
      setSessions((prev) => prev.filter((s) => s.isCurrent));
      toast.success(data?.message || 'Barcha boshqa sessiyalar yakunlandi.', { force: true });
    } catch {
      toast.error('Server bilan aloqa uzildi.');
    } finally {
      setRevokingAll(false);
    }
  };

  const hasOthers = sessions.some((s) => !s.isCurrent);

  return (
    <div
      className={`rounded-2xl ${compact ? 'p-4' : 'p-5'} space-y-3`}
      style={{
        background: 'var(--bg-card)',
        border: '1px solid var(--border-primary)',
        color: 'var(--text-primary)',
      }}
      data-testid="active-sessions-card"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <ShieldCheck size={16} style={{ color: 'var(--accent-primary)' }} />
          <div>
            <h3 className="text-sm font-semibold">Faol sessiyalar ({sessions.length})</h3>
            <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              Hisobingizga kirilgan barcha qurilmalar ro&apos;yxati
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          {hasOthers && (
            <button
              type="button"
              disabled={revokingAll}
              onClick={revokeOthers}
              className="h-8 px-2.5 rounded-lg text-[11px] font-semibold cursor-pointer inline-flex items-center gap-1"
              style={{
                background: 'rgba(220,38,38,0.08)',
                border: '1px solid rgba(220,38,38,0.22)',
                color: '#DC2626',
              }}
            >
              {revokingAll ? <Loader2 size={12} className="animate-spin" /> : <LogOut size={12} />}
              <span>Boshqalarini yopish</span>
            </button>
          )}
          <button
            type="button"
            onClick={loadSessions}
            className="w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer"
            style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-primary)' }}
            aria-label="Yangilash"
          >
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      {loading && sessions.length === 0 ? (
        <div className="text-xs py-4 text-center" style={{ color: 'var(--text-secondary)' }}>
          Yuklanmoqda...
        </div>
      ) : sessions.length === 0 ? (
        <div className="text-xs py-4 text-center" style={{ color: 'var(--text-secondary)' }}>
          Faol sessiyalar topilmadi.
        </div>
      ) : (
        <div className="divide-y" style={{ borderColor: 'var(--border-primary)' }}>
          {sessions.map((s) => {
            const isMobile = s.appMode === 'mobile_app' || s.appMode === 'web_mobile';
            return (
              <div key={s.sessionId} className="py-2.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
                    style={{
                      background: 'var(--bg-secondary)',
                      border: '1px solid var(--border-primary)',
                      color: s.isCurrent ? 'var(--accent-primary)' : 'var(--text-secondary)',
                    }}
                  >
                    {isMobile ? <Smartphone size={15} /> : <Monitor size={15} />}
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold truncate flex items-center gap-1.5">
                      <span>{s.deviceLabel}</span>
                      {s.isCurrent && (
                        <span
                          className="px-1.5 py-0.5 rounded text-[10px] font-semibold"
                          style={{ background: 'rgba(39,166,68,0.14)', color: '#27a644' }}
                        >
                          Shu qurilma
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] tabular-nums truncate" style={{ color: 'var(--text-secondary)' }}>
                      {s.ipAddress || '—'} · Oxirgi faollik: {fmtSessionTime(s.lastActiveAt)}
                    </div>
                  </div>
                </div>
                {!s.isCurrent && (
                  <button
                    type="button"
                    disabled={busyId === s.sessionId}
                    onClick={() => revokeOne(s.sessionId)}
                    className="h-7 px-2.5 rounded-lg text-[11px] font-semibold shrink-0 cursor-pointer"
                    style={{
                      background: 'var(--bg-secondary)',
                      border: '1px solid var(--border-primary)',
                      color: '#DC2626',
                    }}
                  >
                    {busyId === s.sessionId ? <Loader2 size={11} className="animate-spin" /> : 'Chiqarish'}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
