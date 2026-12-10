import React, { useEffect, useState, useCallback } from 'react';
import { useOutletContext } from 'react-router-dom';
import {
  Plus,
  GraduationCap,
  Phone,
  Users,
  Layers,
  KeyRound,
  Copy,
  Check,
  X,
  Loader2,
  ChevronRight,
  Edit3,
  BookOpen,
} from 'lucide-react';
import receptionApi from '../../services/receptionApi';
import { useToast } from '../../shared/hooks/useToast';
import Select from '../../shared/components/ui/Select';

const ROLE_OPTIONS = [
  { value: 'main_teacher', label: 'Asosiy ustoz' },
  { value: 'support_teacher', label: 'Support ustoz' },
];

export default function ReceptionTeachersPage() {
  const { toast } = useToast();
  const outlet = useOutletContext() || {};

  const [teachers, setTeachers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedTeacher, setSelectedTeacher] = useState(null);

  // Create modal
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({
    fullName: '',
    phone: '',
    role: 'main_teacher',
    branchName: 'Asosiy filial',
    salarySharePct: '50',
    sendSms: true,
  });
  const [creating, setCreating] = useState(false);
  const [createdResult, setCreatedResult] = useState(null);
  const [copied, setCopied] = useState(false);

  // Edit modal
  const [editTarget, setEditTarget] = useState(null);
  const [editForm, setEditForm] = useState({});
  const [savingEdit, setSavingEdit] = useState(false);

  const loadTeachers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await receptionApi.getTeachers();
      const items = Array.isArray(res.items) ? res.items : [];
      setTeachers(items);
      setSelectedTeacher((prev) => (prev ? items.find((t) => t.id === prev.id) || prev : prev));
    } catch (err) {
      toast.error(err?.message || "Ustozlarni yuklab bo'lmadi.");
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadTeachers();
  }, [loadTeachers, outlet.refreshTick]);

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!form.fullName.trim() || !form.phone.trim()) {
      toast.error("Ism-familiya va telefon raqamini kiriting.");
      return;
    }
    setCreating(true);
    try {
      const res = await receptionApi.createTeacher({
        ...form,
        salarySharePct: Number(form.salarySharePct) || 50,
      });
      setCreatedResult(res);
      toast.success(res.message || 'Ustoz kabineti yaratildi', { force: true });
      setForm({
        fullName: '',
        phone: '',
        role: 'main_teacher',
        branchName: 'Asosiy filial',
        salarySharePct: '50',
        sendSms: true,
      });
      await loadTeachers();
      outlet.triggerRefresh?.();
    } catch (err) {
      toast.error(err?.message || 'Ustoz yaratishda xatolik.');
    } finally {
      setCreating(false);
    }
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!editTarget) return;
    setSavingEdit(true);
    try {
      await receptionApi.updateTeacher(editTarget.id, {
        ...editForm,
        salarySharePct: Number(editForm.salarySharePct),
      });
      toast.success("Ustoz ma'lumotlari yangilandi", { force: true });
      setEditTarget(null);
      await loadTeachers();
      outlet.triggerRefresh?.();
    } catch (err) {
      toast.error(err?.message || 'Yangilashda xatolik.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleResendPassword = async (t) => {
    try {
      const res = await receptionApi.resendCredentials(t.id);
      setCreatedResult({ teacher: t, ...res });
      setCreateOpen(true);
      toast.success(res.message || 'Yangi parol yuborildi', { force: true });
    } catch (err) {
      toast.error(err?.message || 'Parol yuborishda xatolik.');
    }
  };

  const copyCreds = async (creds) => {
    if (!creds) return;
    try {
      await navigator.clipboard?.writeText(`Blue kirish:\nID: ${creds.displayCode}\nParol: ${creds.password}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  const cardStyle = {
    background: 'var(--bg-card)',
    border: '1px solid var(--border-primary)',
    color: 'var(--text-primary)',
  };
  const subStyle = {
    background: 'var(--bg-secondary)',
    border: '1px solid var(--border-primary)',
    color: 'var(--text-primary)',
  };

  return (
    <div className="space-y-5 pb-8" data-testid="reception-teachers-page">
      {/* Header Action Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
          Asosiy va Support ustozlar kabinetlari, oylik ulush, guruh kitoblari va real faollik
        </p>
        <button
          type="button"
          onClick={() => {
            setCreatedResult(null);
            setCreateOpen(true);
          }}
          className="h-9 px-4 rounded-xl text-white text-xs font-semibold inline-flex items-center gap-1.5 self-start sm:self-auto"
          style={{ background: 'var(--accent-primary)' }}
        >
          <Plus size={15} strokeWidth={2.2} />
          <span>Yangi o&apos;qituvchi kabineti</span>
        </button>
      </div>

      {/* Teachers Grid */}
      {loading ? (
        <div className="rounded-2xl p-10 text-center text-sm" style={{ ...cardStyle, color: 'var(--text-secondary)' }}>
          Yuklanmoqda...
        </div>
      ) : teachers.length === 0 ? (
        <div className="rounded-2xl p-10 text-center" style={cardStyle}>
          <GraduationCap size={26} className="mx-auto mb-2" style={{ color: 'var(--text-tertiary)' }} />
          <div className="text-sm font-semibold">Ustozlar topilmadi</div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {teachers.map((t) => {
            const hasDiscipline = t.disciplinePct !== null && t.disciplinePct !== undefined;
            return (
              <div
                key={t.id}
                onClick={() => setSelectedTeacher(t)}
                className="rounded-2xl p-5 cursor-pointer transition-colors flex flex-col justify-between gap-4"
                style={cardStyle}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h2 className="text-[15px] font-semibold truncate">{t.fullName}</h2>
                        <span
                          className="px-2 py-0.5 rounded-md text-[11px] font-semibold"
                          style={{
                            background: 'var(--accent-soft)',
                            color: 'var(--accent-primary)',
                          }}
                        >
                          {t.roleLabel}
                        </span>
                      </div>
                      <div className="text-xs mt-1 tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                        ID: {t.displayCode} · {t.phone || 'Raqamsiz'} · Ulush: {t.salarySharePct ?? 50}%
                      </div>
                    </div>
                    <ChevronRight size={16} style={{ color: 'var(--text-tertiary)' }} />
                  </div>

                  {/* Metrics (ZERO fabricated 92% or 100%) */}
                  <div className="mt-4 grid grid-cols-3 gap-2">
                    <div className="rounded-xl p-2.5" style={subStyle}>
                      <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                        Guruhlar
                      </div>
                      <div className="text-base font-bold tabular-nums mt-0.5">{t.groupsCount}</div>
                    </div>
                    <div className="rounded-xl p-2.5" style={subStyle}>
                      <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                        O&apos;quvchilar
                      </div>
                      <div className="text-base font-bold tabular-nums mt-0.5">{t.studentsCount}</div>
                    </div>
                    <div className="rounded-xl p-2.5" style={subStyle}>
                      <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                        Intizom
                      </div>
                      <div
                        className="text-base font-bold tabular-nums mt-0.5"
                        style={{ color: hasDiscipline ? 'var(--success)' : 'var(--text-tertiary)' }}
                        title={hasDiscipline ? 'Real reyting va davomat asosida' : "Hali ma'lumot yo'q"}
                      >
                        {hasDiscipline ? `${t.disciplinePct}%` : '—'}
                      </div>
                    </div>
                  </div>
                </div>

                <div
                  className="flex items-center justify-between gap-2 pt-3 text-xs"
                  style={{ borderTop: '1px solid var(--border-primary)' }}
                >
                  <div className="flex items-center gap-3 tabular-nums">
                    <span className="font-medium" style={{ color: 'var(--success)' }}>
                      Yaxshi: {t.strongStudentsCount}
                    </span>
                    <span className="font-medium" style={{ color: 'var(--danger)' }}>
                      Xavf: {t.riskStudentsCount}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setEditTarget(t);
                        setEditForm({
                          fullName: t.fullName,
                          phone: t.phone,
                          role: t.role,
                          branchName: t.branchName,
                          salarySharePct: String(t.salarySharePct ?? 50),
                          isActive: t.isActive,
                        });
                      }}
                      className="font-medium inline-flex items-center gap-1"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      <Edit3 size={12} />
                      <span>Tahrir</span>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleResendPassword(t);
                      }}
                      className="font-medium inline-flex items-center gap-1"
                      style={{ color: 'var(--accent-primary)' }}
                    >
                      <KeyRound size={12} />
                      <span>Parol</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Teacher Detail Slide-over Drawer */}
      {selectedTeacher && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex justify-end"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedTeacher(null);
          }}
        >
          <aside className="w-full max-w-md h-full p-5 overflow-y-auto" style={cardStyle}>
            <div
              className="flex items-start justify-between gap-3 pb-4"
              style={{ borderBottom: '1px solid var(--border-primary)' }}
            >
              <div>
                <h2 className="text-lg font-bold">{selectedTeacher.fullName}</h2>
                <p className="text-xs mt-0.5 tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                  {selectedTeacher.roleLabel} · ID: {selectedTeacher.displayCode} · Ulush:{' '}
                  {selectedTeacher.salarySharePct ?? 50}%
                </p>
                {selectedTeacher.phone && (
                  <a
                    href={`tel:${selectedTeacher.phone}`}
                    className="inline-flex items-center gap-1 text-xs mt-1.5"
                    style={{ color: 'var(--accent-primary)' }}
                  >
                    <Phone size={12} />
                    <span>{selectedTeacher.phone}</span>
                  </a>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSelectedTeacher(null)}
                className="w-8 h-8 rounded-lg flex items-center justify-center"
                aria-label="Yopish"
              >
                <X size={16} />
              </button>
            </div>

            {/* Groups with Current Book & Unit */}
            <div className="mt-5">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider mb-2.5">
                <Layers size={14} style={{ color: 'var(--accent-primary)' }} />
                <span>Biriktirilgan guruhlar ({selectedTeacher.groups?.length || 0})</span>
              </div>
              {selectedTeacher.groups?.length ? (
                <div className="space-y-2">
                  {selectedTeacher.groups.map((g) => (
                    <div key={g.id} className="rounded-xl p-3" style={subStyle}>
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-semibold">{g.groupCode}</span>
                        <span className="text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                          {g.startTime}–{g.endTime} · {g.studentsCount ?? 0} talaba
                        </span>
                      </div>
                      <div className="text-xs mt-1" style={{ color: 'var(--text-secondary)' }}>
                        {g.level} · {g.scheduleLabel} · Xona {g.roomNumber}
                      </div>
                      {(g.currentBookTitle || g.currentUnitCode) && (
                        <div
                          className="text-xs mt-1.5 inline-flex items-center gap-1.5 font-medium"
                          style={{ color: 'var(--accent-primary)' }}
                        >
                          <BookOpen size={12} />
                          <span>
                            {g.currentBookTitle || 'Darslik'}
                            {g.currentUnitCode ? ` · ${g.currentUnitCode}` : ''}
                          </span>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                  Guruhlar biriktirilmagan.
                </p>
              )}
            </div>

            {/* Students */}
            <div className="mt-6">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider mb-2.5">
                <Users size={14} style={{ color: 'var(--accent-primary)' }} />
                <span>O&apos;quvchilar ({selectedTeacher.students?.length || 0})</span>
              </div>
              {selectedTeacher.students?.length ? (
                <div className="space-y-1.5">
                  {selectedTeacher.students.map((s) => (
                    <div
                      key={`${s.id}_${s.groupCode}`}
                      className="rounded-xl px-3 py-2 flex items-center justify-between text-xs"
                      style={subStyle}
                    >
                      <div>
                        <span className="font-semibold">{s.fullName}</span>{' '}
                        <span style={{ color: 'var(--text-secondary)' }}>({s.groupCode})</span>
                      </div>
                      <span
                        className="font-semibold tabular-nums"
                        style={{ color: s.isRisk ? 'var(--danger)' : 'var(--success)' }}
                      >
                        {s.ratingPct > 0 ? `${s.ratingPct}%` : '—'}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                  O&apos;quvchilar hali yo&apos;q.
                </p>
              )}
            </div>
          </aside>
        </div>
      )}

      {/* Edit Teacher Modal (including Share %) */}
      {editTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditTarget(null);
          }}
        >
          <div className="w-full max-w-md rounded-2xl p-5" style={cardStyle}>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-semibold">Ustozni tahrirlash</h2>
              <button type="button" onClick={() => setEditTarget(null)} aria-label="Yopish">
                <X size={16} />
              </button>
            </div>
            <form onSubmit={handleSaveEdit} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium mb-1">To&apos;liq ism</label>
                <input
                  type="text"
                  required
                  value={editForm.fullName || ''}
                  onChange={(e) => setEditForm({ ...editForm, fullName: e.target.value })}
                  className="w-full h-10 px-3 rounded-xl text-sm"
                  style={subStyle}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Telefon</label>
                  <input
                    type="tel"
                    value={editForm.phone || ''}
                    onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl text-sm"
                    style={subStyle}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Ulush foizi (%)</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={editForm.salarySharePct ?? '50'}
                    onChange={(e) => setEditForm({ ...editForm, salarySharePct: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl text-sm tabular-nums"
                    style={subStyle}
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Rol</label>
                <Select
                  value={editForm.role || 'main_teacher'}
                  onChange={(v) => setEditForm({ ...editForm, role: v })}
                  options={ROLE_OPTIONS}
                  fullWidth
                />
              </div>
              <label className="flex items-center gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(editForm.isActive)}
                  onChange={(e) => setEditForm({ ...editForm, isActive: e.target.checked })}
                />
                <span>Faol ustoz</span>
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditTarget(null)}
                  className="h-9 px-4 rounded-xl text-xs font-medium"
                  style={subStyle}
                >
                  Bekor qilish
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="h-9 px-4 rounded-xl text-white text-xs font-semibold inline-flex items-center gap-1.5"
                  style={{ background: 'var(--accent-primary)' }}
                >
                  {savingEdit && <Loader2 size={14} className="animate-spin" />}
                  <span>Saqlash</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Create Teacher / Credentials Modal */}
      {createOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setCreateOpen(false);
          }}
        >
          <div className="w-full max-w-md rounded-2xl p-5" style={cardStyle}>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-semibold">
                {createdResult ? "Kirish ma'lumotlari tayyor" : "Yangi o'qituvchi kabineti"}
              </h2>
              <button type="button" onClick={() => setCreateOpen(false)} aria-label="Yopish">
                <X size={16} />
              </button>
            </div>

            {createdResult ? (
              <div className="space-y-4">
                <div className="rounded-xl p-4 space-y-2" style={subStyle}>
                  <div className="flex justify-between text-sm">
                    <span style={{ color: 'var(--text-secondary)' }}>Ustoz:</span>
                    <span className="font-semibold">{createdResult.teacher?.fullName}</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span style={{ color: 'var(--text-secondary)' }}>ID raqami:</span>
                    <span className="font-mono font-bold" style={{ color: 'var(--accent-primary)' }}>
                      {createdResult.credentials?.displayCode}
                    </span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span style={{ color: 'var(--text-secondary)' }}>Parol:</span>
                    <span className="font-mono font-bold">{createdResult.credentials?.password}</span>
                  </div>
                </div>
                <div className="flex justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => copyCreds(createdResult.credentials)}
                    className="h-9 px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5"
                    style={subStyle}
                  >
                    {copied ? <Check size={13} style={{ color: 'var(--success)' }} /> : <Copy size={13} />}
                    <span>{copied ? 'Nusxalandi' : 'Nusxalash'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCreateOpen(false)}
                    className="h-9 px-5 rounded-xl text-white text-xs font-semibold"
                    style={{ background: 'var(--accent-primary)' }}
                  >
                    Tayyor
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleCreate} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-medium mb-1">To&apos;liq ism-familiya *</label>
                  <input
                    type="text"
                    required
                    value={form.fullName}
                    onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                    placeholder="Ism Familiya"
                    className="w-full h-10 px-3 rounded-xl text-sm"
                    style={subStyle}
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium mb-1">Telefon raqami *</label>
                    <input
                      type="tel"
                      required
                      value={form.phone}
                      onChange={(e) => setForm({ ...form, phone: e.target.value })}
                      placeholder="+998 90 123 45 67"
                      className="w-full h-10 px-3 rounded-xl text-sm"
                      style={subStyle}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Ulush foizi (%)</label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={form.salarySharePct}
                      onChange={(e) => setForm({ ...form, salarySharePct: e.target.value })}
                      className="w-full h-10 px-3 rounded-xl text-sm tabular-nums"
                      style={subStyle}
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Rol</label>
                  <Select
                    value={form.role}
                    onChange={(v) => setForm({ ...form, role: v })}
                    options={ROLE_OPTIONS}
                    fullWidth
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Filial</label>
                  <input
                    type="text"
                    value={form.branchName}
                    onChange={(e) => setForm({ ...form, branchName: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl text-sm"
                    style={subStyle}
                  />
                </div>
                <label className="flex items-center gap-2 text-xs pt-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.sendSms}
                    onChange={(e) => setForm({ ...form, sendSms: e.target.checked })}
                  />
                  <span>ID va parolni SMS orqali yuborish</span>
                </label>
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setCreateOpen(false)}
                    className="h-9 px-4 rounded-xl text-xs font-medium"
                    style={subStyle}
                  >
                    Bekor qilish
                  </button>
                  <button
                    type="submit"
                    disabled={creating}
                    className="h-9 px-4 rounded-xl text-white text-xs font-semibold inline-flex items-center gap-1.5"
                    style={{ background: 'var(--accent-primary)' }}
                  >
                    {creating && <Loader2 size={14} className="animate-spin" />}
                    <span>Yaratish</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
