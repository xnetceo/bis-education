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
  ShieldAlert,
} from 'lucide-react';
import receptionApi from '../../services/receptionApi';
import { useToast } from '../../shared/hooks/useToast';
import Select from '../../shared/components/ui/Select';

const STATUS_TABS = [
  { id: 'all', label: 'Barchasi' },
  { id: 'excellent', label: "A'lochilar" },
  { id: 'nazorat', label: 'Nazorat' },
  { id: 'churn_risk', label: 'Ketish xavfi' },
  { id: 'red_list', label: 'Red list' },
  { id: 'hw_missing', label: 'Vazifa qarz' },
  { id: 'debtor', label: 'Qarzdorlar' },
];

const BADGE_STYLES = {
  excellent: { background: 'var(--success-soft)', color: 'var(--success)' },
  good: { background: 'var(--accent-soft)', color: 'var(--accent-primary)' },
  nazorat: { background: 'var(--warning-soft)', color: 'var(--warning)' },
  risk: { background: 'var(--danger-soft)', color: 'var(--danger)' },
  red_list: { background: 'var(--danger-soft)', color: 'var(--danger)' },
  debtor: { background: 'var(--warning-soft)', color: 'var(--warning)' },
};

function fmtShortDate(iso) {
  if (!iso) return '—';
  const s = String(iso).slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const [y, m, d] = s.split('-');
    return `${d}.${m}.${y}`;
  }
  return s;
}

export default function ReceptionStudentsPage() {
  const { toast } = useToast();
  const outlet = useOutletContext() || {};
  const [searchParams, setSearchParams] = useSearchParams();

  const [statusFilter, setStatusFilter] = useState(searchParams.get('status') || 'all');
  const [groupFilter, setGroupFilter] = useState(searchParams.get('groupId') || '');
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
      const next = new URLSearchParams(searchParams);
      next.delete('new');
      setSearchParams(next, { replace: true });
    }
    const stParam = searchParams.get('status');
    if (stParam && stParam !== statusFilter) {
      setStatusFilter(stParam);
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
      outlet.triggerRefresh?.();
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
      outlet.triggerRefresh?.();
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

  const cardStyle = {
    background: 'var(--bg-card)',
    border: '1px solid var(--border-primary)',
    color: 'var(--text-primary)',
  };
  const inputStyle = {
    background: 'var(--bg-secondary)',
    border: '1px solid var(--border-primary)',
    color: 'var(--text-primary)',
  };

  const groupOptions = [
    { value: '', label: 'Barcha guruhlar' },
    ...groups.map((g) => ({ value: g.id, label: `${g.groupCode} (${g.level})` })),
  ];

  const groupSelectOptions = [
    { value: '', label: 'Guruhsiz (keyin biriktirish)' },
    ...groups.map((g) => ({ value: g.id, label: `${g.groupCode} · ${g.mainTeacherName}` })),
  ];

  return (
    <div className="space-y-5 pb-8" data-testid="reception-students-page">
      {/* Header Action Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
          O&apos;quvchilar ro&apos;yxati, darsga kirishi, uyga vazifa, tavsif va Red list nazorati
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
          <span>Yangi o&apos;quvchi</span>
        </button>
      </div>

      {/* 7 Filter Tabs + Group Select + Search */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {STATUS_TABS.map((tab) => {
            const active = statusFilter === tab.id;
            const countVal = counts[tab.id];
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className="h-9 px-3 rounded-xl text-xs font-semibold whitespace-nowrap inline-flex items-center gap-1.5 shrink-0 transition-colors"
                style={{
                  background: active ? 'var(--accent-primary)' : 'var(--bg-card)',
                  border: active ? '1px solid var(--accent-primary)' : '1px solid var(--border-primary)',
                  color: active ? '#FFFFFF' : 'var(--text-primary)',
                }}
              >
                <span>{tab.label}</span>
                {countVal !== undefined && (
                  <span
                    className="px-1.5 py-0.5 rounded-md text-[11px] tabular-nums"
                    style={{
                      background: active ? 'rgba(255,255,255,0.2)' : 'var(--bg-secondary)',
                      color: active ? '#FFFFFF' : 'var(--text-secondary)',
                    }}
                  >
                    {countVal}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
          <Select
            value={groupFilter}
            onChange={setGroupFilter}
            options={groupOptions}
            placeholder="Barcha guruhlar"
            size="sm"
            className="min-w-[175px]"
          />
          <div className="relative flex items-center">
            <Search
              size={14}
              className="absolute left-3 pointer-events-none"
              style={{ color: 'var(--text-tertiary)' }}
            />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Ism, ID, telefon, tavsif..."
              className="h-9 pl-9 pr-3 rounded-xl text-xs w-full sm:w-56"
              style={inputStyle}
            />
          </div>
        </div>
      </div>

      {/* Students Table */}
      <div className="rounded-2xl overflow-hidden" style={cardStyle}>
        {loading ? (
          <div className="p-10 text-center text-sm" style={{ color: 'var(--text-secondary)' }}>
            Yuklanmoqda...
          </div>
        ) : students.length === 0 ? (
          <div className="p-10 text-center">
            <Users size={24} className="mx-auto mb-2" style={{ color: 'var(--text-tertiary)' }} />
            <div className="text-sm font-semibold">O&apos;quvchilar topilmadi</div>
            <p className="text-xs mt-1" style={{ color: 'var(--text-secondary)' }}>
              Yangi o&apos;quvchi qo&apos;shing yoki qidiruv filtrini o&apos;zgartiring.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[1040px]">
              <thead>
                <tr
                  className="text-[11px] font-semibold uppercase tracking-wider"
                  style={{
                    background: 'var(--bg-secondary)',
                    borderBottom: '1px solid var(--border-primary)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <th className="py-3 px-4">ID / Ism &amp; Tavsif</th>
                  <th className="py-3 px-4">Guruh / Ustoz</th>
                  <th className="py-3 px-4">Qo&apos;shilgan / Darslar</th>
                  <th className="py-3 px-4">Uyga vazifa</th>
                  <th className="py-3 px-4">Aloqa (Ota-ona)</th>
                  <th className="py-3 px-4">Holat</th>
                  <th className="py-3 px-4 text-right">Amallar</th>
                </tr>
              </thead>
              <tbody>
                {students.map((stu) => {
                  const badgeStyle = BADGE_STYLES[stu.statusCategory] || BADGE_STYLES.good;
                  return (
                    <tr
                      key={stu.id}
                      style={{ borderBottom: '1px solid var(--border-primary)' }}
                    >
                      <td className="py-3.5 px-4 max-w-[260px]">
                        <div className="flex items-center gap-1.5">
                          <span className="text-sm font-semibold truncate">{stu.fullName}</span>
                          {stu.isRedList && (
                            <ShieldAlert size={13} style={{ color: 'var(--danger)' }} title={stu.redListReason || 'Red list'} />
                          )}
                        </div>
                        <div className="text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                          {stu.displayCode} {stu.phone ? `· ${stu.phone}` : ''}
                        </div>
                        {stu.description && (
                          <div
                            className="text-[11px] mt-1 line-clamp-1"
                            style={{ color: 'var(--text-tertiary)' }}
                            title={stu.description}
                          >
                            {stu.description}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="text-sm font-medium">{stu.groupCode}</div>
                        <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                          {stu.teacherName}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-xs tabular-nums">
                        <div className="font-medium">{fmtShortDate(stu.joinedAt)}</div>
                        <div style={{ color: 'var(--text-secondary)' }}>
                          {stu.totalLessonsAttended > 0
                            ? `${stu.totalLessonsAttended} dars qatnashgan`
                            : 'Hali dars belgilanmagan'}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-xs tabular-nums">
                        {stu.homeworkPct === null || stu.homeworkPct === undefined ? (
                          <span style={{ color: 'var(--text-tertiary)' }}>—</span>
                        ) : (
                          <div>
                            <span
                              className="font-semibold"
                              style={{
                                color:
                                  stu.homeworkPct >= 80
                                    ? 'var(--success)'
                                    : stu.homeworkPct >= 50
                                      ? 'var(--warning)'
                                      : 'var(--danger)',
                              }}
                            >
                              {stu.homeworkPct}%
                            </span>
                            <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                              {stu.homeworkDoneCount}/{stu.homeworkTotalCount} vazifa
                            </div>
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-xs">
                        <div>{stu.parent?.fatherName || stu.parent?.motherName || '—'}</div>
                        <div className="tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                          {stu.parent?.fatherPhone || stu.parent?.motherPhone || '—'}
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <span
                          className="inline-flex px-2 py-0.5 rounded-md text-xs font-semibold"
                          style={badgeStyle}
                        >
                          {stu.statusLabel}
                        </span>
                        {stu.debtAmountSom > 0 && (
                          <div className="text-[11px] mt-0.5 tabular-nums" style={{ color: 'var(--danger)' }}>
                            {stu.debtAmountSom.toLocaleString('uz-UZ')} so&apos;m
                          </div>
                        )}
                        {Array.isArray(stu.riskReasons) && stu.riskReasons.length > 0 && (
                          <div
                            className="text-[10px] mt-0.5 max-w-[170px] truncate"
                            style={{ color: 'var(--text-tertiary)' }}
                            title={stu.riskReasons.join(', ')}
                          >
                            {stu.riskReasons[0]}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            title="Tahrirlash va tavsif"
                            onClick={() => {
                              setEditTarget(stu);
                              setEditForm({
                                fullName: stu.fullName,
                                phone: stu.phone,
                                fatherName: stu.parent?.fatherName || '',
                                fatherPhone: stu.parent?.fatherPhone || '',
                                motherName: stu.parent?.motherName || '',
                                motherPhone: stu.parent?.motherPhone || '',
                                description: stu.description || '',
                                isRedList: Boolean(stu.isRedList),
                                redListReason: stu.redListReason || '',
                                isActive: stu.isActive,
                              });
                            }}
                            className="h-8 px-2.5 rounded-lg text-xs inline-flex items-center gap-1"
                            style={inputStyle}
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
                            className="h-8 px-2.5 rounded-lg text-xs inline-flex items-center gap-1"
                            style={inputStyle}
                          >
                            <ArrowRightLeft size={13} />
                            <span>O&apos;tkazish</span>
                          </button>
                          <button
                            type="button"
                            title="Parolni SMS yuborish"
                            onClick={() => handleResendCredentials(stu)}
                            className="h-8 px-2.5 rounded-lg text-xs inline-flex items-center gap-1"
                            style={{
                              background: 'var(--accent-soft)',
                              color: 'var(--accent-primary)',
                            }}
                          >
                            <KeyRound size={13} />
                            <span>Parol</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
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
          <div className="w-full max-w-lg rounded-2xl p-5 my-auto" style={cardStyle}>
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
                <div className="rounded-xl p-4 space-y-2" style={inputStyle}>
                  <div className="flex items-center justify-between text-sm">
                    <span style={{ color: 'var(--text-secondary)' }}>O&apos;quvchi:</span>
                    <span className="font-semibold">{createdResult.student?.fullName}</span>
                  </div>
                  <div className="flex items-center justify-between text-sm">
                    <span style={{ color: 'var(--text-secondary)' }}>ID raqami:</span>
                    <span className="font-mono font-bold" style={{ color: 'var(--accent-primary)' }}>
                      {createdResult.credentials?.displayCode}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-sm">
                    <span style={{ color: 'var(--text-secondary)' }}>Vaqtinchalik parol:</span>
                    <span className="font-mono font-bold">{createdResult.credentials?.password}</span>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => copyCredentials(createdResult.credentials)}
                    className="h-9 px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5"
                    style={inputStyle}
                  >
                    {copiedCreds ? <Check size={14} style={{ color: 'var(--success)' }} /> : <Copy size={14} />}
                    <span>{copiedCreds ? 'Nusxalandi' : 'ID va Parolni nusxalash'}</span>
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
                      className="w-full h-10 px-3 rounded-xl text-sm"
                      style={inputStyle}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">O&apos;quvchi telefoni</label>
                    <input
                      type="tel"
                      value={form.phone}
                      onChange={(e) => setForm({ ...form, phone: e.target.value })}
                      placeholder="+998 90 123 45 67"
                      className="w-full h-10 px-3 rounded-xl text-sm"
                      style={inputStyle}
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
                      className="w-full h-10 px-3 rounded-xl text-sm"
                      style={inputStyle}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Otasining telefoni</label>
                    <input
                      type="tel"
                      value={form.fatherPhone}
                      onChange={(e) => setForm({ ...form, fatherPhone: e.target.value })}
                      placeholder="+998 90 ..."
                      className="w-full h-10 px-3 rounded-xl text-sm"
                      style={inputStyle}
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
                      className="w-full h-10 px-3 rounded-xl text-sm"
                      style={inputStyle}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Onasining telefoni</label>
                    <input
                      type="tel"
                      value={form.motherPhone}
                      onChange={(e) => setForm({ ...form, motherPhone: e.target.value })}
                      placeholder="+998 90 ..."
                      className="w-full h-10 px-3 rounded-xl text-sm"
                      style={inputStyle}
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
                      className="w-full h-10 px-3 rounded-xl text-sm"
                      style={inputStyle}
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
                    className="h-9 px-4 rounded-xl text-xs font-medium"
                    style={inputStyle}
                  >
                    Bekor qilish
                  </button>
                  <button
                    type="submit"
                    disabled={creating}
                    className="h-9 px-4 rounded-xl text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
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

      {/* Edit Student + Description + Red List Modal */}
      {editTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditTarget(null);
          }}
        >
          <div className="w-full max-w-lg rounded-2xl p-5 my-auto" style={cardStyle}>
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-base font-semibold">O&apos;quvchini tahrirlash</h2>
                <p className="text-xs mt-0.5 tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                  {editTarget.displayCode} · {editTarget.groupCode}
                </p>
              </div>
              <button type="button" onClick={() => setEditTarget(null)} aria-label="Yopish">
                <X size={16} />
              </button>
            </div>
            <form onSubmit={handleSaveEdit} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">To&apos;liq ism</label>
                  <input
                    type="text"
                    value={editForm.fullName || ''}
                    onChange={(e) => setEditForm({ ...editForm, fullName: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl text-sm"
                    style={inputStyle}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">O&apos;quvchi telefoni</label>
                  <input
                    type="tel"
                    value={editForm.phone || ''}
                    onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl text-sm"
                    style={inputStyle}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Otasi telefoni</label>
                  <input
                    type="tel"
                    value={editForm.fatherPhone || ''}
                    onChange={(e) => setEditForm({ ...editForm, fatherPhone: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl text-sm"
                    style={inputStyle}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Onasi telefoni</label>
                  <input
                    type="tel"
                    value={editForm.motherPhone || ''}
                    onChange={(e) => setEditForm({ ...editForm, motherPhone: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl text-sm"
                    style={inputStyle}
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">
                  O&apos;quvchi tavsifi (Reception va Ustoz ko&apos;radi)
                </label>
                <textarea
                  rows={3}
                  value={editForm.description || ''}
                  onChange={(e) => setEditForm({ ...editForm, description: e.target.value })}
                  placeholder="Masalan: IELTS 6.5 maqsad, darsga kechikish holati, ota-ona kelishuvi..."
                  className="w-full p-3 rounded-xl text-sm"
                  style={inputStyle}
                />
              </div>

              <div className="rounded-xl p-3 space-y-2.5" style={inputStyle}>
                <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(editForm.isRedList)}
                    onChange={(e) => setEditForm({ ...editForm, isRedList: e.target.checked })}
                  />
                  <span style={{ color: 'var(--danger)' }}>Red list (qizil ro&apos;yxat) ga kiritish</span>
                </label>
                {editForm.isRedList && (
                  <input
                    type="text"
                    value={editForm.redListReason || ''}
                    onChange={(e) => setEditForm({ ...editForm, redListReason: e.target.value })}
                    placeholder="Red list sababi (masalan: 2 oylik qarz, intizom)..."
                    className="w-full h-9 px-3 rounded-lg text-xs"
                    style={{
                      background: 'var(--bg-card)',
                      border: '1px solid var(--border-primary)',
                      color: 'var(--text-primary)',
                    }}
                  />
                )}
              </div>

              <label className="flex items-center gap-2 text-xs pt-1 cursor-pointer">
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
                  className="h-9 px-4 rounded-xl text-xs font-medium"
                  style={inputStyle}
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

      {/* Transfer Modal */}
      {transferTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setTransferTarget(null);
          }}
        >
          <div className="w-full max-w-md rounded-2xl p-5" style={cardStyle}>
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-base font-semibold">Boshqa guruhga o&apos;tkazish</h2>
                <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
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
                  placeholder="Vaqt to'g'ri kelmadi, daraja oshdi..."
                  className="w-full h-10 px-3 rounded-xl text-sm"
                  style={inputStyle}
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setTransferTarget(null)}
                  className="h-9 px-4 rounded-xl text-xs font-medium"
                  style={inputStyle}
                >
                  Bekor qilish
                </button>
                <button
                  type="submit"
                  disabled={transferring || !toGroupId}
                  className="h-9 px-4 rounded-xl text-white text-xs font-semibold disabled:opacity-50"
                  style={{ background: 'var(--accent-primary)' }}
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
          <div className="w-full max-w-sm rounded-2xl p-5 space-y-4" style={cardStyle}>
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold">Yangi kirish ma&apos;lumotlari</h2>
              <button type="button" onClick={() => setResetResult(null)} aria-label="Yopish">
                <X size={16} />
              </button>
            </div>
            <div className="rounded-xl p-4 space-y-2" style={inputStyle}>
              <div className="text-sm font-semibold">{resetResult.studentName}</div>
              <div className="flex justify-between text-xs">
                <span style={{ color: 'var(--text-secondary)' }}>ID:</span>
                <span className="font-mono font-bold" style={{ color: 'var(--accent-primary)' }}>
                  {resetResult.credentials?.displayCode}
                </span>
              </div>
              <div className="flex justify-between text-xs">
                <span style={{ color: 'var(--text-secondary)' }}>Yangi parol:</span>
                <span className="font-mono font-bold">{resetResult.credentials?.password}</span>
              </div>
            </div>
            <div className="flex justify-between gap-2">
              <button
                type="button"
                onClick={() => copyCredentials(resetResult.credentials)}
                className="h-9 px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5"
                style={inputStyle}
              >
                <Copy size={13} />
                <span>Nusxalash</span>
              </button>
              <button
                type="button"
                onClick={() => setResetResult(null)}
                className="h-9 px-4 rounded-xl text-white text-xs font-semibold"
                style={{ background: 'var(--accent-primary)' }}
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
