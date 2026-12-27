import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Download,
  Trash2,
  ShieldAlert,
  Loader2,
  X,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';
import { resolveApiUrl } from '../utils/apiBase';
import { useToast } from '../hooks/useToast';

function getBearerToken() {
  try {
    return typeof window !== 'undefined' ? localStorage.getItem('bis_access_token') || '' : '';
  } catch {
    return '';
  }
}

export default function AccountDeletionCard({ compact = false, onDeleted }) {
  const navigate = useNavigate();
  const { toast } = useToast();

  const [exporting, setExporting] = useState(false);
  const [exportStatus, setExportStatus] = useState('');
  const [exportError, setExportError] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [confirmationText, setConfirmationText] = useState('');
  const [password, setPassword] = useState('');
  const [confirmRecentSession, setConfirmRecentSession] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  const canConfirm = confirmationText.trim() === 'OCHIRISH' && !deleting;

  const handleExport = async () => {
    if (exporting) return;
    setExporting(true);
    setExportError('');
    setExportStatus('');
    try {
      const token = getBearerToken();
      const res = await fetch(resolveApiUrl('/api/account/export-data'), {
        method: 'GET',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data || data.ok === false) {
        throw new Error(data?.error || "Ma'lumotlarni eksport qilib bo'lmadi.");
      }
      const dateStr = new Date().toISOString().slice(0, 10);
      const blob = new Blob([JSON.stringify(data, null, 2)], {
        type: 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `bis-account-data-${dateStr}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setExportStatus("Shaxsiy ma'lumotlaringiz JSON fayl ko'rinishida yuklab olindi.");
      toast.success("Ma'lumotlar yuklab olindi", { force: true });
    } catch (err) {
      const msg = err?.message || "Server bilan aloqa uzildi. Qayta urinib ko'ring.";
      setExportError(msg);
      toast.error(msg);
    } finally {
      setExporting(false);
    }
  };

  const openModal = () => {
    setConfirmationText('');
    setPassword('');
    setConfirmRecentSession(false);
    setDeleteError('');
    setModalOpen(true);
  };

  const closeModal = () => {
    if (deleting) return;
    setModalOpen(false);
    setDeleteError('');
  };

  const handleDeleteConfirm = async (e) => {
    e.preventDefault();
    if (confirmationText.trim() !== 'OCHIRISH') {
      setDeleteError('Tasdiqlash uchun aynan "OCHIRISH" so\'zini kiriting.');
      return;
    }
    setDeleting(true);
    setDeleteError('');
    try {
      const token = getBearerToken();
      const res = await fetch(resolveApiUrl('/api/account/delete-confirm'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          confirmationText: confirmationText.trim(),
          ...(password ? { password } : {}),
          ...(confirmRecentSession ? { confirmRecentSession: true } : {}),
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data || data.ok === false) {
        throw new Error(data?.error || "Hisobni o'chirishda xatolik yuz berdi.");
      }

      try {
        localStorage.removeItem('bis_access_token');
        localStorage.removeItem('bis_refresh_token');
        localStorage.removeItem('bis_user');
      } catch {
        // Ignore storage restrictions
      }
      setModalOpen(false);
      toast.success("Hisobingiz va shaxsiy ma'lumotlaringiz o'chirildi.", { force: true });
      if (typeof onDeleted === 'function') {
        onDeleted(data);
      } else {
        navigate('/login', { replace: true });
      }
    } catch (err) {
      const msg = err?.message || "Hisobni o'chirib bo'lmadi. Qayta urinib ko'ring.";
      setDeleteError(msg);
      toast.error(msg);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <>
      <section
        className={`rounded-2xl ${compact ? 'p-4' : 'p-5'} space-y-4`}
        style={{
          background: 'var(--bg-card)',
          border: '1px solid var(--border-primary)',
          color: 'var(--text-primary)',
        }}
        data-testid="account-deletion-card"
      >
        <div className="flex items-start gap-3">
          <div
            className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
            style={{
              background: 'var(--bg-secondary)',
              border: '1px solid var(--border-primary)',
              color: 'var(--text-primary)',
            }}
          >
            <ShieldAlert size={17} strokeWidth={1.75} />
          </div>
          <div className="min-w-0 space-y-1">
            <h3 className="text-sm font-semibold">
              Shaxsiy ma&apos;lumotlar va hisobni o&apos;chirish
            </h3>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              O&apos;RQ-547 (17/21-modda) va Apple 5.1.1(v) talablariga muvofiq, o&apos;z
              ma&apos;lumotlaringiz nusxasini yuklab olishingiz yoki hisobingizni butunlay
              o&apos;chirishingiz mumkin.
            </p>
          </div>
        </div>

        {exportError && (
          <div
            className="rounded-xl px-3 py-2.5 text-xs flex items-start gap-2"
            style={{
              background: 'rgba(220, 38, 38, 0.08)',
              border: '1px solid rgba(220, 38, 38, 0.25)',
              color: '#DC2626',
            }}
          >
            <AlertCircle size={14} className="shrink-0 mt-0.5" />
            <span>{exportError}</span>
          </div>
        )}

        {exportStatus && (
          <div
            className="rounded-xl px-3 py-2.5 text-xs flex items-start gap-2"
            style={{
              background: 'rgba(39, 166, 68, 0.1)',
              border: '1px solid rgba(39, 166, 68, 0.28)',
              color: '#15803D',
            }}
          >
            <CheckCircle2 size={14} className="shrink-0 mt-0.5" />
            <span>{exportStatus}</span>
          </div>
        )}

        <div className="flex flex-col sm:flex-row gap-2.5">
          <button
            type="button"
            disabled={exporting}
            onClick={handleExport}
            data-testid="account-export-btn"
            className="h-10 px-4 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors disabled:opacity-60"
            style={{
              background: 'var(--bg-secondary)',
              border: '1px solid var(--border-primary)',
              color: 'var(--text-primary)',
            }}
          >
            {exporting ? (
              <Loader2 size={14} className="animate-spin" />
            ) : (
              <Download size={14} strokeWidth={1.75} />
            )}
            <span>
              {exporting ? 'Tayyorlanmoqda...' : "Ma'lumotlarni eksport qilish (JSON)"}
            </span>
          </button>

          <button
            type="button"
            onClick={openModal}
            data-testid="account-delete-open-btn"
            className="h-10 px-4 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
            style={{
              background: 'rgba(220, 38, 38, 0.08)',
              border: '1px solid rgba(220, 38, 38, 0.3)',
              color: '#DC2626',
            }}
          >
            <Trash2 size={14} strokeWidth={1.75} />
            <span>Hisobni butunlay o&apos;chirish</span>
          </button>
        </div>
      </section>

      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: 'rgba(0, 0, 0, 0.72)' }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="account-delete-title"
          data-testid="account-delete-modal"
        >
          <div
            className="w-full max-w-md rounded-2xl p-5 sm:p-6 space-y-4"
            style={{
              background: 'var(--bg-card)',
              border: '1px solid var(--border-primary)',
              color: 'var(--text-primary)',
            }}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <h2 id="account-delete-title" className="text-base font-semibold">
                  Hisobni o&apos;chirishni tasdiqlaysizmi?
                </h2>
                <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  Bu amal qaytarib bo&apos;lmaydi. Ismingiz, telefon raqamingiz, email, avatar,
                  faol sessiyalar va shaxsiy kontaktlaringiz tizimdan butunlay o&apos;chiriladi
                  yoki anonimlashtiriladi.
                </p>
              </div>
              <button
                type="button"
                disabled={deleting}
                onClick={closeModal}
                aria-label="Yopish"
                className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-50"
                style={{
                  background: 'var(--bg-secondary)',
                  border: '1px solid var(--border-primary)',
                  color: 'var(--text-primary)',
                }}
              >
                <X size={15} />
              </button>
            </div>

            <form onSubmit={handleDeleteConfirm} className="space-y-3.5">
              <div>
                <label
                  htmlFor="delete-confirm-word"
                  className="block text-xs font-medium mb-1.5"
                  style={{ color: 'var(--text-primary)' }}
                >
                  Tasdiqlash uchun <strong className="font-mono">OCHIRISH</strong> deb yozing
                </label>
                <input
                  id="delete-confirm-word"
                  type="text"
                  autoComplete="off"
                  value={confirmationText}
                  onChange={(e) => setConfirmationText(e.target.value)}
                  placeholder="OCHIRISH"
                  data-testid="account-delete-confirm-input"
                  className="w-full h-10 px-3 rounded-xl text-sm outline-none"
                  style={{
                    background: 'var(--bg-secondary)',
                    border: '1px solid var(--border-primary)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>

              <div>
                <label
                  htmlFor="delete-confirm-password"
                  className="block text-xs font-medium mb-1.5"
                  style={{ color: 'var(--text-primary)' }}
                >
                  Amaldagi parolingiz
                </label>
                <input
                  id="delete-confirm-password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Parol o'rnatilgan bo'lsa kiriting"
                  data-testid="account-delete-password-input"
                  className="w-full h-10 px-3 rounded-xl text-sm outline-none"
                  style={{
                    background: 'var(--bg-secondary)',
                    border: '1px solid var(--border-primary)',
                    color: 'var(--text-primary)',
                  }}
                />
                <p className="text-[11px] mt-1" style={{ color: 'var(--text-secondary)' }}>
                  Parol bilan kiradigan hisoblar uchun majburiy.
                </p>
              </div>

              <label
                className="flex items-start gap-2.5 text-xs cursor-pointer select-none"
                style={{ color: 'var(--text-secondary)' }}
              >
                <input
                  type="checkbox"
                  checked={confirmRecentSession}
                  onChange={(e) => setConfirmRecentSession(e.target.checked)}
                  className="mt-0.5 rounded"
                  data-testid="account-delete-session-confirm"
                />
                <span>
                  Parolsiz (SSO / maxsus) hisob bo&apos;lsa, joriy faol sessiyam orqali o&apos;chirishni tasdiqlayman.
                </span>
              </label>

              {deleteError && (
                <div
                  className="rounded-xl px-3 py-2.5 text-xs flex items-start gap-2"
                  style={{
                    background: 'rgba(220, 38, 38, 0.08)',
                    border: '1px solid rgba(220, 38, 38, 0.25)',
                    color: '#DC2626',
                  }}
                >
                  <AlertCircle size={14} className="shrink-0 mt-0.5" />
                  <span>{deleteError}</span>
                </div>
              )}

              <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={deleting}
                  onClick={closeModal}
                  className="h-10 px-4 rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-50"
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
                  disabled={!canConfirm}
                  data-testid="account-delete-submit-btn"
                  className="h-10 px-4 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                  style={{
                    background: '#DC2626',
                    border: '1px solid #B91C1C',
                    color: '#FFFFFF',
                  }}
                >
                  {deleting ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : (
                    <Trash2 size={14} />
                  )}
                  <span>{deleting ? "O'chirilmoqda..." : "Ha, butunlay o'chirish"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
