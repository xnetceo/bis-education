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
  Trash2,
  CreditCard,
} from 'lucide-react';
import receptionApi from '../../services/receptionApi';
import { useToast } from '../../shared/hooks/useToast';
import Select from '../../shared/components/ui/Select';
import ConfirmModal from '../../shared/components/feedback/ConfirmModal';
import {
  stripRoleParentheses,
  formatUzPhoneInput,
  isValidStrictUzPhone,
  normalizeStrictUzPhone,
  validatePasswordStandard,
  formatCardNumberDisplay,
} from '../../shared/utils/validation';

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
  const [deletingGroupId, setDeletingGroupId] = useState('');
  const [resetTarget, setResetTarget] = useState(null);
  const [resettingPwd, setResettingPwd] = useState(false);
  const [confirmDeleteGroup, setConfirmDeleteGroup] = useState(null);

  // Create modal
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({
    fullName: '',
    phone: '+998 ',
    role: 'main_teacher',
    branchName: 'Asosiy filial',
    salarySharePct: '50',
    customPassword: '',
    sendSms: true,
  });
  const [createErrors, setCreateErrors] = useState({});
  const [creating, setCreating] = useState(false);
  const [createdResult, setCreatedResult] = useState(null);
  const [copied, setCopied] = useState(false);

  // Edit modal
  const [editTarget, setEditTarget] = useState(null);
  const [editForm, setEditForm] = useState({});
  const [editErrors, setEditErrors] = useState({});
  const [savingEdit, setSavingEdit] = useState(false);

  const loadTeachers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await receptionApi.getTeachers();
      const items = Array.isArray(res.items) ? res.items : [];
      setTeachers(items);
      setSelectedTeacher((prev) => (prev ? items.find((t) => t.id === prev.id) || null : prev));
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
    const errs = {};
    if (!form.fullName.trim() || form.fullName.trim().length < 2) {
      errs.fullName = "To'liq ism-familiyani kiriting.";
    }
    if (!isValidStrictUzPhone(form.phone)) {
      errs.phone = "Telefon +998 bilan boshlanib, 9 ta raqamdan iborat bo'lishi kerak.";
    }
    const shareNum = Number(form.salarySharePct);
    if (!Number.isFinite(shareNum) || shareNum < 0 || shareNum > 100) {
      errs.salarySharePct = "Ulush 0 dan 100% gacha bo'lishi kerak.";
    }
    if (form.customPassword.trim()) {
      const pwCheck = validatePasswordStandard(form.customPassword.trim());
      if (!pwCheck.valid) errs.customPassword = pwCheck.error;
    }
    if (Object.keys(errs).length > 0) {
      setCreateErrors(errs);
      return;
    }
    setCreateErrors({});
    setCreating(true);
    try {
      const res = await receptionApi.createTeacher({
        fullName: form.fullName.trim(),
        phone: normalizeStrictUzPhone(form.phone),
        role: form.role,
        branchName: form.branchName.trim(),
        salarySharePct: shareNum,
        password: form.customPassword.trim() || undefined,
        sendSms: form.sendSms,
      });
      setCreatedResult(res);
      toast.success(res.message || 'Ustoz kabineti yaratildi', { force: true });
      setForm({
        fullName: '',
        phone: '+998 ',
        role: 'main_teacher',
        branchName: 'Asosiy filial',
        salarySharePct: '50',
        customPassword: '',
        sendSms: true,
      });
      await loadTeachers();
      outlet.triggerRefresh?.();
    } catch (err) {
      if (err?.field) setCreateErrors({ [err.field]: err.message });
      toast.error(err?.message || 'Ustoz yaratishda xatolik.');
    } finally {
      setCreating(false);
    }
  };

  const openEditModal = (t) => {
    setEditErrors({});
    setEditTarget(t);
    setEditForm({
      fullName: stripRoleParentheses(t.fullName),
      phone: t.phone ? formatUzPhoneInput(t.phone) : '',
      role: t.role || 'main_teacher',
      branchName: t.branchName || 'Asosiy filial',
      salarySharePct: String(t.salarySharePct ?? 50),
      payoutCardNumber: t.payoutCardNumber ? formatCardNumberDisplay(t.payoutCardNumber) : '',
      isActive: t.isActive !== false,
    });
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!editTarget) return;
    const errs = {};
    if (!String(editForm.fullName || '').trim() || String(editForm.fullName || '').trim().length < 2) {
      errs.fullName = "To'liq ismni kiriting.";
    }
    const rawPhone = String(editForm.phone || '').trim();
    if (rawPhone && rawPhone !== '+998' && !isValidStrictUzPhone(rawPhone)) {
      errs.phone = "Telefon +998 bilan boshlanib, 9 ta raqamdan iborat bo'lishi kerak.";
    }
    const shareNum = Number(editForm.salarySharePct);
    if (!Number.isFinite(shareNum) || shareNum < 0 || shareNum > 100) {
      errs.salarySharePct = "Ulush 0% dan 100% gacha bo'lishi kerak.";
    }
    if (Object.keys(errs).length > 0) {
      setEditErrors(errs);
      return;
    }
    setEditErrors({});
    setSavingEdit(true);
    try {
      await receptionApi.updateTeacher(editTarget.id, {
        fullName: String(editForm.fullName || '').trim(),
        phone: isValidStrictUzPhone(rawPhone) ? normalizeStrictUzPhone(rawPhone) : '',
        role: editForm.role,
        branchName: editForm.branchName,
        salarySharePct: shareNum,
        payoutCardNumber: String(editForm.payoutCardNumber || '').replace(/\D/g, '').slice(0, 16),
        isActive: editForm.isActive,
      });
      toast.success("Ustoz ma'lumotlari saqlandi", { force: true });
      setEditTarget(null);
      await loadTeachers();
      outlet.triggerRefresh?.();
    } catch (err) {
      if (err?.field) setEditErrors({ [err.field]: err.message });
      toast.error(err?.message || 'Yangilashda xatolik.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteGroup = async (group) => {
    if (!group?.id) return;
    setDeletingGroupId(group.id);
    try {
      await receptionApi.deleteGroup(group.id);
      toast.success(`${group.groupCode} guruhi o'chirildi`, { force: true });
      setConfirmDeleteGroup(null);
      await loadTeachers();
      outlet.triggerRefresh?.();
    } catch (err) {
      toast.error(err?.message || "Guruhni o'chirishda xatolik.");
    } finally {
      setDeletingGroupId('');
    }
  };

  const handleResendPassword = async (t) => {
    if (!t?.id) return;
    setResettingPwd(true);
    try {
      const res = await receptionApi.resendCredentials(t.id);
      setCreatedResult({ teacher: { ...t, fullName: stripRoleParentheses(t.fullName) }, ...res });
      setResetTarget(null);
      setCreateOpen(true);
      toast.success(res.message || 'Yangi parol yaratildi', { force: true });
    } catch (err) {
      toast.error(err?.message || 'Parol tiklashda xatolik.');
    } finally {
      setResettingPwd(false);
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
  const subStyle = (hasError = false) => ({
    background: 'var(--bg-secondary)',
    border: hasError ? '1px solid var(--danger)' : '1px solid var(--border-primary)',
    color: 'var(--text-primary)',
  });

  return (
    <div className="space-y-5 pb-8" data-testid="reception-teachers-page">
      {/* Header Bar */}
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
          Jami {teachers.length} ustoz
        </p>
        <button
          type="button"
          onClick={() => {
            setCreatedResult(null);
            setCreateErrors({});
            setCreateOpen(true);
          }}
          className="h-9 px-4 rounded-xl text-white text-xs font-semibold inline-flex items-center gap-1.5"
          style={{ background: 'var(--accent-primary)' }}
        >
          <Plus size={15} strokeWidth={2.2} />
          <span>Yangi ustoz</span>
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
            const cleanName = stripRoleParentheses(t.fullName);
            return (
              <div
                key={t.id}
                onClick={() => setSelectedTeacher(t)}
                className="rounded-2xl p-5 cursor-pointer transition-colors flex flex-col justify-between gap-4"
                style={cardStyle}
                data-testid={`teacher-card-${t.id}`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h2 className="text-[15px] font-semibold truncate">{cleanName}</h2>
                      <div className="text-xs mt-1 tabular-nums flex items-center gap-1.5 flex-wrap" style={{ color: 'var(--text-secondary)' }}>
                        <span className="font-mono font-medium" style={{ color: 'var(--accent-primary)' }}>
                          {t.displayCode}
                        </span>
                        <span>·</span>
                        <span>{t.role === 'support_teacher' ? 'Support' : 'Asosiy'}</span>
                        <span>·</span>
                        <span>{t.salarySharePct ?? 50}%</span>
                      </div>
                      {t.phone && (
                        <div className="text-xs mt-0.5 tabular-nums" style={{ color: 'var(--text-tertiary)' }}>
                          {t.phone}
                        </div>
                      )}
                    </div>
                    <ChevronRight size={16} style={{ color: 'var(--text-tertiary)' }} />
                  </div>

                  {/* Metrics */}
                  <div className="mt-4 grid grid-cols-3 gap-2">
                    <div className="rounded-xl p-2.5" style={subStyle(false)}>
                      <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                        Guruhlar
                      </div>
                      <div className="text-base font-bold tabular-nums mt-0.5">{t.groupsCount}</div>
                    </div>
                    <div className="rounded-xl p-2.5" style={subStyle(false)}>
                      <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                        Talabalar
                      </div>
                      <div className="text-base font-bold tabular-nums mt-0.5">{t.studentsCount}</div>
                    </div>
                    <div className="rounded-xl p-2.5" style={subStyle(false)}>
                      <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                        Intizom
                      </div>
                      <div
                        className="text-base font-bold tabular-nums mt-0.5"
                        style={{ color: hasDiscipline ? 'var(--text-primary)' : 'var(--text-tertiary)' }}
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
                    <span style={{ color: 'var(--text-secondary)' }}>
                      Faol: <strong style={{ color: 'var(--text-primary)' }}>{t.strongStudentsCount}</strong>
                    </span>
                    {t.riskStudentsCount > 0 && (
                      <span className="font-medium" style={{ color: 'var(--danger)' }}>
                        Xavf: {t.riskStudentsCount}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      title="Ism, ulush % va kartani tahrirlash"
                      aria-label={`${cleanName} ma'lumotlarini tahrirlash`}
                      onClick={(e) => {
                        e.stopPropagation();
                        openEditModal(t);
                      }}
                      className="w-8 h-8 rounded-lg flex items-center justify-center transition-colors"
                      style={subStyle(false)}
                    >
                      <Edit3 size={14} strokeWidth={1.75} />
                    </button>
                    <button
                      type="button"
                      title="Unutilgan parolni tiklash"
                      aria-label={`${cleanName} parolini tiklash`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setResetTarget(t);
                      }}
                      className="w-8 h-8 rounded-lg flex items-center justify-center transition-colors"
                      style={{
                        background: 'var(--accent-soft)',
                        color: 'var(--accent-primary)',
                      }}
                    >
                      <KeyRound size={14} strokeWidth={1.75} />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Teacher Detail Slide-over Drawer — z-[320] so topbar NEVER overlaps */}
      {selectedTeacher && (
        <div
          className="fixed inset-0 z-[320] bg-black/55 flex justify-end"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedTeacher(null);
          }}
        >
          <aside
            className="w-full max-w-md h-full p-5 overflow-y-auto"
            style={cardStyle}
            data-testid="teacher-detail-drawer"
          >
            <div
              className="flex items-start justify-between gap-3 pb-4"
              style={{ borderBottom: '1px solid var(--border-primary)' }}
            >
              <div className="min-w-0">
                <h2 className="text-lg font-bold truncate">
                  {stripRoleParentheses(selectedTeacher.fullName)}
                </h2>
                <p className="text-xs mt-0.5 tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                  {selectedTeacher.displayCode} · {selectedTeacher.role === 'support_teacher' ? 'Support' : 'Asosiy'} · Ulush: {selectedTeacher.salarySharePct ?? 50}%
                </p>
                {selectedTeacher.phone && (
                  <a
                    href={`tel:${selectedTeacher.phone}`}
                    className="inline-flex items-center gap-1 text-xs mt-1.5 tabular-nums"
                    style={{ color: 'var(--accent-primary)' }}
                  >
                    <Phone size={12} />
                    <span>{selectedTeacher.phone}</span>
                  </a>
                )}
                {selectedTeacher.payoutCardNumber && (
                  <div className="inline-flex items-center gap-1.5 text-xs mt-1.5 ml-3 tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                    <CreditCard size={12} />
                    <span>{formatCardNumberDisplay(selectedTeacher.payoutCardNumber)}</span>
                  </div>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => openEditModal(selectedTeacher)}
                  className="w-8 h-8 rounded-lg flex items-center justify-center"
                  style={subStyle(false)}
                  title="Tahrirlash"
                  aria-label="Ustozni tahrirlash"
                >
                  <Edit3 size={14} />
                </button>
                <button
                  type="button"
                  onClick={() => setResetTarget(selectedTeacher)}
                  className="w-8 h-8 rounded-lg flex items-center justify-center"
                  style={{ background: 'var(--accent-soft)', color: 'var(--accent-primary)' }}
                  title="Parolni tiklash"
                  aria-label="Parolni tiklash"
                >
                  <KeyRound size={14} />
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedTeacher(null)}
                  className="w-8 h-8 rounded-lg flex items-center justify-center"
                  aria-label="Yopish"
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            {/* Groups with Delete Group */}
            <div className="mt-5">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider mb-2.5">
                <Layers size={14} style={{ color: 'var(--accent-primary)' }} />
                <span>Guruhlar ({selectedTeacher.groups?.length || 0})</span>
              </div>
              {selectedTeacher.groups?.length ? (
                <div className="space-y-2">
                  {selectedTeacher.groups.map((g) => (
                    <div key={g.id} className="rounded-xl p-3" style={subStyle(false)}>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold">{g.groupCode}</span>
                        <div className="flex items-center gap-2">
                          <span className="text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                            {g.studentsCount ?? 0}/{g.maxStudents || 15}
                          </span>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteGroup(g)}
                            className="w-7 h-7 rounded-lg flex items-center justify-center"
                            style={{
                              background: 'var(--danger-soft)',
                              color: 'var(--danger)',
                            }}
                            title="Guruhni o'chirish"
                            aria-label={`${g.groupCode} guruhini o'chirish`}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>
                      <div className="text-xs mt-1 tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                        {g.level} · {g.startTime}–{g.endTime} · Xona {g.roomNumber || '—'}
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
                      style={subStyle(false)}
                    >
                      <div>
                        <span className="font-semibold">{stripRoleParentheses(s.fullName)}</span>{' '}
                        <span style={{ color: 'var(--text-secondary)' }}>({s.groupCode})</span>
                      </div>
                      <span
                        className="font-semibold tabular-nums"
                        style={{ color: s.isRisk ? 'var(--danger)' : 'var(--text-primary)' }}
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

      {/* Delete Group Confirm Modal */}
      {confirmDeleteGroup && (
        <div
          className="fixed inset-0 z-[335] bg-black/60 flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setConfirmDeleteGroup(null);
          }}
        >
          <div className="w-full max-w-sm rounded-2xl p-5 space-y-4" style={cardStyle}>
            <h3 className="text-base font-semibold">Guruhni o&apos;chirish</h3>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              <strong>{confirmDeleteGroup.groupCode}</strong> guruhini o&apos;chirishni tasdiqlaysizmi?
              Guruhdagi o&apos;quvchilar hisoblari saqlanib qoladi.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteGroup(null)}
                className="h-9 px-4 rounded-xl text-xs font-medium"
                style={subStyle(false)}
              >
                Bekor qilish
              </button>
              <button
                type="button"
                disabled={deletingGroupId === confirmDeleteGroup.id}
                onClick={() => handleDeleteGroup(confirmDeleteGroup)}
                className="h-9 px-4 rounded-xl text-white text-xs font-semibold inline-flex items-center gap-1.5"
                style={{ background: 'var(--danger)' }}
              >
                {deletingGroupId === confirmDeleteGroup.id && <Loader2 size={13} className="animate-spin" />}
                <span>O&apos;chirish</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Teacher Modal (Name, Phone, Share %, Card) */}
      {editTarget && (
        <div
          className="fixed inset-0 z-[330] bg-black/55 flex items-center justify-center p-4"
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
            <form onSubmit={handleSaveEdit} className="space-y-3.5" noValidate>
              <div>
                <label className="block text-xs font-medium mb-1">To&apos;liq ism *</label>
                <input
                  type="text"
                  value={editForm.fullName || ''}
                  onChange={(e) => {
                    setEditForm({ ...editForm, fullName: e.target.value });
                    if (editErrors.fullName) setEditErrors({ ...editErrors, fullName: '' });
                  }}
                  className="w-full h-10 px-3 rounded-xl text-sm outline-none"
                  style={subStyle(Boolean(editErrors.fullName))}
                />
                {editErrors.fullName && (
                  <p className="text-[11px] mt-1" style={{ color: 'var(--danger)' }}>
                    {editErrors.fullName}
                  </p>
                )}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Telefon</label>
                  <input
                    type="tel"
                    value={editForm.phone || ''}
                    onChange={(e) => {
                      setEditForm({ ...editForm, phone: formatUzPhoneInput(e.target.value) });
                      if (editErrors.phone) setEditErrors({ ...editErrors, phone: '' });
                    }}
                    placeholder="+998 90 123 45 67"
                    className="w-full h-10 px-3 rounded-xl text-sm tabular-nums outline-none"
                    style={subStyle(Boolean(editErrors.phone))}
                  />
                  {editErrors.phone && (
                    <p className="text-[11px] mt-1" style={{ color: 'var(--danger)' }}>
                      {editErrors.phone}
                    </p>
                  )}
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Ulush foizi (%)</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={editForm.salarySharePct ?? '50'}
                    onChange={(e) => {
                      setEditForm({ ...editForm, salarySharePct: e.target.value });
                      if (editErrors.salarySharePct) setEditErrors({ ...editErrors, salarySharePct: '' });
                    }}
                    className="w-full h-10 px-3 rounded-xl text-sm tabular-nums outline-none"
                    style={subStyle(Boolean(editErrors.salarySharePct))}
                  />
                  {editErrors.salarySharePct && (
                    <p className="text-[11px] mt-1" style={{ color: 'var(--danger)' }}>
                      {editErrors.salarySharePct}
                    </p>
                  )}
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Oylik karta raqami (ixtiyoriy)</label>
                <input
                  type="text"
                  value={editForm.payoutCardNumber || ''}
                  onChange={(e) =>
                    setEditForm({
                      ...editForm,
                      payoutCardNumber: formatCardNumberDisplay(e.target.value),
                    })
                  }
                  placeholder="8600 0000 0000 0000"
                  className="w-full h-10 px-3 rounded-xl text-sm tabular-nums outline-none"
                  style={subStyle(false)}
                />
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
                  style={subStyle(false)}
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
          className="fixed inset-0 z-[330] bg-black/55 flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setCreateOpen(false);
          }}
        >
          <div className="w-full max-w-md rounded-2xl p-5" style={cardStyle}>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-semibold">
                {createdResult ? "Kirish ma'lumotlari" : "Yangi o'qituvchi"}
              </h2>
              <button type="button" onClick={() => setCreateOpen(false)} aria-label="Yopish">
                <X size={16} />
              </button>
            </div>

            {createdResult ? (
              <div className="space-y-4">
                <div className="rounded-xl p-4 space-y-2" style={subStyle(false)}>
                  <div className="flex justify-between text-sm">
                    <span style={{ color: 'var(--text-secondary)' }}>Ustoz:</span>
                    <span className="font-semibold">
                      {stripRoleParentheses(createdResult.teacher?.fullName)}
                    </span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span style={{ color: 'var(--text-secondary)' }}>ID:</span>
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
                    style={subStyle(false)}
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
              <form onSubmit={handleCreate} className="space-y-3.5" noValidate>
                <div>
                  <label className="block text-xs font-medium mb-1">To&apos;liq ism-familiya *</label>
                  <input
                    type="text"
                    value={form.fullName}
                    onChange={(e) => {
                      setForm({ ...form, fullName: e.target.value });
                      if (createErrors.fullName) setCreateErrors({ ...createErrors, fullName: '' });
                    }}
                    placeholder="Ism Familiya"
                    className="w-full h-10 px-3 rounded-xl text-sm outline-none"
                    style={subStyle(Boolean(createErrors.fullName))}
                  />
                  {createErrors.fullName && (
                    <p className="text-[11px] mt-1" style={{ color: 'var(--danger)' }}>
                      {createErrors.fullName}
                    </p>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium mb-1">Telefon *</label>
                    <input
                      type="tel"
                      value={form.phone}
                      onChange={(e) => {
                        setForm({ ...form, phone: formatUzPhoneInput(e.target.value) });
                        if (createErrors.phone) setCreateErrors({ ...createErrors, phone: '' });
                      }}
                      placeholder="+998 90 123 45 67"
                      className="w-full h-10 px-3 rounded-xl text-sm tabular-nums outline-none"
                      style={subStyle(Boolean(createErrors.phone))}
                    />
                    {createErrors.phone && (
                      <p className="text-[11px] mt-1" style={{ color: 'var(--danger)' }}>
                        {createErrors.phone}
                      </p>
                    )}
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Ulush (%)</label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={form.salarySharePct}
                      onChange={(e) => {
                        setForm({ ...form, salarySharePct: e.target.value });
                        if (createErrors.salarySharePct) setCreateErrors({ ...createErrors, salarySharePct: '' });
                      }}
                      className="w-full h-10 px-3 rounded-xl text-sm tabular-nums outline-none"
                      style={subStyle(Boolean(createErrors.salarySharePct))}
                    />
                    {createErrors.salarySharePct && (
                      <p className="text-[11px] mt-1" style={{ color: 'var(--danger)' }}>
                        {createErrors.salarySharePct}
                      </p>
                    )}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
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
                    <label className="block text-xs font-medium mb-1">Parol (ixtiyoriy)</label>
                    <input
                      type="text"
                      value={form.customPassword}
                      onChange={(e) => {
                        setForm({ ...form, customPassword: e.target.value });
                        if (createErrors.customPassword) setCreateErrors({ ...createErrors, customPassword: '' });
                      }}
                      placeholder="8+ belgi"
                      className="w-full h-10 px-3 rounded-xl text-sm outline-none"
                      style={subStyle(Boolean(createErrors.customPassword))}
                    />
                    {createErrors.customPassword && (
                      <p className="text-[11px] mt-1" style={{ color: 'var(--danger)' }}>
                        {createErrors.customPassword}
                      </p>
                    )}
                  </div>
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
                    style={subStyle(false)}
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

      <ConfirmModal
        open={Boolean(resetTarget)}
        variant="warning"
        title="Ustoz parolini tiklaysizmi?"
        description={
          resetTarget
            ? `${stripRoleParentheses(resetTarget.fullName)} uchun yangi vaqtinchalik parol yaratiladi va avvalgi parol bekor qilinadi.`
            : ''
        }
        confirmLabel="Ha, parolni tiklash"
        loading={resettingPwd}
        onConfirm={() => handleResendPassword(resetTarget)}
        onCancel={() => setResetTarget(null)}
      />
    </div>
  );
}
