import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { EyeOff, KeyRound, Loader2, Plus, RefreshCw, Search, Trash2, X } from 'lucide-react';
import adminApi from '../../services/adminApi';
import { useToast } from '../../shared/hooks/useToast';
import Select from '../../shared/components/ui/Select';
import ConfirmModal from '../../shared/components/feedback/ConfirmModal';

const ROLE_OPTIONS = [
  { value: 'main_teacher', label: 'Asosiy ustoz' },
  { value: 'support_teacher', label: 'Support ustoz' },
  { value: 'reception', label: 'Reception' },
  { value: 'director', label: 'Direktor' },
  { value: 'student', label: "O'quvchi" },
  { value: 'admin', label: 'Maxfiy Admin' },
];

function fmtDur(sec) {
  const s = Math.max(0, Number(sec) || 0);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h} soat ${m} daq`;
  if (m > 0) return `${m} daq`;
  return s > 0 ? `${s} s` : '0 daq';
}

function fmtRole(r) {
  const low = String(r || '').toLowerCase();
  if (low === 'student') return "O'quvchi";
  if (low === 'main_teacher') return 'Asosiy ustoz';
  if (low === 'support_teacher') return 'Support ustoz';
  if (low === 'reception') return 'Reception';
  if (low === 'director') return 'Direktor';
  if (low === 'admin') return 'Admin';
  return r;
}

export default function AdminUsersPage() {
  const { toast } = useToast();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [pwdTarget, setPwdTarget] = useState(null);
  const [newPwd, setNewPwd] = useState('');
  const [savingPwd, setSavingPwd] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createForm, setCreateForm] = useState({ fullName: '', role: 'main_teacher', phone: '', email: '', password: '', isHidden: false });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminApi.getUsers();
      setItems(Array.isArray(res.items) ? res.items : []);
    } catch (err) {
      toast.error(err?.message || "Foydalanuvchilarni yuklab bo'lmadi.");
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((u) => {
      if (!q) return true;
      return [u.fullName, u.displayCode, u.phone, u.email, u.role].join(' ').toLowerCase().includes(q);
    });
  }, [items, query]);

  const handleToggleActive = async (u) => {
    try {
      const res = await adminApi.toggleUserActive(u.userId, !u.isActive);
      toast.success(res.message || 'Yangilandi', { force: true });
      await load();
    } catch (err) {
      toast.error(err?.message || 'Amal bajarilmadi.');
    }
  };

  const handleResetPwd = async (e) => {
    e.preventDefault();
    if (!pwdTarget?.userId || newPwd.trim().length < 6) {
      toast.error("Kamida 6 ta belgi kiriting.");
      return;
    }
    setSavingPwd(true);
    try {
      await adminApi.resetUserPassword(pwdTarget.userId, newPwd.trim());
      toast.success(`${pwdTarget.fullName} paroli yangilandi`, { force: true });
      setPwdTarget(null);
      setNewPwd('');
    } catch (err) {
      toast.error(err?.message || 'Parolni yangilab bo‘lmadi.');
    } finally {
      setSavingPwd(false);
    }
  };

  const handleCreateUser = async (e) => {
    e.preventDefault();
    setCreating(true);
    try {
      const res = await adminApi.createUser(createForm);
      toast.success(res.message || 'Foydalanuvchi yaratildi!', { force: true });
      setCreateOpen(false);
      setCreateForm({ fullName: '', role: 'main_teacher', phone: '', email: '', password: '', isHidden: false });
      await load();
    } catch (err) {
      toast.error(err?.message || 'Yaratishda xatolik.');
    } finally {
      setCreating(false);
    }
  };

  const executeDeleteUser = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await adminApi.deleteUser(deleteTarget.userId);
      toast.success(res.message || "O'chirildi", { force: true });
      setDeleteTarget(null);
      await load();
    } catch (err) {
      toast.error(err?.message || "O'chirib bo'lmadi.");
    } finally {
      setDeleting(false);
    }
  };

  const cardStyle = { background: 'var(--bg-card)', border: '1px solid var(--border-primary)' };
  const inputStyle = { background: 'var(--bg-secondary)', border: '1px solid var(--border-primary)', color: 'var(--text-primary)' };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full max-w-xs">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--text-secondary)' }} />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Ism, ID, telefon, rol..."
            className="w-full h-9 pl-9 pr-3 rounded-lg text-xs"
            style={inputStyle}
          />
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="h-9 px-3.5 rounded-lg text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            style={{ background: 'var(--accent-primary)' }}
          >
            <Plus size={14} />
            <span>Yangi foydalanuvchi</span>
          </button>
          <button
            type="button"
            onClick={load}
            className="h-9 px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
            style={inputStyle}
          >
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
            <span>Yangilash</span>
          </button>
        </div>
      </div>

      <div className="rounded-xl overflow-hidden" style={cardStyle}>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[860px] text-xs">
            <thead>
              <tr style={{ background: 'var(--bg-secondary)', borderBottom: '1px solid var(--border-primary)', color: 'var(--text-secondary)' }}>
                <th className="py-2.5 px-4 font-semibold">Foydalanuvchi</th>
                <th className="py-2.5 px-4 font-semibold">Rol</th>
                <th className="py-2.5 px-4 font-semibold">Kontakt</th>
                <th className="py-2.5 px-4 font-semibold">Onlayn / Vaqt</th>
                <th className="py-2.5 px-4 font-semibold">Holat</th>
                <th className="py-2.5 px-4 font-semibold text-right">Boshqaruv</th>
              </tr>
            </thead>
            <tbody>
              {loading && items.length === 0 ? (
                <tr><td colSpan={6} className="p-8 text-center" style={{ color: 'var(--text-secondary)' }}>Yuklanmoqda...</td></tr>
              ) : (
                filtered.map((u) => (
                  <tr key={u.userId} style={{ borderBottom: '1px solid var(--border-primary)' }}>
                    <td className="py-2.5 px-4">
                      <div className="font-semibold flex items-center gap-1.5">
                        <span>{u.fullName}</span>
                        {u.isHidden && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold" style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-primary)', color: 'var(--text-secondary)' }}>
                            <EyeOff size={10} /> Maxfiy
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] tabular-nums" style={{ color: 'var(--text-secondary)' }}>{u.displayCode}</div>
                    </td>
                    <td className="py-2.5 px-4">{fmtRole(u.role)}</td>
                    <td className="py-2.5 px-4 tabular-nums">
                      <div>{u.phone || '—'}</div>
                      <div className="text-[10.5px]" style={{ color: 'var(--text-secondary)' }}>{u.email || ''}</div>
                    </td>
                    <td className="py-2.5 px-4 tabular-nums">
                      <div style={{ color: u.isOnline ? '#27a644' : 'var(--text-secondary)', fontWeight: u.isOnline ? 600 : 400 }}>
                        {u.isOnline ? 'Onlayn' : 'Oflayn'}
                      </div>
                      <div className="text-[10.5px]" style={{ color: 'var(--text-secondary)' }}>
                        Bugun: {fmtDur(u.todaySeconds)} · Jami: {fmtDur(u.totalSeconds)}
                      </div>
                    </td>
                    <td className="py-2.5 px-4">
                      <span
                        className="px-2 py-0.5 rounded text-[11px] font-semibold"
                        style={{
                          background: u.isActive ? 'rgba(39,166,68,0.14)' : 'rgba(220,38,38,0.12)',
                          color: u.isActive ? '#27a644' : '#DC2626',
                        }}
                      >
                        {u.isActive ? 'Faol' : 'Bloklangan'}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => { setPwdTarget(u); setNewPwd(''); }}
                          className="h-7 px-2.5 rounded text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                          style={inputStyle}
                        >
                          <KeyRound size={11} />
                          <span>Parol</span>
                        </button>
                        {!u.isHidden && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleToggleActive(u)}
                              className="h-7 px-2.5 rounded text-[11px] font-semibold cursor-pointer"
                              style={{
                                background: u.isActive ? 'rgba(220,38,38,0.12)' : 'rgba(39,166,68,0.14)',
                                color: u.isActive ? '#DC2626' : '#27a644',
                              }}
                            >
                              {u.isActive ? 'Bloklash' : 'Ochish'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(u)}
                              className="h-7 w-7 rounded inline-flex items-center justify-center cursor-pointer"
                              style={{ background: 'rgba(220,38,38,0.12)', color: '#DC2626' }}
                              title="O'chirish"
                            >
                              <Trash2 size={12} />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {pwdTarget && (
        <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4" onClick={() => setPwdTarget(null)}>
          <div className="w-full max-w-sm rounded-2xl p-5 space-y-4" style={cardStyle} onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">Parolni yangilash</h3>
              <button type="button" onClick={() => setPwdTarget(null)} className="cursor-pointer"><X size={16} /></button>
            </div>
            <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              <strong>{pwdTarget.fullName}</strong> ({pwdTarget.displayCode}) uchun yangi parol:
            </p>
            <form onSubmit={handleResetPwd} className="space-y-3">
              <input
                type="text"
                minLength={6}
                required
                value={newPwd}
                onChange={(e) => setNewPwd(e.target.value)}
                placeholder="Kamida 6 ta belgi"
                className="w-full h-9 px-3 rounded-lg text-xs"
                style={inputStyle}
              />
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setPwdTarget(null)} className="h-9 px-3 rounded-lg text-xs cursor-pointer" style={inputStyle}>Bekor qilish</button>
                <button type="submit" disabled={savingPwd} className="h-9 px-4 rounded-lg text-white text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5" style={{ background: 'var(--accent-primary)' }}>
                  {savingPwd && <Loader2 size={13} className="animate-spin" />}
                  <span>Saqlash</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {createOpen && (
        <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4" onClick={() => setCreateOpen(false)}>
          <div className="w-full max-w-md rounded-2xl p-5 space-y-4" style={cardStyle} onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">Yangi foydalanuvchi yaratish</h3>
              <button type="button" onClick={() => setCreateOpen(false)} className="cursor-pointer"><X size={16} /></button>
            </div>
            <form onSubmit={handleCreateUser} className="space-y-3 text-xs">
              <div>
                <label className="block text-[11px] mb-1" style={{ color: 'var(--text-secondary)' }}>Ism-familiya *</label>
                <input type="text" required value={createForm.fullName} onChange={(e) => setCreateForm((p) => ({ ...p, fullName: e.target.value }))} className="w-full h-9 px-3 rounded-lg" style={inputStyle} />
              </div>
              <div>
                <label className="block text-[11px] mb-1" style={{ color: 'var(--text-secondary)' }}>Rol</label>
                <Select value={createForm.role} onChange={(v) => setCreateForm((p) => ({ ...p, role: v, isHidden: v === 'admin' }))} options={ROLE_OPTIONS} fullWidth />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] mb-1" style={{ color: 'var(--text-secondary)' }}>Telefon</label>
                  <input type="text" value={createForm.phone} onChange={(e) => setCreateForm((p) => ({ ...p, phone: e.target.value }))} placeholder="+998..." className="w-full h-9 px-3 rounded-lg" style={inputStyle} />
                </div>
                <div>
                  <label className="block text-[11px] mb-1" style={{ color: 'var(--text-secondary)' }}>Email</label>
                  <input type="email" value={createForm.email} onChange={(e) => setCreateForm((p) => ({ ...p, email: e.target.value }))} className="w-full h-9 px-3 rounded-lg" style={inputStyle} />
                </div>
              </div>
              <div>
                <label className="block text-[11px] mb-1" style={{ color: 'var(--text-secondary)' }}>Parol *</label>
                <input type="text" required minLength={6} value={createForm.password} onChange={(e) => setCreateForm((p) => ({ ...p, password: e.target.value }))} placeholder="Kamida 6 ta belgi" className="w-full h-9 px-3 rounded-lg" style={inputStyle} />
              </div>
              {createForm.role === 'admin' && (
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={Boolean(createForm.isHidden)} onChange={(e) => setCreateForm((p) => ({ ...p, isHidden: e.target.checked }))} />
                  <span>Boshqalardan yashirish (maxfiy)</span>
                </label>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setCreateOpen(false)} className="h-9 px-3 rounded-lg cursor-pointer" style={inputStyle}>Bekor qilish</button>
                <button type="submit" disabled={creating} className="h-9 px-4 rounded-lg text-white font-semibold inline-flex items-center gap-1.5 cursor-pointer" style={{ background: 'var(--accent-primary)' }}>
                  {creating && <Loader2 size={13} className="animate-spin" />}
                  <span>Yaratish</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Foydalanuvchini o'chirishni tasdiqlaysizmi?"
        description={`${deleteTarget?.fullName || 'Foydalanuvchi'} (${deleteTarget?.displayCode || ''}) hisobi o'chiriladi.`}
        confirmLabel="Ha, o'chirish"
        variant="danger"
        loading={deleting}
        onConfirm={executeDeleteUser}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}

