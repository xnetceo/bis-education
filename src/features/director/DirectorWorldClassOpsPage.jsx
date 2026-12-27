import React, { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Sun,
  Send,
  Scale,
  Lock,
  Unlock,
  ShieldCheck,
  MessageSquare,
  CreditCard,
  RefreshCw,
  Loader2,
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Users,
  Wallet,
  Percent,
  Search,
  X,
  Info,
  CalendarClock,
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

function getCurrentMonth() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function shiftMonth(ym, delta) {
  const [yStr, mStr] = String(ym || getCurrentMonth()).split('-');
  const y = Number(yStr) || new Date().getFullYear();
  const m = (Number(mStr) || 1) - 1 + delta;
  const next = new Date(y, m, 1);
  return `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}`;
}

function fmtMonthLabel(ym) {
  const [yStr, mStr] = String(ym || '').split('-');
  const months = [
    'Yanvar', 'Fevral', 'Mart', 'Aprel', 'May', 'Iyun',
    'Iyul', 'Avgust', 'Sentabr', 'Oktabr', 'Noyabr', 'Dekabr',
  ];
  const mIdx = Number(mStr) - 1;
  if (!yStr || mIdx < 0 || mIdx > 11) return ym || '—';
  return `${months[mIdx]} ${yStr}`;
}

function fmtSom(val) {
  if (val === null || val === undefined || val === '') return '—';
  const num = Number(val);
  if (!Number.isFinite(num)) return '—';
  return `${Math.round(num).toLocaleString('uz-UZ')} so'm`;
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

function fmtRoleUz(role) {
  const r = String(role || '').toLowerCase();
  if (r === 'reception') return 'Qabulxona';
  if (r === 'director') return 'Direktor';
  if (r === 'admin') return 'Admin';
  if (r === 'super_admin') return 'Super admin';
  if (r === 'owner') return 'Ega';
  if (r === 'main_teacher') return 'Asosiy ustoz';
  if (r === 'support_teacher') return 'Support ustoz';
  if (r === 'student') return "O'quvchi";
  return role || '—';
}

function fmtActionUz(action) {
  const map = {
    workspace_joined_by_code: "Kod orqali markazga qo'shildi",
    account_data_exported: "Ma'lumotlar eksport qilindi",
    account_deleted: "Hisob o'chirildi (O'RQ-547)",
    account_delete: "Hisob o'chirildi (O'RQ-547)",
    account_export: "Ma'lumotlar eksport qilindi",
    enrollment_frozen: "A'zolik muzlatildi",
    enrollment_freeze: "A'zolik muzlatildi",
    enrollment_unfrozen: "A'zolik faollashtirildi",
    enrollment_unfreeze: "A'zolik faollashtirildi",
    month_locked: 'Oy yopildi',
    month_lock: 'Oy yopildi',
    month_unlocked: 'Oy ochildi',
    month_unlock: 'Oy ochildi',
    discount_limit_updated: 'Chegirma limiti yangilandi',
    discount_limit_update: 'Chegirma limiti yangilandi',
  };
  return map[String(action || '')] || String(action || '—');
}

function fmtDetails(details) {
  if (!details) return '—';
  if (typeof details === 'string') return details;
  try {
    const entries = Object.entries(details).filter(([, v]) => v !== null && v !== undefined && v !== '');
    if (entries.length === 0) return '—';
    return entries
      .slice(0, 4)
      .map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`)
      .join(' · ');
  } catch {
    return '—';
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
  { id: 'briefing', label: 'Kunlik hisobot', icon: Sun },
  { id: 'pnl', label: 'Cash Flow vs Accrual', icon: Scale },
  { id: 'locks', label: 'Oyni yopish & Chegirmalar', icon: Lock },
  { id: 'audit', label: 'Xavfsizlik jurnali', icon: ShieldCheck },
  { id: 'feedback', label: 'Anonim fikrlar', icon: MessageSquare },
  { id: 'gateways', label: "To'lov tizimlari (OFD/MXIK)", icon: CreditCard },
];

const TAB_IDS = new Set(TABS.map((t) => t.id));

const LOCK_ACTION_OPTIONS = [
  { value: 'lock', label: 'Oyni yopish (bloklash)' },
  { value: 'unlock', label: 'Oyni qayta ochish' },
];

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
      <div className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
        {title}
      </div>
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

export default function DirectorWorldClassOpsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = TAB_IDS.has(searchParams.get('tab')) ? searchParams.get('tab') : 'briefing';
  const [activeTab, setActiveTab] = useState(initialTab);
  const [notice, setNotice] = useState(null);

  // Shared tab switch keeping URL in sync
  const selectTab = (tabId) => {
    setActiveTab(tabId);
    setNotice(null);
    const next = new URLSearchParams(searchParams);
    next.set('tab', tabId);
    setSearchParams(next, { replace: true });
  };

  // --- Tab 1: Daily Briefing ---
  const [briefing, setBriefing] = useState(null);
  const [briefingLoading, setBriefingLoading] = useState(false);
  const [briefingError, setBriefingError] = useState('');
  const [telegramSending, setTelegramSending] = useState(false);

  const loadBriefing = useCallback(async () => {
    setBriefingLoading(true);
    setBriefingError('');
    try {
      const res = await fetchJson('/api/director/daily-briefing');
      if (!res.ok) {
        setBriefing(null);
        setBriefingError(res.data?.error || "Kunlik hisobotni yuklab bo'lmadi.");
        return;
      }
      setBriefing(res.data);
    } catch {
      setBriefing(null);
      setBriefingError("Server bilan aloqa o'rnatilmadi.");
    } finally {
      setBriefingLoading(false);
    }
  }, []);

  const handleSendTelegram = async () => {
    setTelegramSending(true);
    setNotice(null);
    try {
      const res = await fetchJson('/api/director/daily-briefing/send-telegram', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      if (!res.ok) {
        setNotice({
          tone: 'error',
          text: res.data?.error || "Telegram bot yoki Direktor chat ID ulanmagan.",
        });
        return;
      }
      setNotice({
        tone: 'success',
        text: res.data?.message || "Kunlik hisobot Telegram orqali yuborildi.",
      });
    } catch {
      setNotice({ tone: 'error', text: "Server bilan aloqa o'rnatilmadi." });
    } finally {
      setTelegramSending(false);
    }
  };

  // --- Tab 2: Cash Flow vs Accrual ---
  const [pnlMonth, setPnlMonth] = useState(getCurrentMonth);
  const [pnlData, setPnlData] = useState(null);
  const [pnlLoading, setPnlLoading] = useState(false);
  const [pnlError, setPnlError] = useState('');

  const loadPnl = useCallback(async (targetMonth) => {
    setPnlLoading(true);
    setPnlError('');
    try {
      const res = await fetchJson(
        `/api/director/pnl-compare?month=${encodeURIComponent(targetMonth)}`
      );
      if (!res.ok) {
        setPnlData(null);
        setPnlError(res.data?.error || "Moliyaviy taqqoslashni yuklab bo'lmadi.");
        return;
      }
      setPnlData(res.data);
    } catch {
      setPnlData(null);
      setPnlError("Server bilan aloqa o'rnatilmadi.");
    } finally {
      setPnlLoading(false);
    }
  }, []);

  // --- Tab 3: Month Locks & Discount Limits ---
  const [monthLocks, setMonthLocks] = useState([]);
  const [discountLimits, setDiscountLimits] = useState([]);
  const [discountDrafts, setDiscountDrafts] = useState({});
  const [locksLoading, setLocksLoading] = useState(false);
  const [locksError, setLocksError] = useState('');
  const [lockForm, setLockForm] = useState({
    billingMonth: getCurrentMonth(),
    action: 'lock',
    reason: '',
  });
  const [pendingLockConfirm, setPendingLockConfirm] = useState(null);
  const [lockSubmitting, setLockSubmitting] = useState(false);
  const [pendingDiscountConfirm, setPendingDiscountConfirm] = useState(null);
  const [discountSubmitting, setDiscountSubmitting] = useState(false);

  const loadLocksAndDiscounts = useCallback(async () => {
    setLocksLoading(true);
    setLocksError('');
    try {
      const [locksRes, discRes] = await Promise.all([
        fetchJson('/api/finance/month-locks'),
        fetchJson('/api/finance/discount-limits'),
      ]);
      if (!locksRes.ok && !discRes.ok) {
        setLocksError(
          locksRes.data?.error || discRes.data?.error || "Ma'lumotlarni yuklab bo'lmadi."
        );
      }
      const lockRows = Array.isArray(locksRes.data?.items)
        ? locksRes.data.items
        : Array.isArray(locksRes.data?.locks)
          ? locksRes.data.locks
          : [];
      const limitRows = Array.isArray(discRes.data?.items)
        ? discRes.data.items
        : Array.isArray(discRes.data?.limits)
          ? discRes.data.limits
          : [];
      setMonthLocks(lockRows);
      setDiscountLimits(limitRows);
      const nextDrafts = {};
      limitRows.forEach((row) => {
        const key = row.role;
        nextDrafts[key] = String(row.max_discount_pct ?? row.maxDiscountPct ?? 0);
      });
      setDiscountDrafts(nextDrafts);
    } catch {
      setLocksError("Server bilan aloqa o'rnatilmadi.");
    } finally {
      setLocksLoading(false);
    }
  }, []);

  const handlePrepareLock = (e) => {
    e.preventDefault();
    if (!/^\d{4}-\d{2}$/.test(lockForm.billingMonth)) {
      setNotice({ tone: 'error', text: "Oyni YYYY-MM formatida tanlang." });
      return;
    }
    if (lockForm.reason.trim().length < 3) {
      setNotice({ tone: 'error', text: "Sabab kamida 3 ta belgidan iborat bo'lishi kerak." });
      return;
    }
    setPendingLockConfirm({
      billingMonth: lockForm.billingMonth,
      isLocked: lockForm.action === 'lock',
      reason: lockForm.reason.trim(),
    });
  };

  const handleSubmitLock = async () => {
    if (!pendingLockConfirm) return;
    setLockSubmitting(true);
    setNotice(null);
    try {
      const res = await fetchJson('/api/finance/month-locks', {
        method: 'POST',
        body: JSON.stringify({
          billingMonth: pendingLockConfirm.billingMonth,
          billing_month: pendingLockConfirm.billingMonth,
          isLocked: pendingLockConfirm.isLocked,
          is_locked: pendingLockConfirm.isLocked,
          reason: pendingLockConfirm.reason,
        }),
      });
      if (!res.ok) {
        setNotice({ tone: 'error', text: res.data?.error || "Oy holatini yangilab bo'lmadi." });
        return;
      }
      setNotice({
        tone: 'success',
        text:
          res.data?.message ||
          (pendingLockConfirm.isLocked
            ? `${pendingLockConfirm.billingMonth} oyi muvaffaqiyatli yopildi.`
            : `${pendingLockConfirm.billingMonth} oyi qayta ochildi.`),
      });
      setLockForm((prev) => ({ ...prev, reason: '' }));
      setPendingLockConfirm(null);
      loadLocksAndDiscounts();
    } catch {
      setNotice({ tone: 'error', text: "Server bilan aloqa o'rnatilmadi." });
    } finally {
      setLockSubmitting(false);
    }
  };

  const handleSubmitDiscount = async () => {
    if (!pendingDiscountConfirm) return;
    setDiscountSubmitting(true);
    setNotice(null);
    try {
      const res = await fetchJson('/api/finance/discount-limits', {
        method: 'PATCH',
        body: JSON.stringify({
          role: pendingDiscountConfirm.role,
          maxDiscountPct: pendingDiscountConfirm.pct,
          max_discount_pct: pendingDiscountConfirm.pct,
        }),
      });
      if (!res.ok) {
        setNotice({
          tone: 'error',
          text: res.data?.error || "Chegirma limitini saqlab bo'lmadi.",
        });
        return;
      }
      setNotice({
        tone: 'success',
        text:
          res.data?.message ||
          `${fmtRoleUz(pendingDiscountConfirm.role)} uchun chegirma limiti ${pendingDiscountConfirm.pct}% ga yangilandi.`,
      });
      setPendingDiscountConfirm(null);
      loadLocksAndDiscounts();
    } catch {
      setNotice({ tone: 'error', text: "Server bilan aloqa o'rnatilmadi." });
    } finally {
      setDiscountSubmitting(false);
    }
  };

  // --- Tab 4: Security Audit Logs ---
  const [auditLogs, setAuditLogs] = useState([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState('');
  const [auditQuery, setAuditQuery] = useState('');

  const loadAuditLogs = useCallback(async () => {
    setAuditLoading(true);
    setAuditError('');
    try {
      const res = await fetchJson('/api/director/security-audit-logs');
      if (!res.ok) {
        setAuditLogs([]);
        setAuditError(res.data?.error || "Xavfsizlik jurnalini yuklab bo'lmadi.");
        return;
      }
      setAuditLogs(
        Array.isArray(res.data?.items)
          ? res.data.items
          : Array.isArray(res.data?.logs)
            ? res.data.logs
            : []
      );
    } catch {
      setAuditLogs([]);
      setAuditError("Server bilan aloqa o'rnatilmadi.");
    } finally {
      setAuditLoading(false);
    }
  }, []);

  const filteredAuditLogs = useMemo(() => {
    const q = auditQuery.trim().toLowerCase();
    if (!q) return auditLogs;
    return auditLogs.filter((row) =>
      [
        row.action,
        row.actionType,
        fmtActionUz(row.action || row.actionType),
        row.actor_role,
        row.actorRole,
        row.actor_name,
        row.actorName,
        row.target_type,
        row.targetType,
        row.target_id,
        row.targetId,
        row.summaryText,
        row.summary_text,
        fmtDetails(row.detailsJson || row.details_json || row.details),
      ]
        .join(' ')
        .toLowerCase()
        .includes(q)
    );
  }, [auditLogs, auditQuery]);

  // --- Tab 5: Anonymous Feedback ---
  const [feedbackItems, setFeedbackItems] = useState([]);
  const [feedbackLoading, setFeedbackLoading] = useState(false);
  const [feedbackError, setFeedbackError] = useState('');

  const loadFeedback = useCallback(async () => {
    setFeedbackLoading(true);
    setFeedbackError('');
    try {
      const res = await fetchJson('/api/director/feedback');
      if (!res.ok) {
        setFeedbackItems([]);
        setFeedbackError(res.data?.error || "Fikrlarni yuklab bo'lmadi.");
        return;
      }
      setFeedbackItems(
        Array.isArray(res.data?.items)
          ? res.data.items
          : Array.isArray(res.data?.feedback)
            ? res.data.feedback
            : []
      );
    } catch {
      setFeedbackItems([]);
      setFeedbackError("Server bilan aloqa o'rnatilmadi.");
    } finally {
      setFeedbackLoading(false);
    }
  }, []);

  // --- Tab 6: Payment Gateways & OFD/MXIK ---
  const [gateways, setGateways] = useState([]);
  const [manualCard, setManualCard] = useState(null);
  const [gatewayLoading, setGatewayLoading] = useState(false);
  const [gatewayError, setGatewayError] = useState('');

  const loadGateways = useCallback(async () => {
    setGatewayLoading(true);
    setGatewayError('');
    try {
      const res = await fetchJson('/api/finance/gateway-status');
      if (!res.ok) {
        setGateways([]);
        setManualCard(null);
        setGatewayError(res.data?.error || "To'lov tizimlari holatini yuklab bo'lmadi.");
        return;
      }
      setManualCard(res.data?.manualCard || null);
      const raw = res.data?.gateways || res.data?.items || res.data?.providers || [];
      if (Array.isArray(raw)) {
        setGateways(raw);
      } else if (raw && typeof raw === 'object') {
        setGateways(
          Object.entries(raw).map(([key, val]) => ({
            id: key,
            name: val?.name || key.toUpperCase(),
            ...(val || {}),
          }))
        );
      } else {
        setGateways([]);
      }
    } catch {
      setGateways([]);
      setManualCard(null);
      setGatewayError("Server bilan aloqa o'rnatilmadi.");
    } finally {
      setGatewayLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeTab === 'briefing') loadBriefing();
    if (activeTab === 'pnl') loadPnl(pnlMonth);
    if (activeTab === 'locks') loadLocksAndDiscounts();
    if (activeTab === 'audit') loadAuditLogs();
    if (activeTab === 'feedback') loadFeedback();
    if (activeTab === 'gateways') loadGateways();
  }, [
    activeTab,
    pnlMonth,
    loadBriefing,
    loadPnl,
    loadLocksAndDiscounts,
    loadAuditLogs,
    loadFeedback,
    loadGateways,
  ]);

  const handleRefreshActive = () => {
    if (activeTab === 'briefing') loadBriefing();
    if (activeTab === 'pnl') loadPnl(pnlMonth);
    if (activeTab === 'locks') loadLocksAndDiscounts();
    if (activeTab === 'audit') loadAuditLogs();
    if (activeTab === 'feedback') loadFeedback();
    if (activeTab === 'gateways') loadGateways();
  };

  const activeLoading =
    (activeTab === 'briefing' && briefingLoading) ||
    (activeTab === 'pnl' && pnlLoading) ||
    (activeTab === 'locks' && locksLoading) ||
    (activeTab === 'audit' && auditLoading) ||
    (activeTab === 'feedback' && feedbackLoading) ||
    (activeTab === 'gateways' && gatewayLoading);

  // Normalized briefing fields
  const bMetrics = briefing?.metrics || briefing || {};
  const yesterdayRev = bMetrics.yesterdayRevenueSom ?? bMetrics.yesterday_revenue_som;
  const activeStudents = bMetrics.activeStudentsCount ?? bMetrics.active_students_count;
  const todayAttPct = bMetrics.todayAttendancePct ?? bMetrics.today_attendance_pct;
  const debtorsCount = bMetrics.debtorsCount ?? bMetrics.debtors_count;
  const totalDebtSom = bMetrics.totalDebtSom ?? bMetrics.total_debt_som;

  const attentionList = useMemo(() => {
    const raw = briefing?.attentionItems || briefing?.attention || briefing?.alerts || [];
    if (Array.isArray(raw)) return raw;
    if (raw && typeof raw === 'object') {
      return Object.entries(raw).map(([key, val]) => ({
        key,
        label: key,
        count: typeof val === 'number' ? val : Array.isArray(val) ? val.length : null,
        items: Array.isArray(val) ? val : [],
      }));
    }
    return [];
  }, [briefing]);

  // Normalized PnL Compare fields
  const cashFlow = pnlData?.cashFlow || pnlData?.cash_flow || null;
  const accrual = pnlData?.accrual || null;
  const breakEvenObj = pnlData?.breakEven || null;
  const breakEvenStudents =
    breakEvenObj?.breakEvenStudents ??
    pnlData?.breakEvenStudents ??
    pnlData?.break_even_students ??
    null;
  const breakEvenNote =
    breakEvenObj?.reasonUz ||
    breakEvenObj?.reason ||
    pnlData?.breakEvenNote ||
    pnlData?.break_even_note ||
    pnlData?.note ||
    '';

  return (
    <div className="space-y-5" data-testid="director-world-class-ops-page">
      {/* Compact bar matching DirectorLayout breadcrumb (no duplicate H1) */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs sm:text-[13px]" style={{ color: 'var(--text-secondary)' }}>
          Kunlik boshqaruv, moliyaviy taqqoslash, oy yopish va xavfsizlik nazorati.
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

      {/* Crisp matte pill tabs */}
      <div
        role="tablist"
        aria-label="Rahbariyat bo'limlari"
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
              data-testid={`director-ops-tab-${t.id}`}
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

      {/* ==================== TAB 1: DAILY BRIEFING ==================== */}
      {activeTab === 'briefing' && (
        <div className="space-y-4">
          <SurfaceCard className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-[15px] font-bold">60 soniyalik kunlik hisobot</h2>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                Real PostgreSQL ko&apos;rsatkichlari asosida shakllantirilgan rahbar brifingi.
                {briefing && briefing.telegramConfigured === false && (
                  <span className="block mt-1 font-medium" style={{ color: 'var(--warning)' }}>
                    Telegram bot yoki Direktor chat ID ulanmagan
                    {Array.isArray(briefing.telegramMissingFields) && briefing.telegramMissingFields.length > 0
                      ? ` (${briefing.telegramMissingFields.join(', ')})`
                      : ''}.
                  </span>
                )}
              </p>
            </div>
            <button
              type="button"
              onClick={handleSendTelegram}
              disabled={telegramSending || briefingLoading}
              data-testid="send-briefing-telegram-btn"
              className="h-9 px-4 rounded-lg text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 shrink-0"
              style={{ background: 'var(--accent-primary)' }}
            >
              {telegramSending ? (
                <Loader2 size={14} className="animate-spin" aria-hidden="true" />
              ) : (
                <Send size={14} aria-hidden="true" />
              )}
              <span>{telegramSending ? 'Yuborilmoqda…' : 'Telegramga yuborish'}</span>
            </button>
          </SurfaceCard>

          {briefingLoading && !briefing ? (
            <SurfaceCard className="py-12 text-center text-xs">
              <Loader2 size={16} className="animate-spin inline mr-2" aria-hidden="true" />
              Kunlik hisobot yuklanmoqda…
            </SurfaceCard>
          ) : briefingError ? (
            <EmptyState icon={AlertCircle} title="Yuklab bo'lmadi" description={briefingError} />
          ) : !briefing ? (
            <EmptyState
              icon={Sun}
              title="Ma'lumot yo'q"
              description="Bugungi kunlik hisobot uchun ma'lumotlar hali shakllanmagan."
            />
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <SurfaceCard>
                  <div className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Kechagi tushum
                  </div>
                  <div className="text-xl font-bold mt-1.5 tabular-nums">
                    {yesterdayRev !== null && yesterdayRev !== undefined ? fmtSom(yesterdayRev) : '—'}
                  </div>
                </SurfaceCard>
                <SurfaceCard>
                  <div className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Faol o&apos;quvchilar
                  </div>
                  <div className="text-xl font-bold mt-1.5 tabular-nums">
                    {activeStudents !== null && activeStudents !== undefined
                      ? `${Number(activeStudents).toLocaleString('uz-UZ')} nafar`
                      : '—'}
                  </div>
                </SurfaceCard>
                <SurfaceCard>
                  <div className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Bugungi davomat
                  </div>
                  <div className="text-xl font-bold mt-1.5 tabular-nums">
                    {todayAttPct !== null && todayAttPct !== undefined
                      ? `${Number(todayAttPct).toFixed(1).replace(/\.0$/, '')}%`
                      : '—'}
                  </div>
                  {(todayAttPct === null || todayAttPct === undefined) && (
                    <div className="text-[11px] mt-1" style={{ color: 'var(--text-secondary)' }}>
                      Hali belgilanmagan
                    </div>
                  )}
                </SurfaceCard>
                <SurfaceCard>
                  <div className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Qarzdorlar va jami qarz
                  </div>
                  <div className="text-xl font-bold mt-1.5 tabular-nums">
                    {debtorsCount !== null && debtorsCount !== undefined
                      ? `${Number(debtorsCount).toLocaleString('uz-UZ')} nafar`
                      : '—'}
                  </div>
                  <div className="text-[11px] mt-1 tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                    {totalDebtSom !== null && totalDebtSom !== undefined
                      ? fmtSom(totalDebtSom)
                      : "Ma'lumot yo'q"}
                  </div>
                </SurfaceCard>
              </div>

              <SurfaceCard className="space-y-3">
                <h3 className="text-sm font-bold">Diqqat talab qiladi</h3>
                {attentionList.length === 0 ? (
                  <EmptyState
                    icon={CheckCircle2}
                    title="Hozircha shoshilinch holatlar yo'q"
                    description="Muddati o'tgan qarzlar, kutilayotgan tasdiqlar yoki chegara holatdagi audio tekshiruvlar topilmadi."
                  />
                ) : (
                  <div className="divide-y" style={{ borderColor: 'var(--border-primary)' }}>
                    {attentionList.map((item, idx) => {
                      const title =
                        typeof item === 'string'
                          ? item
                          : item.title || item.label || item.category || `Band #${idx + 1}`;
                      const desc =
                        typeof item === 'object' ? item.description || item.summary || item.detail || '' : '';
                      const count =
                        typeof item === 'object' && item.count !== null && item.count !== undefined
                          ? Number(item.count)
                          : null;
                      return (
                        <div
                          key={item.key || item.id || idx}
                          className="py-3 flex items-start justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-semibold">{title}</div>
                            {desc && (
                              <p
                                className="text-xs mt-0.5 leading-relaxed"
                                style={{ color: 'var(--text-secondary)' }}
                              >
                                {desc}
                              </p>
                            )}
                          </div>
                          {count !== null && (
                            <span
                              className="px-2 py-0.5 rounded-full text-[11px] font-semibold tabular-nums shrink-0"
                              style={{
                                background: count > 0 ? 'var(--warning-soft)' : 'var(--bg-secondary)',
                                color: count > 0 ? 'var(--warning)' : 'var(--text-secondary)',
                                border: '1px solid var(--border-primary)',
                              }}
                            >
                              {count} ta
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </SurfaceCard>
            </>
          )}
        </div>
      )}

      {/* ==================== TAB 2: CASH FLOW VS ACCRUAL ==================== */}
      {activeTab === 'pnl' && (
        <div className="space-y-4">
          <SurfaceCard className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-[15px] font-bold">Cash Flow vs Accrual taqqoslash</h2>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                Haqiqiy pul oqimi (kassa) va hisoblangan (accrual) foyda-zarar ko&apos;rsatkichlari.
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setPnlMonth((m) => shiftMonth(m, -1))}
                aria-label="Oldingi oy"
                className="w-9 h-9 rounded-lg inline-flex items-center justify-center cursor-pointer"
                style={{
                  background: 'var(--bg-secondary)',
                  border: '1px solid var(--border-primary)',
                  color: 'var(--text-primary)',
                }}
              >
                <ChevronLeft size={16} />
              </button>
              <input
                type="month"
                value={pnlMonth}
                onChange={(e) => e.target.value && setPnlMonth(e.target.value)}
                aria-label="Hisobot oyi"
                className="h-9 px-3 rounded-lg text-xs font-semibold tabular-nums outline-none focus-visible:ring-2"
                style={{
                  background: 'var(--bg-secondary)',
                  border: '1px solid var(--border-primary)',
                  color: 'var(--text-primary)',
                }}
              />
              <button
                type="button"
                onClick={() => setPnlMonth((m) => shiftMonth(m, 1))}
                aria-label="Keyingi oy"
                className="w-9 h-9 rounded-lg inline-flex items-center justify-center cursor-pointer"
                style={{
                  background: 'var(--bg-secondary)',
                  border: '1px solid var(--border-primary)',
                  color: 'var(--text-primary)',
                }}
              >
                <ChevronRight size={16} />
              </button>
            </div>
          </SurfaceCard>

          {pnlLoading && !pnlData ? (
            <SurfaceCard className="py-12 text-center text-xs">
              <Loader2 size={16} className="animate-spin inline mr-2" aria-hidden="true" />
              {fmtMonthLabel(pnlMonth)} ma&apos;lumotlari yuklanmoqda…
            </SurfaceCard>
          ) : pnlError ? (
            <EmptyState icon={AlertCircle} title="Yuklab bo'lmadi" description={pnlError} />
          ) : !cashFlow && !accrual ? (
            <EmptyState
              icon={Scale}
              title="Ushbu oy uchun ma'lumot yo'q"
              description={`${fmtMonthLabel(pnlMonth)} oyida to'lov yoki xarajat yozuvlari topilmadi.`}
            />
          ) : (
            <>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <SurfaceCard className="space-y-3">
                  <div className="flex items-center gap-2">
                    <Wallet size={16} style={{ color: 'var(--accent-primary)' }} aria-hidden="true" />
                    <h3 className="text-sm font-bold">Cash Flow (Kassa bo&apos;yicha)</h3>
                  </div>
                  <div className="divide-y text-xs" style={{ borderColor: 'var(--border-primary)' }}>
                    <div className="py-2.5 flex justify-between gap-2 tabular-nums">
                      <span style={{ color: 'var(--text-secondary)' }}>Qabul qilingan to&apos;lovlar</span>
                      <span className="font-semibold">
                        {fmtSom(cashFlow?.inflowSom ?? cashFlow?.revenueSom ?? cashFlow?.revenue_som)}
                      </span>
                    </div>
                    <div className="py-2.5 flex justify-between gap-2 tabular-nums">
                      <span style={{ color: 'var(--text-secondary)' }}>To&apos;langan xarajatlar</span>
                      <span className="font-semibold">
                        {fmtSom(cashFlow?.expensesSom ?? cashFlow?.expenses_som)}
                      </span>
                    </div>
                    <div className="py-2.5 flex justify-between gap-2 tabular-nums">
                      <span style={{ color: 'var(--text-secondary)' }}>To&apos;langan xodimlar maoshi</span>
                      <span className="font-semibold">
                        {fmtSom(cashFlow?.staffPayoutsSom ?? cashFlow?.payoutsSom ?? cashFlow?.payouts_som)}
                      </span>
                    </div>
                    <div className="py-2.5 flex justify-between gap-2 tabular-nums">
                      <span style={{ color: 'var(--text-secondary)' }}>To&apos;langan ustoz ulushlari</span>
                      <span className="font-semibold">
                        {fmtSom(cashFlow?.teacherPayoutsSom ?? 0)}
                      </span>
                    </div>
                    <div className="pt-3 flex justify-between gap-2 text-sm tabular-nums">
                      <span className="font-bold">Sof pul oqimi</span>
                      <span
                        className="font-bold"
                        style={{
                          color:
                            Number(cashFlow?.netSom ?? cashFlow?.net_som ?? 0) < 0
                              ? 'var(--danger)'
                              : 'var(--success)',
                        }}
                      >
                        {fmtSom(cashFlow?.netSom ?? cashFlow?.net_som)}
                      </span>
                    </div>
                  </div>
                </SurfaceCard>

                <SurfaceCard className="space-y-3">
                  <div className="flex items-center gap-2">
                    <Scale size={16} style={{ color: 'var(--accent-primary)' }} aria-hidden="true" />
                    <h3 className="text-sm font-bold">Accrual (Hisoblangan bo&apos;yicha)</h3>
                  </div>
                  <div className="divide-y text-xs" style={{ borderColor: 'var(--border-primary)' }}>
                    <div className="py-2.5 flex justify-between gap-2 tabular-nums">
                      <span style={{ color: 'var(--text-secondary)' }}>Hisoblangan oylik daromad</span>
                      <span className="font-semibold">
                        {fmtSom(accrual?.revenueSom ?? accrual?.revenue_som)}
                      </span>
                    </div>
                    <div className="py-2.5 flex justify-between gap-2 tabular-nums">
                      <span style={{ color: 'var(--text-secondary)' }}>Hisoblangan xarajatlar</span>
                      <span className="font-semibold">
                        {fmtSom(accrual?.expensesSom ?? accrual?.expenses_som)}
                      </span>
                    </div>
                    <div className="py-2.5 flex justify-between gap-2 tabular-nums">
                      <span style={{ color: 'var(--text-secondary)' }}>Doimiy xodimlar maoshi</span>
                      <span className="font-semibold">
                        {fmtSom(accrual?.fixedStaffPayrollSom ?? 0)}
                      </span>
                    </div>
                    <div className="py-2.5 flex justify-between gap-2 tabular-nums">
                      <span style={{ color: 'var(--text-secondary)' }}>Hisoblangan ustoz ulushi</span>
                      <span className="font-semibold">
                        {fmtSom(accrual?.teacherShareSom ?? accrual?.teacher_share_som ?? accrual?.payrollSom)}
                      </span>
                    </div>
                    <div className="pt-3 flex justify-between gap-2 text-sm tabular-nums">
                      <span className="font-bold">Sof hisoblangan foyda</span>
                      <span
                        className="font-bold"
                        style={{
                          color:
                            Number(accrual?.netSom ?? accrual?.net_som ?? 0) < 0
                              ? 'var(--danger)'
                              : 'var(--success)',
                        }}
                      >
                        {fmtSom(accrual?.netSom ?? accrual?.net_som)}
                      </span>
                    </div>
                  </div>
                </SurfaceCard>
              </div>

              <SurfaceCard className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <span
                    className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                    style={{
                      background: 'var(--accent-soft)',
                      color: 'var(--accent-primary)',
                      border: '1px solid var(--border-primary)',
                    }}
                    aria-hidden="true"
                  >
                    <Users size={18} />
                  </span>
                  <div>
                    <h3 className="text-sm font-bold">Zararsizlik nuqtasi (Break-even)</h3>
                    <p className="text-xs mt-0.5 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                      {breakEvenStudents !== null && breakEvenStudents !== undefined
                        ? `Doimiy xarajatlar (${fmtSom(breakEvenObj?.totalFixedExpensesSom)})ni qoplash uchun minimal faol o'quvchilar soni.${
                            breakEvenObj?.currentActiveStudents !== undefined
                              ? ` Hozirda: ${breakEvenObj.currentActiveStudents} nafar.`
                              : ''
                          }`
                        : breakEvenNote ||
                          "O'rtacha bitta o'quvchidan qoladigan sof ulush musbat bo'lmagani uchun hisoblab bo'lmadi."}
                    </p>
                  </div>
                </div>
                <div className="text-2xl font-bold tabular-nums shrink-0">
                  {breakEvenStudents !== null && breakEvenStudents !== undefined
                    ? `${Number(breakEvenStudents).toLocaleString('uz-UZ')} nafar`
                    : '—'}
                </div>
              </SurfaceCard>
            </>
          )}
        </div>
      )}

      {/* ==================== TAB 3: MONTH LOCKS & DISCOUNT LIMITS ==================== */}
      {activeTab === 'locks' && (
        <div className="space-y-4">
          {locksLoading && monthLocks.length === 0 && discountLimits.length === 0 ? (
            <SurfaceCard className="py-12 text-center text-xs">
              <Loader2 size={16} className="animate-spin inline mr-2" aria-hidden="true" />
              Yuklanmoqda…
            </SurfaceCard>
          ) : locksError && monthLocks.length === 0 && discountLimits.length === 0 ? (
            <EmptyState icon={AlertCircle} title="Yuklab bo'lmadi" description={locksError} />
          ) : (
            <>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <SurfaceCard className="space-y-4">
                  <div className="flex items-center gap-2">
                    <CalendarClock size={16} style={{ color: 'var(--accent-primary)' }} aria-hidden="true" />
                    <h2 className="text-sm font-bold">Hisobot oyini yopish / ochish</h2>
                  </div>
                  <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    Yopilgan oyda eski to&apos;lov va xarajatlar tasodifan tahrirlanmaydi yoki o&apos;chirilmaydi.
                  </p>
                  <form onSubmit={handlePrepareLock} className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label
                          htmlFor="lock-billing-month"
                          className="block text-xs font-semibold"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          Hisobot oyi
                        </label>
                        <input
                          id="lock-billing-month"
                          type="month"
                          required
                          value={lockForm.billingMonth}
                          onChange={(e) =>
                            setLockForm((p) => ({ ...p, billingMonth: e.target.value }))
                          }
                          className="w-full h-9 px-3 rounded-lg text-xs tabular-nums outline-none focus-visible:ring-2"
                          style={{
                            background: 'var(--bg-secondary)',
                            border: '1px solid var(--border-primary)',
                            color: 'var(--text-primary)',
                          }}
                        />
                      </div>
                      <div className="space-y-1">
                        <span
                          className="block text-xs font-semibold"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          Amal turi
                        </span>
                        <Select
                          value={lockForm.action}
                          onChange={(val) => setLockForm((p) => ({ ...p, action: val }))}
                          options={LOCK_ACTION_OPTIONS}
                          ariaLabel="Amal turi"
                          fullWidth
                          size="sm"
                        />
                      </div>
                    </div>
                    <div className="space-y-1">
                      <label
                        htmlFor="lock-reason"
                        className="block text-xs font-semibold"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        Sabab
                      </label>
                      <input
                        id="lock-reason"
                        type="text"
                        required
                        minLength={3}
                        value={lockForm.reason}
                        onChange={(e) => setLockForm((p) => ({ ...p, reason: e.target.value }))}
                        placeholder="Masalan: Oylik audit yakunlandi…"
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
                      className="h-9 px-4 rounded-lg text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
                      style={{
                        background:
                          lockForm.action === 'lock' ? 'var(--danger)' : 'var(--accent-primary)',
                      }}
                    >
                      {lockForm.action === 'lock' ? <Lock size={14} /> : <Unlock size={14} />}
                      <span>
                        {lockForm.action === 'lock' ? 'Oyni yopish' : 'Oyni qayta ochish'}
                      </span>
                    </button>
                  </form>

                  <div className="pt-2 space-y-2">
                    <h3 className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                      Saqlangan oylar holati
                    </h3>
                    {monthLocks.length === 0 ? (
                      <div
                        className="rounded-lg p-3 text-xs"
                        style={{
                          background: 'var(--bg-secondary)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        Hozircha birorta oy yopilmagan.
                      </div>
                    ) : (
                      <div className="divide-y" style={{ borderColor: 'var(--border-primary)' }}>
                        {monthLocks.map((row) => {
                          const bm = row.billing_month || row.billingMonth;
                          const locked = Boolean(row.is_locked ?? row.isLocked);
                          return (
                            <div
                              key={bm}
                              className="py-2.5 flex items-center justify-between gap-2 text-xs"
                            >
                              <div className="min-w-0">
                                <div className="font-semibold tabular-nums">
                                  {fmtMonthLabel(bm)} ({bm})
                                </div>
                                <div
                                  className="text-[11px] truncate"
                                  style={{ color: 'var(--text-secondary)' }}
                                >
                                  {row.locked_reason || row.lockedReason || '—'} ·{' '}
                                  {fmtDateTime(row.locked_at || row.lockedAt)}
                                </div>
                              </div>
                              <span
                                className="px-2 py-0.5 rounded-full text-[11px] font-semibold shrink-0"
                                style={{
                                  background: locked ? 'var(--danger-soft)' : 'var(--success-soft)',
                                  color: locked ? 'var(--danger)' : 'var(--success)',
                                  border: '1px solid var(--border-primary)',
                                }}
                              >
                                {locked ? 'Yopilgan' : 'Ochiq'}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </SurfaceCard>

                <SurfaceCard className="space-y-4">
                  <div className="flex items-center gap-2">
                    <Percent size={16} style={{ color: 'var(--accent-primary)' }} aria-hidden="true" />
                    <h2 className="text-sm font-bold">Rol bo&apos;yicha maksimal chegirma</h2>
                  </div>
                  <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    Xodim belgilangan foizdan yuqori chegirma bera olmaydi.
                  </p>
                  {discountLimits.length === 0 ? (
                    <EmptyState
                      icon={Percent}
                      title="Limitlar topilmadi"
                      description="Chegirma limitlari bazadan hali yuklanmadi."
                    />
                  ) : (
                    <div className="divide-y" style={{ borderColor: 'var(--border-primary)' }}>
                      {discountLimits.map((row) => {
                        const role = row.role;
                        const draftVal = discountDrafts[role] ?? String(row.max_discount_pct ?? 0);
                        return (
                          <div
                            key={role}
                            className="py-3 flex flex-wrap items-center justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-semibold">{fmtRoleUz(role)}</div>
                              <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                                Kod: {role}
                              </div>
                            </div>
                            <div className="flex items-center gap-2">
                              <input
                                type="number"
                                min={0}
                                max={100}
                                step="1"
                                value={draftVal}
                                aria-label={`${fmtRoleUz(role)} chegirma foizi`}
                                onChange={(e) =>
                                  setDiscountDrafts((p) => ({ ...p, [role]: e.target.value }))
                                }
                                className="w-20 h-9 px-2.5 rounded-lg text-xs font-semibold tabular-nums outline-none focus-visible:ring-2"
                                style={{
                                  background: 'var(--bg-secondary)',
                                  border: '1px solid var(--border-primary)',
                                  color: 'var(--text-primary)',
                                }}
                              />
                              <span className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                                %
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  const num = Number(draftVal);
                                  if (!Number.isFinite(num) || num < 0 || num > 100) {
                                    setNotice({
                                      tone: 'error',
                                      text: "Chegirma foizi 0 dan 100 gacha bo'lishi kerak.",
                                    });
                                    return;
                                  }
                                  setPendingDiscountConfirm({ role, pct: num });
                                }}
                                className="h-9 px-3 rounded-lg text-xs font-semibold cursor-pointer"
                                style={{
                                  background: 'var(--accent-primary)',
                                  color: '#FFFFFF',
                                }}
                              >
                                Saqlash
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </SurfaceCard>
              </div>
            </>
          )}
        </div>
      )}

      {/* ==================== TAB 4: SECURITY AUDIT LOGS ==================== */}
      {activeTab === 'audit' && (
        <SurfaceCard className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-[15px] font-bold">Xavfsizlik jurnali</h2>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                Oxirgi 200 ta muhim amal: muzlatish, oy yopish, chegirma limiti va hisob o&apos;chirish.
              </p>
            </div>
            <div className="relative w-full sm:w-64">
              <Search
                size={14}
                className="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                style={{ color: 'var(--text-secondary)' }}
                aria-hidden="true"
              />
              <input
                type="text"
                value={auditQuery}
                onChange={(e) => setAuditQuery(e.target.value)}
                aria-label="Jurnaldan qidirish"
                placeholder="Amal yoki rol bo'yicha…"
                className="w-full h-9 pl-8 pr-3 rounded-lg text-xs outline-none focus-visible:ring-2"
                style={{
                  background: 'var(--bg-secondary)',
                  border: '1px solid var(--border-primary)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>
          </div>

          {auditLoading && auditLogs.length === 0 ? (
            <div className="py-12 text-center text-xs">
              <Loader2 size={16} className="animate-spin inline mr-2" aria-hidden="true" />
              Jurnal yuklanmoqda…
            </div>
          ) : auditError ? (
            <EmptyState icon={AlertCircle} title="Yuklab bo'lmadi" description={auditError} />
          ) : filteredAuditLogs.length === 0 ? (
            <EmptyState
              icon={ShieldCheck}
              title="Yozuvlar topilmadi"
              description="Xavfsizlik jurnalida hozircha mos keladigan amallar yo'q."
            />
          ) : (
            <div className="overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0">
              <table className="w-full text-left border-collapse text-xs min-w-[680px]">
                <thead>
                  <tr
                    style={{
                      borderBottom: '1px solid var(--border-primary)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    <th className="py-2.5 pr-3 font-semibold">Vaqt</th>
                    <th className="py-2.5 pr-3 font-semibold">Amal</th>
                    <th className="py-2.5 pr-3 font-semibold">Bajaruvchi</th>
                    <th className="py-2.5 pr-3 font-semibold">Obyekt</th>
                    <th className="py-2.5 font-semibold">Tafsilotlar</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredAuditLogs.map((row, idx) => (
                    <tr
                      key={row.id || idx}
                      style={{ borderBottom: '1px solid var(--border-primary)' }}
                    >
                      <td className="py-2.5 pr-3 whitespace-nowrap tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                        {fmtDateTime(row.created_at || row.createdAt)}
                      </td>
                      <td className="py-2.5 pr-3 font-semibold">{fmtActionUz(row.action || row.actionType)}</td>
                      <td className="py-2.5 pr-3">
                        <span>{row.actorName || row.actor_name || fmtRoleUz(row.actorRole || row.actor_role)}</span>
                        {(row.actorRole || row.actor_role) && (
                          <span className="block text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                            {fmtRoleUz(row.actorRole || row.actor_role)}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 pr-3 tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                        {row.targetType || row.target_type || '—'}
                        {(row.targetId || row.target_id) ? (
                          <span className="block text-[11px] truncate max-w-[140px]">
                            {String(row.targetId || row.target_id)}
                          </span>
                        ) : null}
                      </td>
                      <td className="py-2.5 max-w-[260px] break-words" style={{ color: 'var(--text-secondary)' }}>
                        {row.summaryText || row.summary_text || fmtDetails(row.detailsJson || row.details_json || row.details)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </SurfaceCard>
      )}

      {/* ==================== TAB 5: ANONYMOUS FEEDBACK ==================== */}
      {activeTab === 'feedback' && (
        <SurfaceCard className="space-y-4">
          <div>
            <h2 className="text-[15px] font-bold">Xodimlar va o&apos;quvchilar fikrlari</h2>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
              Anonim yuborilgan fikrlarda muallif shaxsi yashiriladi.
            </p>
          </div>

          {feedbackLoading && feedbackItems.length === 0 ? (
            <div className="py-12 text-center text-xs">
              <Loader2 size={16} className="animate-spin inline mr-2" aria-hidden="true" />
              Fikrlar yuklanmoqda…
            </div>
          ) : feedbackError ? (
            <EmptyState icon={AlertCircle} title="Yuklab bo'lmadi" description={feedbackError} />
          ) : feedbackItems.length === 0 ? (
            <EmptyState
              icon={MessageSquare}
              title="Hozircha fikrlar yo'q"
              description="Qabulxona yoki xodimlar tomonidan yuborilgan taklif va fikrlar shu yerda ko'rinadi."
            />
          ) : (
            <div className="space-y-3">
              {feedbackItems.map((fb, idx) => {
                const isAnon = Boolean(fb.isAnonymous ?? fb.is_anonymous);
                const author = isAnon
                  ? 'Anonim foydalanuvchi'
                  : fb.authorName || fb.sender_name || fb.senderName || fb.user_name || "Ko'rsatilmagan";
                const catMap = {
                  teaching: "O'qitish",
                  schedule: 'Jadval',
                  facility: 'Sharoit',
                  finance: 'Moliya',
                  service: 'Xizmat',
                  suggestion: 'Taklif',
                  complaint: 'Etiroz',
                  general: 'Umumiy',
                };
                return (
                  <div
                    key={fb.id || idx}
                    className="rounded-xl p-4 space-y-2"
                    style={{
                      background: 'var(--bg-secondary)',
                      border: '1px solid var(--border-primary)',
                    }}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-semibold">{author}</span>
                        {!isAnon && fb.authorRole && (
                          <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                            ({fmtRoleUz(fb.authorRole)})
                          </span>
                        )}
                        {fb.category && (
                          <span
                            className="px-2 py-0.5 rounded-full text-[11px] font-medium"
                            style={{
                              background: 'var(--bg-card)',
                              border: '1px solid var(--border-primary)',
                              color: 'var(--text-secondary)',
                            }}
                          >
                            {catMap[fb.category] || fb.category}
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                        {fmtDateTime(fb.createdAt || fb.created_at)}
                      </span>
                    </div>
                    <p className="text-xs leading-relaxed whitespace-pre-wrap break-words">
                      {fb.message || fb.content || fb.text || '—'}
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </SurfaceCard>
      )}

      {/* ==================== TAB 6: PAYMENT GATEWAYS (OFD/MXIK) ==================== */}
      {activeTab === 'gateways' && (
        <div className="space-y-4">
          <SurfaceCard>
            <h2 className="text-[15px] font-bold">To&apos;lov tizimlari va OFD / MXIK holati</h2>
            <p className="text-xs mt-0.5 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              Bu bo&apos;lim server muhitidagi (env / bazadagi) haqiqiy merchant kalitlarini tekshiradi. Ulanmagan tizimlar ochiq ko&apos;rsatiladi.
            </p>
          </SurfaceCard>

          {gatewayLoading && gateways.length === 0 ? (
            <SurfaceCard className="py-12 text-center text-xs">
              <Loader2 size={16} className="animate-spin inline mr-2" aria-hidden="true" />
              Holat tekshirilmoqda…
            </SurfaceCard>
          ) : gatewayError ? (
            <EmptyState icon={AlertCircle} title="Tekshirib bo'lmadi" description={gatewayError} />
          ) : gateways.length === 0 ? (
            <EmptyState
              icon={CreditCard}
              title="To'lov shlyuzlari ma'lumoti yo'q"
              description="Serverdan Payme, Click, Uzum yoki OFD/MXIK holati qaytmadi."
            />
          ) : (
            <div className="space-y-4">
              {manualCard && (
                <SurfaceCard className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold">Qo&apos;lda karta orqali to&apos;lov</h3>
                    <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                      {manualCard.modeLabel || (manualCard.configured ? 'Sozlangan' : 'Karta kiritilmagan')}
                      {manualCard.configured && manualCard.cardMasked
                        ? ` · ${manualCard.bankName ? `${manualCard.bankName} · ` : ''}${manualCard.cardMasked}`
                        : ''}
                    </p>
                  </div>
                  <span
                    className="px-2.5 py-1 rounded-full text-[11px] font-semibold shrink-0"
                    style={{
                      background: manualCard.configured ? 'var(--success-soft)' : 'var(--warning-soft)',
                      color: manualCard.configured ? 'var(--success)' : 'var(--warning)',
                      border: '1px solid var(--border-primary)',
                    }}
                  >
                    {manualCard.configured ? 'Faol (qo\'lda)' : 'Kiritilmagan'}
                  </span>
                </SurfaceCard>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {gateways.map((gw, idx) => {
                const configured = Boolean(gw.configured);
                const missing = Array.isArray(gw.missingFields)
                  ? gw.missingFields
                  : Array.isArray(gw.missing_fields)
                    ? gw.missing_fields
                    : [];
                return (
                  <SurfaceCard key={gw.id || gw.name || idx} className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="text-sm font-bold">{gw.name || gw.provider || gw.id}</h3>
                        <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                          {gw.modeLabel || gw.mode_label || (configured ? 'Sozlangan' : 'Ulanmagan')}
                        </p>
                      </div>
                      <span
                        className="px-2.5 py-1 rounded-full text-[11px] font-semibold shrink-0"
                        style={{
                          background: configured ? 'var(--success-soft)' : 'var(--warning-soft)',
                          color: configured ? 'var(--success)' : 'var(--warning)',
                          border: '1px solid var(--border-primary)',
                        }}
                      >
                        {configured ? 'Ulangan' : 'Ulanmagan'}
                      </span>
                    </div>
                    {!configured && missing.length > 0 && (
                      <div
                        className="rounded-xl p-3 space-y-1 text-xs"
                        style={{
                          background: 'var(--bg-secondary)',
                          border: '1px solid var(--border-primary)',
                        }}
                      >
                        <div className="font-semibold" style={{ color: 'var(--text-secondary)' }}>
                          Yetishmayotgan sozlamalar:
                        </div>
                        <ul className="list-disc pl-4 space-y-0.5 tabular-nums">
                          {missing.map((field) => (
                            <li key={field} className="break-all">
                              {field}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {configured && (
                      <div className="text-xs" style={{ color: 'var(--success)' }}>
                        Barcha majburiy kalitlar serverda aniqlangan.
                      </div>
                    )}
                  </SurfaceCard>
                );
              })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Confirmation Modals */}
      <ConfirmDialog
        open={Boolean(pendingLockConfirm)}
        title="Tasdiqlaysizmi?"
        description={
          pendingLockConfirm?.isLocked
            ? `${fmtMonthLabel(pendingLockConfirm.billingMonth)} (${pendingLockConfirm.billingMonth}) oyi yopiladi. Ushbu oydagi moliyaviy yozuvlarni tahrirlash cheklanadi.`
            : `${fmtMonthLabel(pendingLockConfirm?.billingMonth)} (${pendingLockConfirm?.billingMonth}) oyi qayta ochiladi.`
        }
        confirmLabel={pendingLockConfirm?.isLocked ? 'Ha, oyni yopish' : 'Ha, oyni ochish'}
        confirmTone={pendingLockConfirm?.isLocked ? 'danger' : 'primary'}
        busy={lockSubmitting}
        onCancel={() => setPendingLockConfirm(null)}
        onConfirm={handleSubmitLock}
      >
        {pendingLockConfirm?.reason && (
          <div
            className="rounded-xl p-3 text-xs"
            style={{
              background: 'var(--bg-secondary)',
              border: '1px solid var(--border-primary)',
            }}
          >
            <span style={{ color: 'var(--text-secondary)' }}>Sabab: </span>
            <span className="font-medium break-words">{pendingLockConfirm.reason}</span>
          </div>
        )}
      </ConfirmDialog>

      <ConfirmDialog
        open={Boolean(pendingDiscountConfirm)}
        title="Tasdiqlaysizmi?"
        description={
          pendingDiscountConfirm
            ? `${fmtRoleUz(pendingDiscountConfirm.role)} roli uchun maksimal chegirma limiti ${pendingDiscountConfirm.pct}% etib belgilanadi.`
            : ''
        }
        confirmLabel="Ha, saqlash"
        busy={discountSubmitting}
        onCancel={() => setPendingDiscountConfirm(null)}
        onConfirm={handleSubmitDiscount}
      />
    </div>
  );
}
