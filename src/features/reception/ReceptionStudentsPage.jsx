import React, { useEffect, useState, useCallback } from 'react';
import { useSearchParams, useOutletContext, useNavigate } from 'react-router-dom';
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
  CalendarCheck,
  Send,
  History,
  BadgeCheck,
  Snowflake,
  PlayCircle,
} from 'lucide-react';
import receptionApi from '../../services/receptionApi';
import { useToast } from '../../shared/hooks/useToast';
import Select from '../../shared/components/ui/Select';
import ConfirmModal from '../../shared/components/feedback/ConfirmModal';
import FreezeEnrollmentModal from '../../shared/components/FreezeEnrollmentModal';
import StudentHistoryDrawer from './StudentHistoryDrawer';
import BadgeRequestsPanel from '../badges/BadgeRequestsPanel';
import VerifiedBadge from '../../shared/components/ui/VerifiedBadge';
import {
  stripRoleParentheses,
  formatUzPhoneInput,
  isValidStrictUzPhone,
  normalizeStrictUzPhone,
  validatePasswordStandard,
  formatLevelUz,
} from '../../shared/utils/validation';

const STATUS_TABS = [
  { id: 'all', label: 'Barchasi' },
  { id: 'excellent', label: "A'lochilar" },
  { id: 'nazorat', label: 'Nazorat' },
  { id: 'churn_risk', label: 'Ketish xavfi' },
  { id: 'red_list', label: 'Red List' },
  { id: 'debtor', label: 'Qarzdorlar' },
  { id: 'tg_linked', label: 'TG ulangan' },
  { id: 'tg_unlinked', label: 'TG ulanmagan' },
];

const BADGE_STYLES = {
  excellent: { background: 'var(--accent-soft)', color: 'var(--accent-primary)' },
  good: { background: 'var(--bg-secondary)', color: 'var(--text-secondary)' },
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

function getTodayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const EMPTY_CREATE_FORM = {
  fullName: '',
  phone: '+998 ',
  fatherName: '',
  fatherPhone: '',
  motherName: '',
  motherPhone: '',
  parentTelegram: '',
  groupId: '',
  teacherId: '',
  trialDate: getTodayIso(),
  trialTime: '14:00',
  customPassword: '',
  sendSms: true,
};

export default function ReceptionStudentsPage() {
  const { toast } = useToast();
  const navigate = useNavigate();
  const outlet = useOutletContext() || {};
  const [searchParams, setSearchParams] = useSearchParams();

  const [statusFilter, setStatusFilter] = useState(
    searchParams.get('status') === 'hw_missing' ? 'red_list' : searchParams.get('status') || 'all'
  );
  const [groupFilter, setGroupFilter] = useState(searchParams.get('groupId') || '');
  const [pageTab, setPageTab] = useState(() => (searchParams.get('tab') === 'badges' ? 'badges' : 'students'));
  const [pendingBadgeCount, setPendingBadgeCount] = useState(0);
  const [query, setQuery] = useState(searchParams.get('q') || '');
  const [students, setStudents] = useState([]);
  const [counts, setCounts] = useState({});
  const [groups, setGroups] = useState([]);
  const [teachers, setTeachers] = useState([]);
  const [loading, setLoading] = useState(true);

  // Create modal — supports Trial Lesson (default!) OR Direct Enrollment
  const [createOpen, setCreateOpen] = useState(searchParams.get('new') === '1');
  const [createMode, setCreateMode] = useState('trial'); // 'trial' | 'direct'
  const [form, setForm] = useState(EMPTY_CREATE_FORM);
  const [createErrors, setCreateErrors] = useState({});
  const [creating, setCreating] = useState(false);
  const [createdResult, setCreatedResult] = useState(null);
  const [copiedCreds, setCopiedCreds] = useState(false);

  // Edit modal
  const [editTarget, setEditTarget] = useState(null);
  const [editForm, setEditForm] = useState({});
  const [editErrors, setEditErrors] = useState({});
  const [savingEdit, setSavingEdit] = useState(false);

  // Transfer modal
  const [transferTarget, setTransferTarget] = useState(null);
  const [toGroupId, setToGroupId] = useState('');
  const [transferReason, setTransferReason] = useState('');
  const [transferring, setTransferring] = useState(false);

  // Resend / custom password reset modal
  const [resetTarget, setResetTarget] = useState(null);
  const [resetCustomPwd, setResetCustomPwd] = useState('');
  const [resetChannel, setResetChannel] = useState('both');
  const [resetSaving, setResetSaving] = useState(false);

  // Parent Telegram Bot manual linking modal
  const [botTarget, setBotTarget] = useState(null);
  const [botForm, setBotForm] = useState({
    parentName: '',
    parentPhone: '+998 ',
    parentTelegram: '',
    telegramChatId: '',
  });
  const [botSaving, setBotSaving] = useState(false);

  const handleLinkParentBot = async (e) => {
    e.preventDefault();
    if (!botTarget?.id) return;
    setBotSaving(true);
    try {
      const res = await receptionApi.linkStudentParentBot(botTarget.id, {
        parentName: botForm.parentName.trim() || 'Ota-ona',
        parentPhone: botForm.parentPhone.trim(),
        parentTelegram: botForm.parentTelegram.trim(),
        telegramChatId: botForm.telegramChatId.trim(),
      });
      toast.success(res?.message || "Ota-ona Telegram botga ulandi.", { force: true });
      setBotTarget(null);
      await loadData();
      outlet.triggerRefresh?.();
    } catch (err) {
      toast.error(err?.message || "Botga ulashda xatolik yuz berdi.");
    } finally {
      setBotSaving(false);
    }
  };
  const [resetResult, setResetResult] = useState(null);
  const [historyTarget, setHistoryTarget] = useState(null);
  const [freezeTarget, setFreezeTarget] = useState(null);

  useEffect(() => {
    if (searchParams.get('new') === '1') {
      setCreateOpen(true);
      setCreateMode('trial');
      setCreateErrors({});
      setCreatedResult(null);
      const next = new URLSearchParams(searchParams);
      next.delete('new');
      setSearchParams(next, { replace: true });
    }
    const stParam = searchParams.get('status');
    if (stParam) {
      const normalized = stParam === 'hw_missing' ? 'red_list' : stParam;
      if (normalized !== statusFilter) setStatusFilter(normalized);
    }
    const qParam = searchParams.get('q');
    if (qParam !== null && qParam !== query) {
      setQuery(qParam);
    }
  }, [searchParams]);

  const loadMeta = useCallback(async () => {
    try {
      const [grpRes, teaRes] = await Promise.all([
        receptionApi.getGroups(),
        receptionApi.getTeachers().catch(() => ({ items: [] })),
      ]);
      setGroups(Array.isArray(grpRes.items) ? grpRes.items : []);
      setTeachers(Array.isArray(teaRes.items) ? teaRes.items : []);
    } catch {
      // non-fatal
    }
  }, []);

  useEffect(() => {
    loadMeta();
  }, [loadMeta, outlet.refreshTick]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const stuRes = await receptionApi.getStudents({
        status: statusFilter,
        groupId: groupFilter || undefined,
        q: query.trim() || undefined,
      });
      setStudents(Array.isArray(stuRes.items) ? stuRes.items : []);
      setCounts(stuRes.counts || {});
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

  const validatePhoneField = (val, required = false) => {
    const raw = String(val || '').trim();
    if (!raw || raw === '+998') {
      return required ? 'Telefon raqamini kiriting (+998 va 9 ta raqam).' : '';
    }
    if (!isValidStrictUzPhone(raw)) {
      return "Telefon +998 bilan boshlanib, jami 9 ta raqamdan iborat bo'lishi kerak.";
    }
    return '';
  };

  const handleCreateStudent = async (e) => {
    e.preventDefault();
    const errs = {};
    if (!form.fullName.trim() || form.fullName.trim().length < 2) {
      errs.fullName = "To'liq ism-familiyani kiriting.";
    }

    if (createMode === 'trial') {
      const spErr = validatePhoneField(form.phone, false);
      const ppErr = validatePhoneField(form.fatherPhone, false);
      if (spErr) errs.phone = spErr;
      if (ppErr) errs.fatherPhone = ppErr;
      if (!isValidStrictUzPhone(form.phone) && !isValidStrictUzPhone(form.fatherPhone)) {
        errs.phone = "O'quvchi yoki ota-ona telefonini to'liq (+998 + 9 raqam) kiriting.";
      }
      if (Object.keys(errs).length > 0) {
        setCreateErrors(errs);
        return;
      }
      setCreateErrors({});
      setCreating(true);
      try {
        await receptionApi.createTrial({
          studentName: form.fullName.trim(),
          studentPhone: isValidStrictUzPhone(form.phone) ? normalizeStrictUzPhone(form.phone) : '',
          parentName: form.fatherName.trim(),
          parentPhone: isValidStrictUzPhone(form.fatherPhone) ? normalizeStrictUzPhone(form.fatherPhone) : '',
          groupId: form.groupId || undefined,
          teacherId: form.teacherId || undefined,
          trialDate: form.trialDate || getTodayIso(),
          trialTime: form.trialTime || '14:00',
        });
        toast.success("Yangi o'quvchi sinov darsiga yozildi", { force: true });
        setForm(EMPTY_CREATE_FORM);
        setCreateOpen(false);
        outlet.triggerRefresh?.();
        navigate('/reception/trials');
      } catch (err) {
        if (err?.field) {
          setCreateErrors({ [err.field]: err.message });
        }
        toast.error(err?.message || "Sinov darsiga yozishda xatolik.");
      } finally {
        setCreating(false);
      }
      return;
    }

    // Direct enrollment validation
    const pErr = validatePhoneField(form.phone, false);
    const fErr = validatePhoneField(form.fatherPhone, false);
    const mErr = validatePhoneField(form.motherPhone, false);
    if (pErr) errs.phone = pErr;
    if (fErr) errs.fatherPhone = fErr;
    if (mErr) errs.motherPhone = mErr;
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
      const res = await receptionApi.createStudent({
        fullName: form.fullName.trim(),
        phone: isValidStrictUzPhone(form.phone) ? normalizeStrictUzPhone(form.phone) : '',
        fatherName: form.fatherName.trim(),
        fatherPhone: isValidStrictUzPhone(form.fatherPhone) ? normalizeStrictUzPhone(form.fatherPhone) : '',
        motherName: form.motherName.trim(),
        motherPhone: isValidStrictUzPhone(form.motherPhone) ? normalizeStrictUzPhone(form.motherPhone) : '',
        parentTelegram: form.parentTelegram.trim(),
        groupId: form.groupId || '',
        password: form.customPassword.trim() || undefined,
        sendSms: form.sendSms,
      });
      setCreatedResult(res);
      toast.success(res.message || "O'quvchi yaratildi", { force: true });
      setForm(EMPTY_CREATE_FORM);
      await loadData();
      outlet.triggerRefresh?.();
    } catch (err) {
      if (err?.field) setCreateErrors({ [err.field]: err.message });
      toast.error(err?.message || "O'quvchi yaratishda xatolik.");
    } finally {
      setCreating(false);
    }
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!editTarget) return;
    const errs = {};
    if (!String(editForm.fullName || '').trim() || String(editForm.fullName || '').trim().length < 2) {
      errs.fullName = "To'liq ismni kiriting.";
    }
    const pErr = validatePhoneField(editForm.phone, false);
    const fErr = validatePhoneField(editForm.fatherPhone, false);
    const mErr = validatePhoneField(editForm.motherPhone, false);
    if (pErr) errs.phone = pErr;
    if (fErr) errs.fatherPhone = fErr;
    if (mErr) errs.motherPhone = mErr;
    if (Object.keys(errs).length > 0) {
      setEditErrors(errs);
      return;
    }
    setEditErrors({});
    setSavingEdit(true);
    try {
      await receptionApi.updateStudent(editTarget.id, {
        ...editForm,
        fullName: String(editForm.fullName || '').trim(),
        phone: isValidStrictUzPhone(editForm.phone) ? normalizeStrictUzPhone(editForm.phone) : '',
        fatherPhone: isValidStrictUzPhone(editForm.fatherPhone)
          ? normalizeStrictUzPhone(editForm.fatherPhone)
          : '',
        motherPhone: isValidStrictUzPhone(editForm.motherPhone)
          ? normalizeStrictUzPhone(editForm.motherPhone)
          : '',
      });
      toast.success("O'quvchi ma'lumotlari yangilandi", { force: true });
      setEditTarget(null);
      await loadData();
      outlet.triggerRefresh?.();
    } catch (err) {
      if (err?.field) setEditErrors({ [err.field]: err.message });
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

  const handleResendCredentials = (stu) => {
    setResetCustomPwd('');
    setResetChannel('both');
    setResetTarget(stu);
  };

  const executePasswordReset = async () => {
    if (!resetTarget) return;
    if (resetCustomPwd.trim() && resetCustomPwd.trim().length < 6) {
      toast.error("Yangi parol kamida 6 ta belgidan iborat bo'lishi kerak.");
      return;
    }
    setResetSaving(true);
    try {
      const res = await receptionApi.resetUserPassword(resetTarget.id, {
        customPassword: resetCustomPwd.trim() || undefined,
        channel: resetChannel,
      });
      setResetResult({ studentName: stripRoleParentheses(resetTarget.fullName), ...res });
      setResetTarget(null);
      setResetCustomPwd('');
      toast.success(res.message || 'Yangi parol saqlandi', { force: true });
    } catch (err) {
      toast.error(err?.message || 'Parol tiklashda xatolik.');
    } finally {
      setResetSaving(false);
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
  const inputStyle = (hasError = false) => ({
    background: 'var(--bg-secondary)',
    border: hasError ? '1px solid var(--danger)' : '1px solid var(--border-primary)',
    color: 'var(--text-primary)',
  });

  const groupOptions = [
    { value: '', label: 'Barcha guruhlar' },
    ...groups
      .filter((g) => g.approvalStatus !== 'pending_approval' && g.approvalStatus !== 'rejected')
      .map((g) => ({
        value: g.id,
        label:
          g.approvalStatus === 'recruiting'
            ? `${g.groupCode} (${formatLevelUz(g.level)} · Yig'ilmoqda)`
            : `${g.groupCode} (${formatLevelUz(g.level)})`,
      })),
  ];

  const groupSelectOptions = [
    { value: '', label: 'Guruhsiz (keyin biriktirish)' },
    ...groups
      .filter((g) => g.approvalStatus !== 'pending_approval' && g.approvalStatus !== 'rejected')
      .map((g) => ({
        value: g.id,
        label:
          g.approvalStatus === 'recruiting'
            ? `${g.groupCode} · ${stripRoleParentheses(g.mainTeacherName)} (Yig'ilmoqda: ${g.studentsCount}/${g.minStudentsToLaunch || 4})`
            : `${g.groupCode} · ${stripRoleParentheses(g.mainTeacherName)} (${g.studentsCount}/${g.maxStudents || 15})`,
      })),
  ];

  const teacherSelectOptions = [
    { value: '', label: 'Ustoz tanlanmagan' },
    ...teachers.map((t) => ({
      value: t.id,
      label: `${stripRoleParentheses(t.fullName)} · ${t.displayCode}`,
    })),
  ];

  return (
    <div className="space-y-5 pb-8" data-testid="reception-students-page">
      {/* Top switcher: Students Roster vs Merit Verified Badge ("Galochka") Queue */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setPageTab('students')}
          className="h-9 px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
          style={{
            background: pageTab === 'students' ? 'var(--accent-primary)' : 'var(--bg-card)',
            border: `1px solid ${pageTab === 'students' ? 'var(--accent-primary)' : 'var(--border-primary)'}`,
            color: pageTab === 'students' ? '#FFFFFF' : 'var(--text-primary)',
          }}
        >
          <Users size={14} />
          <span>O&apos;quvchilar ro&apos;yxati</span>
        </button>
        <button
          type="button"
          onClick={() => setPageTab('badges')}
          className="h-9 px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
          style={{
            background: pageTab === 'badges' ? 'var(--accent-primary)' : 'var(--bg-card)',
            border: `1px solid ${pageTab === 'badges' ? 'var(--accent-primary)' : 'var(--border-primary)'}`,
            color: pageTab === 'badges' ? '#FFFFFF' : 'var(--text-primary)',
          }}
        >
          <BadgeCheck size={14} />
          <span>Galochka arizalari</span>
          {pendingBadgeCount > 0 && (
            <span
              className="px-1.5 py-0.5 rounded-md text-[10.5px] font-bold tabular-nums"
              style={{
                background: pageTab === 'badges' ? 'rgba(255,255,255,0.22)' : 'var(--warning-soft)',
                color: pageTab === 'badges' ? '#FFFFFF' : 'var(--warning)',
              }}
            >
              {pendingBadgeCount}
            </span>
          )}
        </button>
      </div>

      {pageTab === 'badges' ? (
        <div className="rounded-2xl p-4 sm:p-5" style={cardStyle}>
          <BadgeRequestsPanel onCountChange={setPendingBadgeCount} />
        </div>
      ) : (
        <>
      {/* Clean 2-row non-overlapping Filter Bar (fixes mobile & laptop clipping!) */}
      <div className="flex flex-col gap-3 min-w-0">
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          {STATUS_TABS.map((tab) => {
            const active = statusFilter === tab.id;
            const countVal = counts[tab.id];
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className="h-9 px-3 rounded-xl text-xs font-semibold whitespace-nowrap inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors"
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

        <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2 min-w-0">
          <div className="w-full sm:w-[230px] max-w-full min-w-0">
            <Select
              value={groupFilter}
              onChange={setGroupFilter}
              options={groupOptions}
              placeholder="Barcha guruhlar"
              size="sm"
              fullWidth
            />
          </div>
          <div className="relative flex items-center flex-1 min-w-[180px] sm:max-w-[280px]">
            <Search
              size={14}
              className="absolute left-3 pointer-events-none"
              style={{ color: 'var(--text-tertiary)' }}
            />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Ism, ID, telefon..."
              className="h-9 pl-9 pr-3 rounded-xl text-xs w-full"
              style={inputStyle(false)}
            />
          </div>
          <button
            type="button"
            onClick={() => {
              setCreatedResult(null);
              setCreateErrors({});
              setCreateMode('trial');
              setCreateOpen(true);
            }}
            className="h-9 px-3.5 rounded-xl text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 sm:ml-auto cursor-pointer"
            style={{ background: 'var(--accent-primary)' }}
          >
            <Plus size={14} strokeWidth={2.2} />
            <span>Yangi o&apos;quvchi</span>
          </button>
        </div>
      </div>

      {/* Students Table */}
      <div className="rounded-2xl overflow-hidden" style={cardStyle}>
        {loading && students.length === 0 ? (
          <div className="p-10 text-center text-sm flex items-center justify-center gap-2" style={{ color: 'var(--text-secondary)' }}>
            <Loader2 size={16} className="animate-spin" />
            <span>Yuklanmoqda...</span>
          </div>
        ) : students.length === 0 ? (
          <div className="p-10 text-center">
            <Users size={24} className="mx-auto mb-2" style={{ color: 'var(--text-tertiary)' }} />
            <div className="text-sm font-semibold">O&apos;quvchilar topilmadi</div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[980px]">
              <thead>
                <tr
                  className="text-[11px] font-semibold uppercase tracking-wider"
                  style={{
                    background: 'var(--bg-secondary)',
                    borderBottom: '1px solid var(--border-primary)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <th className="py-3 px-4">O&apos;quvchi</th>
                  <th className="py-3 px-4">Guruh / Ustoz</th>
                  <th className="py-3 px-4">Qo&apos;shilgan</th>
                  <th className="py-3 px-4">Vazifa</th>
                  <th className="py-3 px-4">Ota-ona</th>
                  <th className="py-3 px-4">Holat</th>
                  <th className="py-3 px-4 text-right">Amallar</th>
                </tr>
              </thead>
              <tbody>
                {students.map((stu) => {
                  const badgeStyle = BADGE_STYLES[stu.statusCategory] || BADGE_STYLES.good;
                  const cleanStuName = stripRoleParentheses(stu.fullName);
                  return (
                    <tr key={stu.id} style={{ borderBottom: '1px solid var(--border-primary)' }}>
                      <td className="py-3.5 px-4 max-w-[260px]">
                        <div className="flex items-center gap-1.5">
                          <span className="text-sm font-semibold truncate">{cleanStuName}</span>
                          <VerifiedBadge
                            verified={Boolean(stu.isVerifiedStudent)}
                            reason={stu.verifiedBadgeReason}
                            size={14}
                          />
                          {stu.isRedList && (
                            <ShieldAlert
                              size={13}
                              style={{ color: 'var(--danger)' }}
                              title={stu.redListReason || 'Red List'}
                            />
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
                          {stripRoleParentheses(stu.teacherName)}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-xs tabular-nums">
                        <div className="font-semibold">{fmtShortDate(stu.joinedAt)}</div>
                        <div className="flex items-center gap-1.5 flex-wrap mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                          <span title="Keldi">{stu.presentCount ?? stu.totalLessonsAttended ?? 0}✓</span>
                          {(stu.excusedCount ?? 0) > 0 && (
                            <span style={{ color: 'var(--warning)' }} title="Sababli">
                              {stu.excusedCount}s
                            </span>
                          )}
                          {(stu.unexcusedCount ?? 0) > 0 && (
                            <span style={{ color: 'var(--danger)' }} title="Besabab">
                              {stu.unexcusedCount}✗
                            </span>
                          )}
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
                                  stu.homeworkPct >= 75
                                    ? 'var(--text-primary)'
                                    : stu.homeworkPct >= 50
                                      ? 'var(--warning)'
                                      : 'var(--danger)',
                              }}
                            >
                              {stu.homeworkPct}%
                            </span>
                            <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                              {stu.homeworkDoneCount}/{stu.homeworkTotalCount}
                            </div>
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-xs">
                        <div>{stu.parent?.fatherName || stu.parent?.motherName || '—'}</div>
                        <div className="tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                          {stu.parent?.fatherPhone || stu.parent?.motherPhone || '—'}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setBotTarget(stu);
                            setBotForm({
                              parentName: stu.parent?.fatherName || stu.parent?.motherName || '',
                              parentPhone: stu.parent?.fatherPhone || stu.parent?.motherPhone || '+998 ',
                              parentTelegram: stu.parent?.telegram || '',
                              telegramChatId: stu.parent?.telegramChatId || '',
                            });
                          }}
                          className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-semibold cursor-pointer"
                          style={{
                            background: stu.parentTelegramLinked || stu.parent?.telegramChatId ? 'rgba(39,166,68,0.14)' : 'rgba(245,158,11,0.14)',
                            color: stu.parentTelegramLinked || stu.parent?.telegramChatId ? '#27a644' : '#B45309',
                          }}
                          title="Telegram bot ulanishini boshqarish"
                        >
                          <Send size={10} />
                          <span>{stu.parentTelegramLinked || stu.parent?.telegramChatId ? 'TG ulangan' : 'TG ulanmagan'}</span>
                        </button>
                      </td>
                      <td className="py-3.5 px-4">
                        <span
                          className="inline-flex px-2 py-0.5 rounded-md text-xs font-semibold"
                          style={badgeStyle}
                          title={stu.riskExplanation || (stu.riskReasons || []).join(' • ') || stu.statusLabel}
                        >
                          {stu.statusLabel}
                        </span>
                        {stu.enrollmentStatus === 'frozen' && (
                          <span
                            className="inline-flex items-center gap-1 ml-1.5 px-2 py-0.5 rounded-md text-[11px] font-semibold"
                            style={{
                              background: 'var(--bg-secondary)',
                              border: '1px solid var(--border-primary)',
                              color: 'var(--text-secondary)',
                            }}
                            title={
                              stu.pausedFrom || stu.pausedUntil
                                ? `Tanaffus: ${fmtShortDate(stu.pausedFrom)} - ${fmtShortDate(stu.pausedUntil)}`
                                : 'Muzlatilgan (Tanaffus)'
                            }
                          >
                            <Snowflake size={11} aria-hidden="true" />
                            <span>Muzlatilgan</span>
                          </span>
                        )}
                        {Array.isArray(stu.riskReasons) && stu.riskReasons.length > 0 && (
                          <div className="text-[11px] mt-0.5 max-w-[190px] leading-snug" style={{ color: 'var(--text-secondary)' }}>
                            {stu.riskReasons[0]}
                          </div>
                        )}
                        {stu.debtAmountSom > 0 && (
                          <div className="text-[11px] mt-0.5 tabular-nums" style={{ color: 'var(--danger)' }}>
                            {stu.debtAmountSom.toLocaleString('uz-UZ')} so&apos;m
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            title="Ism va ma'lumotlarni tahrirlash"
                            aria-label={`${cleanStuName} ma'lumotlarini tahrirlash`}
                            onClick={() => {
                              setEditErrors({});
                              setEditTarget(stu);
                              setEditForm({
                                fullName: cleanStuName,
                                phone: stu.phone ? formatUzPhoneInput(stu.phone) : '',
                                fatherName: stu.parent?.fatherName || '',
                                fatherPhone: stu.parent?.fatherPhone
                                  ? formatUzPhoneInput(stu.parent.fatherPhone)
                                  : '',
                                motherName: stu.parent?.motherName || '',
                                motherPhone: stu.parent?.motherPhone
                                  ? formatUzPhoneInput(stu.parent.motherPhone)
                                  : '',
                                description: stu.description || '',
                                isRedList: Boolean(stu.isRedList),
                                redListReason: stu.redListReason || '',
                                isActive: stu.isActive,
                              });
                            }}
                            className="w-8 h-8 rounded-lg flex items-center justify-center transition-colors"
                            style={inputStyle(false)}
                          >
                            <Edit3 size={14} strokeWidth={1.75} />
                          </button>
                          <button
                            type="button"
                            title="Boshqa guruhga ko'chirish"
                            aria-label={`${cleanStuName} guruhini o'zgartirish`}
                            onClick={() => {
                              setTransferTarget(stu);
                              setToGroupId('');
                              setTransferReason('');
                            }}
                            className="w-8 h-8 rounded-lg flex items-center justify-center transition-colors"
                            style={inputStyle(false)}
                          >
                            <ArrowRightLeft size={14} strokeWidth={1.75} />
                          </button>
                          <button
                            type="button"
                            title="To'liq davomat va to'lov tarixi (oylik / yillik / jami)"
                            aria-label={`${cleanStuName} tarixini ko'rish`}
                            onClick={() => setHistoryTarget({ id: stu.id, name: cleanStuName })}
                            className="w-8 h-8 rounded-lg flex items-center justify-center transition-colors cursor-pointer"
                            style={inputStyle(false)}
                          >
                            <History size={14} strokeWidth={1.75} />
                          </button>
                          {stu.enrollmentId && (
                            <button
                              type="button"
                              title={stu.enrollmentStatus === 'frozen' ? 'Tanaffusdan chiqarish' : "Tanaffusga qo'yish / Muzlatish"}
                              aria-label={
                                stu.enrollmentStatus === 'frozen'
                                  ? `${cleanStuName} tanaffusini bekor qilish`
                                  : `${cleanStuName} ni tanaffusga qo'yish`
                              }
                              onClick={() =>
                                setFreezeTarget({
                                  id: stu.enrollmentId,
                                  studentName: cleanStuName,
                                  groupName: stu.groupCode,
                                  status_tag: stu.enrollmentStatus === 'frozen' ? 'frozen' : 'active',
                                  paused_from: stu.pausedFrom || '',
                                  paused_until: stu.pausedUntil || '',
                                  pause_reason: stu.pauseReason || '',
                                  debt_amount_som: stu.debtAmountSom ?? null,
                                })
                              }
                              className="w-8 h-8 rounded-lg flex items-center justify-center transition-colors cursor-pointer"
                              style={{
                                background: stu.enrollmentStatus === 'frozen' ? 'var(--warning-soft)' : 'var(--bg-secondary)',
                                border: '1px solid var(--border-primary)',
                                color: stu.enrollmentStatus === 'frozen' ? 'var(--warning)' : 'var(--text-secondary)',
                              }}
                            >
                              {stu.enrollmentStatus === 'frozen' ? (
                                <PlayCircle size={14} strokeWidth={1.75} />
                              ) : (
                                <Snowflake size={14} strokeWidth={1.75} />
                              )}
                            </button>
                          )}
                          <button
                            type="button"
                            title="Telegram botga ota-ona ulash"
                            aria-label={`${cleanStuName} ota-onasini botga ulash`}
                            onClick={() => {
                              setBotTarget(stu);
                              const p = stu.parent || {};
                              const rawPhone = p.fatherPhone || p.motherPhone || stu.parentPhone || '';
                              setBotForm({
                                parentName: p.fatherName || p.motherName || stu.parentName || '',
                                parentPhone: rawPhone ? formatUzPhoneInput(rawPhone) : '+998 ',
                                parentTelegram: p.telegram || stu.parentTelegram || '',
                                telegramChatId: p.telegramChatId || stu.parentTelegramChatId || '',
                              });
                            }}
                            className="w-8 h-8 rounded-lg flex items-center justify-center transition-colors cursor-pointer"
                            style={{
                              background: 'var(--bg-secondary)',
                              border: '1px solid var(--border-primary)',
                              color: 'var(--accent-primary)',
                            }}
                          >
                            <Send size={13.5} strokeWidth={1.85} />
                          </button>
                          <button
                            type="button"
                            title="Unutilgan parolni tiklash"
                            aria-label={`${cleanStuName} parolini tiklash`}
                            onClick={() => handleResendCredentials(stu)}
                            className="w-8 h-8 rounded-lg flex items-center justify-center transition-colors"
                            style={{
                              background: 'var(--accent-soft)',
                              color: 'var(--accent-primary)',
                            }}
                          >
                            <KeyRound size={14} strokeWidth={1.75} />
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

      {/* Create Student / Trial Modal */}
      {createOpen && (
        <div
          className="fixed inset-0 z-[320] bg-black/55 flex items-center justify-center p-4 overflow-y-auto"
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
                <div className="rounded-xl p-4 space-y-2" style={inputStyle(false)}>
                  <div className="flex items-center justify-between text-sm">
                    <span style={{ color: 'var(--text-secondary)' }}>O&apos;quvchi:</span>
                    <span className="font-semibold">{createdResult.student?.fullName}</span>
                  </div>
                  <div className="flex items-center justify-between text-sm">
                    <span style={{ color: 'var(--text-secondary)' }}>ID:</span>
                    <span className="font-mono font-bold" style={{ color: 'var(--accent-primary)' }}>
                      {createdResult.credentials?.displayCode}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-sm">
                    <span style={{ color: 'var(--text-secondary)' }}>Parol:</span>
                    <span className="font-mono font-bold">{createdResult.credentials?.password}</span>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => copyCredentials(createdResult.credentials)}
                    className="h-9 px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5"
                    style={inputStyle(false)}
                  >
                    {copiedCreds ? <Check size={14} style={{ color: 'var(--success)' }} /> : <Copy size={14} />}
                    <span>{copiedCreds ? 'Nusxalandi' : 'Nusxalash'}</span>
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
              <form onSubmit={handleCreateStudent} className="space-y-3.5" noValidate>
                {/* Mode Switch: Sinov darsiga (default) vs Doimiy */}
                <div
                  className="grid grid-cols-2 p-1 rounded-xl gap-1"
                  style={{
                    background: 'var(--bg-secondary)',
                    border: '1px solid var(--border-primary)',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setCreateMode('trial');
                      setCreateErrors({});
                    }}
                    className="h-8 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
                    style={{
                      background: createMode === 'trial' ? 'var(--accent-primary)' : 'transparent',
                      color: createMode === 'trial' ? '#fff' : 'var(--text-secondary)',
                    }}
                  >
                    <CalendarCheck size={13} />
                    <span>Sinov darsiga yozish</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCreateMode('direct');
                      setCreateErrors({});
                    }}
                    className="h-8 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
                    style={{
                      background: createMode === 'direct' ? 'var(--accent-primary)' : 'transparent',
                      color: createMode === 'direct' ? '#fff' : 'var(--text-secondary)',
                    }}
                  >
                    <Users size={13} />
                    <span>Doimiy o&apos;quvchi</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
                      style={inputStyle(Boolean(createErrors.fullName))}
                    />
                    {createErrors.fullName && (
                      <p className="text-[11px] mt-1" style={{ color: 'var(--danger)' }}>
                        {createErrors.fullName}
                      </p>
                    )}
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">O&apos;quvchi telefoni</label>
                    <input
                      type="tel"
                      value={form.phone}
                      onChange={(e) => {
                        setForm({ ...form, phone: formatUzPhoneInput(e.target.value) });
                        if (createErrors.phone) setCreateErrors({ ...createErrors, phone: '' });
                      }}
                      placeholder="+998 90 123 45 67"
                      className="w-full h-10 px-3 rounded-xl text-sm tabular-nums outline-none"
                      style={inputStyle(Boolean(createErrors.phone))}
                    />
                    {createErrors.phone && (
                      <p className="text-[11px] mt-1" style={{ color: 'var(--danger)' }}>
                        {createErrors.phone}
                      </p>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium mb-1">
                      {createMode === 'trial' ? 'Ota-ona ismi' : 'Otasining ismi'}
                    </label>
                    <input
                      type="text"
                      value={form.fatherName}
                      onChange={(e) => setForm({ ...form, fatherName: e.target.value })}
                      className="w-full h-10 px-3 rounded-xl text-sm outline-none"
                      style={inputStyle(false)}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">
                      {createMode === 'trial' ? 'Ota-ona telefoni' : 'Otasining telefoni'}
                    </label>
                    <input
                      type="tel"
                      value={form.fatherPhone}
                      onChange={(e) => {
                        setForm({ ...form, fatherPhone: formatUzPhoneInput(e.target.value) });
                        if (createErrors.fatherPhone) setCreateErrors({ ...createErrors, fatherPhone: '' });
                      }}
                      placeholder="+998 90 123 45 67"
                      className="w-full h-10 px-3 rounded-xl text-sm tabular-nums outline-none"
                      style={inputStyle(Boolean(createErrors.fatherPhone))}
                    />
                    {createErrors.fatherPhone && (
                      <p className="text-[11px] mt-1" style={{ color: 'var(--danger)' }}>
                        {createErrors.fatherPhone}
                      </p>
                    )}
                  </div>
                </div>

                {createMode === 'trial' ? (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium mb-1">Guruh (ixtiyoriy)</label>
                        <Select
                          value={form.groupId}
                          onChange={(v) => setForm({ ...form, groupId: v })}
                          options={groupSelectOptions}
                          fullWidth
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium mb-1">Ustoz (ixtiyoriy)</label>
                        <Select
                          value={form.teacherId}
                          onChange={(v) => setForm({ ...form, teacherId: v })}
                          options={teacherSelectOptions}
                          fullWidth
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium mb-1">Sinov sanasi</label>
                        <input
                          type="date"
                          value={form.trialDate}
                          onChange={(e) => setForm({ ...form, trialDate: e.target.value })}
                          className="w-full h-10 px-3 rounded-xl text-sm"
                          style={inputStyle(false)}
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium mb-1">Vaqti</label>
                        <input
                          type="time"
                          value={form.trialTime}
                          onChange={(e) => setForm({ ...form, trialTime: e.target.value })}
                          className="w-full h-10 px-3 rounded-xl text-sm"
                          style={inputStyle(false)}
                        />
                      </div>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium mb-1">Onasining ismi</label>
                        <input
                          type="text"
                          value={form.motherName}
                          onChange={(e) => setForm({ ...form, motherName: e.target.value })}
                          className="w-full h-10 px-3 rounded-xl text-sm outline-none"
                          style={inputStyle(false)}
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium mb-1">Onasining telefoni</label>
                        <input
                          type="tel"
                          value={form.motherPhone}
                          onChange={(e) => {
                            setForm({ ...form, motherPhone: formatUzPhoneInput(e.target.value) });
                            if (createErrors.motherPhone) setCreateErrors({ ...createErrors, motherPhone: '' });
                          }}
                          placeholder="+998 90 123 45 67"
                          className="w-full h-10 px-3 rounded-xl text-sm tabular-nums outline-none"
                          style={inputStyle(Boolean(createErrors.motherPhone))}
                        />
                        {createErrors.motherPhone && (
                          <p className="text-[11px] mt-1" style={{ color: 'var(--danger)' }}>
                            {createErrors.motherPhone}
                          </p>
                        )}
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
                        <label className="block text-xs font-medium mb-1">Maxsus parol (ixtiyoriy)</label>
                        <input
                          type="text"
                          value={form.customPassword}
                          onChange={(e) => {
                            setForm({ ...form, customPassword: e.target.value });
                            if (createErrors.customPassword) {
                              setCreateErrors({ ...createErrors, customPassword: '' });
                            }
                          }}
                          placeholder="Avto yaratiladi (8+ belgi)"
                          className="w-full h-10 px-3 rounded-xl text-sm outline-none"
                          style={inputStyle(Boolean(createErrors.customPassword))}
                        />
                        {createErrors.customPassword && (
                          <p className="text-[11px] mt-1" style={{ color: 'var(--danger)' }}>
                            {createErrors.customPassword}
                          </p>
                        )}
                      </div>
                    </div>

                    <label className="flex items-center gap-2.5 text-xs cursor-pointer pt-1">
                      <input
                        type="checkbox"
                        checked={form.sendSms}
                        onChange={(e) => setForm({ ...form, sendSms: e.target.checked })}
                      />
                      <span>ID va parolni SMS orqali yuborish</span>
                    </label>
                  </>
                )}

                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setCreateOpen(false)}
                    className="h-9 px-4 rounded-xl text-xs font-medium"
                    style={inputStyle(false)}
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
                    <span>{createMode === 'trial' ? 'Sinovga yozish' : 'Yaratish'}</span>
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
          className="fixed inset-0 z-[320] bg-black/55 flex items-center justify-center p-4 overflow-y-auto"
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
            <form onSubmit={handleSaveEdit} className="space-y-3" noValidate>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
                    style={inputStyle(Boolean(editErrors.fullName))}
                  />
                  {editErrors.fullName && (
                    <p className="text-[11px] mt-1" style={{ color: 'var(--danger)' }}>
                      {editErrors.fullName}
                    </p>
                  )}
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">O&apos;quvchi telefoni</label>
                  <input
                    type="tel"
                    value={editForm.phone || ''}
                    onChange={(e) => {
                      setEditForm({ ...editForm, phone: formatUzPhoneInput(e.target.value) });
                      if (editErrors.phone) setEditErrors({ ...editErrors, phone: '' });
                    }}
                    placeholder="+998 90 123 45 67"
                    className="w-full h-10 px-3 rounded-xl text-sm tabular-nums outline-none"
                    style={inputStyle(Boolean(editErrors.phone))}
                  />
                  {editErrors.phone && (
                    <p className="text-[11px] mt-1" style={{ color: 'var(--danger)' }}>
                      {editErrors.phone}
                    </p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Otasi telefoni</label>
                  <input
                    type="tel"
                    value={editForm.fatherPhone || ''}
                    onChange={(e) => {
                      setEditForm({ ...editForm, fatherPhone: formatUzPhoneInput(e.target.value) });
                      if (editErrors.fatherPhone) setEditErrors({ ...editErrors, fatherPhone: '' });
                    }}
                    placeholder="+998 90 ..."
                    className="w-full h-10 px-3 rounded-xl text-sm tabular-nums outline-none"
                    style={inputStyle(Boolean(editErrors.fatherPhone))}
                  />
                  {editErrors.fatherPhone && (
                    <p className="text-[11px] mt-1" style={{ color: 'var(--danger)' }}>
                      {editErrors.fatherPhone}
                    </p>
                  )}
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Onasi telefoni</label>
                  <input
                    type="tel"
                    value={editForm.motherPhone || ''}
                    onChange={(e) => {
                      setEditForm({ ...editForm, motherPhone: formatUzPhoneInput(e.target.value) });
                      if (editErrors.motherPhone) setEditErrors({ ...editErrors, motherPhone: '' });
                    }}
                    placeholder="+998 90 ..."
                    className="w-full h-10 px-3 rounded-xl text-sm tabular-nums outline-none"
                    style={inputStyle(Boolean(editErrors.motherPhone))}
                  />
                  {editErrors.motherPhone && (
                    <p className="text-[11px] mt-1" style={{ color: 'var(--danger)' }}>
                      {editErrors.motherPhone}
                    </p>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Izoh / Tavsif</label>
                <textarea
                  rows={2}
                  value={editForm.description || ''}
                  onChange={(e) => setEditForm({ ...editForm, description: e.target.value })}
                  placeholder="Qo'shimcha eslatma..."
                  className="w-full p-3 rounded-xl text-sm outline-none"
                  style={inputStyle(false)}
                />
              </div>

              <div className="rounded-xl p-3 space-y-2.5" style={inputStyle(false)}>
                <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(editForm.isRedList)}
                    onChange={(e) => setEditForm({ ...editForm, isRedList: e.target.checked })}
                  />
                  <span style={{ color: 'var(--danger)' }}>Red List ga kiritish</span>
                </label>
                {editForm.isRedList && (
                  <input
                    type="text"
                    value={editForm.redListReason || ''}
                    onChange={(e) => setEditForm({ ...editForm, redListReason: e.target.value })}
                    placeholder="Sababi (masalan: vazifa bajarmadi, qarz)..."
                    className="w-full h-9 px-3 rounded-lg text-xs outline-none"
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
                  style={inputStyle(false)}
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
          className="fixed inset-0 z-[320] bg-black/55 flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setTransferTarget(null);
          }}
        >
          <div className="w-full max-w-md rounded-2xl p-5" style={cardStyle}>
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-base font-semibold">Boshqa guruhga o&apos;tkazish</h2>
                <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                  {stripRoleParentheses(transferTarget.fullName)} · {transferTarget.groupCode}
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
                    .filter(
                      (g) =>
                        g.id !== transferTarget.groupId &&
                        g.approvalStatus !== 'pending_approval' &&
                        g.approvalStatus !== 'rejected'
                    )
                    .map((g) => ({
                      value: g.id,
                      label:
                        g.approvalStatus === 'recruiting'
                          ? `${g.groupCode} · ${stripRoleParentheses(g.mainTeacherName)} (Yig'ilmoqda: ${g.studentsCount}/${g.minStudentsToLaunch || 4})`
                          : `${g.groupCode} · ${stripRoleParentheses(g.mainTeacherName)} (${g.studentsCount}/${g.maxStudents || 15})`,
                    }))}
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
                  placeholder="Vaqt qulayligi, daraja oshdi..."
                  className="w-full h-10 px-3 rounded-xl text-sm"
                  style={inputStyle(false)}
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setTransferTarget(null)}
                  className="h-9 px-4 rounded-xl text-xs font-medium"
                  style={inputStyle(false)}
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
          className="fixed inset-0 z-[320] bg-black/55 flex items-center justify-center p-4"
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
            <div className="rounded-xl p-4 space-y-2" style={inputStyle(false)}>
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
              <div className="pt-2 border-t text-[11.5px] space-y-1" style={{ borderColor: 'var(--border-primary)', color: 'var(--text-secondary)' }}>
                <div>
                  SMS holati:{' '}
                  <strong style={{ color: resetResult.sms?.deliveredLive ? '#15803d' : 'var(--warning)' }}>
                    {resetResult.sms?.deliveredLive ? 'Yuborildi' : "Yuborilmadi (provayder ulanmagan yoki telefon yo'q)"}
                  </strong>
                </div>
                <div>
                  Telegram holati:{' '}
                  <strong style={{ color: resetResult.telegram?.deliveredLive ? '#15803d' : 'var(--warning)' }}>
                    {resetResult.telegram?.deliveredLive ? 'Yuborildi' : (resetResult.telegram?.error || 'Ulanmagan')}
                  </strong>
                </div>
              </div>
            </div>
            <div className="flex justify-between gap-2">
              <button
                type="button"
                onClick={() => copyCredentials(resetResult.credentials)}
                className="h-9 px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                style={inputStyle(false)}
              >
                <Copy size={13} />
                <span>{copiedCreds ? 'Nusxalandi' : 'Nusxalash'}</span>
              </button>
              <button
                type="button"
                onClick={() => setResetResult(null)}
                className="h-9 px-4 rounded-xl text-white text-xs font-semibold cursor-pointer"
                style={{ background: 'var(--accent-primary)' }}
              >
                Yopish
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Password Reset Confirmation Modal (Custom or Auto-Generated) */}
      <ConfirmModal
        open={Boolean(resetTarget)}
        title="Parolni yangilashni tasdiqlaysizmi?"
        description={
          resetTarget
            ? `${stripRoleParentheses(resetTarget.fullName)} uchun yangi parol o'rnatiladi. Bo'sh qoldirsangiz, kuchli parol avtomatik yaratiladi.`
            : ''
        }
        confirmLabel="Parolni yangilash"
        variant="warning"
        loading={resetSaving}
        onConfirm={executePasswordReset}
        onCancel={() => setResetTarget(null)}
      >
        <div className="space-y-3">
          <div>
            <label className="block text-xs font-semibold mb-1" style={{ color: 'var(--text-secondary)' }}>
              Ixtiyoriy yangi parol (kamida 6 belgi)
            </label>
            <input
              type="text"
              value={resetCustomPwd}
              onChange={(e) => setResetCustomPwd(e.target.value)}
              placeholder="Bo'sh qoldirilsa avtomatik yaratiladi"
              className="w-full h-9 px-3 rounded-lg text-sm"
              style={inputStyle(false)}
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1" style={{ color: 'var(--text-secondary)' }}>
              Yuborish kanali
            </label>
            <div className="flex gap-2">
              {[
                { id: 'both', label: 'SMS + Telegram' },
                { id: 'sms', label: 'Faqat SMS' },
                { id: 'telegram', label: 'Faqat Telegram' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setResetChannel(opt.id)}
                  className="px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
                  style={{
                    background: resetChannel === opt.id ? 'var(--accent-primary)' : 'var(--bg-secondary)',
                    color: resetChannel === opt.id ? '#fff' : 'var(--text-primary)',
                    border: '1px solid var(--border-primary)',
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </ConfirmModal>

      {/* Link Parent Telegram Bot Modal */}
      {botTarget && (
        <div
          className="fixed inset-0 z-[330] bg-black/60 flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !botSaving) setBotTarget(null);
          }}
        >
          <div
            className="w-full max-w-md rounded-2xl overflow-hidden"
            style={{
              background: 'var(--bg-card)',
              border: '1px solid var(--border-primary)',
              color: 'var(--text-primary)',
            }}
          >
            <div
              className="px-5 py-4 flex items-center justify-between"
              style={{ borderBottom: '1px solid var(--border-primary)' }}
            >
              <div>
                <h3 className="text-sm font-semibold">Ota-onani Telegram botga ulash</h3>
                <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                  {stripRoleParentheses(botTarget.fullName)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBotTarget(null)}
                aria-label="Yopish"
                className="cursor-pointer"
              >
                <X size={16} style={{ color: 'var(--text-secondary)' }} />
              </button>
            </div>
            <form onSubmit={handleLinkParentBot} className="p-5 space-y-3.5">
              <div>
                <label className="block text-xs font-medium mb-1">Ota-ona ismi</label>
                <input
                  type="text"
                  value={botForm.parentName}
                  onChange={(e) => setBotForm((p) => ({ ...p, parentName: e.target.value }))}
                  placeholder="Masalan: Karimov Dilshod"
                  className="w-full h-10 px-3 rounded-xl text-sm outline-none"
                  style={inputStyle(false)}
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Telefon raqami *</label>
                <input
                  type="tel"
                  required
                  value={botForm.parentPhone}
                  onChange={(e) => setBotForm((p) => ({ ...p, parentPhone: formatUzPhoneInput(e.target.value) }))}
                  placeholder="+998 90 123 45 67"
                  className="w-full h-10 px-3 rounded-xl text-sm tabular-nums outline-none"
                  style={inputStyle(false)}
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Telegram @username</label>
                  <input
                    type="text"
                    value={botForm.parentTelegram}
                    onChange={(e) => setBotForm((p) => ({ ...p, parentTelegram: e.target.value }))}
                    placeholder="@ota_ona"
                    className="w-full h-10 px-3 rounded-xl text-sm outline-none"
                    style={inputStyle(false)}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Telegram Chat ID</label>
                  <input
                    type="text"
                    value={botForm.telegramChatId}
                    onChange={(e) => setBotForm((p) => ({ ...p, telegramChatId: e.target.value }))}
                    placeholder="Ixtiyoriy (avto)"
                    className="w-full h-10 px-3 rounded-xl text-sm tabular-nums outline-none"
                    style={inputStyle(false)}
                  />
                </div>
              </div>
              <p className="text-[11.5px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                Raqam saqlangach, ota-ona botga bir marta shu raqamni yuborsa davomat, to&apos;lov muddati va ustoz xabarlari avtomatik borib turadi.
              </p>
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setBotTarget(null)}
                  className="h-9 px-4 rounded-xl text-xs font-medium cursor-pointer"
                  style={inputStyle(false)}
                >
                  Bekor qilish
                </button>
                <button
                  type="submit"
                  disabled={botSaving}
                  className="h-9 px-4 rounded-xl text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  style={{ background: 'var(--accent-primary)' }}
                >
                  {botSaving && <Loader2 size={13} className="animate-spin" />}
                  <span>Ulash</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {historyTarget && (
        <StudentHistoryDrawer
          studentId={historyTarget.id}
          studentName={historyTarget.name}
          onClose={() => setHistoryTarget(null)}
        />
      )}

      {freezeTarget && (
        <FreezeEnrollmentModal
          open={Boolean(freezeTarget)}
          enrollment={freezeTarget}
          mode={freezeTarget.status_tag === 'frozen' ? 'unfreeze' : 'freeze'}
          onClose={() => setFreezeTarget(null)}
          onSuccess={() => {
            loadData();
            outlet.triggerRefresh?.();
          }}
        />
      )}
        </>
      )}
    </div>
  );
}
