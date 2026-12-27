import React, { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  CalendarOff,
  Ticket,
  ArrowLeftRight,
  ListChecks,
  Mic,
  MessageSquarePlus,
  RefreshCw,
  Loader2,
  Plus,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Info,
  X,
  EyeOff,
  Send,
} from 'lucide-react';
import { resolveApiUrl } from '../../shared/utils/apiBase';
import Select from '../../shared/components/ui/Select';

function authHeaders() {
  const token =
    typeof window !== 'undefined' ? localStorage.getItem('bis_access_token') || '' : '';
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

function getTodayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

function fmtDate(iso) {
  if (!iso) return '—';
  const s = String(iso).slice(0, 10);
  const p = s.split('-');
  if (p.length !== 3) return s;
  return `${p[2]}.${p[1]}.${p[0]}`;
}

function fmtDateTime(iso) {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('uz-UZ', {
      timeZone: 'Asia/Tashkent',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return String(iso).slice(0, 16);
  }
}

async function fetchJson(path, options = {}) {
  const res = await fetch(resolveApiUrl(path), {
    ...options,
    headers: authHeaders(),
  });
  const data = await res.json().catch(() => null);
  return { ok: res.ok && data?.ok !== false, status: res.status, data };
}

const TABS = [
  { id: 'holidays', label: "Ta'til kunlari", icon: CalendarOff },
  { id: 'makeup', label: 'Qoplash (Make-up)', icon: Ticket },
  { id: 'substitutions', label: 'Ustoz almashish', icon: ArrowLeftRight },
  { id: 'waitlist', label: 'Placement navbat', icon: ListChecks },
  { id: 'audio', label: 'Audio tekshiruv', icon: Mic },
  { id: 'feedback', label: 'Fikr yuborish', icon: MessageSquarePlus },
];

const TAB_IDS = new Set(TABS.map((t) => t.id));

const WAITLIST_STATUS_OPTIONS = [
  { value: 'waiting', label: 'Navbatda' },
  { value: 'hold_active', label: '24 soatlik band' },
  { value: 'contacted', label: "Bog'lanildi" },
  { value: 'enrolled', label: 'Guruhga qabul qilindi' },
  { value: 'expired', label: "Muddati o'tgan" },
  { value: 'cancelled', label: 'Bekor qilindi' },
];

const AUDIO_DECISION_OPTIONS = [
  { value: 'approved', label: "Tasdiqlandi (guruhga yo'naltirish)" },
  { value: 'adjusted_level', label: 'Darajasi moslashtirildi' },
  { value: 'foundation_track', label: "Boshlang'ich mustahkam poydevor guruhi" },
  { value: 'rejected', label: 'Keyinroq qayta topshirish' },
];

const LEVEL_OPTIONS = [
  { value: 'A1_beginner', label: 'Beginner (A1)' },
  { value: 'A2_elementary', label: 'Elementary (A2)' },
  { value: 'B1_pre_intermediate', label: 'Pre-Intermediate (B1)' },
  { value: 'B1_plus_intermediate', label: 'Intermediate (B1+)' },
  { value: 'B2_upper_intermediate', label: 'Upper-Intermediate (B2)' },
  { value: 'C1_advanced', label: 'Advanced (C1)' },
  { value: 'IELTS_band_7_plus', label: 'IELTS 7.0+' },
];

const FEEDBACK_CATEGORIES = [
  { value: 'suggestion', label: 'Yangi taklif' },
  { value: 'teaching', label: "O'qitish sifati" },
  { value: 'schedule', label: 'Dars jadvali' },
  { value: 'facility', label: 'Sharoit va jihozlar' },
  { value: 'finance', label: 'Moliya masalalari' },
  { value: 'service', label: 'Xizmat va qabulxona' },
  { value: 'complaint', label: 'Etiroz / Muammo' },
  { value: 'general', label: 'Umumiy' },
];

function fmtWaitlistStatus(status) {
  const s = String(status || '').toLowerCase();
  if (s === 'hold_active' || s === 'hold_24h' || s === 'seat_hold_24h') return '24 soatlik band';
  if (s === 'contacted') return "Bog'lanildi";
  if (s === 'enrolled') return 'Qabul qilindi';
  if (s === 'expired') return "Muddati o'tgan";
  if (s === 'cancelled' || s === 'canceled') return 'Bekor qilindi';
  if (s === 'foundation_track') return "Boshlang'ich mustahkam poydevor guruhi";
  if (s === 'auto_waitlist' || s === 'waiting') return 'Navbatda';
  return status || 'Navbatda';
}

function fmtAudioStatus(status) {
  const s = String(status || '').toLowerCase();
  if (s === 'pending' || !s) return 'Kutilmoqda';
  if (s === 'approved') return 'Tasdiqlandi';
  if (s === 'adjusted_level') return 'Darajasi moslashtirildi';
  if (s === 'foundation_track') return "Poydevor guruhiga tavsiya";
  if (s === 'rejected') return 'Qayta topshirishga';
  return status;
}

function SurfaceCard({ children, className = '' }) {
  return (
    <div
      className={`rounded-2xl p-4 sm:p-5 ${className}`}
      style={{
        background: 'var(--bg-card)',
        border: '1px solid var(--border-primary)',
        color: 'var(--text-primary)',
      }}
    >
      {children}
    </div>
  );
}

function StatusNotice({ notice, onClose }) {
  if (!notice?.text) return null;
  const isError = notice.tone === 'error';
  const isSuccess = notice.tone === 'success';
  return (
    <div
      role={isError ? 'alert' : 'status'}
      aria-live="polite"
      className="rounded-xl px-4 py-3 flex items-start justify-between gap-3 text-xs"
      style={{
        background: isError
          ? 'var(--danger-soft)'
          : isSuccess
            ? 'var(--success-soft)'
            : 'var(--bg-secondary)',
        border: '1px solid var(--border-primary)',
        color: isError ? 'var(--danger)' : isSuccess ? 'var(--success)' : 'var(--text-primary)',
      }}
    >
      <div className="flex items-start gap-2 min-w-0">
        {isError ? (
          <AlertCircle size={15} className="shrink-0 mt-0.5" aria-hidden="true" />
        ) : isSuccess ? (
          <CheckCircle2 size={15} className="shrink-0 mt-0.5" aria-hidden="true" />
        ) : (
          <Info size={15} className="shrink-0 mt-0.5" aria-hidden="true" />
        )}
        <span className="leading-relaxed break-words">{notice.text}</span>
      </div>
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          aria-label="Xabarni yopish"
          className="p-0.5 rounded cursor-pointer shrink-0"
          style={{ color: 'var(--text-secondary)' }}
        >
          <X size={14} />
        </button>
      )}
    </div>
  );
}

function EmptyState({ icon: Icon, title, description }) {
  return (
    <div
      className="rounded-xl p-8 text-center space-y-2"
      style={{
        background: 'var(--bg-secondary)',
        border: '1px dashed var(--border-secondary)',
      }}
    >
      {Icon && (
        <div
          className="w-10 h-10 rounded-xl mx-auto flex items-center justify-center"
          style={{
            background: 'var(--bg-card)',
            border: '1px solid var(--border-primary)',
            color: 'var(--text-secondary)',
          }}
          aria-hidden="true"
        >
          <Icon size={18} />
        </div>
      )}
      <div className="text-sm font-semibold">{title}</div>
      {description && (
        <p className="text-xs max-w-md mx-auto leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
          {description}
        </p>
      )}
    </div>
  );
}

function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  confirmTone = 'primary',
  busy = false,
  onCancel,
  onConfirm,
  children,
}) {
  const titleId = useId();
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape' && !busy) onCancel?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, busy, onCancel]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[1700] bg-black/60 flex items-center justify-center p-4 overscroll-contain"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onCancel?.();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
    >
      <div
        className="w-full max-w-md rounded-2xl p-5 space-y-4 max-h-[90vh] overflow-y-auto overscroll-contain"
        style={{
          background: 'var(--bg-card)',
          border: '1px solid var(--border-primary)',
          color: 'var(--text-primary)',
          boxShadow: 'var(--shadow-lg)',
        }}
      >
        <div className="flex items-start justify-between gap-2">
          <h3 id={titleId} className="text-[15px] font-bold">
            {title}
          </h3>
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            aria-label="Yopish"
            className="w-8 h-8 rounded-lg inline-flex items-center justify-center cursor-pointer disabled:opacity-50"
            style={{
              background: 'var(--bg-secondary)',
              border: '1px solid var(--border-primary)',
              color: 'var(--text-secondary)',
            }}
          >
            <X size={15} />
          </button>
        </div>
        {description && (
          <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            {description}
          </p>
        )}
        {children}
        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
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
            onClick={onConfirm}
            disabled={busy}
            className="h-9 px-4 rounded-lg text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            style={{
              background: confirmTone === 'danger' ? 'var(--danger)' : 'var(--accent-primary)',
            }}
          >
            {busy && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}
            <span>{confirmLabel}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export default function ReceptionOpsExtPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = TAB_IDS.has(searchParams.get('tab')) ? searchParams.get('tab') : 'holidays';
  const [activeTab, setActiveTab] = useState(initialTab);
  const [notice, setNotice] = useState(null);

  const selectTab = (tabId) => {
    setActiveTab(tabId);
    setNotice(null);
    const next = new URLSearchParams(searchParams);
    next.set('tab', tabId);
    setSearchParams(next, { replace: true });
  };

  // Real reference catalogs for Select dropdowns
  const [students, setStudents] = useState([]);
  const [teachers, setTeachers] = useState([]);
  const [groups, setGroups] = useState([]);

  const loadRefs = useCallback(async () => {
    try {
      const [sRes, tRes, gRes] = await Promise.all([
        fetchJson('/api/reception/students'),
        fetchJson('/api/reception/teachers'),
        fetchJson('/api/reception/groups'),
      ]);
      const sList = Array.isArray(sRes.data?.items)
        ? sRes.data.items
        : Array.isArray(sRes.data?.students)
          ? sRes.data.students
          : [];
      const tList = Array.isArray(tRes.data?.items)
        ? tRes.data.items
        : Array.isArray(tRes.data?.teachers)
          ? tRes.data.teachers
          : [];
      const gList = Array.isArray(gRes.data?.items)
        ? gRes.data.items
        : Array.isArray(gRes.data?.groups)
          ? gRes.data.groups
          : [];
      setStudents(sList);
      setTeachers(tList);
      setGroups(gList);
    } catch {
      // refs optional; forms gracefully show empty options
    }
  }, []);

  useEffect(() => {
    loadRefs();
  }, [loadRefs]);

  const studentOptions = useMemo(
    () =>
      students.map((s) => ({
        value: String(s.id || s.user_id || s.student_id || ''),
        label: s.fullName || s.full_name || s.name || "O'quvchi",
        description: s.displayCode || s.display_code || s.phone || '',
      })).filter((o) => o.value),
    [students]
  );

  const teacherOptions = useMemo(
    () =>
      teachers.map((t) => ({
        value: String(t.id || t.user_id || t.teacher_id || ''),
        label: t.fullName || t.full_name || t.name || 'Ustoz',
        description: t.phone || t.displayCode || t.display_code || '',
      })).filter((o) => o.value),
    [teachers]
  );

  const groupOptions = useMemo(
    () =>
      groups.map((g) => ({
        value: String(g.id || g.group_id || ''),
        label: g.groupCode || g.group_code || g.name || 'Guruh',
        description: g.level || '',
      })).filter((o) => o.value),
    [groups]
  );

  // --- Tab 1: Holidays ---
  const [holidays, setHolidays] = useState([]);
  const [holidaysLoading, setHolidaysLoading] = useState(false);
  const [holidaysError, setHolidaysError] = useState('');
  const [holidayForm, setHolidayForm] = useState({ date: getTodayIso(), title: '', note: '' });
  const [holidaySaving, setHolidaySaving] = useState(false);
  const [deleteHolidayTarget, setDeleteHolidayTarget] = useState(null);
  const [holidayDeleting, setHolidayDeleting] = useState(false);

  const loadHolidays = useCallback(async () => {
    setHolidaysLoading(true);
    setHolidaysError('');
    try {
      const res = await fetchJson('/api/ops/holidays');
      if (!res.ok) {
        setHolidays([]);
        setHolidaysError(res.data?.error || "Ta'til kunlarini yuklab bo'lmadi.");
        return;
      }
      setHolidays(
        Array.isArray(res.data?.items)
          ? res.data.items
          : Array.isArray(res.data?.holidays)
            ? res.data.holidays
            : []
      );
    } catch {
      setHolidays([]);
      setHolidaysError("Server bilan aloqa o'rnatilmadi.");
    } finally {
      setHolidaysLoading(false);
    }
  }, []);

  const handleAddHoliday = async (e) => {
    e.preventDefault();
    if (!holidayForm.date || !holidayForm.title.trim()) {
      setNotice({ tone: 'error', text: "Sana va ta'til nomini kiriting." });
      return;
    }
    setHolidaySaving(true);
    setNotice(null);
    try {
      const res = await fetchJson('/api/ops/holidays', {
        method: 'POST',
        body: JSON.stringify({
          holidayDate: holidayForm.date,
          holidayTitle: holidayForm.title.trim(),
          notes: holidayForm.note.trim(),
        }),
      });
      if (!res.ok) {
        setNotice({ tone: 'error', text: res.data?.error || "Ta'til kunini qo'shib bo'lmadi." });
        return;
      }
      setNotice({ tone: 'success', text: res.data?.message || "Ta'til kuni saqlandi." });
      setHolidayForm({ date: getTodayIso(), title: '', note: '' });
      loadHolidays();
    } catch {
      setNotice({ tone: 'error', text: "Server bilan aloqa o'rnatilmadi." });
    } finally {
      setHolidaySaving(false);
    }
  };

  const handleConfirmDeleteHoliday = async () => {
    if (!deleteHolidayTarget) return;
    setHolidayDeleting(true);
    setNotice(null);
    try {
      const res = await fetchJson(
        `/api/ops/holidays/${encodeURIComponent(deleteHolidayTarget.date || deleteHolidayTarget.id)}`,
        { method: 'DELETE' }
      );
      if (!res.ok) {
        setNotice({ tone: 'error', text: res.data?.error || "O'chirib bo'lmadi." });
        return;
      }
      setNotice({ tone: 'success', text: res.data?.message || "Ta'til kuni o'chirildi." });
      setDeleteHolidayTarget(null);
      loadHolidays();
    } catch {
      setNotice({ tone: 'error', text: "Server bilan aloqa o'rnatilmadi." });
    } finally {
      setHolidayDeleting(false);
    }
  };

  // --- Tab 2: Make-up Tokens ---
  const [tokens, setTokens] = useState([]);
  const [tokensLoading, setTokensLoading] = useState(false);
  const [tokensError, setTokensError] = useState('');
  const [tokenForm, setTokenForm] = useState({
    studentId: '',
    groupId: '',
    reason: '',
    expiresAt: '',
  });
  const [tokenSaving, setTokenSaving] = useState(false);
  const [redeemTarget, setRedeemTarget] = useState(null);
  const [redeeming, setRedeeming] = useState(false);

  const loadTokens = useCallback(async () => {
    setTokensLoading(true);
    setTokensError('');
    try {
      const res = await fetchJson('/api/ops/makeup-tokens');
      if (!res.ok) {
        setTokens([]);
        setTokensError(res.data?.error || "Qoplash tokenlarini yuklab bo'lmadi.");
        return;
      }
      setTokens(
        Array.isArray(res.data?.items)
          ? res.data.items
          : Array.isArray(res.data?.tokens)
            ? res.data.tokens
            : []
      );
    } catch {
      setTokens([]);
      setTokensError("Server bilan aloqa o'rnatilmadi.");
    } finally {
      setTokensLoading(false);
    }
  }, []);

  const handleCreateToken = async (e) => {
    e.preventDefault();
    if (!tokenForm.studentId) {
      setNotice({ tone: 'error', text: "O'quvchini tanlang." });
      return;
    }
    setTokenSaving(true);
    setNotice(null);
    try {
      const res = await fetchJson('/api/ops/makeup-tokens', {
        method: 'POST',
        body: JSON.stringify({
          studentId: tokenForm.studentId,
          originGroupId: tokenForm.groupId || undefined,
          reason: tokenForm.reason.trim(),
          expiresAt: tokenForm.expiresAt || undefined,
        }),
      });
      if (!res.ok) {
        setNotice({ tone: 'error', text: res.data?.error || "Token yaratib bo'lmadi." });
        return;
      }
      setNotice({ tone: 'success', text: res.data?.message || "Qoplash tokeni yaratildi." });
      setTokenForm({ studentId: '', groupId: '', reason: '', expiresAt: '' });
      loadTokens();
    } catch {
      setNotice({ tone: 'error', text: "Server bilan aloqa o'rnatilmadi." });
    } finally {
      setTokenSaving(false);
    }
  };

  const handleRedeemToken = async () => {
    if (!redeemTarget) return;
    setRedeeming(true);
    setNotice(null);
    try {
      const res = await fetchJson(
        `/api/ops/makeup-tokens/${encodeURIComponent(redeemTarget.id)}/redeem`,
        { method: 'POST', body: JSON.stringify({}) }
      );
      if (!res.ok) {
        setNotice({ tone: 'error', text: res.data?.error || "Tokenni ishlatib bo'lmadi." });
        return;
      }
      setNotice({ tone: 'success', text: res.data?.message || "Qoplash darsi tasdiqlandi." });
      setRedeemTarget(null);
      loadTokens();
    } catch {
      setNotice({ tone: 'error', text: "Server bilan aloqa o'rnatilmadi." });
    } finally {
      setRedeeming(false);
    }
  };

  // --- Tab 3: Substitutions ---
  const [subs, setSubs] = useState([]);
  const [subsLoading, setSubsLoading] = useState(false);
  const [subsError, setSubsError] = useState('');
  const [subForm, setSubForm] = useState({
    groupId: '',
    originalTeacherId: '',
    substituteTeacherId: '',
    lessonDate: getTodayIso(),
    reason: '',
  });
  const [subSaving, setSubSaving] = useState(false);

  const loadSubs = useCallback(async () => {
    setSubsLoading(true);
    setSubsError('');
    try {
      const res = await fetchJson('/api/ops/substitutions');
      if (!res.ok) {
        setSubs([]);
        setSubsError(res.data?.error || "Almashishlar ro'yxatini yuklab bo'lmadi.");
        return;
      }
      setSubs(
        Array.isArray(res.data?.items)
          ? res.data.items
          : Array.isArray(res.data?.substitutions)
            ? res.data.substitutions
            : []
      );
    } catch {
      setSubs([]);
      setSubsError("Server bilan aloqa o'rnatilmadi.");
    } finally {
      setSubsLoading(false);
    }
  }, []);

  const handleCreateSub = async (e) => {
    e.preventDefault();
    if (!subForm.groupId || !subForm.originalTeacherId || !subForm.substituteTeacherId) {
      setNotice({ tone: 'error', text: "Guruh, asosiy ustoz va o'rinbosar ustozni tanlang." });
      return;
    }
    if (subForm.originalTeacherId === subForm.substituteTeacherId) {
      setNotice({ tone: 'error', text: "O'rinbosar ustoz boshqa shaxs bo'lishi kerak." });
      return;
    }
    if (subForm.reason.trim().length < 3) {
      setNotice({ tone: 'error', text: "Sabab kamida 3 ta belgidan iborat bo'lishi kerak." });
      return;
    }
    setSubSaving(true);
    setNotice(null);
    try {
      const res = await fetchJson('/api/ops/substitutions', {
        method: 'POST',
        body: JSON.stringify({
          groupId: subForm.groupId,
          group_id: subForm.groupId,
          originalTeacherId: subForm.originalTeacherId,
          original_teacher_id: subForm.originalTeacherId,
          substituteTeacherId: subForm.substituteTeacherId,
          substitute_teacher_id: subForm.substituteTeacherId,
          lessonDate: subForm.lessonDate,
          lesson_date: subForm.lessonDate,
          reason: subForm.reason.trim(),
        }),
      });
      if (!res.ok) {
        setNotice({ tone: 'error', text: res.data?.error || "Almashishni saqlab bo'lmadi." });
        return;
      }
      setNotice({ tone: 'success', text: res.data?.message || "Ustoz almashishi saqlandi." });
      setSubForm({
        groupId: '',
        originalTeacherId: '',
        substituteTeacherId: '',
        lessonDate: getTodayIso(),
        reason: '',
      });
      loadSubs();
    } catch {
      setNotice({ tone: 'error', text: "Server bilan aloqa o'rnatilmadi." });
    } finally {
      setSubSaving(false);
    }
  };

  // --- Tab 4: Placement Waitlist ---
  const [waitlist, setWaitlist] = useState([]);
  const [waitlistLoading, setWaitlistLoading] = useState(false);
  const [waitlistError, setWaitlistError] = useState('');
  const [waitlistStatusTarget, setWaitlistStatusTarget] = useState(null);
  const [waitlistNextStatus, setWaitlistNextStatus] = useState('contacted');
  const [waitlistNote, setWaitlistNote] = useState('');
  const [waitlistSaving, setWaitlistSaving] = useState(false);

  const loadWaitlist = useCallback(async () => {
    setWaitlistLoading(true);
    setWaitlistError('');
    try {
      const res = await fetchJson('/api/reception/placement-waitlist');
      if (!res.ok) {
        setWaitlist([]);
        setWaitlistError(res.data?.error || "Placement navbatini yuklab bo'lmadi.");
        return;
      }
      setWaitlist(
        Array.isArray(res.data?.items)
          ? res.data.items
          : Array.isArray(res.data?.waitlist)
            ? res.data.waitlist
            : []
      );
    } catch {
      setWaitlist([]);
      setWaitlistError("Server bilan aloqa o'rnatilmadi.");
    } finally {
      setWaitlistLoading(false);
    }
  }, []);

  const handleUpdateWaitlistStatus = async () => {
    if (!waitlistStatusTarget) return;
    setWaitlistSaving(true);
    setNotice(null);
    try {
      const res = await fetchJson(
        `/api/reception/placement-waitlist/${encodeURIComponent(waitlistStatusTarget.id)}/status`,
        {
          method: 'POST',
          body: JSON.stringify({
            status: waitlistNextStatus,
            notes: waitlistNote.trim() || undefined,
          }),
        }
      );
      if (!res.ok) {
        setNotice({ tone: 'error', text: res.data?.error || "Holatni yangilab bo'lmadi." });
        return;
      }
      setNotice({ tone: 'success', text: res.data?.message || "Navbat holati yangilandi." });
      setWaitlistStatusTarget(null);
      setWaitlistNote('');
      loadWaitlist();
    } catch {
      setNotice({ tone: 'error', text: "Server bilan aloqa o'rnatilmadi." });
    } finally {
      setWaitlistSaving(false);
    }
  };

  // --- Tab 5: Placement Audio Reviews ---
  const [audioReviews, setAudioReviews] = useState([]);
  const [audioLoading, setAudioLoading] = useState(false);
  const [audioError, setAudioError] = useState('');
  const [audioTarget, setAudioTarget] = useState(null);
  const [audioDecision, setAudioDecision] = useState('approved');
  const [audioLevel, setAudioLevel] = useState('A2_elementary');
  const [audioNote, setAudioNote] = useState('');
  const [audioSaving, setAudioSaving] = useState(false);

  const loadAudioReviews = useCallback(async () => {
    setAudioLoading(true);
    setAudioError('');
    try {
      const res = await fetchJson('/api/teacher/placement-audio-reviews');
      if (!res.ok) {
        setAudioReviews([]);
        setAudioError(res.data?.error || "Audio tekshiruvlarni yuklab bo'lmadi.");
        return;
      }
      setAudioReviews(
        Array.isArray(res.data?.items)
          ? res.data.items
          : Array.isArray(res.data?.reviews)
            ? res.data.reviews
            : []
      );
    } catch {
      setAudioReviews([]);
      setAudioError("Server bilan aloqa o'rnatilmadi.");
    } finally {
      setAudioLoading(false);
    }
  }, []);

  const handleSubmitAudioDecision = async () => {
    if (!audioTarget) return;
    setAudioSaving(true);
    setNotice(null);
    try {
      const res = await fetchJson(
        `/api/teacher/placement-audio-reviews/${encodeURIComponent(audioTarget.id)}/decide`,
        {
          method: 'POST',
          body: JSON.stringify({
            decision: audioDecision,
            decidedLevel: audioLevel,
            notes: audioNote.trim() || undefined,
          }),
        }
      );
      if (!res.ok) {
        setNotice({ tone: 'error', text: res.data?.error || "Qarorni saqlab bo'lmadi." });
        return;
      }
      setNotice({ tone: 'success', text: res.data?.message || "Audio tekshiruv qarori saqlandi." });
      setAudioTarget(null);
      setAudioNote('');
      loadAudioReviews();
    } catch {
      setNotice({ tone: 'error', text: "Server bilan aloqa o'rnatilmadi." });
    } finally {
      setAudioSaving(false);
    }
  };

  // --- Tab 6: Feedback Submission ---
  const [fbCategory, setFbCategory] = useState('suggestion');
  const [fbMessage, setFbMessage] = useState('');
  const [fbAnon, setFbAnon] = useState(true);
  const [fbSending, setFbSending] = useState(false);

  const handleSendFeedback = async (e) => {
    e.preventDefault();
    if (fbMessage.trim().length < 5) {
      setNotice({ tone: 'error', text: "Fikr kamida 5 ta belgidan iborat bo'lishi kerak." });
      return;
    }
    setFbSending(true);
    setNotice(null);
    try {
      const res = await fetchJson('/api/ops/feedback', {
        method: 'POST',
        body: JSON.stringify({
          category: fbCategory,
          message: fbMessage.trim(),
          isAnonymous: fbAnon,
          is_anonymous: fbAnon,
        }),
      });
      if (!res.ok) {
        setNotice({ tone: 'error', text: res.data?.error || "Fikrni yuborib bo'lmadi." });
        return;
      }
      setNotice({
        tone: 'success',
        text:
          res.data?.message ||
          (fbAnon
            ? "Anonim fikringiz rahbariyatga yuborildi."
            : "Fikringiz rahbariyatga yuborildi."),
      });
      setFbMessage('');
    } catch {
      setNotice({ tone: 'error', text: "Server bilan aloqa o'rnatilmadi." });
    } finally {
      setFbSending(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'holidays') loadHolidays();
    if (activeTab === 'makeup') loadTokens();
    if (activeTab === 'substitutions') loadSubs();
    if (activeTab === 'waitlist') loadWaitlist();
    if (activeTab === 'audio') loadAudioReviews();
  }, [activeTab, loadHolidays, loadTokens, loadSubs, loadWaitlist, loadAudioReviews]);

  const handleRefreshActive = () => {
    if (activeTab === 'holidays') loadHolidays();
    if (activeTab === 'makeup') loadTokens();
    if (activeTab === 'substitutions') loadSubs();
    if (activeTab === 'waitlist') loadWaitlist();
    if (activeTab === 'audio') loadAudioReviews();
    if (activeTab === 'feedback') loadRefs();
  };

  const activeLoading =
    (activeTab === 'holidays' && holidaysLoading) ||
    (activeTab === 'makeup' && tokensLoading) ||
    (activeTab === 'substitutions' && subsLoading) ||
    (activeTab === 'waitlist' && waitlistLoading) ||
    (activeTab === 'audio' && audioLoading);

  return (
    <div className="space-y-5" data-testid="reception-ops-ext-page">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs sm:text-[13px]" style={{ color: 'var(--text-secondary)' }}>
          Ta&apos;til kunlari, qoplash tokenlari, ustoz almashishi, placement navbat va fikrlar.
        </p>
        <button
          type="button"
          onClick={handleRefreshActive}
          disabled={activeLoading}
          className="h-9 px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 transition-colors shrink-0"
          style={{
            background: 'var(--bg-card)',
            border: '1px solid var(--border-primary)',
            color: 'var(--text-primary)',
          }}
        >
          <RefreshCw size={14} className={activeLoading ? 'animate-spin' : ''} aria-hidden="true" />
          <span>Yangilash</span>
        </button>
      </div>

      <div
        role="tablist"
        aria-label="Amaliyot bo'limlari"
        className="flex items-center gap-1.5 overflow-x-auto pb-1 -mx-1 px-1"
      >
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => selectTab(t.id)}
              data-testid={`reception-ops-tab-${t.id}`}
              className="h-9 px-3.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              style={{
                background: active ? 'var(--accent-primary)' : 'var(--bg-card)',
                border: `1px solid ${active ? 'var(--accent-primary)' : 'var(--border-primary)'}`,
                color: active ? '#FFFFFF' : 'var(--text-secondary)',
              }}
            >
              <Icon size={14} strokeWidth={1.75} aria-hidden="true" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      <StatusNotice notice={notice} onClose={() => setNotice(null)} />

      {/* ==================== TAB 1: HOLIDAYS ==================== */}
      {activeTab === 'holidays' && (
        <div className="space-y-4">
          <SurfaceCard className="space-y-3">
            <h2 className="text-[15px] font-bold">Ta&apos;til kuni qo&apos;shish</h2>
            <form onSubmit={handleAddHoliday} className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
              <div className="space-y-1">
                <label htmlFor="holiday-date" className="block text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  Sana
                </label>
                <input
                  id="holiday-date"
                  type="date"
                  required
                  value={holidayForm.date}
                  onChange={(e) => setHolidayForm((p) => ({ ...p, date: e.target.value }))}
                  className="w-full h-9 px-3 rounded-lg text-xs outline-none focus-visible:ring-2"
                  style={{
                    background: 'var(--bg-secondary)',
                    border: '1px solid var(--border-primary)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="holiday-title" className="block text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  Nomi
                </label>
                <input
                  id="holiday-title"
                  type="text"
                  required
                  value={holidayForm.title}
                  onChange={(e) => setHolidayForm((p) => ({ ...p, title: e.target.value }))}
                  placeholder="Masalan: Navro'z bayrami…"
                  className="w-full h-9 px-3 rounded-lg text-xs outline-none focus-visible:ring-2"
                  style={{
                    background: 'var(--bg-secondary)',
                    border: '1px solid var(--border-primary)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="holiday-note" className="block text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  Izoh (ixtiyoriy)
                </label>
                <input
                  id="holiday-note"
                  type="text"
                  value={holidayForm.note}
                  onChange={(e) => setHolidayForm((p) => ({ ...p, note: e.target.value }))}
                  placeholder="Darslar ko'chiriladi…"
                  className="w-full h-9 px-3 rounded-lg text-xs outline-none focus-visible:ring-2"
                  style={{
                    background: 'var(--bg-secondary)',
                    border: '1px solid var(--border-primary)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>
              <button
                type="submit"
                disabled={holidaySaving}
                className="h-9 px-4 rounded-lg text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                style={{ background: 'var(--accent-primary)' }}
              >
                {holidaySaving ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
                <span>Qo&apos;shish</span>
              </button>
            </form>
          </SurfaceCard>

          <SurfaceCard className="space-y-3">
            <h3 className="text-sm font-bold">Belgilangan ta&apos;til kunlari</h3>
            {holidaysLoading && holidays.length === 0 ? (
              <div className="py-10 text-center text-xs">
                <Loader2 size={16} className="animate-spin inline mr-2" /> Yuklanmoqda…
              </div>
            ) : holidaysError ? (
              <EmptyState icon={AlertCircle} title="Yuklab bo'lmadi" description={holidaysError} />
            ) : holidays.length === 0 ? (
              <EmptyState
                icon={CalendarOff}
                title="Ta'til kunlari kiritilmagan"
                description="Markaz dam olish kunlari qo'shilganda shu yerda ko'rinadi."
              />
            ) : (
              <div className="divide-y" style={{ borderColor: 'var(--border-primary)' }}>
                {holidays.map((h) => {
                  const title = h.holidayTitle || h.title || h.name || "Ta'til kuni";
                  const date = h.holidayDate || h.holiday_date || h.date;
                  const noteText = h.notes || h.note || '';
                  return (
                    <div key={h.id || date} className="py-3 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-xs font-semibold">{title}</div>
                        <div className="text-[11px] tabular-nums mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                          {fmtDate(date)}{noteText ? ` · ${noteText}` : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setDeleteHolidayTarget({ id: h.id, title, date })}
                        aria-label={`${title} kunini o'chirish`}
                        className="h-8 px-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
                        style={{
                          background: 'var(--danger-soft)',
                          color: 'var(--danger)',
                          border: '1px solid var(--border-primary)',
                        }}
                      >
                        <Trash2 size={13} aria-hidden="true" />
                        <span className="hidden sm:inline">O&apos;chirish</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </SurfaceCard>
        </div>
      )}

      {/* ==================== TAB 2: MAKE-UP TOKENS ==================== */}
      {activeTab === 'makeup' && (
        <div className="space-y-4">
          <SurfaceCard className="space-y-3">
            <h2 className="text-[15px] font-bold">Yangi qoplash (Make-up) tokeni berish</h2>
            <form onSubmit={handleCreateToken} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
              <div className="space-y-1">
                <span className="block text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  O&apos;quvchi
                </span>
                <Select
                  value={tokenForm.studentId}
                  onChange={(val) => setTokenForm((p) => ({ ...p, studentId: val }))}
                  options={studentOptions}
                  placeholder="O'quvchini tanlang…"
                  searchable
                  fullWidth
                  size="sm"
                  ariaLabel="O'quvchi"
                />
              </div>
              <div className="space-y-1">
                <span className="block text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  Guruh (ixtiyoriy)
                </span>
                <Select
                  value={tokenForm.groupId}
                  onChange={(val) => setTokenForm((p) => ({ ...p, groupId: val }))}
                  options={[{ value: '', label: 'Tanlanmagan' }, ...groupOptions]}
                  placeholder="Guruhni tanlang…"
                  searchable
                  fullWidth
                  size="sm"
                  ariaLabel="Guruh"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="makeup-expires" className="block text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  Amal qilish muddati
                </label>
                <input
                  id="makeup-expires"
                  type="date"
                  value={tokenForm.expiresAt}
                  onChange={(e) => setTokenForm((p) => ({ ...p, expiresAt: e.target.value }))}
                  className="w-full h-9 px-3 rounded-lg text-xs outline-none focus-visible:ring-2"
                  style={{
                    background: 'var(--bg-secondary)',
                    border: '1px solid var(--border-primary)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="makeup-reason" className="block text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  Sabab
                </label>
                <input
                  id="makeup-reason"
                  type="text"
                  value={tokenForm.reason}
                  onChange={(e) => setTokenForm((p) => ({ ...p, reason: e.target.value }))}
                  placeholder="Uzrli qoldirilgan dars…"
                  className="w-full h-9 px-3 rounded-lg text-xs outline-none focus-visible:ring-2"
                  style={{
                    background: 'var(--bg-secondary)',
                    border: '1px solid var(--border-primary)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>
              <div className="sm:col-span-2 lg:col-span-4 flex justify-end">
                <button
                  type="submit"
                  disabled={tokenSaving}
                  className="h-9 px-4 rounded-lg text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  style={{ background: 'var(--accent-primary)' }}
                >
                  {tokenSaving ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
                  <span>Token berish</span>
                </button>
              </div>
            </form>
          </SurfaceCard>

          <SurfaceCard className="space-y-3">
            <h3 className="text-sm font-bold">Qoplash tokenlari</h3>
            {tokensLoading && tokens.length === 0 ? (
              <div className="py-10 text-center text-xs">
                <Loader2 size={16} className="animate-spin inline mr-2" /> Yuklanmoqda…
              </div>
            ) : tokensError ? (
              <EmptyState icon={AlertCircle} title="Yuklab bo'lmadi" description={tokensError} />
            ) : tokens.length === 0 ? (
              <EmptyState
                icon={Ticket}
                title="Tokenlar yo'q"
                description="Uzrli dars qoldirgan o'quvchilarga qoplash tokeni berilganda shu yerda ko'rinadi."
              />
            ) : (
              <div className="divide-y" style={{ borderColor: 'var(--border-primary)' }}>
                {tokens.map((tok) => {
                  const st = String(tok.status || '').toLowerCase();
                  const isUsed = st === 'redeemed' || st === 'used' || Boolean(tok.redeemedAt || tok.redeemed_at);
                  const isExpired = st === 'expired';
                  const studentName =
                    tok.studentName || tok.student_name || "O'quvchi";
                  const groupCode = tok.originGroupCode || tok.groupCode || tok.group_code || '';
                  return (
                    <div key={tok.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-xs font-semibold">
                          {studentName}
                          {groupCode ? ` · ${groupCode}` : ''}
                        </div>
                        <div className="text-[11px] mt-0.5 tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                          {tok.reason || 'Sabab yozilmagan'}
                          {(tok.expiresAt || tok.expires_at) ? ` · Muddat: ${fmtDate(tok.expiresAt || tok.expires_at)}` : ''}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {isUsed ? (
                          <span
                            className="px-2.5 py-1 rounded-full text-[11px] font-semibold"
                            style={{
                              background: 'var(--success-soft)',
                              color: 'var(--success)',
                              border: '1px solid var(--border-primary)',
                            }}
                          >
                            Ishlatilgan
                          </span>
                        ) : isExpired ? (
                          <span
                            className="px-2.5 py-1 rounded-full text-[11px] font-semibold"
                            style={{
                              background: 'var(--danger-soft)',
                              color: 'var(--danger)',
                              border: '1px solid var(--border-primary)',
                            }}
                          >
                            Muddati o&apos;tgan
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setRedeemTarget({ id: tok.id, studentName })}
                            className="h-8 px-3 rounded-lg text-xs font-semibold text-white cursor-pointer"
                            style={{ background: 'var(--accent-primary)' }}
                          >
                            Ishlatish
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </SurfaceCard>
        </div>
      )}

      {/* ==================== TAB 3: TEACHER SUBSTITUTIONS ==================== */}
      {activeTab === 'substitutions' && (
        <div className="space-y-4">
          <SurfaceCard className="space-y-3">
            <h2 className="text-[15px] font-bold">Ustoz almashishini qayd etish</h2>
            <form onSubmit={handleCreateSub} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <div className="space-y-1">
                <span className="block text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  Guruh
                </span>
                <Select
                  value={subForm.groupId}
                  onChange={(val) => setSubForm((p) => ({ ...p, groupId: val }))}
                  options={groupOptions}
                  placeholder="Guruhni tanlang…"
                  searchable
                  fullWidth
                  size="sm"
                  ariaLabel="Guruh"
                />
              </div>
              <div className="space-y-1">
                <span className="block text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  Asosiy ustoz
                </span>
                <Select
                  value={subForm.originalTeacherId}
                  onChange={(val) => setSubForm((p) => ({ ...p, originalTeacherId: val }))}
                  options={teacherOptions}
                  placeholder="Ustozni tanlang…"
                  searchable
                  fullWidth
                  size="sm"
                  ariaLabel="Asosiy ustoz"
                />
              </div>
              <div className="space-y-1">
                <span className="block text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  O&apos;rinbosar ustoz
                </span>
                <Select
                  value={subForm.substituteTeacherId}
                  onChange={(val) => setSubForm((p) => ({ ...p, substituteTeacherId: val }))}
                  options={teacherOptions}
                  placeholder="O'rinbosarni tanlang…"
                  searchable
                  fullWidth
                  size="sm"
                  ariaLabel="O'rinbosar ustoz"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="sub-date" className="block text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  Dars sanasi
                </label>
                <input
                  id="sub-date"
                  type="date"
                  required
                  value={subForm.lessonDate}
                  onChange={(e) => setSubForm((p) => ({ ...p, lessonDate: e.target.value }))}
                  className="w-full h-9 px-3 rounded-lg text-xs outline-none focus-visible:ring-2"
                  style={{
                    background: 'var(--bg-secondary)',
                    border: '1px solid var(--border-primary)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <label htmlFor="sub-reason" className="block text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  Sabab
                </label>
                <input
                  id="sub-reason"
                  type="text"
                  required
                  minLength={3}
                  value={subForm.reason}
                  onChange={(e) => setSubForm((p) => ({ ...p, reason: e.target.value }))}
                  placeholder="Masalan: Asosiy ustoz konferensiyada…"
                  className="w-full h-9 px-3 rounded-lg text-xs outline-none focus-visible:ring-2"
                  style={{
                    background: 'var(--bg-secondary)',
                    border: '1px solid var(--border-primary)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>
              <div className="sm:col-span-2 lg:col-span-3 flex justify-end">
                <button
                  type="submit"
                  disabled={subSaving}
                  className="h-9 px-4 rounded-lg text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  style={{ background: 'var(--accent-primary)' }}
                >
                  {subSaving ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
                  <span>Saqlash</span>
                </button>
              </div>
            </form>
          </SurfaceCard>

          <SurfaceCard className="space-y-3">
            <h3 className="text-sm font-bold">Ustoz almashish tarixi</h3>
            {subsLoading && subs.length === 0 ? (
              <div className="py-10 text-center text-xs">
                <Loader2 size={16} className="animate-spin inline mr-2" /> Yuklanmoqda…
              </div>
            ) : subsError ? (
              <EmptyState icon={AlertCircle} title="Yuklab bo'lmadi" description={subsError} />
            ) : subs.length === 0 ? (
              <EmptyState
                icon={ArrowLeftRight}
                title="Almashishlar yo'q"
                description="O'rinbosar ustoz tayinlanganda bu yerda ko'rinadi."
              />
            ) : (
              <div className="overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0">
                <table className="w-full text-left border-collapse text-xs min-w-[600px]">
                  <thead>
                    <tr style={{ borderBottom: '1px solid var(--border-primary)', color: 'var(--text-secondary)' }}>
                      <th className="py-2 pr-3 font-semibold">Sana</th>
                      <th className="py-2 pr-3 font-semibold">Guruh</th>
                      <th className="py-2 pr-3 font-semibold">Asosiy ustoz</th>
                      <th className="py-2 pr-3 font-semibold">O&apos;rinbosar</th>
                      <th className="py-2 font-semibold">Sabab</th>
                    </tr>
                  </thead>
                  <tbody>
                    {subs.map((s) => (
                      <tr key={s.id} style={{ borderBottom: '1px solid var(--border-primary)' }}>
                        <td className="py-2.5 pr-3 tabular-nums whitespace-nowrap">
                          {fmtDate(s.lesson_date || s.lessonDate)}
                        </td>
                        <td className="py-2.5 pr-3 font-semibold">
                          {s.group_code || s.groupCode || s.group_name || s.group_id || '—'}
                        </td>
                        <td className="py-2.5 pr-3">{s.original_teacher_name || s.originalTeacherName || '—'}</td>
                        <td className="py-2.5 pr-3 font-semibold">{s.substitute_teacher_name || s.substituteTeacherName || '—'}</td>
                        <td className="py-2.5" style={{ color: 'var(--text-secondary)' }}>
                          {s.reason || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </SurfaceCard>
        </div>
      )}

      {/* ==================== TAB 4: PLACEMENT WAITLIST ==================== */}
      {activeTab === 'waitlist' && (
        <SurfaceCard className="space-y-4">
          <div>
            <h2 className="text-[15px] font-bold">Placement navbat va 24 soatlik band</h2>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
              Guruh to&apos;lgan yoki boshlang&apos;ich mustahkam poydevor guruhi tavsiya etilgan nomzodlar ro&apos;yxati.
            </p>
          </div>
          {waitlistLoading && waitlist.length === 0 ? (
            <div className="py-10 text-center text-xs">
              <Loader2 size={16} className="animate-spin inline mr-2" /> Yuklanmoqda…
            </div>
          ) : waitlistError ? (
            <EmptyState icon={AlertCircle} title="Yuklab bo'lmadi" description={waitlistError} />
          ) : waitlist.length === 0 ? (
            <EmptyState
              icon={ListChecks}
              title="Navbat bo'sh"
              description="Placement testidan so'ng navbatga yoki 24 soatlik bandga yozilgan nomzodlar shu yerda ko'rinadi."
            />
          ) : (
            <div className="space-y-2.5">
              {waitlist.map((w) => (
                <div
                  key={w.id}
                  className="rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  style={{
                    background: 'var(--bg-secondary)',
                    border: '1px solid var(--border-primary)',
                  }}
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold">
                        {w.studentOrLeadName || w.student_or_lead_name || w.name || 'Nomzod'}
                      </span>
                      <span
                        className="px-2 py-0.5 rounded-full text-[11px] font-semibold"
                        style={{
                          background: 'var(--bg-card)',
                          border: '1px solid var(--border-primary)',
                          color: 'var(--accent-primary)',
                        }}
                      >
                        {w.targetLevelLabel || w.targetLevel || w.target_level || "Daraja ko'rsatilmagan"}
                      </span>
                      <span
                        className="px-2 py-0.5 rounded-full text-[11px] font-medium"
                        style={{
                          background: 'var(--bg-card)',
                          border: '1px solid var(--border-primary)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        {fmtWaitlistStatus(w.status)}
                      </span>
                    </div>
                    <div className="text-[11px] tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                      {w.phone || "Telefon yo'q"}
                      {w.preferredGroupCode ? ` · Guruh: ${w.preferredGroupCode}` : ''}
                      {(w.holdExpiresAt || w.hold_expires_at)
                        ? ` · Band muddati: ${fmtDateTime(w.holdExpiresAt || w.hold_expires_at)}`
                        : ''}
                    </div>
                    {w.notes && (
                      <p className="text-xs break-words" style={{ color: 'var(--text-secondary)' }}>
                        {w.notes}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setWaitlistStatusTarget(w);
                      setWaitlistNextStatus(
                        WAITLIST_STATUS_OPTIONS.some((o) => o.value === w.status)
                          ? w.status
                          : 'contacted'
                      );
                      setWaitlistNote(w.notes || '');
                    }}
                    className="h-8 px-3 rounded-lg text-xs font-semibold cursor-pointer shrink-0"
                    style={{
                      background: 'var(--bg-card)',
                      border: '1px solid var(--border-primary)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    Holatni yangilash
                  </button>
                </div>
              ))}
            </div>
          )}
        </SurfaceCard>
      )}

      {/* ==================== TAB 5: AUDIO REVIEWS ==================== */}
      {activeTab === 'audio' && (
        <SurfaceCard className="space-y-4">
          <div>
            <h2 className="text-[15px] font-bold">Placement audio tekshiruvlari</h2>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
              Chegara zonasidagi nomzodlarning speaking audio javoblarini yakuniy baholash va guruhga yo&apos;naltirish.
            </p>
          </div>
          {audioLoading && audioReviews.length === 0 ? (
            <div className="py-10 text-center text-xs">
              <Loader2 size={16} className="animate-spin inline mr-2" /> Yuklanmoqda…
            </div>
          ) : audioError ? (
            <EmptyState icon={AlertCircle} title="Yuklab bo'lmadi" description={audioError} />
          ) : audioReviews.length === 0 ? (
            <EmptyState
              icon={Mic}
              title="Audio tekshiruvlar yo'q"
              description="Hozircha ustoz baholashini kutayotgan placement audio yozuvlari mavjud emas."
            />
          ) : (
            <div className="space-y-2.5">
              {audioReviews.map((ar) => {
                const isPending = String(ar.status || 'pending').toLowerCase() === 'pending';
                return (
                  <div
                    key={ar.id}
                    className="rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    style={{
                      background: 'var(--bg-secondary)',
                      border: '1px solid var(--border-primary)',
                    }}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-bold">
                          {ar.studentOrLeadName || ar.student_or_lead_name || ar.name || 'Nomzod'}
                        </span>
                        <span
                          className="px-2 py-0.5 rounded-full text-[11px] font-semibold"
                          style={{
                            background: isPending ? 'var(--warning-soft)' : 'var(--success-soft)',
                            color: isPending ? 'var(--warning)' : 'var(--success)',
                            border: '1px solid var(--border-primary)',
                          }}
                        >
                          {fmtAudioStatus(ar.status)}
                        </span>
                      </div>
                      <div className="text-[11px] tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                        Tavsiya daraja: {ar.targetLevel || ar.target_level || ar.recommended_level || '—'}
                        {ar.compositeScorePct !== null && ar.compositeScorePct !== undefined
                          ? ` · Ball: ${ar.compositeScorePct}%`
                          : ''}
                        {` · ${fmtDateTime(ar.createdAt || ar.created_at)}`}
                      </div>
                      {(ar.audioUrl || ar.audio_url) && (
                        <audio
                          controls
                          preload="none"
                          src={resolveApiUrl(ar.audioUrl || ar.audio_url)}
                          className="mt-2 h-8 max-w-full"
                        >
                          Brauzeringiz audio ijrosini qo&apos;llab-quvvatlamaydi.
                        </audio>
                      )}
                      {ar.notes && (
                        <p className="text-xs break-words" style={{ color: 'var(--text-secondary)' }}>
                          {ar.notes}
                        </p>
                      )}
                    </div>
                    {isPending && (
                      <button
                        type="button"
                        onClick={() => {
                          setAudioTarget(ar);
                          setAudioDecision('approved');
                          const rawLvl = ar.targetLevel || ar.target_level || '';
                          setAudioLevel(LEVEL_OPTIONS.some((l) => l.value === rawLvl) ? rawLvl : 'A2_elementary');
                          setAudioNote('');
                        }}
                        className="h-8 px-3 rounded-lg text-xs font-semibold text-white cursor-pointer shrink-0"
                        style={{ background: 'var(--accent-primary)' }}
                      >
                        Qaror berish
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </SurfaceCard>
      )}

      {/* ==================== TAB 6: SUBMIT FEEDBACK ==================== */}
      {activeTab === 'feedback' && (
        <SurfaceCard className="space-y-4 max-w-2xl">
          <div>
            <h2 className="text-[15px] font-bold">Rahbariyatga fikr va taklif yuborish</h2>
            <p className="text-xs mt-0.5 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              Anonim rejim yoqilgan bo&apos;lsa, sizning foydalanuvchi ID va ismingiz bazada rahbariyatga ko&apos;rsatilmaydi.
            </p>
          </div>
          <form onSubmit={handleSendFeedback} className="space-y-4">
            <div className="space-y-1">
              <span className="block text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                Kategoriya
              </span>
              <Select
                value={fbCategory}
                onChange={setFbCategory}
                options={FEEDBACK_CATEGORIES}
                fullWidth
                size="sm"
                ariaLabel="Fikr kategoriyasi"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="ops-feedback-message" className="block text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                Xabar matni
              </label>
              <textarea
                id="ops-feedback-message"
                rows={4}
                required
                minLength={5}
                value={fbMessage}
                onChange={(e) => setFbMessage(e.target.value)}
                placeholder="Taklifingiz yoki muammoni aniq va qisqa yozing…"
                className="w-full p-3 rounded-lg text-xs outline-none resize-none focus-visible:ring-2"
                style={{
                  background: 'var(--bg-secondary)',
                  border: '1px solid var(--border-primary)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>

            <label
              className="flex items-center justify-between gap-3 rounded-xl p-3.5 cursor-pointer"
              style={{
                background: 'var(--bg-secondary)',
                border: '1px solid var(--border-primary)',
              }}
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <EyeOff
                  size={16}
                  className="shrink-0 mt-0.5"
                  style={{ color: fbAnon ? 'var(--accent-primary)' : 'var(--text-secondary)' }}
                  aria-hidden="true"
                />
                <div>
                  <div className="text-xs font-semibold">Anonim yuborish</div>
                  <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    {fbAnon
                      ? "Ismingiz rahbariyatga ko'rinmaydi."
                      : "Fikringiz sizning ismingiz bilan yuboriladi."}
                  </div>
                </div>
              </div>
              <input
                type="checkbox"
                checked={fbAnon}
                onChange={(e) => setFbAnon(e.target.checked)}
                className="w-4 h-4 shrink-0"
                style={{ accentColor: 'var(--accent-primary)' }}
              />
            </label>

            <button
              type="submit"
              disabled={fbSending}
              className="h-9 px-4 rounded-lg text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              style={{ background: 'var(--accent-primary)' }}
            >
              {fbSending ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
              <span>{fbSending ? 'Yuborilmoqda…' : 'Yuborish'}</span>
            </button>
          </form>
        </SurfaceCard>
      )}

      {/* Confirmation Dialogs */}
      <ConfirmDialog
        open={Boolean(deleteHolidayTarget)}
        title="Tasdiqlaysizmi?"
        description={
          deleteHolidayTarget
            ? `${deleteHolidayTarget.title} (${fmtDate(deleteHolidayTarget.date)}) ta'til kuni o'chiriladi.`
            : ''
        }
        confirmLabel="Ha, o'chirish"
        confirmTone="danger"
        busy={holidayDeleting}
        onCancel={() => setDeleteHolidayTarget(null)}
        onConfirm={handleConfirmDeleteHoliday}
      />

      <ConfirmDialog
        open={Boolean(redeemTarget)}
        title="Tasdiqlaysizmi?"
        description={
          redeemTarget
            ? `${redeemTarget.studentName} uchun qoplash tokeni ishlatilgan deb belgilanadi.`
            : ''
        }
        confirmLabel="Ha, ishlatish"
        busy={redeeming}
        onCancel={() => setRedeemTarget(null)}
        onConfirm={handleRedeemToken}
      />

      <ConfirmDialog
        open={Boolean(waitlistStatusTarget)}
        title="Navbat holatini yangilash"
        description={
          waitlistStatusTarget
            ? `${waitlistStatusTarget.studentOrLeadName || waitlistStatusTarget.student_or_lead_name || waitlistStatusTarget.name || 'Nomzod'} uchun yangi holatni tanlang.`
            : ''
        }
        confirmLabel="Saqlash"
        busy={waitlistSaving}
        onCancel={() => setWaitlistStatusTarget(null)}
        onConfirm={handleUpdateWaitlistStatus}
      >
        <div className="space-y-3">
          <div className="space-y-1">
            <span className="block text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
              Yangi holat
            </span>
            <Select
              value={waitlistNextStatus}
              onChange={setWaitlistNextStatus}
              options={WAITLIST_STATUS_OPTIONS}
              fullWidth
              size="sm"
              ariaLabel="Yangi holat"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="waitlist-note" className="block text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
              Izoh (ixtiyoriy)
            </label>
            <textarea
              id="waitlist-note"
              rows={2}
              value={waitlistNote}
              onChange={(e) => setWaitlistNote(e.target.value)}
              placeholder="Qo'ng'iroq natijasi yoki izoh…"
              className="w-full p-2.5 rounded-lg text-xs outline-none resize-none focus-visible:ring-2"
              style={{
                background: 'var(--bg-secondary)',
                border: '1px solid var(--border-primary)',
                color: 'var(--text-primary)',
              }}
            />
          </div>
        </div>
      </ConfirmDialog>

      <ConfirmDialog
        open={Boolean(audioTarget)}
        title="Audio tekshiruv qarori"
        description={
          audioTarget
            ? `${audioTarget.studentOrLeadName || audioTarget.student_or_lead_name || audioTarget.name || 'Nomzod'} uchun yakuniy yo'nalish va darajani tasdiqlang.`
            : ''
        }
        confirmLabel="Qarorni saqlash"
        busy={audioSaving}
        onCancel={() => setAudioTarget(null)}
        onConfirm={handleSubmitAudioDecision}
      >
        <div className="space-y-3">
          <div className="space-y-1">
            <span className="block text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
              Yo&apos;nalish
            </span>
            <Select
              value={audioDecision}
              onChange={setAudioDecision}
              options={AUDIO_DECISION_OPTIONS}
              fullWidth
              size="sm"
              ariaLabel="Yo'nalish"
            />
          </div>
          <div className="space-y-1">
            <span className="block text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
              Tavsiya etilgan daraja
            </span>
            <Select
              value={audioLevel}
              onChange={setAudioLevel}
              options={LEVEL_OPTIONS}
              fullWidth
              size="sm"
              ariaLabel="Daraja"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="audio-note" className="block text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
              Izoh
            </label>
            <textarea
              id="audio-note"
              rows={2}
              value={audioNote}
              onChange={(e) => setAudioNote(e.target.value)}
              placeholder="Talaffuz va nutq bo'yicha qisqa izoh…"
              className="w-full p-2.5 rounded-lg text-xs outline-none resize-none focus-visible:ring-2"
              style={{
                background: 'var(--bg-secondary)',
                border: '1px solid var(--border-primary)',
                color: 'var(--text-primary)',
              }}
            />
          </div>
        </div>
      </ConfirmDialog>
    </div>
  );
}
