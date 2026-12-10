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
} from 'lucide-react';
import receptionApi from '../../services/receptionApi';
import { useTheme } from '../../shared/hooks/useTheme';
import { useToast } from '../../shared/hooks/useToast';
import Select from '../../shared/components/ui/Select';

const ROLE_OPTIONS = [
  { value: 'main_teacher', label: 'Asosiy ustoz' },
  { value: 'support_teacher', label: 'Support ustoz' },
];

export default function ReceptionTeachersPage() {
  const { isDark } = useTheme();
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
    sendSms: true,
  });
  const [creating, setCreating] = useState(false);
  const [createdResult, setCreatedResult] = useState(null);
  const [copied, setCopied] = useState(false);

  const loadTeachers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await receptionApi.getTeachers();
      setTeachers(Array.isArray(res.items) ? res.items : []);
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
      const res = await receptionApi.createTeacher(form);
      setCreatedResult(res);
      toast.success(res.message || "Ustoz kabineti yaratildi", { force: true });
      setForm({
        fullName: '',
        phone: '',
        role: 'main_teacher',
        branchName: 'Asosiy filial',
        sendSms: true,
      });
      await loadTeachers();
      outlet.triggerRefresh?.();
    } catch (err) {
      toast.error(err?.message || "Ustoz yaratishda xatolik.");
    } finally {
      setCreating(false);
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

  const cardClass = isDark
    ? 'bg-[#0E1525] border-white/[0.08] text-slate-100'
    : 'bg-white border-slate-200 text-slate-900';
  const muted = isDark ? 'text-slate-400' : 'text-slate-600';
  const subBg = isDark ? 'bg-[#060A14] border-white/[0.08]' : 'bg-slate-50 border-slate-200';
  const inputCls = isDark
    ? 'bg-[#060A14] border-white/[0.1] text-white placeholder:text-slate-400'
    : 'bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-500';

  return (
    <div className="space-y-5" data-testid="reception-teachers-page">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-[-0.02em]">Ustozlar</h1>
          <p className={`text-sm mt-0.5 ${muted}`}>
            Asosiy va Support ustozlar kabinetlari, guruhlar va faollik nazorati
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setCreatedResult(null);
            setCreateOpen(true);
          }}
          className="h-9 px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold inline-flex items-center gap-1.5 self-start sm:self-auto"
        >
          <Plus size={15} strokeWidth={2.2} />
          <span>Yangi o&apos;qituvchi kabineti</span>
        </button>
      </div>

      {/* Teachers Grid */}
      {loading ? (
        <div className={`rounded-2xl border p-10 text-center text-sm ${cardClass} ${muted}`}>
          Yuklanmoqda...
        </div>
      ) : teachers.length === 0 ? (
        <div className={`rounded-2xl border p-10 text-center ${cardClass}`}>
          <GraduationCap size={26} className={`mx-auto mb-2 ${muted}`} />
          <div className="text-sm font-semibold">Ustozlar topilmadi</div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {teachers.map((t) => (
            <div
              key={t.id}
              onClick={() => setSelectedTeacher(t)}
              className={`rounded-2xl border p-5 cursor-pointer transition-colors hover:border-blue-500/45 flex flex-col justify-between gap-4 ${cardClass}`}
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="text-[15px] font-semibold truncate">{t.fullName}</h2>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                          t.role === 'support_teacher'
                            ? 'bg-sky-500/15 text-sky-500'
                            : 'bg-blue-500/15 text-blue-500'
                        }`}
                      >
                        {t.roleLabel}
                      </span>
                    </div>
                    <div className={`text-xs mt-1 tabular-nums ${muted}`}>
                      ID: {t.displayCode} · {t.phone || 'Raqamsiz'}
                    </div>
                  </div>
                  <ChevronRight size={16} className={muted} />
                </div>

                {/* Metrics */}
                <div className="mt-4 grid grid-cols-3 gap-2">
                  <div className={`rounded-xl border p-2.5 ${subBg}`}>
                    <div className={`text-[11px] ${muted}`}>Guruhlar</div>
                    <div className="text-base font-bold tabular-nums mt-0.5">{t.groupsCount}</div>
                  </div>
                  <div className={`rounded-xl border p-2.5 ${subBg}`}>
                    <div className={`text-[11px] ${muted}`}>O&apos;quvchilar</div>
                    <div className="text-base font-bold tabular-nums mt-0.5">{t.studentsCount}</div>
                  </div>
                  <div className={`rounded-xl border p-2.5 ${subBg}`}>
                    <div className={`text-[11px] ${muted}`}>Intizom</div>
                    <div className="text-base font-bold tabular-nums mt-0.5 text-emerald-500">
                      {t.disciplinePct}%
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-3 border-t border-white/[0.06] text-xs">
                <div className="flex items-center gap-3 tabular-nums">
                  <span className="text-emerald-500 font-medium">Yaxshi: {t.strongStudentsCount}</span>
                  <span className="text-rose-500 font-medium">Xavf: {t.riskStudentsCount}</span>
                  <span className={muted}>Shikoyat: {t.complaintsCount}</span>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleResendPassword(t);
                  }}
                  className="text-blue-500 hover:underline font-medium inline-flex items-center gap-1"
                >
                  <KeyRound size={12} />
                  <span>Parol SMS</span>
                </button>
              </div>
            </div>
          ))}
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
          <aside className={`w-full max-w-md h-full border-l p-5 overflow-y-auto ${cardClass}`}>
            <div className="flex items-start justify-between gap-3 pb-4 border-b border-white/[0.08]">
              <div>
                <h2 className="text-lg font-bold">{selectedTeacher.fullName}</h2>
                <p className={`text-xs mt-0.5 ${muted}`}>
                  {selectedTeacher.roleLabel} · ID: {selectedTeacher.displayCode}
                </p>
                {selectedTeacher.phone && (
                  <a
                    href={`tel:${selectedTeacher.phone}`}
                    className="inline-flex items-center gap-1 text-xs text-blue-500 mt-1.5"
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

            {/* Groups */}
            <div className="mt-5">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider mb-2.5">
                <Layers size={14} className="text-blue-500" />
                <span>Biriktirilgan guruhlar ({selectedTeacher.groups?.length || 0})</span>
              </div>
              {selectedTeacher.groups?.length ? (
                <div className="space-y-2">
                  {selectedTeacher.groups.map((g) => (
                    <div key={g.id} className={`rounded-xl border p-3 ${subBg}`}>
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-semibold">{g.groupCode}</span>
                        <span className={`text-xs tabular-nums ${muted}`}>
                          {g.startTime}–{g.endTime}
                        </span>
                      </div>
                      <div className={`text-xs mt-1 ${muted}`}>
                        {g.level} · {g.scheduleLabel} · Xona {g.roomNumber}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className={`text-xs ${muted}`}>Guruhlar biriktirilmagan.</p>
              )}
            </div>

            {/* Students */}
            <div className="mt-6">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider mb-2.5">
                <Users size={14} className="text-blue-500" />
                <span>O&apos;quvchilar ({selectedTeacher.students?.length || 0})</span>
              </div>
              {selectedTeacher.students?.length ? (
                <div className="space-y-1.5">
                  {selectedTeacher.students.map((s) => (
                    <div
                      key={`${s.id}_${s.groupCode}`}
                      className={`rounded-xl border px-3 py-2 flex items-center justify-between text-xs ${subBg}`}
                    >
                      <div>
                        <span className="font-semibold">{s.fullName}</span>{' '}
                        <span className={muted}>({s.groupCode})</span>
                      </div>
                      <span
                        className={`font-semibold tabular-nums ${
                          s.isRisk ? 'text-rose-500' : 'text-emerald-500'
                        }`}
                      >
                        {s.ratingPct}%
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className={`text-xs ${muted}`}>O&apos;quvchilar hali yo&apos;q.</p>
              )}
            </div>
          </aside>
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
          <div className={`w-full max-w-md rounded-2xl border p-5 ${cardClass}`}>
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
                <div className={`rounded-xl border p-4 space-y-2 ${subBg}`}>
                  <div className="flex justify-between text-sm">
                    <span className={muted}>Ustoz:</span>
                    <span className="font-semibold">{createdResult.teacher?.fullName}</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className={muted}>ID raqami:</span>
                    <span className="font-mono font-bold text-blue-500">
                      {createdResult.credentials?.displayCode}
                    </span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className={muted}>Parol:</span>
                    <span className="font-mono font-bold">{createdResult.credentials?.password}</span>
                  </div>
                </div>
                <div className="flex justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => copyCreds(createdResult.credentials)}
                    className={`h-9 px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 ${
                      isDark ? 'border-white/[0.1] text-slate-200' : 'border-slate-200 text-slate-700'
                    }`}
                  >
                    {copied ? <Check size={13} className="text-emerald-500" /> : <Copy size={13} />}
                    <span>{copied ? 'Nusxalandi' : 'Nusxalash'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCreateOpen(false)}
                    className="h-9 px-5 rounded-xl bg-[#2563EB] text-white text-xs font-semibold"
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
                    className={`w-full h-10 px-3 rounded-xl border text-sm ${inputCls}`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Telefon raqami *</label>
                  <input
                    type="tel"
                    required
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    placeholder="+998 90 123 45 67"
                    className={`w-full h-10 px-3 rounded-xl border text-sm ${inputCls}`}
                  />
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
                    className={`w-full h-10 px-3 rounded-xl border text-sm ${inputCls}`}
                  />
                </div>
                <label className="flex items-center gap-2 text-xs pt-1">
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
                    className={`h-9 px-4 rounded-xl border text-xs font-medium ${
                      isDark ? 'border-white/[0.1] text-slate-300' : 'border-slate-200 text-slate-700'
                    }`}
                  >
                    Bekor qilish
                  </button>
                  <button
                    type="submit"
                    disabled={creating}
                    className="h-9 px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold inline-flex items-center gap-1.5"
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
