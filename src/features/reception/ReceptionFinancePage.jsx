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
} from 'lucide-react';
import receptionApi from '../../services/receptionApi';
import Select from '../../shared/components/ui/Select';
import { useToast } from '../../shared/hooks/useToast';

const TABS = [
  { key: 'payroll', label: 'Ustozlar oyligi' },
  { key: 'paid', label: "To'laganlar" },
  { key: 'debtors', label: 'Qarzdorlar' },
  { key: 'red_list', label: 'Red list' },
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
  const toast = useToast();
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
  const [allStudents, setAllStudents] = useState([]);

  // Record payment modal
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

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [finRes, stuRes] = await Promise.all([
        receptionApi.getFinance(month),
        receptionApi.getStudents({ status: 'all' }),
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
        label: s.fullName,
        sublabel: [
          s.groupCode,
          s.debtAmountSom > 0 ? `Qarz: ${formatUzs(s.debtAmountSom)}` : "To'langan",
        ]
          .filter(Boolean)
          .join(' · '),
      })),
    [allStudents]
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

  const summary = finance.summary;
  const tabCounts = {
    payroll: finance.teacherPayroll.length,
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
              <th className="py-3 px-4">O'quvchi</th>
              <th className="py-3 px-4">Guruh / Ustoz</th>
              <th className="py-3 px-4">Oylik narx</th>
              <th className="py-3 px-4">Shu oy to'lagan</th>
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
                    <span className="font-semibold text-[var(--text-primary)]">{row.fullName}</span>
                    {row.isRedList && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10.5px] font-bold bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/25">
                        <ShieldAlert size={11} /> Red list
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 mt-0.5 text-[12px] text-[var(--text-secondary)] tabular-nums">
                    {row.phone && (
                      <a href={`tel:${row.phone}`} className="inline-flex items-center gap-1 hover:text-[var(--accent-primary)]">
                        <Phone size={11} strokeWidth={1.65} /> {row.phone}
                      </a>
                    )}
                    {row.parentPhone && (
                      <span>Ota-ona: {row.parentPhone}</span>
                    )}
                  </div>
                  {row.redListReason && (
                    <p className="text-[11.5px] text-rose-600 dark:text-rose-400 mt-0.5">
                      Sabab: {row.redListReason}
                    </p>
                  )}
                </td>
                <td className="py-3.5 px-4">
                  <div className="font-semibold text-[var(--text-primary)]">{row.groupCode}</div>
                  <div className="text-[12px] text-[var(--text-secondary)]">{row.teacherName}</div>
                </td>
                <td className="py-3.5 px-4 tabular-nums font-medium text-[var(--text-primary)]">
                  {formatUzs(row.monthlyPriceUzs)}
                </td>
                <td className="py-3.5 px-4 tabular-nums font-semibold text-emerald-700 dark:text-emerald-300">
                  {formatUzs(row.paidThisMonthUzs)}
                </td>
                <td className="py-3.5 px-4 tabular-nums font-semibold">
                  {row.debtAmountUzs > 0 ? (
                    <span className="text-rose-700 dark:text-rose-300">
                      {formatUzs(row.debtAmountUzs)}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300 text-[12px]">
                      <CheckCircle2 size={13} /> Qarz yo'q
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
                    To'lov qabul qilish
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
    <div className="w-full space-y-5 pb-8">
      {/* Sub-header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <p className="text-[13.5px] text-[var(--text-secondary)]">
          Real tushumlar, qarzdorlar, Red list va ustozlarning ulush foizi bo'yicha avtomatik oylik hisob-kitobi.
        </p>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <input
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value || currentMonthIso())}
            className="h-9 px-3 rounded-lg text-[13px] font-semibold bg-[var(--bg-card)] border border-[var(--border-primary)] text-[var(--text-primary)] outline-none focus:border-[var(--accent-primary)]"
          />
          <button
            type="button"
            onClick={() => openPaymentForStudent(null)}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[var(--accent-primary)] text-white text-[13px] font-semibold hover:opacity-95 transition cursor-pointer"
          >
            <Plus size={15} strokeWidth={1.8} />
            To'lov qabul qilish
          </button>
        </div>
      </div>

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-xl p-4">
          <div className="flex items-center justify-between text-[12px] font-semibold text-[var(--text-secondary)]">
            <span>Oylik tushum ({month})</span>
            <Wallet size={16} strokeWidth={1.65} className="text-emerald-600 dark:text-emerald-400" />
          </div>
          <div className="text-[20px] font-bold tabular-nums text-[var(--text-primary)] mt-2">
            {formatUzs(summary.collectedTotalUzs)}
          </div>
          <div className="text-[12px] text-[var(--text-secondary)] mt-1 tabular-nums">
            To'laganlar: {summary.paidCount} nafar
          </div>
        </div>

        <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-xl p-4">
          <div className="flex items-center justify-between text-[12px] font-semibold text-[var(--text-secondary)]">
            <span>Kutilayotgan tushum</span>
            <TrendingUp size={16} strokeWidth={1.65} className="text-[var(--accent-primary)]" />
          </div>
          <div className="text-[20px] font-bold tabular-nums text-[var(--text-primary)] mt-2">
            {formatUzs(summary.expectedTotalUzs)}
          </div>
          <div className="text-[12px] text-[var(--text-secondary)] mt-1">
            Barcha faol guruhlar narxi bo'yicha
          </div>
        </div>

        <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-xl p-4">
          <div className="flex items-center justify-between text-[12px] font-semibold text-[var(--text-secondary)]">
            <span>Jami qarzdorlik</span>
            <AlertTriangle size={16} strokeWidth={1.65} className="text-rose-600 dark:text-rose-400" />
          </div>
          <div className="text-[20px] font-bold tabular-nums text-rose-700 dark:text-rose-300 mt-2">
            {formatUzs(summary.totalDebtUzs)}
          </div>
          <div className="text-[12px] text-[var(--text-secondary)] mt-1 tabular-nums">
            Qarzdorlar: {summary.debtorCount} · Red list: {summary.redListCount}
          </div>
        </div>

        <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-xl p-4">
          <div className="flex items-center justify-between text-[12px] font-semibold text-[var(--text-secondary)]">
            <span>Ustozlar oyligi fondi</span>
            <Users size={16} strokeWidth={1.65} className="text-[var(--accent-primary)]" />
          </div>
          <div className="text-[20px] font-bold tabular-nums text-[var(--text-primary)] mt-2">
            {formatUzs(summary.totalTeacherPayrollUzs)}
          </div>
          <div className="text-[12px] text-[var(--text-secondary)] mt-1 tabular-nums">
            Faol ustozlar: {finance.teacherPayroll.length} nafar
          </div>
        </div>
      </div>

      {/* Tabs + Table Card */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-xl overflow-hidden">
        <div className="p-3 border-b border-[var(--border-primary)] flex flex-wrap items-center gap-1.5">
          {TABS.map((t) => {
            const active = tab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setTab(t.key)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12.5px] font-semibold transition cursor-pointer ${
                  active
                    ? 'bg-[var(--accent-primary)] text-white'
                    : 'bg-[var(--bg-secondary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-primary)]'
                }`}
              >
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
              <table className="w-full text-left border-collapse min-w-[860px]">
                <thead>
                  <tr className="border-b border-[var(--border-primary)] bg-[var(--bg-secondary)]/60 text-[11.5px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                    <th className="py-3 px-4">Ustoz</th>
                    <th className="py-3 px-4">Guruh / O'quvchi</th>
                    <th className="py-3 px-4">To'lagan / Qarzdor / Red list</th>
                    <th className="py-3 px-4">Yig'ilgan tushum</th>
                    <th className="py-3 px-4">Ulush %</th>
                    <th className="py-3 px-4 text-right">Hisoblangan oylik</th>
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
                          {row.fullName}
                        </div>
                        <div className="text-[12px] text-[var(--text-secondary)]">
                          {row.roleLabel} {row.displayCode ? `· ${row.displayCode}` : ''}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 tabular-nums text-[var(--text-primary)]">
                        {row.groupsCount} guruh · {row.studentsCount} o'quvchi
                      </td>
                      <td className="py-3.5 px-4 tabular-nums">
                        <span className="text-emerald-700 dark:text-emerald-300 font-semibold">
                          {row.paidCount}
                        </span>
                        {' / '}
                        <span className="text-amber-700 dark:text-amber-300 font-semibold">
                          {row.debtorCount}
                        </span>
                        {' / '}
                        <span className="text-rose-700 dark:text-rose-300 font-semibold">
                          {row.redListCount}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 tabular-nums font-semibold text-[var(--text-primary)]">
                        {formatUzs(row.collectedUzs)}
                        {row.debtUzs > 0 && (
                          <div className="text-[11.5px] font-normal text-rose-600 dark:text-rose-400">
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
                      <td className="py-3.5 px-4 text-right tabular-nums font-bold text-[14px] text-[var(--accent-primary)]">
                        {formatUzs(row.salaryDueUzs)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : tab === 'paid' ? (
          renderStudentFinanceTable(finance.paidStudents, "Bu oyda to'lov qilgan o'quvchilar hali yo'q.")
        ) : tab === 'debtors' ? (
          renderStudentFinanceTable(finance.debtorStudents, "Hozircha qarzdor o'quvchilar yo'q.")
        ) : (
          renderStudentFinanceTable(finance.redListStudents, "Red list ro'yxatida o'quvchi yo'q.")
        )}
      </div>

      {/* Record Payment Modal */}
      {payOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-primary)]">
              <h2 className="text-[16px] font-bold text-[var(--text-primary)]">
                To'lov qabul qilish
              </h2>
              <button
                type="button"
                onClick={() => setPayOpen(false)}
                className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)] cursor-pointer"
              >
                <X size={18} strokeWidth={1.65} />
              </button>
            </div>

            <form onSubmit={handlePaySubmit} className="p-5 space-y-4">
              <div>
                <label className={LABEL_CLS}>O'quvchi *</label>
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
                  <label className={LABEL_CLS}>Summa (so'm) *</label>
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
                  <label className={LABEL_CLS}>To'lov turi</label>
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
                  {paySaving ? 'Saqlanmoqda...' : "To'lovni tasdiqlash"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Teacher Share Edit Modal */}
      {shareTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-primary)]">
              <div>
                <h2 className="text-[15.5px] font-bold text-[var(--text-primary)]">
                  Ustoz ulushini tahrirlash
                </h2>
                <p className="text-[12px] text-[var(--text-secondary)]">{shareTarget.fullName}</p>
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
    </div>
  );
}
