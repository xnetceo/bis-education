import React, { useEffect, useState } from 'react';
import { BadgeCheck, CheckCircle2, XCircle, Loader2, X, AlertCircle } from 'lucide-react';
import { resolveApiUrl } from '../../shared/utils/apiBase';

function authHeaders() {
  const token = localStorage.getItem('bis_access_token') || '';
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

/**
 * Clean matte modal allowing Teachers to nominate an active student for the
 * Merit-based Verified Student Checkmark ("Galochka").
 * Loads real PostgreSQL eligibility criteria before allowing submission.
 *
 * @param {{ studentUuid: string, studentName: string, onClose: () => void, onSubmitted?: () => void }} props
 */
export default function BadgeNominationModal({ studentUuid, studentName, onClose, onSubmitted }) {
  const [info, setInfo] = useState(null);
  const [loading, setLoading] = useState(true);
  const [reasonUz, setReasonUz] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  useEffect(() => {
    let active = true;
    if (!studentUuid) {
      setErrorMsg("O'quvchi ID topilmadi.");
      setLoading(false);
      return;
    }
    setLoading(true);
    setErrorMsg('');
    fetch(resolveApiUrl(`/api/badges/student/${encodeURIComponent(studentUuid)}/eligibility`), {
      headers: authHeaders(),
    })
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!active) return;
        if (!r.ok || !d.ok) throw new Error(d.error || "Mezonlarni yuklab bo'lmadi.");
        setInfo(d);
      })
      .catch((err) => {
        if (active) setErrorMsg(err?.message || "Ma'lumotlarni yuklab bo'lmadi.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [studentUuid]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const clean = reasonUz.trim();
    if (clean.length < 8) {
      setErrorMsg("Kamida 8 belgidan iborat asosli izoh yozing.");
      return;
    }
    setSubmitting(true);
    setErrorMsg('');
    try {
      const r = await fetch(resolveApiUrl('/api/badges/request'), {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ studentId: studentUuid, reasonUz: clean }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.ok) throw new Error(d.error || "Ariza yuborilmadi.");
      setSuccessMsg(d.message || "Ariza qabulxonaga yuborildi.");
      if (typeof onSubmitted === 'function') onSubmitted();
    } catch (err) {
      setErrorMsg(err?.message || "Xatolik yuz berdi.");
    } finally {
      setSubmitting(false);
    }
  };

  const hasPending = info?.latestRequest?.status === 'pending';
  const alreadyVerified = Boolean(info?.isVerified);
  const criteriaRows = Array.isArray(info?.checks) ? info.checks : [];

  return (
    <div
      className="fixed inset-0 z-[400] bg-black/55 flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      data-testid="badge-nomination-modal"
    >
      <div
        className="w-full max-w-md rounded-2xl p-5 space-y-4 border"
        style={{
          background: 'var(--bg-card)',
          borderColor: 'var(--border-primary)',
          color: 'var(--text-primary)',
        }}
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-base font-bold flex items-center gap-2">
              <BadgeCheck size={18} style={{ color: 'var(--accent-primary)' }} />
              <span>Galochkaga ariza yuborish</span>
            </h2>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
              {studentName || info?.studentName || "O'quvchi"}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Yopish"
            className="w-8 h-8 rounded-lg border inline-flex items-center justify-center cursor-pointer"
            style={{
              background: 'var(--bg-secondary)',
              borderColor: 'var(--border-primary)',
              color: 'var(--text-secondary)',
            }}
          >
            <X size={15} />
          </button>
        </div>

        {loading ? (
          <div className="py-10 text-center text-xs flex items-center justify-center gap-2" style={{ color: 'var(--text-secondary)' }}>
            <Loader2 size={16} className="animate-spin" />
            <span>Haqiqiy ko&apos;rsatkichlar tekshirilmoqda...</span>
          </div>
        ) : (
          <>
            {criteriaRows.length > 0 && (
              <div
                className="rounded-xl p-3 border space-y-2"
                style={{
                  background: 'var(--bg-secondary)',
                  borderColor: 'var(--border-primary)',
                }}
              >
                <div className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-secondary)' }}>
                  Adolatli baholash mezonlari
                </div>
                {criteriaRows.map((c, idx) => (
                  <div key={c.key || idx} className="flex items-center justify-between gap-2 text-xs">
                    <span className="inline-flex items-center gap-1.5">
                      {c.passed ? (
                        <CheckCircle2 size={14} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                      ) : (
                        <XCircle size={14} className="text-rose-500 shrink-0" />
                      )}
                      <span>{c.label}</span>
                    </span>
                    <span className="font-semibold tabular-nums" style={{ color: c.passed ? 'var(--text-primary)' : 'var(--danger)' }}>
                      {c.actual}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {alreadyVerified ? (
              <div className="rounded-xl p-3 border text-xs bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300">
                Bu o&apos;quvchida tasdiqlangan galochka allaqachon faol.
                {info?.verifiedReason ? ` (${info.verifiedReason})` : ''}
              </div>
            ) : hasPending ? (
              <div className="rounded-xl p-3 border text-xs bg-amber-500/10 border-amber-500/30 text-amber-700 dark:text-amber-300">
                Bu o&apos;quvchi uchun ariza allaqachon qabulxonada ko&apos;rib chiqilmoqda.
              </div>
            ) : successMsg ? (
              <div className="space-y-3">
                <div className="rounded-xl p-3 border text-xs bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300">
                  {successMsg}
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  className="w-full h-9 rounded-xl text-white text-xs font-semibold cursor-pointer"
                  style={{ background: 'var(--accent-primary)' }}
                >
                  Yopish
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-3">
                {!info?.meetsCriteria && (
                  <div className="rounded-xl p-3 border text-[11.5px] bg-amber-500/10 border-amber-500/30 text-amber-700 dark:text-amber-300 flex items-start gap-2">
                    <AlertCircle size={14} className="shrink-0 mt-0.5" />
                    <span>
                      Barcha mezonlar hali to&apos;liq bajarilmagan. Qabulxona va direktor yakuniy qarorni ushbu real ko&apos;rsatkichlarga qarab qabul qiladi.
                    </span>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium mb-1">Nima uchun tavsiya qilasiz? *</label>
                  <textarea
                    rows={3}
                    value={reasonUz}
                    onChange={(e) => setReasonUz(e.target.value)}
                    placeholder="Masalan: So'nggi 6 darsda faol qatnashdi, vazifalarni o'z vaqtida topshirdi va testdan 94% oldi..."
                    className="w-full p-3 rounded-xl border text-xs outline-none resize-none"
                    style={{
                      background: 'var(--bg-secondary)',
                      borderColor: 'var(--border-primary)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </div>

                {errorMsg && (
                  <p className="text-xs text-rose-500">{errorMsg}</p>
                )}

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={onClose}
                    className="h-9 px-4 rounded-xl border text-xs font-medium cursor-pointer"
                    style={{
                      background: 'var(--bg-secondary)',
                      borderColor: 'var(--border-primary)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    Bekor qilish
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="h-9 px-4 rounded-xl text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                    style={{ background: 'var(--accent-primary)' }}
                  >
                    {submitting && <Loader2 size={13} className="animate-spin" />}
                    <span>Ariza yuborish</span>
                  </button>
                </div>
              </form>
            )}
          </>
        )}
      </div>
    </div>
  );
}

