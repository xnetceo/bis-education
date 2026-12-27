import React, { useCallback, useEffect, useState } from 'react';
import { BadgeCheck, Check, Loader2, X, AlertCircle } from 'lucide-react';
import { resolveApiUrl } from '../../shared/utils/apiBase';
import VerifiedBadge from '../../shared/components/ui/VerifiedBadge';

function authHeaders() {
  const token = localStorage.getItem('bis_access_token') || '';
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

const STATUS_META = {
  pending: { label: "Ko'rib chiqilmoqda", cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300' },
  approved: { label: 'Tasdiqlangan', cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' },
  rejected: { label: 'Rad etilgan', cls: 'bg-rose-500/15 text-rose-700 dark:text-rose-300' },
  revoked: { label: 'Bekor qilingan', cls: 'bg-slate-500/15 text-slate-700 dark:text-slate-300' },
};

/**
 * Reception / Director panel to review Teacher nominations for the
 * Merit-based Verified Student Checkmark ("Galochka").
 */
export default function BadgeRequestsPanel({ onCountChange }) {
  const [items, setItems] = useState([]);
  const [statusFilter, setStatusFilter] = useState('pending');
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState('');
  const [reviewNotes, setReviewNotes] = useState({});
  const [busyId, setBusyId] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setMsg('');
    try {
      const r = await fetch(
        resolveApiUrl(`/api/badges/requests?status=${encodeURIComponent(statusFilter)}`),
        { headers: authHeaders() }
      );
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.ok) throw new Error(d.error || "Arizalarni yuklab bo'lmadi.");
      setItems(Array.isArray(d.items) ? d.items : []);
      if (typeof onCountChange === 'function') {
        onCountChange(Number(d.pendingCount) || 0);
      }
    } catch (err) {
      setMsg(err?.message || "Xatolik yuz berdi.");
    } finally {
      setLoading(false);
    }
  }, [statusFilter, onCountChange]);

  useEffect(() => {
    load();
  }, [load]);

  const handleReview = async (reqId, action) => {
    const note = String(reviewNotes[reqId] || '').trim();
    if (action === 'reject' && note.length < 3) {
      setMsg('Rad etish sababini yozing (kamida 3 belgi).');
      return;
    }
    setBusyId(reqId);
    setMsg('');
    try {
      const r = await fetch(resolveApiUrl(`/api/badges/requests/${encodeURIComponent(reqId)}/review`), {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ action, reviewNote: note }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.ok) throw new Error(d.error || "Qarorni saqlab bo'lmadi.");
      setMsg(d.message || 'Saqlandi.');
      load();
    } catch (err) {
      setMsg(err?.message || "Xatolik yuz berdi.");
    } finally {
      setBusyId('');
    }
  };

  return (
    <div className="space-y-4" data-testid="badge-requests-panel">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-bold flex items-center gap-2 text-[var(--text-primary)]">
            <BadgeCheck size={18} className="text-[#2563EB]" />
            <span>Galochka arizalari (Adolatli baholash)</span>
          </h2>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            Mezon: kamida 3 ta dars, davomat 90%+, o&apos;zlashtirish 85%+, qarzdorlik 0 so&apos;m.
          </p>
        </div>

        <div className="inline-flex items-center gap-1 p-1 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)]">
          {[
            { id: 'pending', label: 'Kutilmoqda' },
            { id: 'approved', label: 'Tasdiqlangan' },
            { id: 'rejected', label: 'Rad etilgan' },
            { id: 'all', label: 'Barchasi' },
          ].map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setStatusFilter(f.id)}
              className="h-7 px-2.5 rounded-md text-xs font-semibold cursor-pointer transition-colors"
              style={{
                background: statusFilter === f.id ? 'var(--bg-card)' : 'transparent',
                color: statusFilter === f.id ? 'var(--text-primary)' : 'var(--text-secondary)',
              }}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {msg && (
        <div className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3.5 py-2 text-xs text-[var(--text-primary)]">
          {msg}
        </div>
      )}

      {loading ? (
        <div className="py-12 text-center text-xs text-[var(--text-secondary)]">
          <Loader2 size={16} className="animate-spin inline mr-1.5" />
          Yuklanmoqda...
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-10 text-center text-xs text-[var(--text-secondary)]">
          Tanlangan holatda galochka arizalari yo&apos;q.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {items.map((it) => {
            const stMeta = STATUS_META[it.status] || STATUS_META.pending;
            return (
              <div
                key={it.id}
                className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-bold flex items-center gap-1.5 text-[var(--text-primary)]">
                      <span>{it.studentName}</span>
                      <VerifiedBadge verified={it.isVerifiedNow} size={15} />
                    </div>
                    <div className="text-[11px] text-[var(--text-secondary)] mt-0.5 tabular-nums">
                      {it.studentCode || '—'} · {it.groupCode} · Ustoz: {it.requestedByName}
                    </div>
                  </div>
                  <span className={`px-2 py-0.5 rounded-md text-[10.5px] font-semibold shrink-0 ${stMeta.cls}`}>
                    {stMeta.label}
                  </span>
                </div>

                <div className="grid grid-cols-4 gap-2 text-center text-[11px] tabular-nums">
                  <div className="rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-primary)] p-2">
                    <div className="text-[var(--text-muted)]">Dars</div>
                    <div className="font-bold">{it.markedLessons} ta</div>
                  </div>
                  <div className="rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-primary)] p-2">
                    <div className="text-[var(--text-muted)]">Davomat</div>
                    <div className="font-bold">{it.attendancePct === null ? '—' : `${it.attendancePct}%`}</div>
                  </div>
                  <div className="rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-primary)] p-2">
                    <div className="text-[var(--text-muted)]">Natija</div>
                    <div className="font-bold">{it.avgScorePct === null ? '—' : `${it.avgScorePct}%`}</div>
                  </div>
                  <div className="rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-primary)] p-2">
                    <div className="text-[var(--text-muted)]">Qarz</div>
                    <div className="font-bold">{it.debtSom === 0 ? '0' : `${Math.round(it.debtSom / 1000)}k`}</div>
                  </div>
                </div>

                <div className="text-xs text-[var(--text-primary)] bg-[var(--bg-secondary)] rounded-lg p-2.5 border border-[var(--border-primary)]">
                  <span className="font-semibold">Ustoz izohi: </span>
                  {it.reasonUz}
                </div>

                {!it.meetsCriteria && (
                  <div className="flex items-center gap-1.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                    <AlertCircle size={13} />
                    <span>Barcha mezonlar to&apos;liq bajarilmagan — sinchkov tekshiring.</span>
                  </div>
                )}

                {it.status === 'pending' ? (
                  <div className="space-y-2 pt-1">
                    <input
                      type="text"
                      value={reviewNotes[it.id] || ''}
                      onChange={(e) => setReviewNotes((p) => ({ ...p, [it.id]: e.target.value }))}
                      placeholder="Qaror izohi (rad etishda majburiy)"
                      className="w-full h-9 px-3 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent-primary)]"
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={busyId === it.id}
                        onClick={() => handleReview(it.id, 'approve')}
                        className="flex-1 h-8 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                      >
                        <Check size={13} /> Tasdiqlash
                      </button>
                      <button
                        type="button"
                        disabled={busyId === it.id}
                        onClick={() => handleReview(it.id, 'reject')}
                        className="flex-1 h-8 rounded-lg border border-rose-500/35 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 text-xs font-semibold inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                      >
                        <X size={13} /> Rad etish
                      </button>
                    </div>
                  </div>
                ) : it.reviewNote ? (
                  <div className="text-[11px] text-[var(--text-secondary)]">
                    <strong>{it.reviewedByName}:</strong> {it.reviewNote}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

