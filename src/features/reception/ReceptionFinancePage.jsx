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
  Receipt,
  History,
  ExternalLink,
  Download,
  XCircle,
  Sparkles,
} from 'lucide-react';
import receptionApi from '../../services/receptionApi';
import Select from '../../shared/components/ui/Select';
import ConfirmModal from '../../shared/components/feedback/ConfirmModal';
import { useToast } from '../../shared/hooks/useToast';
import {
  stripRoleParentheses,
  formatCardNumberDisplay,
} from '../../shared/utils/validation';

const TABS = [
  { key: 'payroll', label: 'Ustozlar oyligi' },
  { key: 'receipts', label: 'Cheklar (TG)' },
  { key: 'history', label: "To'lovlar tarixi" },
  { key: 'coins', label: 'Tangalar' },
  { key: 'paid', label: "To'laganlar" },
  { key: 'debtors', label: 'Black List · Qarzdorlar' },
];

const MONTHS_COVERED_OPTIONS = [
  { value: '1', label: '1 oy (joriy)' },
  { value: '2', label: '2 oy (oldindan)' },
  { value: '3', label: '3 oy (oldindan)' },
  { value: '6', label: '6 oy (oldindan)' },
  { value: '12', label: '12 oy (yillik)' },
];

const RECEIPT_FILTER_OPTIONS = [
  { key: 'all', label: 'Barchasi' },
  { key: 'pending', label: 'Kutilmoqda' },
  { key: 'approved', label: 'Tasdiqlangan' },
  { key: 'rejected', label: 'Rad etilgan' },
];

const METHOD_LABELS = {
  cash: 'Naqd',
  card: 'Karta',
  click: 'Click',
  payme: 'Payme',
  bank: 'Bank',
};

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
    totalBudgetCoins: 1000,
    totalAwardedCoins: 0,
    teacherAllocations: [],
    studentLeaderboard: [],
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
    groupId: '',
    amountUzs: '',
    method: 'cash',
    billingMonth: currentMonthIso(),
    monthsCovered: '1',
    note: '',
  });
  const [remindingId, setRemindingId] = useState('');
  const [remindingAll, setRemindingAll] = useState(false);
  const [autoPreviewOpen, setAutoPreviewOpen] = useState(false);
  const [autoPoolCoins, setAutoPoolCoins] = useState('200');
  const [autoTopN, setAutoTopN] = useState('5');
  const [autoPreviewItems, setAutoPreviewItems] = useState([]);
  const [autoBusy, setAutoBusy] = useState(false);

  // Telegram payment receipts queue + preview + decision ConfirmModal
  const [receipts, setReceipts] = useState([]);
  const [receiptStatusFilter, setReceiptStatusFilter] = useState('all');
  const [receiptPreview, setReceiptPreview] = useState(null);
  const [receiptDecision, setReceiptDecision] = useState(null); // { receipt, decision }
  const [decisionAmount, setDecisionAmount] = useState('');
  const [decisionNote, setDecisionNote] = useState('');
  const [decidingReceipt, setDecidingReceipt] = useState(false);

  // Center Bank Card Settings modal (shown inside Parent Telegram Bot)
  const [cardModalOpen, setCardModalOpen] = useState(false);
  const [cardSaving, setCardSaving] = useState(false);
  const [cardForm, setCardForm] = useState({
    cardNumber: '',
    cardHolder: '',
    bankName: '',
    instructionsUz: "To'lovni amalga oshirgach, chek suratini shu botga yuboring.",
    monthlyDueDay: '5',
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
      const [finRes, stuRes, coinsRes, recRes] = await Promise.all([
        receptionApi.getFinance(month),
        receptionApi.getStudents({ status: 'all' }),
        receptionApi.getCoins(month).catch(() => null),
        receptionApi.getPaymentReceipts('all').catch(() => null),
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
        setCoinsData({
          month: coinsRes.month || month,
          totalBudgetCoins: Number(coinsRes.totalBudgetCoins ?? 1000),
          totalAwardedCoins: Number(coinsRes.totalAwardedCoins ?? 0),
          teacherAllocations: Array.isArray(coinsRes.teacherAllocations) ? coinsRes.teacherAllocations : [],
          studentLeaderboard: Array.isArray(coinsRes.studentLeaderboard) ? coinsRes.studentLeaderboard : [],
          recentLedger: Array.isArray(coinsRes.recentLedger) ? coinsRes.recentLedger : [],
        });
        setCoinPoolInput(String(coinsRes.totalBudgetCoins ?? 1000));
      }
      if (recRes?.items) {
        setReceipts(recRes.items);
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
        description: [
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
      (coinsData.teacherAllocations || []).map((t) => ({
        value: t.teacherId,
        label: `${stripRoleParentheses(t.fullName || t.teacherName)} (${t.remainingCoins} qoldiq)`,
      })),
    [coinsData.teacherAllocations]
  );

  const openPaymentForStudent = (studentRow) => {
    setPayForm({
      studentId: studentRow?.studentId || '',
      groupId: studentRow?.groupId || '',
      amountUzs:
        studentRow?.debtAmountUzs > 0
          ? String(studentRow.debtAmountUzs)
          : studentRow?.monthlyPriceUzs > 0
            ? String(studentRow.monthlyPriceUzs)
            : '',
      method: 'cash',
      billingMonth: month,
      monthsCovered: '1',
      note: '',
    });
    setPayOpen(true);
  };

  const handleRemindUnpaid = async (studentId = '') => {
    if (studentId) setRemindingId(studentId);
    else setRemindingAll(true);
    try {
      const res = await receptionApi.remindUnpaidParents({
        ...(studentId ? { studentId } : {}),
        month,
      });
      toast.success(res?.message || 'Eslatma yuborildi.', { force: true });
    } catch (err) {
      toast.error(err?.message || 'Telegram eslatma yuborilmadi.');
    } finally {
      setRemindingId('');
      setRemindingAll(false);
    }
  };

  const handlePreviewAutoCoins = async () => {
    setAutoBusy(true);
    setAutoPreviewOpen(true);
    try {
      const res = await receptionApi.autoDistributeCoins({
        month,
        poolCoins: Number(autoPoolCoins) || 200,
        topN: Number(autoTopN) || 5,
        dryRun: true,
      });
      setAutoPreviewItems(Array.isArray(res?.items) ? res.items : []);
      if (!res?.items?.length) toast.info(res?.message || "Faol natijalar topilmadi.");
    } catch (err) {
      toast.error(err?.message || "Hisoblab bo'lmadi.");
    } finally {
      setAutoBusy(false);
    }
  };

  const handleConfirmAutoCoins = async () => {
    setAutoBusy(true);
    try {
      const res = await receptionApi.autoDistributeCoins({
        month,
        poolCoins: Number(autoPoolCoins) || 200,
        topN: Number(autoTopN) || 5,
        dryRun: false,
      });
      toast.success(res?.message || 'Tangalar avto tarqatildi!', { force: true });
      setAutoPreviewOpen(false);
      await loadData();
      outlet.triggerRefresh?.();
    } catch (err) {
      toast.error(err?.message || "Avto tarqatishda xatolik.");
    } finally {
      setAutoBusy(false);
    }
  };

  const openCardSettings = async () => {
    setCardModalOpen(true);
    try {
      const res = await receptionApi.getPaymentSettings();
      if (res?.settings) {
        setCardForm({
          cardNumber: res.settings.cardNumber
            ? formatCardNumberDisplay(res.settings.cardNumber)
            : '',
          cardHolder: res.settings.cardHolder || '',
          bankName: res.settings.bankName || '',
          instructionsUz:
            res.settings.instructionsUz ||
            "To'lovni amalga oshirgach, chek suratini shu botga yuboring.",
          monthlyDueDay: String(res.settings.monthlyDueDay || 5),
        });
      }
    } catch (err) {
      toast.error(err?.message || "Karta sozlamalarini yuklab bo'lmadi.");
    }
  };

  const handleSaveCardSettings = async (e) => {
    e.preventDefault();
    setCardSaving(true);
    try {
      const res = await receptionApi.savePaymentSettings({
        cardNumber: cardForm.cardNumber.replace(/\D/g, '').slice(0, 16),
        cardHolder: cardForm.cardHolder.trim(),
        bankName: cardForm.bankName.trim(),
        instructionsUz: cardForm.instructionsUz.trim(),
        monthlyDueDay: Math.max(1, Math.min(28, Number(cardForm.monthlyDueDay) || 5)),
      });
      toast.success(res?.message || 'Markaz kartasi saqlandi.', { force: true });
      setCardModalOpen(false);
    } catch (err) {
      toast.error(err?.message || "Karta sozlamalarini saqlab bo'lmadi.");
    } finally {
      setCardSaving(false);
    }
  };

  const openReceiptDecision = (receipt, decision) => {
    setReceiptDecision({ receipt, decision });
    setDecisionAmount(receipt.amountUzs > 0 ? String(receipt.amountUzs) : '');
    setDecisionNote('');
  };

  const handleConfirmReceiptDecision = async () => {
    if (!receiptDecision?.receipt) return;
    const amt = Math.round(Number(decisionAmount) || 0);
    if (receiptDecision.decision === 'approved') {
      if (!receiptDecision.receipt.studentId) {
        toast.error("Bu chek o'quvchiga biriktirilmagan. Avval o'quvchini aniqlang.");
        return;
      }
      if (amt <= 0) {
        toast.error("Tasdiqlash uchun to'lov summasini (> 0) kiriting.");
        return;
      }
    }
    setDecidingReceipt(true);
    try {
      const amt = Math.round(Number(decisionAmount) || 0);
      const res = await receptionApi.decidePaymentReceipt(receiptDecision.receipt.id, {
        decision: receiptDecision.decision,
        amountUzs: amt > 0 ? amt : undefined,
        note: decisionNote.trim(),
      });
      toast.success(
        res?.message ||
          (receiptDecision.decision === 'approved' ? 'Chek tasdiqlandi.' : 'Chek rad etildi.'),
        { force: true }
      );
      setReceiptDecision(null);
      await loadData();
      outlet.triggerRefresh?.();
    } catch (err) {
      toast.error(err?.message || "Chek bo'yicha qaror saqlanmadi.");
    } finally {
      setDecidingReceipt(false);
    }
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
        groupId: payForm.groupId || undefined,
        amountUzs: amt,
        method: payForm.method,
        billingMonth: payForm.billingMonth || month,
        monthsCovered: Math.max(1, Math.min(12, Number(payForm.monthsCovered) || 1)),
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
        payoutCardNumber: payoutCard.replace(/\D/g, '').slice(0, 16),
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
      const deltaCoins = coinForm.kind === 'redeem' ? -amt : amt;
      const res = await receptionApi.awardCoins({
        month,
        teacherId: coinForm.teacherId || undefined,
        studentId: coinForm.studentId,
        deltaCoins,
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
  const pendingReceiptsCount = useMemo(
    () => receipts.filter((r) => r.status === 'pending').length,
    [receipts]
  );
  const filteredReceipts = useMemo(
    () =>
      receiptStatusFilter === 'all'
        ? receipts
        : receipts.filter((r) => r.status === receiptStatusFilter),
    [receipts, receiptStatusFilter]
  );
  const tabCounts = {
    payroll: finance.teacherPayroll.length,
    receipts: pendingReceiptsCount,
    history: finance.recentPayments.length,
    coins: coinsData.totalBudgetCoins ?? 1000,
    paid: finance.paidStudents.length,
    debtors: finance.blackListStudents?.length ?? finance.debtorStudents.length,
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
                  <div className="inline-flex items-center justify-end gap-1.5">
                    {row.debtAmountUzs > 0 && (
                      <button
                        type="button"
                        disabled={remindingId === row.studentId}
                        onClick={() => handleRemindUnpaid(row.studentId)}
                        title={
                          row.hasTelegramBot
                            ? "Ota-onaga Telegram bot orqali to'lov eslatmasi yuborish"
                            : "Ota-ona Telegram botga hali ulanmagan"
                        }
                        className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-[var(--text-primary)] text-[11.5px] font-semibold hover:border-[var(--accent-primary)] transition cursor-pointer disabled:opacity-50"
                      >
                        {remindingId === row.studentId ? (
                          <Loader2 size={12} className="animate-spin" />
                        ) : (
                          <Send size={12} className="text-[var(--accent-primary)]" />
                        )}
                        <span>Eslatish</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openPaymentForStudent(row)}
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[var(--accent-primary)] text-white text-[12px] font-semibold hover:opacity-95 transition cursor-pointer"
                    >
                      <Plus size={13} strokeWidth={1.8} />
                      To&apos;lov
                    </button>
                  </div>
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
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={openCardSettings}
            data-testid="finance-card-settings-btn"
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-primary)] text-[var(--text-primary)] text-[13px] font-semibold hover:border-[var(--accent-primary)] transition cursor-pointer"
          >
            <CreditCard size={15} strokeWidth={1.75} className="text-[var(--accent-primary)]" />
            Markaz kartasi
          </button>
          <button
            type="button"
            onClick={() => openPaymentForStudent(null)}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[var(--accent-primary)] text-white text-[13px] font-semibold hover:opacity-95 transition cursor-pointer"
          >
            <Plus size={15} strokeWidth={1.8} />
            To&apos;lov qabul qilish
          </button>
        </div>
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
            Black List (to&apos;lamaganlar): {summary.blackListCount ?? summary.debtorCount ?? 0} nafar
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
                {t.key === 'receipts' && <Receipt size={13} />}
                {t.key === 'history' && <History size={13} />}
                <span>{t.label}</span>
                <span
                  className={`text-[11px] font-bold tabular-nums px-1.5 py-0.5 rounded ${
                    active
                      ? 'bg-white/20 text-white'
                      : t.key === 'receipts' && pendingReceiptsCount > 0
                        ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                        : 'bg-[var(--bg-card)] text-[var(--text-primary)]'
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
        ) : tab === 'receipts' ? (
          <div className="p-4 sm:p-5 space-y-4" data-testid="reception-receipts-panel">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {RECEIPT_FILTER_OPTIONS.map((opt) => {
                  const active = receiptStatusFilter === opt.key;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => setReceiptStatusFilter(opt.key)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer border ${
                        active
                          ? 'bg-[var(--accent-soft)] text-[var(--accent-primary)] border-[var(--accent-primary)]'
                          : 'bg-[var(--bg-secondary)] text-[var(--text-secondary)] border-[var(--border-primary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
              <span className="text-xs text-[var(--text-secondary)]">
                Ota-onalar Telegram bot orqali yuborgan cheklar
              </span>
            </div>

            {filteredReceipts.length === 0 ? (
              <div className="py-12 text-center text-[13.5px] text-[var(--text-secondary)] bg-[var(--bg-secondary)]/50 rounded-xl border border-[var(--border-primary)]">
                Bu holatda cheklar topilmadi.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
                {filteredReceipts.map((r) => {
                  const isPdf = /\.pdf(\?|$)/i.test(r.receiptUrl || '');
                  const statusMeta =
                    r.status === 'approved'
                      ? { label: 'Tasdiqlangan', bg: 'rgba(22,163,74,0.12)', color: '#15803d' }
                      : r.status === 'rejected'
                        ? { label: 'Rad etilgan', bg: 'rgba(220,38,38,0.12)', color: '#dc2626' }
                        : { label: 'Kutilmoqda', bg: 'rgba(217,119,6,0.14)', color: '#b45309' };
                  return (
                    <div
                      key={r.id}
                      className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-secondary)]/40 overflow-hidden flex flex-col"
                    >
                      {r.receiptUrl ? (
                        isPdf ? (
                          <a
                            href={r.receiptUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="h-36 flex flex-col items-center justify-center gap-2 bg-[var(--bg-secondary)] border-b border-[var(--border-primary)] text-xs font-semibold text-[var(--accent-primary)] hover:bg-[var(--bg-card)] transition"
                          >
                            <Receipt size={26} />
                            <span className="inline-flex items-center gap-1">
                              PDF chekni ochish <ExternalLink size={12} />
                            </span>
                          </a>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setReceiptPreview(r)}
                            className="h-40 w-full bg-slate-950/90 border-b border-[var(--border-primary)] overflow-hidden cursor-pointer relative group"
                            title="Kattalashtirib ko'rish"
                          >
                            <img
                              src={r.receiptUrl}
                              alt={`${r.studentName} cheki`}
                              className="w-full h-full object-contain"
                            />
                            <span className="absolute right-2 bottom-2 px-2 py-0.5 rounded bg-black/70 text-white text-[11px] font-medium">
                              Kattalashtirish
                            </span>
                          </button>
                        )
                      ) : (
                        <div className="h-28 flex items-center justify-center bg-[var(--bg-secondary)] border-b border-[var(--border-primary)] text-xs text-[var(--text-secondary)]">
                          Chek fayli biriktirilmagan
                        </div>
                      )}

                      <div className="p-3.5 space-y-2.5 flex-1 flex flex-col justify-between">
                        <div className="space-y-1.5">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-[13.5px] font-bold text-[var(--text-primary)] truncate">
                                {r.studentName}
                              </div>
                              <div className="text-[11.5px] text-[var(--text-secondary)] truncate">
                                {r.groupCode}
                                {r.studentCode ? ` · ${r.studentCode}` : ''}
                                {r.parentPhone ? ` · ${r.parentPhone}` : ''}
                              </div>
                            </div>
                            <span
                              className="px-2 py-0.5 rounded text-[11px] font-semibold shrink-0"
                              style={{ background: statusMeta.bg, color: statusMeta.color }}
                            >
                              {statusMeta.label}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <span className="text-[15px] font-bold tabular-nums text-[var(--text-primary)]">
                              {r.amountUzs > 0 ? formatUzs(r.amountUzs) : 'Summa kiritilmagan'}
                            </span>
                            {r.monthsCovered > 1 && (
                              <span className="px-1.5 py-0.5 rounded bg-[var(--accent-soft)] text-[var(--accent-primary)] text-[11px] font-semibold">
                                Oldindan: {r.monthsCovered} oy
                              </span>
                            )}
                          </div>

                          <div className="text-[11.5px] text-[var(--text-secondary)] tabular-nums">
                            Oy: {r.billingMonth || '—'} ·{' '}
                            {r.createdAt ? String(r.createdAt).slice(0, 16).replace('T', ' ') : ''}
                          </div>
                          {r.note && (
                            <p className="text-xs text-[var(--text-primary)] bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg px-2.5 py-1.5">
                              {r.note}
                            </p>
                          )}
                          {r.reviewNote && (
                            <p className="text-[11.5px] text-[var(--text-secondary)]">
                              Izoh: {r.reviewNote}
                            </p>
                          )}
                        </div>

                        {r.status === 'pending' && (
                          <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[var(--border-primary)]">
                            <button
                              type="button"
                              onClick={() => openReceiptDecision(r, 'approved')}
                              className="h-8 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1 cursor-pointer transition"
                            >
                              <CheckCircle2 size={13} />
                              Tasdiqlash
                            </button>
                            <button
                              type="button"
                              onClick={() => openReceiptDecision(r, 'rejected')}
                              className="h-8 rounded-lg border border-red-500/40 bg-red-500/10 hover:bg-red-500/20 text-red-600 dark:text-red-400 text-xs font-semibold inline-flex items-center justify-center gap-1 cursor-pointer transition"
                            >
                              <XCircle size={13} />
                              Rad etish
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : tab === 'history' ? (
          finance.recentPayments.length === 0 ? (
            <div className="py-14 text-center text-[13.5px] text-[var(--text-secondary)]">
              {month} oyi uchun qayd etilgan to&apos;lovlar hali yo&apos;q.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[780px]">
                <thead>
                  <tr className="border-b border-[var(--border-primary)] bg-[var(--bg-secondary)]/60 text-[11.5px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                    <th className="py-3 px-4">Sana</th>
                    <th className="py-3 px-4">O&apos;quvchi</th>
                    <th className="py-3 px-4">Guruh</th>
                    <th className="py-3 px-4">Oy</th>
                    <th className="py-3 px-4">Usul</th>
                    <th className="py-3 px-4">Summa</th>
                    <th className="py-3 px-4">Izoh</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-primary)] text-[13px]">
                  {finance.recentPayments.map((p) => (
                    <tr key={p.id} className="hover:bg-[var(--bg-secondary)]/40 transition-colors">
                      <td className="py-3 px-4 tabular-nums text-[12px] text-[var(--text-secondary)] whitespace-nowrap">
                        {p.paidAt ? String(p.paidAt).slice(0, 16).replace('T', ' ') : '—'}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-[var(--text-primary)]">
                          {stripRoleParentheses(p.studentName)}
                        </div>
                        {p.displayCode && (
                          <div className="text-[11px] font-mono text-[var(--text-secondary)]">
                            {p.displayCode}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-[var(--text-primary)] font-medium">
                        {p.groupCode || '—'}
                      </td>
                      <td className="py-3 px-4 tabular-nums text-[var(--text-secondary)]">
                        {p.billingMonth || month}
                      </td>
                      <td className="py-3 px-4">
                        <span className="px-2 py-0.5 rounded bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-[11.5px] font-medium text-[var(--text-primary)]">
                          {METHOD_LABELS[p.method] || p.method}
                        </span>
                      </td>
                      <td className="py-3 px-4 tabular-nums font-bold text-[var(--accent-primary)]">
                        {formatUzs(p.amountUzs)}
                      </td>
                      <td className="py-3 px-4 text-[12px] text-[var(--text-secondary)] max-w-[260px] truncate">
                        {p.note || '—'}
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
                  onClick={handlePreviewAutoCoins}
                  disabled={autoBusy}
                  className="h-9 px-3.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-primary)] text-[var(--text-primary)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Sparkles size={13} className="text-[var(--accent-primary)]" />
                  <span>Top o&apos;quvchilarga avto</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCoinForm({
                      teacherId: coinsData.teacherAllocations?.[0]?.teacherId || '',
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
                Ustozlar bo&apos;yicha taqsimot ({coinsData.teacherAllocations?.length || 0} ustoz ·{' '}
                {(coinsData.teacherAllocations || []).reduce((s, a) => s + (a.studentsCount || 0), 0)} o&apos;quvchi)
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
                    {(coinsData.teacherAllocations || []).map((a) => (
                      <tr key={a.teacherId}>
                        <td className="py-3 px-4 font-semibold text-[var(--text-primary)]">
                          {stripRoleParentheses(a.fullName || a.teacherName)}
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
                O&apos;quvchilar tanga balansi ({coinsData.studentLeaderboard?.length || 0})
              </h3>
              {(coinsData.studentLeaderboard || []).length === 0 ? (
                <div className="rounded-xl p-6 text-center text-xs text-[var(--text-secondary)] bg-[var(--bg-secondary)] border border-[var(--border-primary)]">
                  Hali o&apos;quvchilarga tanga berilmagan.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {coinsData.studentLeaderboard.map((sb) => (
                    <div
                      key={sb.studentId}
                      className="rounded-xl p-3 bg-[var(--bg-secondary)] border border-[var(--border-primary)] flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-semibold truncate">
                          {stripRoleParentheses(sb.fullName || sb.studentName)}
                        </div>
                        <div className="text-[11px] tabular-nums text-[var(--text-secondary)]">
                          {sb.displayCode}
                        </div>
                      </div>
                      <span className="px-2.5 py-1 rounded-lg text-xs font-bold tabular-nums bg-[var(--accent-soft)] text-[var(--accent-primary)] shrink-0">
                        {sb.coinsBalance ?? sb.balance ?? 0} tanga
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : tab === 'paid' ? (
          renderStudentFinanceTable(finance.paidStudents, "Bu oyda to'lov qilgan o'quvchilar hali yo'q.")
        ) : (
          <div className="space-y-3">
            <div className="px-4 pt-4 flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs text-[var(--text-secondary)]">
                Black List — to&apos;lov muddati o&apos;tgan yoki to&apos;lamagan o&apos;quvchilar (Red List esa faqat dars/vazifa bo&apos;yicha O&apos;quvchilar bo&apos;limida).
              </div>
              <button
                type="button"
                disabled={remindingAll || !(finance.blackListStudents?.length || finance.debtorStudents?.length)}
                onClick={() => handleRemindUnpaid('')}
                className="h-8 px-3 rounded-lg bg-[var(--accent-primary)] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {remindingAll ? <Loader2 size={12} className="animate-spin" /> : <Send size={12} />}
                <span>Barchasiga TG eslatma</span>
              </button>
            </div>
            {renderStudentFinanceTable(
              finance.blackListStudents?.length ? finance.blackListStudents : finance.debtorStudents,
              "Hozircha Black List / qarzdor o'quvchilar yo'q."
            )}
          </div>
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
                    const suggested =
                      stu?.debtAmountSom > 0
                        ? String(stu.debtAmountSom)
                        : stu?.monthlyPriceSom > 0
                          ? String(stu.monthlyPriceSom)
                          : '';
                    setPayForm((p) => ({
                      ...p,
                      studentId: val,
                      groupId: stu?.primaryGroupId || stu?.groupId || '',
                      amountUzs: suggested || p.amountUzs,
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
                  <label className={LABEL_CLS}>Necha oy (oldindan)</label>
                  <Select
                    value={payForm.monthsCovered}
                    onChange={(v) => setPayForm((p) => ({ ...p, monthsCovered: v }))}
                    options={MONTHS_COVERED_OPTIONS}
                  />
                </div>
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
      {/* Center Bank Card Settings Modal */}
      {cardModalOpen && (
        <div
          className="fixed inset-0 z-[320] bg-black/60 flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setCardModalOpen(false);
          }}
        >
          <div className="w-full max-w-md bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-primary)]">
              <div>
                <h2 className="text-[15.5px] font-bold text-[var(--text-primary)]">
                  Markaz to&apos;lov kartasi
                </h2>
                <p className="text-[12px] text-[var(--text-secondary)]">
                  Ota-onalar Telegram botda shu kartani ko&apos;radi
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCardModalOpen(false)}
                className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)] cursor-pointer"
                aria-label="Yopish"
              >
                <X size={18} strokeWidth={1.65} />
              </button>
            </div>
            <form onSubmit={handleSaveCardSettings} className="p-5 space-y-4">
              <div>
                <label className={LABEL_CLS}>Karta raqami (16 ta raqam)</label>
                <input
                  type="text"
                  value={cardForm.cardNumber}
                  onChange={(e) =>
                    setCardForm((p) => ({ ...p, cardNumber: formatCardNumberDisplay(e.target.value) }))
                  }
                  placeholder="8600 0000 0000 0000"
                  className={`${INPUT_CLS} font-mono tabular-nums`}
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={LABEL_CLS}>Karta egasi</label>
                  <input
                    type="text"
                    value={cardForm.cardHolder}
                    onChange={(e) => setCardForm((p) => ({ ...p, cardHolder: e.target.value }))}
                    placeholder="Masalan: ALIYEV VALI"
                    className={INPUT_CLS}
                  />
                </div>
                <div>
                  <label className={LABEL_CLS}>Bank nomi</label>
                  <input
                    type="text"
                    value={cardForm.bankName}
                    onChange={(e) => setCardForm((p) => ({ ...p, bankName: e.target.value }))}
                    placeholder="Uzcard / Humo / Agrobank"
                    className={INPUT_CLS}
                  />
                </div>
              </div>
              <div>
                <label className={LABEL_CLS}>Oylik to&apos;lov kuni (1–28)</label>
                <input
                  type="number"
                  min={1}
                  max={28}
                  value={cardForm.monthlyDueDay}
                  onChange={(e) => setCardForm((p) => ({ ...p, monthlyDueDay: e.target.value }))}
                  className={`${INPUT_CLS} tabular-nums`}
                />
              </div>
              <div>
                <label className={LABEL_CLS}>Ota-onalar uchun yo&apos;riqnoma</label>
                <textarea
                  rows={2}
                  value={cardForm.instructionsUz}
                  onChange={(e) => setCardForm((p) => ({ ...p, instructionsUz: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg text-[13px] bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-[var(--text-primary)] outline-none resize-none"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-primary)]">
                <button
                  type="button"
                  onClick={() => setCardModalOpen(false)}
                  className="h-9 px-4 rounded-lg border border-[var(--border-primary)] text-[13px] font-semibold text-[var(--text-secondary)] cursor-pointer"
                >
                  Bekor qilish
                </button>
                <button
                  type="submit"
                  disabled={cardSaving}
                  className="h-9 px-4 rounded-lg bg-[var(--accent-primary)] text-white text-[13px] font-semibold hover:opacity-95 disabled:opacity-50 cursor-pointer"
                >
                  {cardSaving ? 'Saqlanmoqda...' : 'Saqlash'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Fullscreen Receipt Image Lightbox */}
      {receiptPreview && (
        <div
          className="fixed inset-0 z-[12500] bg-black/92 flex flex-col"
          onClick={() => setReceiptPreview(null)}
        >
          <div
            className="flex items-center justify-between px-4 py-3 border-b border-white/15 shrink-0"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="min-w-0 text-white">
              <div className="text-sm font-semibold truncate">
                {receiptPreview.studentName} · {formatUzs(receiptPreview.amountUzs)}
              </div>
              <div className="text-xs text-white/70 truncate">
                {receiptPreview.groupCode} · {receiptPreview.billingMonth}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <a
                href={receiptPreview.receiptUrl}
                download
                className="h-8 px-3 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Download size={14} /> Yuklab olish
              </a>
              <button
                type="button"
                onClick={() => setReceiptPreview(null)}
                className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer"
                aria-label="Yopish"
              >
                <X size={16} />
              </button>
            </div>
          </div>
          <div className="flex-1 flex items-center justify-center p-4 overflow-hidden">
            <img
              src={receiptPreview.receiptUrl}
              alt="To'lov cheki"
              className="max-w-full max-h-full object-contain rounded-lg"
              onClick={(e) => e.stopPropagation()}
            />
          </div>
        </div>
      )}

      {/* Confirm Receipt Approval / Rejection */}
      <ConfirmModal
        open={Boolean(receiptDecision)}
        variant={receiptDecision?.decision === 'approved' ? 'success' : 'danger'}
        title={
          receiptDecision?.decision === 'approved'
            ? "Chekni tasdiqlaysizmi?"
            : "Chekni rad etasizmi?"
        }
        description={
          receiptDecision?.receipt
            ? `${receiptDecision.receipt.studentName} (${receiptDecision.receipt.groupCode}) · ${receiptDecision.receipt.monthsCovered || 1} oy uchun to'lov. Qaror ota-onaga Telegram bot orqali darhol yuboriladi.`
            : ''
        }
        confirmLabel={
          receiptDecision?.decision === 'approved' ? 'Ha, tasdiqlash' : 'Ha, rad etish'
        }
        loading={decidingReceipt}
        onConfirm={handleConfirmReceiptDecision}
        onCancel={() => setReceiptDecision(null)}
      >
        {receiptDecision?.decision === 'approved' && (
          <div className="space-y-3 mt-3">
            <div>
              <label className={LABEL_CLS}>Tasdiqlanayotgan summa (so&apos;m)</label>
              <input
                type="number"
                min={1000}
                step={1000}
                value={decisionAmount}
                onChange={(e) => setDecisionAmount(e.target.value)}
                className={`${INPUT_CLS} tabular-nums`}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>Izoh (ixtiyoriy)</label>
              <input
                type="text"
                value={decisionNote}
                onChange={(e) => setDecisionNote(e.target.value)}
                placeholder="Chek tekshirildi"
                className={INPUT_CLS}
              />
            </div>
          </div>
        )}
        {receiptDecision?.decision === 'rejected' && (
          <div className="mt-3">
            <label className={LABEL_CLS}>Rad etish sababi (ota-onaga yuboriladi)</label>
            <input
              type="text"
              value={decisionNote}
              onChange={(e) => setDecisionNote(e.target.value)}
              placeholder="Masalan: Chek sifatsiz yoki summa mos kelmadi"
              className={INPUT_CLS}
            />
          </div>
        )}
      </ConfirmModal>

      {/* Auto-Distribute Coins to Top Students Modal */}
      {autoPreviewOpen && (
        <div
          className="fixed inset-0 z-[340] bg-black/60 flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !autoBusy) setAutoPreviewOpen(false);
          }}
        >
          <div className="w-full max-w-lg bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-primary)]">
              <div className="flex items-center gap-2">
                <Sparkles size={16} className="text-[var(--accent-primary)]" />
                <h2 className="text-[15px] font-bold text-[var(--text-primary)]">
                  Eng faol o&apos;quvchilarga avto tanga tarqatish ({month})
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setAutoPreviewOpen(false)}
                className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)] cursor-pointer"
                aria-label="Yopish"
              >
                <X size={16} />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={LABEL_CLS}>Jami tarqatiladigan tanga</label>
                  <input
                    type="number"
                    min={10}
                    step={10}
                    value={autoPoolCoins}
                    onChange={(e) => setAutoPoolCoins(e.target.value)}
                    className={`${INPUT_CLS} tabular-nums`}
                  />
                </div>
                <div>
                  <label className={LABEL_CLS}>Top nechta o&apos;quvchi</label>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={autoTopN}
                    onChange={(e) => setAutoTopN(e.target.value)}
                    className={`${INPUT_CLS} tabular-nums`}
                  />
                </div>
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handlePreviewAutoCoins}
                  disabled={autoBusy}
                  className="h-8 px-3 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-xs font-semibold cursor-pointer"
                >
                  Ro&apos;yxatni qayta hisoblash
                </button>
              </div>
              <div className="max-h-60 overflow-y-auto space-y-2">
                {autoBusy && autoPreviewItems.length === 0 ? (
                  <div className="py-6 text-center text-xs text-[var(--text-secondary)] flex items-center justify-center gap-2">
                    <Loader2 size={14} className="animate-spin" /> Hisoblanmoqda...
                  </div>
                ) : autoPreviewItems.length === 0 ? (
                  <div className="py-6 text-center text-xs text-[var(--text-secondary)]">
                    Ushbu oy uchun yetarli davomat/baho ma&apos;lumotlari topilmadi.
                  </div>
                ) : (
                  autoPreviewItems.map((it) => (
                    <div
                      key={it.studentId}
                      className="rounded-xl px-3.5 py-2.5 bg-[var(--bg-secondary)] border border-[var(--border-primary)] flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold truncate">
                          #{it.rank} {stripRoleParentheses(it.fullName)}
                        </div>
                        <div className="text-[11px] text-[var(--text-secondary)] tabular-nums">
                          Davomat: {it.attPct}% · Faollik: {it.avgGrade}/5 · Reyting: {it.ratingPct}%
                        </div>
                      </div>
                      <span className="px-2 py-1 rounded-lg bg-[var(--accent-soft)] text-[var(--accent-primary)] font-bold tabular-nums shrink-0">
                        +{it.coinsToAward} tanga
                      </span>
                    </div>
                  ))
                )}
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setAutoPreviewOpen(false)}
                  className="h-9 px-4 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-xs font-semibold cursor-pointer"
                >
                  Bekor qilish
                </button>
                <button
                  type="button"
                  disabled={autoBusy || autoPreviewItems.length === 0}
                  onClick={handleConfirmAutoCoins}
                  className="h-9 px-4 rounded-lg bg-[var(--accent-primary)] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {autoBusy && <Loader2 size={13} className="animate-spin" />}
                  <span>Tasdiqlash va tarqatish</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
