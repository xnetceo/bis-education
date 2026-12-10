import React, { useEffect, useState, useCallback } from 'react';
import { useSearchParams, useOutletContext } from 'react-router-dom';
import {
  Plus,
  Search,
  Edit3,
  ArrowRightLeft,
  KeyRound,
  Copy,
  Check,
  X,
  Loader2,
  Users,
} from 'lucide-react';
import receptionApi from '../../services/receptionApi';
import { useTheme } from '../../shared/hooks/useTheme';
import { useToast } from '../../shared/hooks/useToast';
import Select from '../../shared/components/ui/Select';

const STATUS_TABS = [
  { id: 'all', label: 'Barchasi' },
  { id: 'excellent', label: "A'lochilar" },
  { id: 'nazorat', label: 'Nazorat' },
  { id: 'risk', label: 'Yomon / Xavf' },
  { id: 'debtor', label: 'Qarzdorlar' },
];

const BADGE_STYLES = {
  excellent: 'bg-emerald-500/15 text-emerald-500',
  good: 'bg-blue-500/15 text-blue-500',
  nazorat: 'bg-amber-500/15 text-amber-500',
  risk: 'bg-rose-500/15 text-rose-500',
  debtor: 'bg-orange-500/15 text-orange-500',
};

export default function ReceptionStudentsPage() {
  const { isDark } = useTheme();
  const { toast } = useToast();
  const outlet = useOutletContext() || {};
  const [searchParams, setSearchParams] = useSearchParams();

  const [statusFilter, setStatusFilter] = useState('all');
  const [groupFilter, setGroupFilter] = useState('');
  const [query, setQuery] = useState(searchParams.get('q') || '');
  const [students, setStudents] = useState([]);
  const [counts, setCounts] = useState({});
  const [groups, setGroups] = useState([]);
  const [loading, setLoading] = useState(true);

  // Create modal
  const [createOpen, setCreateOpen] = useState(searchParams.get('new') === '1');
  const [form, setForm] = useState({
    fullName: '',
    phone: '',
    fatherName: '',
    fatherPhone: '',
    motherName: '',
    motherPhone: '',
    parentTelegram: '',
    groupId: '',
    sendSms: true,
  });
  const [creating, setCreating] = useState(false);
  const [createdResult, setCreatedResult] = useState(null);
  const [copiedCreds, setCopiedCreds] = useState(false);

  // Edit modal
  const [editTarget, setEditTarget] = useState(null);
  const [editForm, setEditForm] = useState({});
  const [savingEdit, setSavingEdit] = useState(false);

  // Transfer modal
  const [transferTarget, setTransferTarget] = useState(null);
  const [toGroupId, setToGroupId] = useState('');
  const [transferReason, setTransferReason] = useState('');
  const [transferring, setTransferring] = useState(false);

  // Resend credentials modal
  const [resetResult, setResetResult] = useState(null);

  useEffect(() => {
    if (searchParams.get('new') === '1') {
      setCreateOpen(true);
      searchParams.delete('new');
      setSearchParams(searchParams, { replace: true });
    }
    const qParam = searchParams.get('q');
    if (qParam !== null && qParam !== query) {
      setQuery(qParam);
    }
  }, [searchParams]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [stuRes, grpRes] = await Promise.all([
        receptionApi.getStudents({
          status: statusFilter,
          groupId: groupFilter || undefined,
          q: query.trim() || undefined,
        }),
        receptionApi.getGroups(),
      ]);
      setStudents(Array.isArray(stuRes.items) ? stuRes.items : []);
      setCounts(stuRes.counts || {});
      setGroups(Array.isArray(grpRes.items) ? grpRes.items : []);
    } catch (err) {
      toast.error(err?.message || "O'quvchilarni yuklab bo'lmadi.");
    } finally {
      setLoading(false);
    }
  }, [statusFilter, groupFilter, query, toast]);

  useEffect(() => {
    const timer = setTimeout(loadData, 120);
    return () => clearTimeout(timer);
  }, [loadData, outlet.refreshTick]);

  const handleCreateStudent = async (e) => {
    e.preventDefault();
    if (!form.fullName.trim()) {
      toast.error("O'quvchining to'liq ismini kiriting.");
      return;
    }
    setCreating(true);
    try {
      const res = await receptionApi.createStudent(form);
      setCreatedResult(res);
      toast.success(res.message || "O'quvchi yaratildi", { force: true });
      setForm({
        fullName: '',
        phone: '',
        fatherName: '',
        fatherPhone: '',
        motherName: '',
        motherPhone: '',
        parentTelegram: '',
        groupId: '',
        sendSms: true,
      });
      await loadData();
      outlet.triggerRefresh?.();
    } catch (err) {
      toast.error(err?.message || "O'quvchi yaratishda xatolik.");
    } finally {
      setCreating(false);
    }
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!editTarget) return;
    setSavingEdit(true);
    try {
      await receptionApi.updateStudent(editTarget.id, editForm);
      toast.success("O'quvchi ma'lumotlari yangilandi", { force: true });
      setEditTarget(null);
      await loadData();
    } catch (err) {
      toast.error(err?.message || 'Yangilashda xatolik.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleTransfer = async (e) => {
    e.preventDefault();
    if (!transferTarget || !toGroupId) return;
    setTransferring(true);
    try {
      const res = await receptionApi.transferStudent(transferTarget.id, {
        fromGroupId: transferTarget.groupId,
        toGroupId,
        reason: transferReason,
      });
      toast.success(res.message || "Guruhga o'tkazildi", { force: true });
      setTransferTarget(null);
      setToGroupId('');
      setTransferReason('');
      await loadData();
    } catch (err) {
      toast.error(err?.message || "Guruhga o'tkazishda xatolik.");
    } finally {
      setTransferring(false);
    }
  };

  const handleResendCredentials = async (stu) => {
    try {
      const res = await receptionApi.resendCredentials(stu.id);
      setResetResult({ studentName: stu.fullName, ...res });
      toast.success(res.message || 'Yangi parol yuborildi', { force: true });
    } catch (err) {
      toast.error(err?.message || 'Parol yuborishda xatolik.');
    }
  };

  const copyCredentials = async (creds) => {
    if (!creds) return;
    const text = `Blue kirish:\nID: ${creds.displayCode}\nParol: ${creds.password}`;
    try {
      await navigator.clipboard?.writeText(text);
      setCopiedCreds(true);
      setTimeout(() => setCopiedCreds(false), 1800);
    } catch {
      // ignore
    }
  };

  const cardClass = isDark
    ? 'bg-[#0E1525] border-white/[0.08] text-slate-100'
    : 'bg-white border-slate-200 text-slate-900';
  const muted = isDark ? 'text-slate-400' : 'text-slate-600';
  const inputCls = isDark
    ? 'bg-[#060A14] border-white/[0.1] text-white placeholder:text-slate-400'
    : 'bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-500';

  const groupOptions = [
    { value: '', label: 'Barcha guruhlar' },
    ...groups.map((g) => ({ value: g.id, label: `${g.groupCode} (${g.level})` })),
  ];

  const groupSelectOptions = [
    { value: '', label: 'Guruhsiz (keyin biriktirish)' },
    ...groups.map((g) => ({ value: g.id, label: `${g.groupCode} · ${g.mainTeacherName}` })),
  ];

  return (
    <div className="space-y-5" data-testid="reception-students-page">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-[-0.02em]">O&apos;quvchilar</h1>
          <p className={`text-sm mt-0.5 ${muted}`}>
            Yangi o&apos;quvchi ochish, guruhga o&apos;tkazish va SMS orqali parol yuborish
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
          <span>Yangi o&apos;quvchi</span>
        </button>
      </div>

      {/* Tabs + Group Filter + Search */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {STATUS_TABS.map((tab) => {
            const active = statusFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`h-9 px-3.5 rounded-xl border text-xs font-semibold whitespace-nowrap inline-flex items-center gap-1.5 shrink-0 transition-colors ${
                  active
                    ? 'bg-[#2563EB] border-[#2563EB] text-white'
                    : isDark
                      ? 'bg-[#0E1525] border-white/[0.08] text-slate-300 hover:bg-white/[0.05]'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <span>{tab.label}</span>
                {counts[tab.id] !== undefined && (
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[11px] tabular-nums ${
                      active
                        ? 'bg-white/20 text-white'
                        : isDark
                          ? 'bg-white/[0.06] text-slate-300'
                          : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {counts[tab.id]}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <Select
            value={groupFilter}
            onChange={setGroupFilter}
            options={groupOptions}
            placeholder="Barcha guruhlar"
            size="sm"
            className="min-w-[180px]"
          />
          <div className="relative flex items-center">
            <Search size={14} className={`absolute left-3 pointer-events-none ${muted}`} />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Ism, ID yoki telefon..."
              className={`h-9 pl-9 pr-3 rounded-xl border text-xs w-full sm:w-56 ${inputCls}`}
            />
          </div>
        </div>
      </div>

      {/* Students Table */}
      <div className={`rounded-2xl border overflow-hidden ${cardClass}`}>
        {loading ? (
          <div className={`p-10 text-center text-sm ${muted}`}>Yuklanmoqda...</div>
        ) : students.length === 0 ? (
          <div className="p-10 text-center">
            <Users size={24} className={`mx-auto mb-2 ${muted}`} />
            <div className="text-sm font-semibold">O&apos;quvchilar topilmadi</div>
            <p className={`text-xs mt-1 ${muted}`}>
              Yangi o&apos;quvchi qo&apos;shing yoki qidiruv filtrini o&apos;zgartiring.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[920px]">
              <thead>
                <tr
                  className={`border-b text-[11px] font-semibold uppercase tracking-wider ${
                    isDark
                      ? 'border-white/[0.08] text-slate-400 bg-[#060A14]/60'
                      : 'border-slate-200 text-slate-500 bg-slate-50'
                  }`}
                >
                  <th className="py-3 px-4">ID / Ism</th>
                  <th className="py-3 px-4">Guruh / Ustoz</th>
                  <th className="py-3 px-4">O&apos;quvchi telefoni</th>
                  <th className="py-3 px-4">Ota-ona</th>
                  <th className="py-3 px-4">Holat</th>
                  <th className="py-3 px-4 text-right">Amallar</th>
                </tr>
              </thead>
              <tbody className={`divide-y ${isDark ? 'divide-white/[0.06]' : 'divide-slate-200/80'}`}>
                {students.map((stu) => (
                  <tr
                    key={stu.id}
                    className={isDark ? 'hover:bg-white/[0.02]' : 'hover:bg-slate-50/70'}
                  >
                    <td className="py-3.5 px-4">
                      <div className="text-sm font-semibold">{stu.fullName}</div>
                      <div className={`text-xs tabular-nums ${muted}`}>{stu.displayCode}</div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="text-sm font-medium">{stu.groupCode}</div>
                      <div className={`text-xs ${muted}`}>{stu.teacherName}</div>
                    </td>
                    <td className="py-3.5 px-4 text-xs tabular-nums">
                      {stu.phone || <span className={muted}>—</span>}
                    </td>
                    <td className="py-3.5 px-4 text-xs">
                      <div>
                        {stu.parent?.fatherName || stu.parent?.motherName || '—'}
                      </div>
                      <div className={`tabular-nums ${muted}`}>
                        {stu.parent?.fatherPhone || stu.parent?.motherPhone || '—'}
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-md text-xs font-semibold ${
                          BADGE_STYLES[stu.statusCategory] || BADGE_STYLES.good
                        }`}
                      >
                        {stu.statusLabel}
                      </span>
                      {stu.debtAmountSom > 0 && (
                        <div className="text-[11px] text-rose-500 mt-0.5 tabular-nums">
                          {stu.debtAmountSom.toLocaleString('uz-UZ')} so&apos;m
                        </div>
                      )}
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          title="Tahrirlash"
                          onClick={() => {
                            setEditTarget(stu);
                            setEditForm({
                              fullName: stu.fullName,
                              phone: stu.phone,
                              fatherName: stu.parent?.fatherName || '',
                              fatherPhone: stu.parent?.fatherPhone || '',
                              motherName: stu.parent?.motherName || '',
                              motherPhone: stu.parent?.motherPhone || '',
                              isActive: stu.isActive,
                            });
                          }}
                          className={`h-8 px-2.5 rounded-lg border text-xs inline-flex items-center gap-1 ${
                            isDark
                              ? 'border-white/[0.09] text-slate-200 hover:bg-white/[0.06]'
                              : 'border-slate-200 text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          <Edit3 size={13} />
                          <span>Tahrir</span>
                        </button>
                        <button
                          type="button"
                          title="Guruhga o'tkazish"
                          onClick={() => {
                            setTransferTarget(stu);
                            setToGroupId('');
                            setTransferReason('');
                          }}
                          className={`h-8 px-2.5 rounded-lg border text-xs inline-flex items-center gap-1 ${
                            isDark
                              ? 'border-white/[0.09] text-slate-200 hover:bg-white/[0.06]'
                              : 'border-slate-200 text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          <ArrowRightLeft size={13} />
                          <span>O&apos;tkazish</span>
                        </button>
                        <button
                          type="button"
                          title="Parolni SMS yuborish"
                          onClick={() => handleResendCredentials(stu)}
                          className={`h-8 px-2.5 rounded-lg border text-xs inline-flex items-center gap-1 ${
                            isDark
                              ? 'border-blue-500/30 text-blue-300 hover:bg-blue-500/15'
                              : 'border-blue-200 text-blue-700 hover:bg-blue-50'
                          }`}
                        >
                          <KeyRound size={13} />
                          <span>Parol SMS</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create Student Modal */}
      {createOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto"
          onClick={(e) => {
            if (e.target === e.currentTarget) setCreateOpen(false);
          }}
        >
          <div className={`w-full max-w-lg rounded-2xl border p-5 my-auto ${cardClass}`}>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-semibold">
                {createdResult ? "O'quvchi hisobi yaratildi" : "Yangi o'quvchi qo'shish"}
              </h2>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="w-8 h-8 rounded-lg flex items-center justify-center"
                aria-label="Yopish"
              >
                <X size={16} />
              </button>
            </div>

            {createdResult ? (
              <div className="space-y-4">
                <div
                  className={`rounded-xl border p-4 space-y-2 ${
                    isDark ? 'bg-[#060A14] border-white/[0.09]' : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between text-sm">
                    <span className={muted}>O&apos;quvchi:</span>
                    <span className="font-semibold">{createdResult.student?.fullName}</span>
                  </div>
                  <div className="flex items-center justify-between text-sm">
                    <span className={muted}>ID raqami:</span>
                    <span className="font-mono font-bold text-blue-500">
                      {createdResult.credentials?.displayCode}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-sm">
                    <span className={muted}>Vaqtinchalik parol:</span>
                    <span className="font-mono font-bold">
                      {createdResult.credentials?.password}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs pt-1 border-t border-white/[0.06]">
                    <span className={muted}>SMS holati:</span>
                    <span className="font-medium text-emerald-500">
                      {createdResult.sms
                        ? createdResult.sms.status === 'simulated_queued'
                          ? 'Navbatga yozildi (Simulyatsiya)'
                          : 'Yuborildi'
                        : 'SMS belgilanmagan'}
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => copyCredentials(createdResult.credentials)}
                    className={`h-9 px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 ${
                      isDark ? 'border-white/[0.1] text-slate-200' : 'border-slate-200 text-slate-700'
                    }`}
                  >
                    {copiedCreds ? <Check size={14} className="text-emerald-500" /> : <Copy size={14} />}
                    <span>{copiedCreds ? 'Nusxalandi' : 'ID va Parolni nusxalash'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCreateOpen(false)}
                    className="h-9 px-5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold"
                  >
                    Tayyor
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleCreateStudent} className="space-y-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
                    <label className="block text-xs font-medium mb-1">O&apos;quvchi telefoni</label>
                    <input
                      type="tel"
                      value={form.phone}
                      onChange={(e) => setForm({ ...form, phone: e.target.value })}
                      placeholder="+998 90 123 45 67"
                      className={`w-full h-10 px-3 rounded-xl border text-sm ${inputCls}`}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium mb-1">Otasining ismi</label>
                    <input
                      type="text"
                      value={form.fatherName}
                      onChange={(e) => setForm({ ...form, fatherName: e.target.value })}
                      className={`w-full h-10 px-3 rounded-xl border text-sm ${inputCls}`}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Otasining telefoni</label>
                    <input
                      type="tel"
                      value={form.fatherPhone}
                      onChange={(e) => setForm({ ...form, fatherPhone: e.target.value })}
                      placeholder="+998 90 ..."
                      className={`w-full h-10 px-3 rounded-xl border text-sm ${inputCls}`}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium mb-1">Onasining ismi</label>
                    <input
                      type="text"
                      value={form.motherName}
                      onChange={(e) => setForm({ ...form, motherName: e.target.value })}
                      className={`w-full h-10 px-3 rounded-xl border text-sm ${inputCls}`}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Onasining telefoni</label>
                    <input
                      type="tel"
                      value={form.motherPhone}
                      onChange={(e) => setForm({ ...form, motherPhone: e.target.value })}
                      placeholder="+998 90 ..."
                      className={`w-full h-10 px-3 rounded-xl border text-sm ${inputCls}`}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium mb-1">Guruh</label>
                    <Select
                      value={form.groupId}
                      onChange={(v) => setForm({ ...form, groupId: v })}
                      options={groupSelectOptions}
                      fullWidth
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Ota-ona Telegram</label>
                    <input
                      type="text"
                      value={form.parentTelegram}
                      onChange={(e) => setForm({ ...form, parentTelegram: e.target.value })}
                      placeholder="@username"
                      className={`w-full h-10 px-3 rounded-xl border text-sm ${inputCls}`}
                    />
                  </div>
                </div>

                <label className="flex items-center gap-2.5 text-xs cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={form.sendSms}
                    onChange={(e) => setForm({ ...form, sendSms: e.target.checked })}
                  />
                  <span>Yaratilgan ID va parolni avtomatik SMS orqali yuborish</span>
                </label>

                <div className="flex items-center justify-end gap-2 pt-2">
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
                    className="h-9 px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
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

      {/* Edit Student Modal */}
      {editTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditTarget(null);
          }}
        >
          <div className={`w-full max-w-md rounded-2xl border p-5 ${cardClass}`}>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-semibold">O&apos;quvchini tahrirlash</h2>
              <button type="button" onClick={() => setEditTarget(null)} aria-label="Yopish">
                <X size={16} />
              </button>
            </div>
            <form onSubmit={handleSaveEdit} className="space-y-3">
              <div>
                <label className="block text-xs font-medium mb-1">To&apos;liq ism</label>
                <input
                  type="text"
                  value={editForm.fullName || ''}
                  onChange={(e) => setEditForm({ ...editForm, fullName: e.target.value })}
                  className={`w-full h-10 px-3 rounded-xl border text-sm ${inputCls}`}
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">O&apos;quvchi telefoni</label>
                <input
                  type="tel"
                  value={editForm.phone || ''}
                  onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                  className={`w-full h-10 px-3 rounded-xl border text-sm ${inputCls}`}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Otasi telefoni</label>
                  <input
                    type="tel"
                    value={editForm.fatherPhone || ''}
                    onChange={(e) => setEditForm({ ...editForm, fatherPhone: e.target.value })}
                    className={`w-full h-10 px-3 rounded-xl border text-sm ${inputCls}`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Onasi telefoni</label>
                  <input
                    type="tel"
                    value={editForm.motherPhone || ''}
                    onChange={(e) => setEditForm({ ...editForm, motherPhone: e.target.value })}
                    className={`w-full h-10 px-3 rounded-xl border text-sm ${inputCls}`}
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs pt-1">
                <input
                  type="checkbox"
                  checked={Boolean(editForm.isActive)}
                  onChange={(e) => setEditForm({ ...editForm, isActive: e.target.checked })}
                />
                <span>Faol o&apos;quvchi</span>
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditTarget(null)}
                  className={`h-9 px-4 rounded-xl border text-xs font-medium ${
                    isDark ? 'border-white/[0.1] text-slate-300' : 'border-slate-200 text-slate-700'
                  }`}
                >
                  Bekor qilish
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="h-9 px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold"
                >
                  Saqlash
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Transfer Modal */}
      {transferTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setTransferTarget(null);
          }}
        >
          <div className={`w-full max-w-md rounded-2xl border p-5 ${cardClass}`}>
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-base font-semibold">Boshqa guruhga o&apos;tkazish</h2>
                <p className={`text-xs mt-0.5 ${muted}`}>
                  {transferTarget.fullName} · Hozirgi guruh: {transferTarget.groupCode}
                </p>
              </div>
              <button type="button" onClick={() => setTransferTarget(null)} aria-label="Yopish">
                <X size={16} />
              </button>
            </div>
            <form onSubmit={handleTransfer} className="space-y-4">
              <div>
                <label className="block text-xs font-medium mb-1.5">Yangi guruh</label>
                <Select
                  value={toGroupId}
                  onChange={setToGroupId}
                  options={groups
                    .filter((g) => g.id !== transferTarget.groupId)
                    .map((g) => ({ value: g.id, label: `${g.groupCode} · ${g.mainTeacherName}` }))}
                  placeholder="Guruhni tanlang..."
                  fullWidth
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1.5">Sabab</label>
                <input
                  type="text"
                  value={transferReason}
                  onChange={(e) => setTransferReason(e.target.value)}
                  placeholder="Masalan: Vaqt to'g'ri kelmadi, daraja oshdi"
                  className={`w-full h-10 px-3 rounded-xl border text-sm ${inputCls}`}
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setTransferTarget(null)}
                  className={`h-9 px-4 rounded-xl border text-xs font-medium ${
                    isDark ? 'border-white/[0.1] text-slate-300' : 'border-slate-200 text-slate-700'
                  }`}
                >
                  Bekor qilish
                </button>
                <button
                  type="submit"
                  disabled={transferring || !toGroupId}
                  className="h-9 px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold disabled:opacity-50"
                >
                  O&apos;tkazish
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Password Reset Result Modal */}
      {resetResult && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setResetResult(null);
          }}
        >
          <div className={`w-full max-w-sm rounded-2xl border p-5 space-y-4 ${cardClass}`}>
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold">Yangi kirish ma&apos;lumotlari</h2>
              <button type="button" onClick={() => setResetResult(null)} aria-label="Yopish">
                <X size={16} />
              </button>
            </div>
            <div
              className={`rounded-xl border p-4 space-y-2 ${
                isDark ? 'bg-[#060A14] border-white/[0.09]' : 'bg-slate-50 border-slate-200'
              }`}
            >
              <div className="text-sm font-semibold">{resetResult.studentName}</div>
              <div className="flex justify-between text-xs">
                <span className={muted}>ID:</span>
                <span className="font-mono font-bold text-blue-500">
                  {resetResult.credentials?.displayCode}
                </span>
              </div>
              <div className="flex justify-between text-xs">
                <span className={muted}>Yangi parol:</span>
                <span className="font-mono font-bold">{resetResult.credentials?.password}</span>
              </div>
            </div>
            <div className="flex justify-between gap-2">
              <button
                type="button"
                onClick={() => copyCredentials(resetResult.credentials)}
                className={`h-9 px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 ${
                  isDark ? 'border-white/[0.1] text-slate-200' : 'border-slate-200 text-slate-700'
                }`}
              >
                <Copy size={13} />
                <span>Nusxalash</span>
              </button>
              <button
                type="button"
                onClick={() => setResetResult(null)}
                className="h-9 px-4 rounded-xl bg-[#2563EB] text-white text-xs font-semibold"
              >
                Yopish
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
