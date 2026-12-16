import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useOutletContext, useSearchParams } from 'react-router-dom';
import {
  Wallet,
  TrendingUp,
  AlertTriangle,
  Users,
  Plus,
  Phone,
  Edit3,
  X,
  CheckCircle2,
  ShieldAlert,
  CreditCard,
  Copy,
  Check,
  Coins,
  Send,
  Gift,
  Loader2,
} from 'lucide-react';
import receptionApi from '../../services/receptionApi';
import Select from '../../shared/components/ui/Select';
import { useToast } from '../../shared/hooks/useToast';
import {
  stripRoleParentheses,
  formatCardNumberDisplay,
} from '../../shared/utils/validation';

const TABS = [
  { key: 'payroll', label: 'Ustozlar oyligi' },
  { key: 'coins', label: 'Tangalar' },
  { key: 'paid', label: "To'laganlar" },
  { key: 'debtors', label: 'Qarzdorlar' },
  { key: 'red_list', label: 'Red List' },
];

const PAYMENT_METHODS = [
  { value: 'cash', label: 'Naqd pul' },
  { value: 'card', label: 'Plastik karta' },
  { value: 'click', label: 'Click' },
  { value: 'payme', label: 'Payme' },
  { value: 'bank', label: "Bank o'tkazmasi" },
];

const INPUT_CLS =
  'w-full h-10 px-3 rounded-lg text-[13.5px] bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent-primary)] transition';

const LABEL_CLS =
  'block text-[12px] font-semibold text-[var(--text-secondary)] mb-1.5';

function currentMonthIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function formatUzs(val) {
  const n = Number(val || 0);
  return `${Math.round(n).toLocaleString('uz-UZ')} so'm`;
}

export default function ReceptionFinancePage() {
  const outlet = useOutletContext() || {};
  const { toast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const [month, setMonth] = useState(currentMonthIso());
  const [tab, setTab] = useState('payroll');
  const [loading, setLoading] = useState(true);
  const [finance, setFinance] = useState({
    summary: {
      collectedTotalUzs: 0,
      expectedTotalUzs: 0,
      totalDebtUzs: 0,
      totalTeacherPayrollUzs: 0,
      paidCount: 0,
      debtorCount: 0,
      redListCount: 0,
    },
    teacherPayroll: [],
    paidStudents: [],
    debtorStudents: [],
    redListStudents: [],
    recentPayments: [],
  });
  const [coinsData, setCoinsData] = useState({
    month: currentMonthIso(),
    totalCoins: 1000,
    totalStudents: 0,
    allocations: [],
    studentBalances: [],
    recentLedger: [],
  });
  const [coinPoolInput, setCoinPoolInput] = useState('1000');
  const [savingCoins, setSavingCoins] = useState(false);
  const [allStudents, setAllStudents] = useState([]);
  const [copiedCardId, setCopiedCardId] = useState('');

  // Record student payment modal
  const [payOpen, setPayOpen] = useState(false);
  const [paySaving, setPaySaving] = useState(false);
  const [payForm, setPayForm] = useState({
    studentId: '',
    amountUzs: '',
    method: 'cash',
    billingMonth: currentMonthIso(),
    note: '',
  });

  // Teacher share edit modal
  const [shareTarget, setShareTarget] = useState(null);
  const [shareValue, setShareValue] = useState('50');
  const [shareSaving, setShareSaving] = useState(false);

  // Teacher salary payout transfer modal
  const [payoutTarget, setPayoutTarget] = useState(null);
  const [payoutAmount, setPayoutAmount] = useState('');
  const [payoutCard, setPayoutCard] = useState('');
  const [payoutNote, setPayoutNote] = useState('');
  const [payoutSaving, setPayoutSaving] = useState(false);

  // Award / Redeem coins modal
  const [coinModalOpen, setCoinModalOpen] = useState(false);
  const [coinForm, setCoinForm] = useState({
    teacherId: '',
    studentId: '',
    amount: '10',
    kind: 'award',
    reason: 'Darsda faollik uchun',
  });
  const [awardingCoin, setAwardingCoin] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [finRes, stuRes, coinsRes] = await Promise.all([
        receptionApi.getFinance(month),
        receptionApi.getStudents({ status: 'all' }),
        receptionApi.getCoins(month).catch(() => null),
      ]);
      setFinance({
        summary: finRes.summary || {
          collectedTotalUzs: 0,
          expectedTotalUzs: 0,
          totalDebtUzs: 0,
          totalTeacherPayrollUzs: 0,
          paidCount: 0,
          debtorCount: 0,
          redListCount: 0,
        },
        teacherPayroll: finRes.teacherPayroll || [],
        paidStudents: finRes.paidStudents || [],
        debtorStudents: finRes.debtorStudents || [],
        redListStudents: finRes.redListStudents || [],
        recentPayments: finRes.recentPayments || [],
      });
      setAllStudents(stuRes.items || []);
      if (coinsRes) {
        setCoinsData(coinsRes);
        setCoinPoolInput(String(coinsRes.totalCoins ?? 1000));
      }
    } catch (err) {
      toast.error(err.message || "Moliya ma'lumotlarini yuklab bo'lmadi.");
    } finally {
      setLoading(false);
    }
  }, [month, toast]);

  useEffect(() => {
    loadData();
  }, [loadData, outlet.refreshTick]);

  useEffect(() => {
    if (searchParams.get('pay') === '1') {
      setPayOpen(true);
      const next = new URLSearchParams(searchParams);
      next.delete('pay');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const studentSelectOptions = useMemo(
    () =>
      allStudents.map((s) => ({
        value: s.id,
        label: stripRoleParentheses(s.fullName),
        sublabel: [
          s.groupCode,
          s.debtAmountSom > 0 ? `Qarz: ${formatUzs(s.debtAmountSom)}` : "To'langan",
        ]
          .filter(Boolean)
          .join(' · '),
      })),
    [allStudents]
  );

  const teacherSelectOptions = useMemo(
    () =>
      (coinsData.allocations || []).map((t) => ({
        value: t.teacherId,
        label: `${stripRoleParentheses(t.teacherName)} (${t.remainingCoins} qoldiq)`,
      })),
    [coinsData.allocations]
  );

  const openPaymentForStudent = (studentRow) => {
    setPayForm({
      studentId: studentRow?.studentId || '',
      amountUzs:
        studentRow?.debtAmountUzs > 0
          ? String(studentRow.debtAmountUzs)
          : studentRow?.monthlyPriceUzs > 0
            ? String(studentRow.monthlyPriceUzs)
            : '',
      method: 'cash',
      billingMonth: month,
      note: '',
    });
    setPayOpen(true);
  };

  const handlePaySubmit = async (e) => {
    e.preventDefault();
    if (!payForm.studentId) {
      toast.error("O'quvchini tanlang.");
      return;
    }
    const amt = Number(payForm.amountUzs);
    if (!Number.isFinite(amt) || amt <= 0) {
      toast.error("To'lov summasini kiriting.");
      return;
    }
    setPaySaving(true);
    try {
      const res = await receptionApi.recordPayment({
        studentId: payForm.studentId,
        amountUzs: amt,
        method: payForm.method,
        billingMonth: payForm.billingMonth || month,
        note: payForm.note,
      });
      toast.success(res.message || "To'lov qabul qilindi.", { force: true });
      setPayOpen(false);
      await loadData();
      outlet.triggerRefresh?.();
    } catch (err) {
      toast.error(err.message || "To'lovni saqlab bo'lmadi.");
    } finally {
      setPaySaving(false);
    }
  };

  const openShareModal = (teacherRow) => {
    setShareTarget(teacherRow);
    setShareValue(String(teacherRow.sharePct ?? 50));
  };

  const handleShareSubmit = async (e) => {
    e.preventDefault();
    if (!shareTarget) return;
    const pct = Number(shareValue);
    if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
      toast.error("Ulush foizi 0 dan 100 gacha bo'lishi kerak.");
      return;
    }
    setShareSaving(true);
    try {
      const res = await receptionApi.updateTeacherShare(shareTarget.teacherId, pct);
      toast.success(res.message || 'Ustoz ulushi yangilandi.', { force: true });
      setShareTarget(null);
      await loadData();
      outlet.triggerRefresh?.();
    } catch (err) {
      toast.error(err.message || "Ulushni yangilab bo'lmadi.");
    } finally {
      setShareSaving(false);
    }
  };

  const openPayoutModal = (row) => {
    const remaining = Math.max(0, Number(row.salaryDueUzs || 0) - Number(row.paidOutThisMonthUzs || 0));
    setPayoutTarget(row);
    setPayoutAmount(String(remaining > 0 ? remaining : row.salaryDueUzs || ''));
    setPayoutCard(row.payoutCardNumber ? formatCardNumberDisplay(row.payoutCardNumber) : '');
    setPayoutNote(`${month} oyi oylik o'tkazmasi`);
  };

  const handlePayoutSubmit = async (e) => {
    e.preventDefault();
    if (!payoutTarget) return;
    const amt = Number(payoutAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      toast.error("O'tkazma summasini kiriting.");
      return;
    }
    setPayoutSaving(true);
    try {
      const res = await receptionApi.recordTeacherPayout({
        teacherId: payoutTarget.teacherId,
        amountUzs: amt,
        cardNumber: payoutCard.replace(/\D/g, '').slice(0, 16),
        billingMonth: month,
        note: payoutNote,
      });
      toast.success(res.message || "Oylik o'tkazmasi qayd etildi.", { force: true });
      setPayoutTarget(null);
      await loadData();
      outlet.triggerRefresh?.();
    } catch (err) {
      toast.error(err.message || "O'tkazmani saqlab bo'lmadi.");
    } finally {
      setPayoutSaving(false);
    }
  };

  const handleSaveCoinPool = async (e) => {
    e.preventDefault();
    const total = Math.max(0, Math.round(Number(coinPoolInput) || 0));
    setSavingCoins(true);
    try {
      const res = await receptionApi.updateCoinBudget({ month, totalCoins: total });
      toast.success(res.message || 'Oylik tangalar ustozlarga taqsimlandi.', { force: true });
      await loadData();
    } catch (err) {
      toast.error(err.message || 'Tangalarni taqsimlashda xatolik.');
    } finally {
      setSavingCoins(false);
    }
  };

  const handleAwardCoin = async (e) => {
    e.preventDefault();
    if (!coinForm.studentId) {
      toast.error("O'quvchini tanlang.");
      return;
    }
    const amt = Math.round(Number(coinForm.amount) || 0);
    if (amt <= 0) {
      toast.error('Tanga sonini kiriting.');
      return;
    }
    setAwardingCoin(true);
    try {
      const res = await receptionApi.awardCoins({
        month,
        teacherId: coinForm.teacherId || undefined,
        studentId: coinForm.studentId,
        amount: amt,
        kind: coinForm.kind,
        reason: coinForm.reason,
      });
      toast.success(res.message || 'Tangalar yangilandi.', { force: true });
      setCoinModalOpen(false);
      await loadData();
    } catch (err) {
      toast.error(err.message || 'Tanga operatsiyasida xatolik.');
    } finally {
      setAwardingCoin(false);
    }
  };

  const copyCard = async (card, id) => {
    if (!card) return;
    try {
      await navigator.clipboard?.writeText(card);
      setCopiedCardId(id);
      setTimeout(() => setCopiedCardId(''), 1800);
    } catch {
      // ignore
    }
  };

  const summary = finance.summary;
  const tabCounts = {
    payroll: finance.teacherPayroll.length,
    coins: coinsData.totalCoins ?? 1000,
    paid: finance.paidStudents.length,
    debtors: finance.debtorStudents.length,
    red_list: finance.redListStudents.length,
  };

  const renderStudentFinanceTable = (rows, emptyText) => {
    if (rows.length === 0) {
      return (
        <div className="py-14 text-center text-[13.5px] text-[var(--text-secondary)]">
          {emptyText}
        </div>
      );
    }
    return (
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse min-w-[820px]">
          <thead>
            <tr className="border-b border-[var(--border-primary)] bg-[var(--bg-secondary)]/60 text-[11.5px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
              <th className="py-3 px-4">O&apos;quvchi</th>
              <th className="py-3 px-4">Guruh / Ustoz</th>
              <th className="py-3 px-4">Oylik narx</th>
              <th className="py-3 px-4">Shu oy to&apos;lagan</th>
              <th className="py-3 px-4">Qarzdorlik</th>
              <th className="py-3 px-4 text-right">Amal</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-primary)] text-[13px]">
            {rows.map((row) => (
              <tr
                key={`${row.studentId}-${row.groupId}`}
                className="hover:bg-[var(--bg-secondary)]/40 transition-colors"
              >
                <td className="py-3.5 px-4">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-[var(--text-primary)]">
                      {stripRoleParentheses(row.fullName)}
                    </span>
                    {row.isRedList && (
                      <span
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10.5px] font-semibold"
                        style={{ background: 'var(--danger-soft)', color: 'var(--danger)' }}
                      >
                        <ShieldAlert size={11} /> Red List
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 mt-0.5 text-[12px] text-[var(--text-secondary)] tabular-nums">
                    {row.phone && (
                      <a
                        href={`tel:${row.phone}`}
                        className="inline-flex items-center gap-1 hover:text-[var(--accent-primary)]"
                      >
                        <Phone size={11} strokeWidth={1.65} /> {row.phone}
                      </a>
                    )}
                    {row.parentPhone && <span>Ota-ona: {row.parentPhone}</span>}
                  </div>
                </td>
                <td className="py-3.5 px-4">
                  <div className="font-semibold text-[var(--text-primary)]">{row.groupCode}</div>
                  <div className="text-[12px] text-[var(--text-secondary)]">
                    {stripRoleParentheses(row.teacherName)}
                  </div>
                </td>
                <td className="py-3.5 px-4 tabular-nums font-medium text-[var(--text-primary)]">
                  {formatUzs(row.monthlyPriceUzs)}
                </td>
                <td className="py-3.5 px-4 tabular-nums font-semibold text-[var(--text-primary)]">
                  {formatUzs(row.paidThisMonthUzs)}
                </td>
                <td className="py-3.5 px-4 tabular-nums font-semibold">
                  {row.debtAmountUzs > 0 ? (
                    <span style={{ color: 'var(--danger)' }}>{formatUzs(row.debtAmountUzs)}</span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[12px]" style={{ color: 'var(--text-secondary)' }}>
                      <CheckCircle2 size={13} style={{ color: 'var(--accent-primary)' }} /> Qarz yo&apos;q
                    </span>
                  )}
                </td>
                <td className="py-3.5 px-4 text-right">
                  <button
                    type="button"
                    onClick={() => openPaymentForStudent(row)}
                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[var(--accent-primary)] text-white text-[12px] font-semibold hover:opacity-95 transition cursor-pointer"
                  >
                    <Plus size={13} strokeWidth={1.8} />
                    To&apos;lov
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  };

  return (
    <div className="w-full space-y-5 pb-8" data-testid="reception-finance-page">
      {/* Compact Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <input
          type="month"
          value={month}
          onChange={(e) => setMonth(e.target.value || currentMonthIso())}
          className="h-9 px-3 rounded-lg text-[13px] font-semibold bg-[var(--bg-card)] border border-[var(--border-primary)] text-[var(--text-primary)] outline-none"
        />
        <button
          type="button"
          onClick={() => openPaymentForStudent(null)}
          className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[var(--accent-primary)] text-white text-[13px] font-semibold hover:opacity-95 transition cursor-pointer"
        >
          <Plus size={15} strokeWidth={1.8} />
          To&apos;lov qabul qilish
        </button>
      </div>

      {/* 4 Matte KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-xl p-4">
          <div className="flex items-center justify-between text-[12px] font-semibold text-[var(--text-secondary)]">
            <span>Oylik tushum ({month})</span>
            <Wallet size={15} strokeWidth={1.65} className="text-[var(--accent-primary)]" />
          </div>
          <div className="text-[20px] font-bold tabular-nums text-[var(--text-primary)] mt-2">
            {formatUzs(summary.collectedTotalUzs)}
          </div>
          <div className="text-[12px] text-[var(--text-secondary)] mt-1 tabular-nums">
            To&apos;laganlar: {summary.paidCount} nafar
          </div>
        </div>

        <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-xl p-4">
          <div className="flex items-center justify-between text-[12px] font-semibold text-[var(--text-secondary)]">
            <span>Kutilayotgan tushum</span>
            <TrendingUp size={15} strokeWidth={1.65} className="text-[var(--text-secondary)]" />
          </div>
          <div className="text-[20px] font-bold tabular-nums text-[var(--text-primary)] mt-2">
            {formatUzs(summary.expectedTotalUzs)}
          </div>
          <div className="text-[12px] text-[var(--text-secondary)] mt-1">
            Faol guruhlar bo&apos;yicha
          </div>
        </div>

        <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-xl p-4">
          <div className="flex items-center justify-between text-[12px] font-semibold text-[var(--text-secondary)]">
            <span>Jami qarzdorlik</span>
            <AlertTriangle size={15} strokeWidth={1.65} style={{ color: 'var(--danger)' }} />
          </div>
          <div className="text-[20px] font-bold tabular-nums mt-2" style={{ color: summary.totalDebtUzs > 0 ? 'var(--danger)' : 'var(--text-primary)' }}>
            {formatUzs(summary.totalDebtUzs)}
          </div>
          <div className="text-[12px] text-[var(--text-secondary)] mt-1 tabular-nums">
            Qarzdor: {summary.debtorCount ?? 0} · Red List: {summary.redListCount ?? 0}
          </div>
        </div>

        <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-xl p-4">
          <div className="flex items-center justify-between text-[12px] font-semibold text-[var(--text-secondary)]">
            <span>Ustozlar oyligi fondi</span>
            <Users size={15} strokeWidth={1.65} className="text-[var(--accent-primary)]" />
          </div>
          <div className="text-[20px] font-bold tabular-nums text-[var(--text-primary)] mt-2">
            {formatUzs(summary.totalTeacherPayrollUzs)}
          </div>
          <div className="text-[12px] text-[var(--text-secondary)] mt-1 tabular-nums">
            Ustozlar: {finance.teacherPayroll.length} nafar
          </div>
        </div>
      </div>

      {/* Tabs + Content Card */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-xl overflow-hidden">
        <div className="p-3 border-b border-[var(--border-primary)] flex flex-wrap items-center gap-1.5">
          {TABS.map((t) => {
            const active = tab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setTab(t.key)}
                data-testid={`finance-tab-${t.key}`}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12.5px] font-semibold transition cursor-pointer ${
                  active
                    ? 'bg-[var(--accent-primary)] text-white'
                    : 'bg-[var(--bg-secondary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-primary)]'
                }`}
              >
                {t.key === 'coins' && <Coins size={13} />}
                <span>{t.label}</span>
                <span
                  className={`text-[11px] font-bold tabular-nums px-1.5 py-0.5 rounded ${
                    active ? 'bg-white/20 text-white' : 'bg-[var(--bg-card)] text-[var(--text-primary)]'
                  }`}
                >
                  {tabCounts[t.key]}
                </span>
              </button>
            );
          })}
        </div>

        {loading ? (
          <div className="py-16 flex items-center justify-center">
            <div className="animate-spin rounded-full h-7 w-7 border-2 border-[var(--accent-primary)] border-t-transparent" />
          </div>
        ) : tab === 'payroll' ? (
          finance.teacherPayroll.length === 0 ? (
            <div className="py-14 text-center text-[13.5px] text-[var(--text-secondary)]">
              Faol ustozlar topilmadi.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[960px]">
                <thead>
                  <tr className="border-b border-[var(--border-primary)] bg-[var(--bg-secondary)]/60 text-[11.5px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                    <th className="py-3 px-4">Ustoz</th>
                    <th className="py-3 px-4">Ulangan karta</th>
                    <th className="py-3 px-4">Guruh / Talaba</th>
                    <th className="py-3 px-4">Tushum</th>
                    <th className="py-3 px-4">Ulush %</th>
                    <th className="py-3 px-4">Hisoblangan / O&apos;tkazilgan</th>
                    <th className="py-3 px-4 text-right">Oylik</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-primary)] text-[13px]">
                  {finance.teacherPayroll.map((row) => (
                    <tr
                      key={row.teacherId}
                      className="hover:bg-[var(--bg-secondary)]/40 transition-colors"
                    >
                      <td className="py-3.5 px-4">
                        <div className="font-semibold text-[var(--text-primary)]">
                          {stripRoleParentheses(row.fullName)}
                        </div>
                        <div className="text-[12px] text-[var(--text-secondary)] tabular-nums">
                          {row.displayCode || '—'} · {row.role === 'support_teacher' ? 'Support' : 'Asosiy'}
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        {row.payoutCardNumber ? (
                          <div className="inline-flex items-center gap-1.5 text-xs font-mono tabular-nums px-2 py-1 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-primary)]">
                            <CreditCard size={12} className="text-[var(--accent-primary)] shrink-0" />
                            <span>{formatCardNumberDisplay(row.payoutCardNumber)}</span>
                            <button
                              type="button"
                              onClick={() => copyCard(row.payoutCardNumber, row.teacherId)}
                              className="p-0.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                              title="Kartani nusxalash"
                            >
                              {copiedCardId === row.teacherId ? (
                                <Check size={12} style={{ color: 'var(--success)' }} />
                              ) : (
                                <Copy size={12} />
                              )}
                            </button>
                          </div>
                        ) : (
                          <span className="text-xs text-[var(--text-muted)]">Karta ulanmagan</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 tabular-nums text-[var(--text-primary)] text-xs">
                        {row.groupsCount} guruh · {row.studentsCount} talaba
                      </td>
                      <td className="py-3.5 px-4 tabular-nums font-semibold text-[var(--text-primary)]">
                        {formatUzs(row.collectedUzs)}
                        {row.debtUzs > 0 && (
                          <div className="text-[11px] font-normal" style={{ color: 'var(--danger)' }}>
                            Qarz: {formatUzs(row.debtUzs)}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <button
                          type="button"
                          onClick={() => openShareModal(row)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] text-[12.5px] font-bold tabular-nums text-[var(--text-primary)] hover:border-[var(--accent-primary)] transition cursor-pointer"
                        >
                          {row.sharePct}%
                          <Edit3 size={12} strokeWidth={1.65} className="text-[var(--text-secondary)]" />
                        </button>
                      </td>
                      <td className="py-3.5 px-4 tabular-nums">
                        <div className="font-bold text-[13.5px] text-[var(--accent-primary)]">
                          {formatUzs(row.salaryDueUzs)}
                        </div>
                        {Number(row.paidOutThisMonthUzs || 0) > 0 && (
                          <div className="text-[11px] text-[var(--text-secondary)]">
                            O&apos;tkazilgan: {formatUzs(row.paidOutThisMonthUzs)}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => openPayoutModal(row)}
                          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-[12px] font-semibold text-[var(--text-primary)] hover:border-[var(--accent-primary)] transition cursor-pointer"
                        >
                          <Send size={12} />
                          <span>O&apos;tkazish</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : tab === 'coins' ? (
          <div className="p-5 space-y-6" data-testid="reception-coins-panel">
            {/* Monthly Center Coin Pool Distributor */}
            <form
              onSubmit={handleSaveCoinPool}
              className="rounded-xl p-4 bg-[var(--bg-secondary)] border border-[var(--border-primary)] flex flex-col md:flex-row md:items-end justify-between gap-4"
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
                  <Coins size={16} className="text-[var(--accent-primary)]" />
                  <span>Oylik motivatsiya tangalari fondi ({month})</span>
                </div>
                <p className="text-xs text-[var(--text-secondary)]">
                  Jami tanga soni barcha ustozlarga ularning faol o&apos;quvchilari soniga proporsional bo&apos;lib beriladi.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="number"
                  min={0}
                  step={50}
                  value={coinPoolInput}
                  onChange={(e) => setCoinPoolInput(e.target.value)}
                  className="w-32 h-9 px-3 rounded-lg text-sm font-bold tabular-nums bg-[var(--bg-card)] border border-[var(--border-primary)] text-[var(--text-primary)] outline-none"
                  aria-label="Oylik jami tangalar"
                />
                <button
                  type="submit"
                  disabled={savingCoins}
                  className="h-9 px-3.5 rounded-lg bg-[var(--accent-primary)] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {savingCoins && <Loader2 size={13} className="animate-spin" />}
                  <span>Taqsimlash</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCoinForm({
                      teacherId: coinsData.allocations?.[0]?.teacherId || '',
                      studentId: allStudents[0]?.id || '',
                      amount: '10',
                      kind: 'award',
                      reason: 'Darsda faollik uchun',
                    });
                    setCoinModalOpen(true);
                  }}
                  className="h-9 px-3.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-primary)] text-[var(--text-primary)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Gift size={13} className="text-[var(--accent-primary)]" />
                  <span>Tanga berish / Yechish</span>
                </button>
              </div>
            </form>

            {/* Teachers Proportional Split */}
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)] mb-2.5">
                Ustozlar bo&apos;yicha taqsimot ({coinsData.allocations?.length || 0} ustoz ·{' '}
                {coinsData.totalStudents || 0} o&apos;quvchi)
              </h3>
              <div className="overflow-x-auto rounded-xl border border-[var(--border-primary)]">
                <table className="w-full text-left border-collapse min-w-[680px]">
                  <thead>
                    <tr className="border-b border-[var(--border-primary)] bg-[var(--bg-secondary)]/60 text-[11px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                      <th className="py-2.5 px-4">Ustoz</th>
                      <th className="py-2.5 px-4">O&apos;quvchilar</th>
                      <th className="py-2.5 px-4">Ajratilgan tanga</th>
                      <th className="py-2.5 px-4">Berilgan</th>
                      <th className="py-2.5 px-4 text-right">Qoldiq</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-primary)] text-[13px]">
                    {(coinsData.allocations || []).map((a) => (
                      <tr key={a.teacherId}>
                        <td className="py-3 px-4 font-semibold text-[var(--text-primary)]">
                          {stripRoleParentheses(a.teacherName)}
                          {a.displayCode && (
                            <span className="ml-2 text-[11px] font-mono text-[var(--text-secondary)]">
                              {a.displayCode}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 tabular-nums text-[var(--text-secondary)]">
                          {a.studentsCount} nafar
                        </td>
                        <td className="py-3 px-4 tabular-nums font-bold text-[var(--accent-primary)]">
                          {a.allocatedCoins} tanga
                        </td>
                        <td className="py-3 px-4 tabular-nums text-[var(--text-secondary)]">
                          {a.awardedCoins}
                        </td>
                        <td className="py-3 px-4 text-right tabular-nums font-semibold text-[var(--text-primary)]">
                          {a.remainingCoins}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Student Coin Balances */}
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)] mb-2.5">
                O&apos;quvchilar tanga balansi ({coinsData.studentBalances?.length || 0})
              </h3>
              {(coinsData.studentBalances || []).length === 0 ? (
                <div className="rounded-xl p-6 text-center text-xs text-[var(--text-secondary)] bg-[var(--bg-secondary)] border border-[var(--border-primary)]">
                  Hali o&apos;quvchilarga tanga berilmagan.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {coinsData.studentBalances.slice(0, 12).map((sb) => (
                    <div
                      key={sb.studentId}
                      className="rounded-xl p-3 bg-[var(--bg-secondary)] border border-[var(--border-primary)] flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-semibold truncate">
                          {stripRoleParentheses(sb.studentName)}
                        </div>
                        <div className="text-[11px] tabular-nums text-[var(--text-secondary)]">
                          {sb.displayCode}
                        </div>
                      </div>
                      <span className="px-2.5 py-1 rounded-lg text-xs font-bold tabular-nums bg-[var(--accent-soft)] text-[var(--accent-primary)] shrink-0">
                        {sb.balance} tanga
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : tab === 'paid' ? (
          renderStudentFinanceTable(finance.paidStudents, "Bu oyda to'lov qilgan o'quvchilar hali yo'q.")
        ) : tab === 'debtors' ? (
          renderStudentFinanceTable(finance.debtorStudents, "Hozircha qarzdor o'quvchilar yo'q.")
        ) : (
          renderStudentFinanceTable(finance.redListStudents, "Red List ro'yxatida o'quvchi yo'q.")
        )}
      </div>

      {/* Record Student Payment Modal */}
      {payOpen && (
        <div
          className="fixed inset-0 z-[320] bg-black/60 flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPayOpen(false);
          }}
        >
          <div className="w-full max-w-md bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-primary)]">
              <h2 className="text-[16px] font-bold text-[var(--text-primary)]">
                To&apos;lov qabul qilish
              </h2>
              <button
                type="button"
                onClick={() => setPayOpen(false)}
                className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)] cursor-pointer"
                aria-label="Yopish"
              >
                <X size={18} strokeWidth={1.65} />
              </button>
            </div>

            <form onSubmit={handlePaySubmit} className="p-5 space-y-4">
              <div>
                <label className={LABEL_CLS}>O&apos;quvchi *</label>
                <Select
                  value={payForm.studentId}
                  onChange={(val) => {
                    const stu = allStudents.find((s) => s.id === val);
                    setPayForm((p) => ({
                      ...p,
                      studentId: val,
                      amountUzs:
                        p.amountUzs || (stu?.debtAmountSom > 0 ? String(stu.debtAmountSom) : ''),
                    }));
                  }}
                  options={studentSelectOptions}
                  placeholder="O'quvchini tanlang"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={LABEL_CLS}>Summa (so&apos;m) *</label>
                  <input
                    type="number"
                    min={1000}
                    step={1000}
                    required
                    value={payForm.amountUzs}
                    onChange={(e) => setPayForm((p) => ({ ...p, amountUzs: e.target.value }))}
                    placeholder="600000"
                    className={INPUT_CLS}
                  />
                </div>
                <div>
                  <label className={LABEL_CLS}>To&apos;lov turi</label>
                  <Select
                    value={payForm.method}
                    onChange={(v) => setPayForm((p) => ({ ...p, method: v }))}
                    options={PAYMENT_METHODS}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={LABEL_CLS}>Hisob oyi</label>
                  <input
                    type="month"
                    value={payForm.billingMonth}
                    onChange={(e) => setPayForm((p) => ({ ...p, billingMonth: e.target.value }))}
                    className={INPUT_CLS}
                  />
                </div>
                <div>
                  <label className={LABEL_CLS}>Izoh</label>
                  <input
                    type="text"
                    value={payForm.note}
                    onChange={(e) => setPayForm((p) => ({ ...p, note: e.target.value }))}
                    placeholder="Kvitansiya yoki izoh"
                    className={INPUT_CLS}
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-primary)]">
                <button
                  type="button"
                  onClick={() => setPayOpen(false)}
                  className="h-9 px-4 rounded-lg border border-[var(--border-primary)] text-[13px] font-semibold text-[var(--text-secondary)] cursor-pointer"
                >
                  Bekor qilish
                </button>
                <button
                  type="submit"
                  disabled={paySaving}
                  className="h-9 px-4 rounded-lg bg-[var(--accent-primary)] text-white text-[13px] font-semibold hover:opacity-95 disabled:opacity-50 cursor-pointer"
                >
                  {paySaving ? 'Saqlanmoqda...' : 'Tasdiqlash'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Teacher Share Edit Modal */}
      {shareTarget && (
        <div
          className="fixed inset-0 z-[320] bg-black/60 flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShareTarget(null);
          }}
        >
          <div className="w-full max-w-sm bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-primary)]">
              <div>
                <h2 className="text-[15.5px] font-bold text-[var(--text-primary)]">
                  Ustoz ulushi (%)
                </h2>
                <p className="text-[12px] text-[var(--text-secondary)]">
                  {stripRoleParentheses(shareTarget.fullName)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShareTarget(null)}
                className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)] cursor-pointer"
              >
                <X size={18} strokeWidth={1.65} />
              </button>
            </div>

            <form onSubmit={handleShareSubmit} className="p-5 space-y-4">
              <div>
                <label className={LABEL_CLS}>Oylik ulush foizi (0–100%)</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step={1}
                  required
                  value={shareValue}
                  onChange={(e) => setShareValue(e.target.value)}
                  className={INPUT_CLS}
                />
                <p className="text-[12px] text-[var(--text-secondary)] mt-1.5 tabular-nums">
                  Yangi hisoblangan oylik:{' '}
                  <strong className="text-[var(--text-primary)]">
                    {formatUzs(
                      Math.round(
                        ((shareTarget.collectedUzs || 0) * Math.max(0, Math.min(100, Number(shareValue) || 0))) /
                          100
                      )
                    )}
                  </strong>
                </p>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-primary)]">
                <button
                  type="button"
                  onClick={() => setShareTarget(null)}
                  className="h-9 px-4 rounded-lg border border-[var(--border-primary)] text-[13px] font-semibold text-[var(--text-secondary)] cursor-pointer"
                >
                  Bekor qilish
                </button>
                <button
                  type="submit"
                  disabled={shareSaving}
                  className="h-9 px-4 rounded-lg bg-[var(--accent-primary)] text-white text-[13px] font-semibold hover:opacity-95 disabled:opacity-50 cursor-pointer"
                >
                  {shareSaving ? 'Saqlanmoqda...' : 'Saqlash'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Teacher Salary Payout to Card Modal */}
      {payoutTarget && (
        <div
          className="fixed inset-0 z-[320] bg-black/60 flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPayoutTarget(null);
          }}
        >
          <div className="w-full max-w-md bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-primary)]">
              <div>
                <h2 className="text-[15.5px] font-bold text-[var(--text-primary)]">
                  Ustoz kartasiga oylik o&apos;tkazish
                </h2>
                <p className="text-[12px] text-[var(--text-secondary)]">
                  {stripRoleParentheses(payoutTarget.fullName)} · Hisoblangan: {formatUzs(payoutTarget.salaryDueUzs)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPayoutTarget(null)}
                className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)] cursor-pointer"
              >
                <X size={18} strokeWidth={1.65} />
              </button>
            </div>

            <form onSubmit={handlePayoutSubmit} className="p-5 space-y-4">
              <div>
                <label className={LABEL_CLS}>Ustoz karta raqami</label>
                <input
                  type="text"
                  value={payoutCard}
                  onChange={(e) => setPayoutCard(formatCardNumberDisplay(e.target.value))}
                  placeholder="8600 0000 0000 0000"
                  className={`${INPUT_CLS} font-mono tabular-nums`}
                />
              </div>
              <div>
                <label className={LABEL_CLS}>O&apos;tkazma summasi (so&apos;m) *</label>
                <input
                  type="number"
                  min={1000}
                  step={1000}
                  required
                  value={payoutAmount}
                  onChange={(e) => setPayoutAmount(e.target.value)}
                  className={`${INPUT_CLS} tabular-nums`}
                />
              </div>
              <div>
                <label className={LABEL_CLS}>Izoh</label>
                <input
                  type="text"
                  value={payoutNote}
                  onChange={(e) => setPayoutNote(e.target.value)}
                  className={INPUT_CLS}
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-primary)]">
                <button
                  type="button"
                  onClick={() => setPayoutTarget(null)}
                  className="h-9 px-4 rounded-lg border border-[var(--border-primary)] text-[13px] font-semibold text-[var(--text-secondary)] cursor-pointer"
                >
                  Bekor qilish
                </button>
                <button
                  type="submit"
                  disabled={payoutSaving}
                  className="h-9 px-4 rounded-lg bg-[var(--accent-primary)] text-white text-[13px] font-semibold hover:opacity-95 disabled:opacity-50 cursor-pointer"
                >
                  {payoutSaving ? 'Saqlanmoqda...' : "O'tkazmani qayd etish"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Award / Redeem Coins Modal */}
      {coinModalOpen && (
        <div
          className="fixed inset-0 z-[320] bg-black/60 flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setCoinModalOpen(false);
          }}
        >
          <div className="w-full max-w-md bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-primary)]">
              <h2 className="text-[15.5px] font-bold text-[var(--text-primary)]">
                Tanga berish / Sovg&apos;aga yechish
              </h2>
              <button
                type="button"
                onClick={() => setCoinModalOpen(false)}
                className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)] cursor-pointer"
              >
                <X size={18} strokeWidth={1.65} />
              </button>
            </div>

            <form onSubmit={handleAwardCoin} className="p-5 space-y-4">
              <div className="grid grid-cols-2 p-1 rounded-xl gap-1 bg-[var(--bg-secondary)] border border-[var(--border-primary)]">
                <button
                  type="button"
                  onClick={() => setCoinForm((p) => ({ ...p, kind: 'award', reason: 'Darsda faollik uchun' }))}
                  className="h-8 rounded-lg text-xs font-semibold transition"
                  style={{
                    background: coinForm.kind === 'award' ? 'var(--accent-primary)' : 'transparent',
                    color: coinForm.kind === 'award' ? '#fff' : 'var(--text-secondary)',
                  }}
                >
                  Tanga berish (+)
                </button>
                <button
                  type="button"
                  onClick={() => setCoinForm((p) => ({ ...p, kind: 'redeem', reason: "Sovg'aga almashtirildi" }))}
                  className="h-8 rounded-lg text-xs font-semibold transition"
                  style={{
                    background: coinForm.kind === 'redeem' ? 'var(--accent-primary)' : 'transparent',
                    color: coinForm.kind === 'redeem' ? '#fff' : 'var(--text-secondary)',
                  }}
                >
                  Sovg&apos;aga yechish (-)
                </button>
              </div>

              {coinForm.kind === 'award' && (
                <div>
                  <label className={LABEL_CLS}>Ustoz hisobidan</label>
                  <Select
                    value={coinForm.teacherId}
                    onChange={(v) => setCoinForm((p) => ({ ...p, teacherId: v }))}
                    options={teacherSelectOptions}
                    placeholder="Ustozni tanlang"
                  />
                </div>
              )}

              <div>
                <label className={LABEL_CLS}>O&apos;quvchi *</label>
                <Select
                  value={coinForm.studentId}
                  onChange={(v) => setCoinForm((p) => ({ ...p, studentId: v }))}
                  options={studentSelectOptions}
                  placeholder="O'quvchini tanlang"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={LABEL_CLS}>Tanga soni *</label>
                  <input
                    type="number"
                    min={1}
                    max={5000}
                    required
                    value={coinForm.amount}
                    onChange={(e) => setCoinForm((p) => ({ ...p, amount: e.target.value }))}
                    className={`${INPUT_CLS} tabular-nums`}
                  />
                </div>
                <div>
                  <label className={LABEL_CLS}>Sabab</label>
                  <input
                    type="text"
                    value={coinForm.reason}
                    onChange={(e) => setCoinForm((p) => ({ ...p, reason: e.target.value }))}
                    className={INPUT_CLS}
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-primary)]">
                <button
                  type="button"
                  onClick={() => setCoinModalOpen(false)}
                  className="h-9 px-4 rounded-lg border border-[var(--border-primary)] text-[13px] font-semibold text-[var(--text-secondary)] cursor-pointer"
                >
                  Bekor qilish
                </button>
                <button
                  type="submit"
                  disabled={awardingCoin}
                  className="h-9 px-4 rounded-lg bg-[var(--accent-primary)] text-white text-[13px] font-semibold hover:opacity-95 disabled:opacity-50 cursor-pointer"
                >
                  {awardingCoin ? 'Saqlanmoqda...' : 'Tasdiqlash'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
