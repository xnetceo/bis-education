import React, { useEffect, useId, useState } from 'react';
import { X, PauseCircle, PlayCircle, AlertTriangle, Loader2, ShieldAlert } from 'lucide-react';
import { resolveApiUrl } from '../utils/apiBase';

function getTodayIso() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function fmtMoney(val) {
  const num = Number(val);
  if (!Number.isFinite(num)) return null;
  return `${Math.round(num).toLocaleString('uz-UZ')} so'm`;
}

function fmtDateShort(iso) {
  if (!iso) return '—';
  const str = String(iso).slice(0, 10);
  const parts = str.split('-');
  if (parts.length !== 3) return str;
  return `${parts[2]}.${parts[1]}.${parts[0]}`;
}

function authHeaders() {
  const token =
    typeof window !== 'undefined' ? localStorage.getItem('bis_access_token') || '' : '';
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

/**
 * Reusable modal for Reception & Director to freeze (tanaffus) or unfreeze
 * a student enrollment via POST /api/enrollments/:id/freeze & /unfreeze.
 * Uses strict matte CSS variables (zero neon glow, zero backdrop blur).
 */
export default function FreezeEnrollmentModal({
  open = false,
  enrollment = null,
  mode,
  onClose,
  onSuccess,
}) {
  const titleId = useId();
  const fromId = useId();
  const untilId = useId();
  const reasonId = useId();

  const enrollmentId =
    enrollment?.id || enrollment?.enrollmentId || enrollment?.enrollment_id || '';
  const studentName =
    enrollment?.studentName || enrollment?.student_name || enrollment?.full_name || "O'quvchi";
  const groupName =
    enrollment?.groupName || enrollment?.group_name || 'Guruh';
  const rawStatus = String(enrollment?.status_tag || enrollment?.status || '').toLowerCase();
  const resolvedMode = mode || (rawStatus === 'frozen' ? 'unfreeze' : 'freeze');
  const isUnfreeze = resolvedMode === 'unfreeze';

  const existingDebt =
    enrollment?.debtAmountSom ?? enrollment?.debt_amount_som ?? enrollment?.debt_som ?? null;
  const existingPausedFrom = enrollment?.paused_from || enrollment?.pausedFrom || '';
  const existingPausedUntil = enrollment?.paused_until || enrollment?.pausedUntil || '';
  const existingReason = enrollment?.pause_reason || enrollment?.pauseReason || '';

  const [pausedFrom, setPausedFrom] = useState(getTodayIso());
  const [pausedUntil, setPausedUntil] = useState('');
  const [reason, setReason] = useState('');
  const [confirmStep, setConfirmStep] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setPausedFrom(existingPausedFrom ? String(existingPausedFrom).slice(0, 10) : getTodayIso());
    setPausedUntil(existingPausedUntil ? String(existingPausedUntil).slice(0, 10) : '');
    setReason(existingReason || '');
    setConfirmStep(isUnfreeze);
    setError('');
    setSubmitting(false);
  }, [open, enrollmentId, isUnfreeze, existingPausedFrom, existingPausedUntil, existingReason]);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !submitting) {
        onClose?.();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, submitting, onClose]);

  if (!open || !enrollment) return null;

  const validateFreeze = () => {
    if (!enrollmentId) {
      return "A'zolik identifikatori topilmadi.";
    }
    if (!pausedFrom) {
      return "Tanaffus boshlanish sanasini tanlang.";
    }
    if (!pausedUntil) {
      return "Tanaffus tugash sanasini tanlang.";
    }
    if (pausedUntil < pausedFrom) {
      return "Tugash sanasi boshlanish sanasidan oldin bo'lmasligi kerak.";
    }
    if (reason.trim().length < 3) {
      return "Sabab kamida 3 ta belgidan iborat bo'lishi kerak.";
    }
    return '';
  };

  const handlePrepareConfirm = (e) => {
    e.preventDefault();
    const validationError = validateFreeze();
    if (validationError) {
      setError(validationError);
      return;
    }
    setError('');
    setConfirmStep(true);
  };

  const handleSubmit = async () => {
    if (!enrollmentId) {
      setError("A'zolik identifikatori topilmadi.");
      return;
    }
    if (!isUnfreeze) {
      const validationError = validateFreeze();
      if (validationError) {
        setError(validationError);
        setConfirmStep(false);
        return;
      }
    }

    setSubmitting(true);
    setError('');
    try {
      const url = isUnfreeze
        ? `/api/enrollments/${encodeURIComponent(enrollmentId)}/unfreeze`
        : `/api/enrollments/${encodeURIComponent(enrollmentId)}/freeze`;
      const payload = isUnfreeze
        ? {}
        : {
            paused_from: pausedFrom,
            paused_until: pausedUntil,
            reason: reason.trim(),
          };

      const res = await fetch(resolveApiUrl(url), {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || data?.ok === false) {
        setError(data?.error || data?.message || "Amalni bajarishda xatolik yuz berdi.");
        return;
      }
      onSuccess?.(data, resolvedMode);
      onClose?.();
    } catch {
      setError("Server bilan aloqa o'rnatilmadi. Internetni tekshirib qayta urinib ko'ring.");
    } finally {
      setSubmitting(false);
    }
  };

  const debtLabel = existingDebt !== null ? fmtMoney(existingDebt) : null;

  return (
    <div
      className="fixed inset-0 z-[1700] bg-black/60 flex items-center justify-center p-4 overscroll-contain"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose?.();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      data-testid="freeze-enrollment-modal"
    >
      <div
        className="w-full max-w-md rounded-2xl overflow-hidden max-h-[90vh] flex flex-col"
        style={{
          background: 'var(--bg-card)',
          border: '1px solid var(--border-primary)',
          color: 'var(--text-primary)',
          boxShadow: 'var(--shadow-lg)',
        }}
      >
        <div
          className="px-5 py-4 flex items-start justify-between gap-3 shrink-0"
          style={{ borderBottom: '1px solid var(--border-primary)' }}
        >
          <div className="flex items-start gap-2.5 min-w-0">
            <span
              className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
              style={{
                background: isUnfreeze ? 'var(--success-soft)' : 'var(--warning-soft)',
                color: isUnfreeze ? 'var(--success)' : 'var(--warning)',
                border: '1px solid var(--border-primary)',
              }}
              aria-hidden="true"
            >
              {isUnfreeze ? <PlayCircle size={18} /> : <PauseCircle size={18} />}
            </span>
            <div className="min-w-0">
              <h2 id={titleId} className="text-[15px] font-bold leading-snug">
                {isUnfreeze ? "Tanaffusni bekor qilish" : "O'quvchini muzlatish (Tanaffus)"}
              </h2>
              <p className="text-xs truncate mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                {studentName} · {groupName}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Yopish"
            className="w-8 h-8 rounded-lg inline-flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-50"
            style={{
              background: 'var(--bg-secondary)',
              border: '1px solid var(--border-primary)',
              color: 'var(--text-secondary)',
            }}
          >
            <X size={15} />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4 overscroll-contain">
          {!isUnfreeze && (
            <div
              className="rounded-xl p-3.5 flex items-start gap-2.5 text-xs leading-relaxed"
              style={{
                background: 'var(--warning-soft)',
                border: '1px solid var(--border-primary)',
                color: 'var(--text-primary)',
              }}
            >
              <AlertTriangle
                size={16}
                className="shrink-0 mt-0.5"
                style={{ color: 'var(--warning)' }}
                aria-hidden="true"
              />
              <div>
                <p className="font-semibold">Muhim eslatma</p>
                <p className="mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                  Tanaffus (muzlatish) davrida yangi oylik qarz hisoblanmaydi. Avvalgi qarz saqlanib qoladi.
                  {debtLabel ? (
                    <>
                      {' '}
                      Joriy qarz: <strong className="tabular-nums" style={{ color: 'var(--text-primary)' }}>{debtLabel}</strong>.
                    </>
                  ) : null}
                </p>
              </div>
            </div>
          )}

          {error && (
            <div
              role="alert"
              aria-live="polite"
              className="rounded-xl px-3.5 py-2.5 text-xs font-medium flex items-start gap-2"
              style={{
                background: 'var(--danger-soft)',
                border: '1px solid var(--border-primary)',
                color: 'var(--danger)',
              }}
            >
              <ShieldAlert size={15} className="shrink-0 mt-0.5" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          {isUnfreeze ? (
            <div className="space-y-3">
              <div
                className="rounded-xl p-3.5 space-y-2 text-xs"
                style={{
                  background: 'var(--bg-secondary)',
                  border: '1px solid var(--border-primary)',
                }}
              >
                <div className="font-semibold text-[13px]">Tasdiqlaysizmi?</div>
                <p style={{ color: 'var(--text-secondary)' }}>
                  Ushbu guruhga a&apos;zolik qayta <strong>faol</strong> holatga o&apos;tkaziladi va tanaffus sanalari tozalanadi.
                </p>
                {(existingPausedFrom || existingPausedUntil) && (
                  <div className="pt-2 flex flex-wrap justify-between gap-2 tabular-nums" style={{ borderTop: '1px solid var(--border-primary)' }}>
                    <span style={{ color: 'var(--text-secondary)' }}>Joriy tanaffus:</span>
                    <span className="font-semibold">
                      {fmtDateShort(existingPausedFrom)} - {fmtDateShort(existingPausedUntil)}
                    </span>
                  </div>
                )}
                {existingReason && (
                  <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                    Sabab: <span style={{ color: 'var(--text-primary)' }}>{existingReason}</span>
                  </div>
                )}
              </div>

              <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={submitting}
                  className="h-9 px-4 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50"
                  style={{
                    background: 'var(--bg-secondary)',
                    border: '1px solid var(--border-primary)',
                    color: 'var(--text-primary)',
                  }}
                >
                  Bekor qilish
                </button>
                <button
                  type="button"
                  onClick={handleSubmit}
                  disabled={submitting}
                  className="h-9 px-4 rounded-lg text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                  style={{ background: 'var(--success)' }}
                  data-testid="confirm-unfreeze-btn"
                >
                  {submitting ? <Loader2 size={14} className="animate-spin" /> : <PlayCircle size={14} />}
                  <span>{submitting ? 'Saqlanmoqda…' : "Ha, faollashtirish"}</span>
                </button>
              </div>
            </div>
          ) : confirmStep ? (
            <div className="space-y-3">
              <div
                className="rounded-xl p-3.5 space-y-2 text-xs"
                style={{
                  background: 'var(--bg-secondary)',
                  border: '1px solid var(--border-primary)',
                }}
              >
                <div className="font-semibold text-[13px]">Tasdiqlaysizmi?</div>
                <p style={{ color: 'var(--text-secondary)' }}>
                  Quyidagi davrda <strong>{studentName}</strong> uchun yangi qarz hisoblanmaydi. Eski qarz o&apos;zgarmaydi.
                </p>
                <div className="pt-2 space-y-1.5" style={{ borderTop: '1px solid var(--border-primary)' }}>
                  <div className="flex justify-between gap-2 tabular-nums">
                    <span style={{ color: 'var(--text-secondary)' }}>Boshlanish sanasi</span>
                    <span className="font-semibold">{fmtDateShort(pausedFrom)}</span>
                  </div>
                  <div className="flex justify-between gap-2 tabular-nums">
                    <span style={{ color: 'var(--text-secondary)' }}>Tugash sanasi</span>
                    <span className="font-semibold">{fmtDateShort(pausedUntil)}</span>
                  </div>
                  {debtLabel && (
                    <div className="flex justify-between gap-2 tabular-nums">
                      <span style={{ color: 'var(--text-secondary)' }}>Saqlanadigan eski qarz</span>
                      <span className="font-semibold">{debtLabel}</span>
                    </div>
                  )}
                  <div className="pt-1">
                    <div style={{ color: 'var(--text-secondary)' }}>Sabab:</div>
                    <div className="font-medium mt-0.5 break-words">{reason.trim()}</div>
                  </div>
                </div>
              </div>

              <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setConfirmStep(false)}
                  disabled={submitting}
                  className="h-9 px-4 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50"
                  style={{
                    background: 'var(--bg-secondary)',
                    border: '1px solid var(--border-primary)',
                    color: 'var(--text-primary)',
                  }}
                >
                  Tahrirlash
                </button>
                <button
                  type="button"
                  onClick={handleSubmit}
                  disabled={submitting}
                  className="h-9 px-4 rounded-lg text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                  style={{ background: 'var(--accent-primary)' }}
                  data-testid="confirm-freeze-btn"
                >
                  {submitting ? <Loader2 size={14} className="animate-spin" /> : <PauseCircle size={14} />}
                  <span>{submitting ? 'Muzlatilmoqda…' : 'Ha, muzlatish'}</span>
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handlePrepareConfirm} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label
                    htmlFor={fromId}
                    className="block text-xs font-semibold"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    Boshlanish sanasi
                  </label>
                  <input
                    id={fromId}
                    name="paused_from"
                    type="date"
                    required
                    value={pausedFrom}
                    onChange={(e) => setPausedFrom(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg text-xs outline-none focus-visible:ring-2"
                    style={{
                      background: 'var(--bg-secondary)',
                      border: '1px solid var(--border-primary)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor={untilId}
                    className="block text-xs font-semibold"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    Tugash sanasi
                  </label>
                  <input
                    id={untilId}
                    name="paused_until"
                    type="date"
                    required
                    min={pausedFrom || undefined}
                    value={pausedUntil}
                    onChange={(e) => setPausedUntil(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg text-xs outline-none focus-visible:ring-2"
                    style={{
                      background: 'var(--bg-secondary)',
                      border: '1px solid var(--border-primary)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor={reasonId}
                  className="block text-xs font-semibold"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Tanaffus sababi
                </label>
                <textarea
                  id={reasonId}
                  name="reason"
                  rows={3}
                  required
                  minLength={3}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Masalan: Oilaviy safar yoki salomatlik sababli tanaffus…"
                  className="w-full p-3 rounded-lg text-xs outline-none resize-none focus-visible:ring-2"
                  style={{
                    background: 'var(--bg-secondary)',
                    border: '1px solid var(--border-primary)',
                    color: 'var(--text-primary)',
                  }}
                />
                <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  Kamida 3 ta belgi kiriting. Bu ma&apos;lumot xavfsizlik jurnalida saqlanadi.
                </p>
              </div>

              <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="h-9 px-4 rounded-lg text-xs font-semibold cursor-pointer"
                  style={{
                    background: 'var(--bg-secondary)',
                    border: '1px solid var(--border-primary)',
                    color: 'var(--text-primary)',
                  }}
                >
                  Bekor qilish
                </button>
                <button
                  type="submit"
                  className="h-9 px-4 rounded-lg text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  style={{ background: 'var(--accent-primary)' }}
                  data-testid="prepare-freeze-btn"
                >
                  <PauseCircle size={14} />
                  <span>Davom etish</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
