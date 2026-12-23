import React, { useEffect, useState, useCallback } from 'react';
import {
  Wallet,
  Plus,
  Download,
  Loader2,
  X,
  TrendingUp,
  AlertCircle,
  Settings2,
  Ban,
  CheckCircle2,
} from 'lucide-react';
import { resolveApiUrl } from '../../shared/utils/apiBase';
import { useTheme } from '../../shared/hooks/useTheme';
import Select from '../../shared/components/ui/Select';

function authHeaders() {
  const token = localStorage.getItem('bis_access_token') || '';
  return { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) };
}

function fmtMoney(n) {
  return `${Math.round(Number(n) || 0).toLocaleString('uz-UZ')} so'm`;
}

const MARKETING_SOURCE_OPTS = [
  { value: '', label: 'Reklama emas (oddiy xarajat)' },
  { value: 'instagram', label: 'Instagram' },
  { value: 'telegram', label: 'Telegram' },
  { value: 'website', label: 'Sayt / Google' },
  { value: 'walk_in', label: 'Oflayn / Flayer' },
];

export default function DirectorFinanceOpsPage({ initialTab = 'expenses' }) {
  const { isDark } = useTheme();
  const [tab, setTab] = useState(initialTab);
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState('');

  // Data slices
  const [cashboxes, setCashboxes] = useState([]);
  const [categories, setCategories] = useState([]);
  const [expensesData, setExpensesData] = useState({ items: [], activeTotalSom: 0, byCategory: {} });
  const [pnl, setPnl] = useState(null);
  const [debtData, setDebtData] = useState({ totalDebtSom: 0, buckets: {}, items: [] });
  const [payrollData, setPayrollData] = useState({ items: [], totals: {}, settings: {} });

  // Forms / modals
  const [expForm, setExpForm] = useState({ categoryName: 'Ijara', cashboxId: '', branchName: '', marketingSource: '', amountSom: '', note: '' });
  const [catName, setCatName] = useState('');
  const [catIsMkt, setCatIsMkt] = useState(false);
  const [cancelTarget, setCancelTarget] = useState(null); // { kind: 'expense'|'payout', id, title }
  const [cancelReason, setCancelReason] = useState('');

  // Staff payroll modals
  const [newStaff, setNewStaff] = useState({ fullName: '', positionTitle: 'Administrator', branchName: 'Asosiy filial', fixedSalarySom: '' });
  const [kpiOpen, setKpiOpen] = useState(false);
  const [kpiForm, setKpiForm] = useState({ leadKpiPct: 10, paymentKpiPct: 1, cutoffDay: 7, workHoursStart: '08:30', workHoursEnd: '21:00', leadSlaMinutes: 15 });
  const [activeStaff, setActiveStaff] = useState(null);
  const [adjForm, setAdjForm] = useState({ type: 'bonus', amountSom: '', reason: '' });
  const [payForm, setPayForm] = useState({ amountSom: '', cashboxId: '', note: 'Avans' });

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [cb, cats, ex, pl, db, pr] = await Promise.all([
        fetch(resolveApiUrl('/api/finance/cashboxes'), { headers: authHeaders() }).then((r) => r.json()).catch(() => ({ items: [] })),
        fetch(resolveApiUrl('/api/finance/expense-categories'), { headers: authHeaders() }).then((r) => r.json()).catch(() => ({ items: [] })),
        fetch(resolveApiUrl('/api/finance/expenses'), { headers: authHeaders() }).then((r) => r.json()).catch(() => ({ items: [] })),
        fetch(resolveApiUrl(`/api/finance/pnl?month=${month}`), { headers: authHeaders() }).then((r) => r.json()).catch(() => null),
        fetch(resolveApiUrl('/api/finance/debt-aging'), { headers: authHeaders() }).then((r) => r.json()).catch(() => ({ items: [] })),
        fetch(resolveApiUrl(`/api/payroll/staff?month=${month}`), { headers: authHeaders() }).then((r) => r.json()).catch(() => ({ items: [] })),
      ]);
      const cbList = Array.isArray(cb?.items) ? cb.items : [];
      setCashboxes(cbList);
      setCategories(Array.isArray(cats?.items) ? cats.items : []);
      setExpensesData(ex?.ok ? ex : { items: [], activeTotalSom: 0, byCategory: {} });
      if (pl?.ok) setPnl(pl);
      if (db?.ok) setDebtData(db);
      if (pr?.ok) {
        setPayrollData(pr);
        if (pr.settings) setKpiForm((prev) => ({ ...prev, ...pr.settings }));
      }
      if (cbList[0]?.id) {
        setExpForm((p) => (p.cashboxId ? p : { ...p, cashboxId: cbList[0].id }));
        setPayForm((p) => (p.cashboxId ? p : { ...p, cashboxId: cbList[0].id }));
      }
    } finally {
      setLoading(false);
    }
  }, [month]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const cardCls = isDark
    ? 'bg-[#0F1011] border border-[#23252A] text-[#F7F8F8]'
    : 'bg-white border border-slate-200 text-slate-900';
  const borderCls = isDark ? 'border-[#23252A]' : 'border-slate-200';
  const muted = isDark ? 'text-[#8A8F98]' : 'text-slate-600';
  const inputCls = isDark
    ? 'h-9 px-3 rounded-lg bg-[#141516] border border-[#23252A] text-xs text-white outline-none focus:border-[#2563EB]'
    : 'h-9 px-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-900 outline-none focus:border-[#2563EB]';

  const handleAddExpense = async (e) => {
    e.preventDefault();
    const r = await fetch(resolveApiUrl('/api/finance/expenses'), {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ ...expForm, amountSom: Number(expForm.amountSom) }),
    });
    const d = await r.json();
    setMsg(d.message || d.error || '');
    if (d.ok) {
      setExpForm((p) => ({ ...p, amountSom: '', note: '', marketingSource: '' }));
      loadAll();
    }
  };

  const handleAddCategory = async (e) => {
    e.preventDefault();
    if (!catName.trim()) return;
    const r = await fetch(resolveApiUrl('/api/finance/expense-categories'), {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ name: catName.trim(), isMarketing: catIsMkt }),
    });
    const d = await r.json();
    if (d.ok) {
      setCatName('');
      setCatIsMkt(false);
      loadAll();
    }
  };

  const handleConfirmCancel = async (e) => {
    e.preventDefault();
    if (!cancelTarget || cancelReason.trim().length < 3) return;
    const url =
      cancelTarget.kind === 'expense'
        ? `/api/finance/expenses/${encodeURIComponent(cancelTarget.id)}/cancel`
        : `/api/payroll/payouts/${encodeURIComponent(cancelTarget.id)}/cancel`;
    const r = await fetch(resolveApiUrl(url), {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ reason: cancelReason.trim() }),
    });
    const d = await r.json();
    setMsg(d.message || d.error || '');
    setCancelTarget(null);
    setCancelReason('');
    loadAll();
  };

  const handleAddStaff = async (e) => {
    e.preventDefault();
    const r = await fetch(resolveApiUrl('/api/payroll/staff'), {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ ...newStaff, fixedSalarySom: Number(newStaff.fixedSalarySom) || 0 }),
    });
    const d = await r.json();
    setMsg(d.message || d.error || '');
    if (d.ok) {
      setNewStaff({ fullName: '', positionTitle: 'Administrator', branchName: 'Asosiy filial', fixedSalarySom: '' });
      loadAll();
    }
  };

  const handleSaveKpi = async (e) => {
    e.preventDefault();
    const r = await fetch(resolveApiUrl('/api/payroll/kpi-settings'), {
      method: 'PATCH',
      headers: authHeaders(),
      body: JSON.stringify(kpiForm),
    });
    const d = await r.json();
    setMsg(d.message || d.error || '');
    setKpiOpen(false);
    loadAll();
  };

  const handleAddAdj = async (e) => {
    e.preventDefault();
    if (!activeStaff) return;
    await fetch(resolveApiUrl(`/api/payroll/staff/${encodeURIComponent(activeStaff.id)}/adjustments`), {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ ...adjForm, amountSom: Number(adjForm.amountSom), billingMonth: month }),
    });
    setAdjForm({ type: 'bonus', amountSom: '', reason: '' });
    await loadAll();
  };

  const handleAddPayout = async (e) => {
    e.preventDefault();
    if (!activeStaff) return;
    const r = await fetch(resolveApiUrl(`/api/payroll/staff/${encodeURIComponent(activeStaff.id)}/payouts`), {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ ...payForm, amountSom: Number(payForm.amountSom), billingMonth: month }),
    });
    const d = await r.json();
    setMsg(d.message || d.error || '');
    setPayForm((p) => ({ ...p, amountSom: '' }));
    await loadAll();
  };

  const exportCsv = (kind) => {
    const token = localStorage.getItem('bis_access_token') || '';
    fetch(resolveApiUrl(`/api/finance/export/${kind}`), { headers: token ? { Authorization: `Bearer ${token}` } : {} })
      .then((r) => r.blob())
      .then((blob) => {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `blue-${kind}.csv`;
        a.click();
      });
  };

  const refreshedActiveStaff = activeStaff
    ? (payrollData.items || []).find((x) => x.id === activeStaff.id) || activeStaff
    : null;

  return (
    <div className="space-y-5" data-testid="director-finance-ops">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-[-0.02em]">Moliya operatsiyalari va Xodimlar maoshi</h1>
          <p className={`text-xs mt-0.5 ${muted}`}>Kassa qoldig&apos;i, xarajatlar, Marketing ROI (CPL/CAC), P&amp;L, KPI maosh va qarzlar tahlili</p>
        </div>
        <div className="flex items-center gap-2">
          <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className={inputCls} />
          <button type="button" onClick={() => exportCsv('payments')} className={`h-9 px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1 cursor-pointer ${borderCls}`}>
            <Download size={13} /> To&apos;lovlar
          </button>
          <button type="button" onClick={() => exportCsv('debtors')} className={`h-9 px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1 cursor-pointer ${borderCls}`}>
            <Download size={13} /> Qarzdorlar
          </button>
        </div>
      </div>

      {msg && (
        <div className={`rounded-xl px-4 py-2.5 border text-xs flex items-center justify-between ${borderCls}`}>
          <span>{msg}</span>
          <button type="button" onClick={() => setMsg('')} className="cursor-pointer"><X size={13} /></button>
        </div>
      )}

      {/* Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
        {[
          { id: 'expenses', label: 'Kassa & Xarajatlar' },
          { id: 'payroll', label: 'Xodimlar maoshi (KPI)' },
          { id: 'pnl', label: 'Foyda & Marketing ROI' },
          { id: 'debts', label: 'Qarzlar tahlili' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`h-9 px-3.5 rounded-lg text-xs font-semibold shrink-0 cursor-pointer border ${
              tab === t.id ? 'bg-[#2563EB] border-[#2563EB] text-white' : `${cardCls} hover:border-[#2563EB]`
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="py-14 flex items-center justify-center gap-2 text-xs"><Loader2 size={16} className="animate-spin" /> Yuklanmoqda...</div>
      ) : tab === 'expenses' ? (
        <div className="space-y-4">
          {/* Cashbox Balances */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {cashboxes.map((b) => (
              <div key={b.id} className={`rounded-2xl p-4 space-y-1 ${cardCls}`}>
                <div className={`text-xs font-medium flex items-center justify-between ${muted}`}>
                  <span>{b.name}</span>
                  <Wallet size={14} className="text-[#2563EB]" />
                </div>
                <div className="text-xl font-bold tabular-nums">{fmtMoney(b.balanceSom)}</div>
                <div className={`text-[11px] tabular-nums ${muted}`}>
                  Kirim: {fmtMoney(b.inflowSom)} · Chiqim: {fmtMoney(b.expensesOutSom + b.payrollOutSom + b.refundsOutSom)}
                </div>
              </div>
            ))}
          </div>

          {/* Add Expense Form */}
          <form onSubmit={handleAddExpense} className={`rounded-2xl p-5 space-y-3 ${cardCls}`}>
            <div className="text-sm font-semibold">Yangi xarajat kiritish</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
              <Select
                value={expForm.categoryName}
                onChange={(v) => setExpForm((p) => ({ ...p, categoryName: v }))}
                options={categories.filter((c) => c.isActive).map((c) => ({ value: c.name, label: c.name }))}
              />
              <Select
                value={expForm.cashboxId}
                onChange={(v) => setExpForm((p) => ({ ...p, cashboxId: v }))}
                options={cashboxes.map((b) => ({ value: b.id, label: b.name }))}
              />
              <Select
                value={expForm.marketingSource}
                onChange={(v) => setExpForm((p) => ({ ...p, marketingSource: v }))}
                options={MARKETING_SOURCE_OPTS}
              />
              <input
                type="number"
                required
                min={1}
                placeholder="Summa (so'm)"
                value={expForm.amountSom}
                onChange={(e) => setExpForm((p) => ({ ...p, amountSom: e.target.value }))}
                className={inputCls}
              />
              <input
                type="text"
                placeholder="Filial (bo'sh = markaziy)"
                value={expForm.branchName}
                onChange={(e) => setExpForm((p) => ({ ...p, branchName: e.target.value }))}
                className={inputCls}
              />
              <button type="submit" className="h-9 px-4 rounded-lg bg-[#2563EB] text-white text-xs font-semibold cursor-pointer inline-flex items-center justify-center gap-1">
                <Plus size={14} /> Kiritish
              </button>
            </div>
            <input
              type="text"
              placeholder="Izoh (masalan: Noyabr oyi ijarasi yoki Instagram target byudjeti)"
              value={expForm.note}
              onChange={(e) => setExpForm((p) => ({ ...p, note: e.target.value }))}
              className={`${inputCls} w-full`}
            />
          </form>

          {/* Expense Categories Quick Add */}
          <form onSubmit={handleAddCategory} className={`rounded-2xl p-4 flex flex-wrap items-center gap-2 ${cardCls}`}>
            <span className={`text-xs font-semibold ${muted}`}>Yangi tur:</span>
            <input type="text" placeholder="Masalan: Internet" value={catName} onChange={(e) => setCatName(e.target.value)} className={inputCls} />
            <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
              <input type="checkbox" checked={catIsMkt} onChange={(e) => setCatIsMkt(e.target.checked)} />
              Marketing xarajati
            </label>
            <button type="submit" className={`h-9 px-3 rounded-lg border text-xs font-semibold cursor-pointer ${borderCls}`}>Qo&apos;shish</button>
          </form>

          {/* Expenses Table */}
          <div className={`rounded-2xl overflow-hidden ${cardCls}`}>
            <div className={`px-5 py-3.5 border-b flex items-center justify-between text-sm font-semibold ${borderCls}`}>
              <span>Xarajatlar ro&apos;yxati</span>
              <span className="tabular-nums text-xs">Jami faol: {fmtMoney(expensesData.activeTotalSom)}</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className={`border-b ${borderCls} ${muted}`}>
                  <tr>
                    <th className="px-4 py-2.5">Sana</th>
                    <th className="px-4 py-2.5">Tur / Manba</th>
                    <th className="px-4 py-2.5">Kassa / Filial</th>
                    <th className="px-4 py-2.5">Summa</th>
                    <th className="px-4 py-2.5">Holat</th>
                    <th className="px-4 py-2.5 text-right">Amal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-500/10">
                  {(expensesData.items || []).length === 0 ? (
                    <tr><td colSpan={6} className={`p-8 text-center ${muted}`}>Hozircha xarajatlar yo&apos;q.</td></tr>
                  ) : (
                    expensesData.items.map((ex) => (
                      <tr key={ex.id}>
                        <td className="px-4 py-2.5 tabular-nums">{ex.expenseDate}</td>
                        <td className="px-4 py-2.5">
                          <div className="font-semibold">{ex.categoryName}</div>
                          <div className={muted}>{ex.marketingSource ? `Manba: ${ex.marketingSource}` : ex.note}</div>
                        </td>
                        <td className="px-4 py-2.5">{ex.cashboxName} · {ex.branchName}</td>
                        <td className="px-4 py-2.5 font-bold tabular-nums">{fmtMoney(ex.amountSom)}</td>
                        <td className="px-4 py-2.5">
                          {ex.status === 'cancelled' ? (
                            <span className="text-rose-500 font-semibold">Bekor: {ex.cancelReason}</span>
                          ) : (
                            <span className="text-[#27a644] font-semibold">Faol</span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          {ex.status === 'active' && (
                            <button
                              type="button"
                              onClick={() => {
                                setCancelTarget({ kind: 'expense', id: ex.id, title: `${ex.categoryName} (${fmtMoney(ex.amountSom)})` });
                                setCancelReason('');
                              }}
                              className="h-7 px-2.5 rounded-lg border border-rose-500/30 text-rose-500 text-[11px] font-semibold cursor-pointer inline-flex items-center gap-1"
                            >
                              <Ban size={11} /> Bekor qilish
                            </button>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : tab === 'payroll' ? (
        <div className="space-y-4">
          {/* Totals & KPI Settings */}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div className={`rounded-2xl p-4 ${cardCls}`}>
              <div className={`text-xs ${muted}`}>Hisoblangan ({month})</div>
              <div className="text-lg font-bold tabular-nums mt-1">{fmtMoney(payrollData.totals?.totalEarnedSom)}</div>
            </div>
            <div className={`rounded-2xl p-4 ${cardCls}`}>
              <div className={`text-xs ${muted}`}>To&apos;langan</div>
              <div className="text-lg font-bold tabular-nums text-[#27a644] mt-1">{fmtMoney(payrollData.totals?.totalPaidSom)}</div>
            </div>
            <div className={`rounded-2xl p-4 ${cardCls}`}>
              <div className={`text-xs ${muted}`}>Qoldiq</div>
              <div className="text-lg font-bold tabular-nums text-amber-500 mt-1">{fmtMoney(payrollData.totals?.totalRemainingSom)}</div>
            </div>
            <button
              type="button"
              onClick={() => setKpiOpen(true)}
              className={`rounded-2xl p-4 text-left cursor-pointer hover:border-[#2563EB] flex flex-col justify-between ${cardCls}`}
            >
              <div className={`text-xs flex items-center justify-between ${muted}`}><span>KPI va SLA qoidasi</span><Settings2 size={14} /></div>
              <div className="text-xs font-semibold mt-2">
                Lid: {payrollData.settings?.leadKpiPct ?? 10}% · To&apos;lov: {payrollData.settings?.paymentKpiPct ?? 1}% ({payrollData.settings?.paymentKpiCutoffDay ?? 7}-kun)
              </div>
            </button>
          </div>

          {/* Add Non-Teacher Staff (login optional!) */}
          <form onSubmit={handleAddStaff} className={`rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-5 gap-2.5 ${cardCls}`}>
            <input type="text" required placeholder="Ism-familiya (loginsiz ham bo'ladi)" value={newStaff.fullName} onChange={(e) => setNewStaff((p) => ({ ...p, fullName: e.target.value }))} className={inputCls} />
            <input type="text" placeholder="Lavozim (Qorovul, Menejer...)" value={newStaff.positionTitle} onChange={(e) => setNewStaff((p) => ({ ...p, positionTitle: e.target.value }))} className={inputCls} />
            <input type="text" placeholder="Filial" value={newStaff.branchName} onChange={(e) => setNewStaff((p) => ({ ...p, branchName: e.target.value }))} className={inputCls} />
            <input type="number" min={0} placeholder="Qat'iy oylik (so'm)" value={newStaff.fixedSalarySom} onChange={(e) => setNewStaff((p) => ({ ...p, fixedSalarySom: e.target.value }))} className={inputCls} />
            <button type="submit" className="h-9 px-4 rounded-lg bg-[#2563EB] text-white text-xs font-semibold cursor-pointer">+ Xodim qo&apos;shish</button>
          </form>

          {/* Staff Table */}
          <div className={`rounded-2xl overflow-hidden ${cardCls}`}>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className={`border-b ${borderCls} ${muted}`}>
                  <tr>
                    <th className="px-4 py-3">Xodim</th>
                    <th className="px-3 py-3">Qat&apos;iy oylik</th>
                    <th className="px-3 py-3">Lid KPI</th>
                    <th className="px-3 py-3">To&apos;lov KPI</th>
                    <th className="px-3 py-3">Bonus / Jarima</th>
                    <th className="px-3 py-3">Hisoblangan</th>
                    <th className="px-3 py-3">To&apos;langan / Qoldiq</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-500/10">
                  {(payrollData.items || []).length === 0 ? (
                    <tr><td colSpan={7} className={`p-8 text-center ${muted}`}>Hozircha xodimlar qo&apos;shilmagan.</td></tr>
                  ) : (
                    payrollData.items.map((st) => (
                      <tr key={st.id} onClick={() => setActiveStaff(st)} className="cursor-pointer hover:bg-blue-500/5">
                        <td className="px-4 py-3">
                          <div className="font-semibold">{st.fullName}</div>
                          <div className={muted}>{st.positionTitle} · {st.branchName} {!st.hasLogin ? '(loginsiz)' : ''}</div>
                        </td>
                        <td className="px-3 py-3 tabular-nums">{fmtMoney(st.fixedSalarySom)}</td>
                        <td className="px-3 py-3 tabular-nums">{fmtMoney(st.leadKpiSom)}</td>
                        <td className="px-3 py-3 tabular-nums">{fmtMoney(st.paymentKpiSom)}</td>
                        <td className="px-3 py-3 tabular-nums">+{fmtMoney(st.bonusSom)} / -{fmtMoney(st.fineSom)}</td>
                        <td className="px-3 py-3 font-bold tabular-nums">{fmtMoney(st.totalEarnedSom)}</td>
                        <td className="px-3 py-3 tabular-nums">
                          <div className="text-[#27a644]">{fmtMoney(st.paidSom)}</div>
                          <div className={muted}>Qoldiq: {fmtMoney(st.remainingSom)}</div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : tab === 'pnl' && pnl ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div className={`rounded-2xl p-4 ${cardCls}`}><div className={`text-xs ${muted}`}>Tushum</div><div className="text-xl font-bold tabular-nums text-[#27a644] mt-1">{fmtMoney(pnl.revenueSom)}</div></div>
            <div className={`rounded-2xl p-4 ${cardCls}`}><div className={`text-xs ${muted}`}>Xarajatlar</div><div className="text-xl font-bold tabular-nums mt-1">{fmtMoney(pnl.expensesTotalSom)}</div></div>
            <div className={`rounded-2xl p-4 ${cardCls}`}><div className={`text-xs ${muted}`}>Xodimlar maoshi</div><div className="text-xl font-bold tabular-nums mt-1">{fmtMoney(pnl.staffPayrollPaidSom)}</div></div>
            <div className={`rounded-2xl p-4 ${cardCls}`}><div className={`text-xs ${muted}`}>Sof foyda</div><div className={`text-xl font-bold tabular-nums mt-1 ${pnl.netProfitSom >= 0 ? 'text-[#2563EB]' : 'text-rose-500'}`}>{fmtMoney(pnl.netProfitSom)}</div></div>
          </div>

          <div className={`rounded-2xl overflow-hidden ${cardCls}`}>
            <div className={`px-5 py-3.5 border-b text-sm font-semibold flex items-center gap-2 ${borderCls}`}>
              <TrendingUp size={15} className="text-[#2563EB]" />
              <span>Marketing ROI — Manba kesimida CPL va CAC</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className={`border-b ${borderCls} ${muted}`}>
                  <tr>
                    <th className="px-4 py-2.5">Manba</th>
                    <th className="px-4 py-2.5">Reklama xarajati</th>
                    <th className="px-4 py-2.5">Lidlar</th>
                    <th className="px-4 py-2.5">O&apos;quvchi bo&apos;ldi</th>
                    <th className="px-4 py-2.5">1 lid narxi (CPL)</th>
                    <th className="px-4 py-2.5">1 o&apos;quvchi narxi (CAC)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-500/10">
                  {(pnl.marketingRoi || []).map((m) => (
                    <tr key={m.source}>
                      <td className="px-4 py-2.5 font-semibold uppercase">{m.source}</td>
                      <td className="px-4 py-2.5 tabular-nums">{fmtMoney(m.spendSom)}</td>
                      <td className="px-4 py-2.5 tabular-nums">{m.leadsCount}</td>
                      <td className="px-4 py-2.5 tabular-nums">{m.enrolledCount}</td>
                      <td className="px-4 py-2.5 tabular-nums">{m.cplSom !== null ? fmtMoney(m.cplSom) : '—'}</td>
                      <td className="px-4 py-2.5 tabular-nums font-semibold">{m.cacSom !== null ? fmtMoney(m.cacSom) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              { label: 'Joriy qarz', val: debtData.buckets?.current || 0 },
              { label: "Muddati o'tgan (1–30 kun)", val: debtData.buckets?.overdue || 0 },
              { label: 'Shubhali (31–60 kun)', val: debtData.buckets?.doubtful || 0 },
              { label: 'Umidsiz (60+ kun)', val: debtData.buckets?.bad || 0 },
            ].map((b) => (
              <div key={b.label} className={`rounded-2xl p-4 ${cardCls}`}>
                <div className={`text-xs ${muted}`}>{b.label}</div>
                <div className="text-lg font-bold tabular-nums mt-1">{fmtMoney(b.val)}</div>
              </div>
            ))}
          </div>
          <div className={`rounded-2xl overflow-hidden ${cardCls}`}>
            <div className={`px-5 py-3.5 border-b text-sm font-semibold ${borderCls}`}>Qarzdorlar ro&apos;yxati ({debtData.items?.length || 0})</div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className={`border-b ${borderCls} ${muted}`}>
                  <tr>
                    <th className="px-4 py-2.5">O&apos;quvchi</th>
                    <th className="px-4 py-2.5">Guruh</th>
                    <th className="px-4 py-2.5">Muddat</th>
                    <th className="px-4 py-2.5">Qarz</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-500/10">
                  {(debtData.items || []).length === 0 ? (
                    <tr><td colSpan={4} className={`p-8 text-center ${muted}`}>Qarzdorlik yo&apos;q.</td></tr>
                  ) : (
                    debtData.items.map((d) => (
                      <tr key={d.enrollmentId}>
                        <td className="px-4 py-2.5"><div className="font-semibold">{d.studentName}</div><div className={muted}>{d.displayCode} · {d.phone}</div></td>
                        <td className="px-4 py-2.5">{d.groupCode}</td>
                        <td className="px-4 py-2.5 tabular-nums">{d.paidUntilDate || '—'}</td>
                        <td className="px-4 py-2.5 font-bold tabular-nums text-rose-500">{fmtMoney(d.debtSom)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Mandatory Cancel Reason Modal */}
      {cancelTarget && (
        <div className="fixed inset-0 z-[360] bg-black/60 flex items-center justify-center p-4" onClick={() => setCancelTarget(null)}>
          <form onSubmit={handleConfirmCancel} onClick={(e) => e.stopPropagation()} className={`w-full max-w-md rounded-2xl p-5 space-y-3.5 ${cardCls}`}>
            <h3 className="text-sm font-bold">Bekor qilish sababi · {cancelTarget.title}</h3>
            <p className={`text-xs ${muted}`}>Yozuv o&apos;chirilmaydi — bekor qilinadi va mablag&apos; kassaga qaytariladi.</p>
            <input type="text" required placeholder="Majburiy sabab..." value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} className={`${inputCls} w-full`} />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setCancelTarget(null)} className={`h-9 px-3 rounded-lg border text-xs cursor-pointer ${borderCls}`}>Yopish</button>
              <button type="submit" className="h-9 px-4 rounded-lg bg-rose-600 text-white text-xs font-semibold cursor-pointer">Bekor qilishni tasdiqlash</button>
            </div>
          </form>
        </div>
      )}

      {/* KPI Settings Modal */}
      {kpiOpen && (
        <div className="fixed inset-0 z-[360] bg-black/60 flex items-center justify-center p-4" onClick={() => setKpiOpen(false)}>
          <form onSubmit={handleSaveKpi} onClick={(e) => e.stopPropagation()} className={`w-full max-w-md rounded-2xl p-5 space-y-3 ${cardCls}`}>
            <h3 className="text-sm font-bold">Markaz KPI va ish vaqti (SLA) qoidalari</h3>
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <label>Lid KPI (%)<input type="number" step="0.5" value={kpiForm.leadKpiPct} onChange={(e) => setKpiForm((p) => ({ ...p, leadKpiPct: Number(e.target.value) }))} className={`${inputCls} w-full mt-1`} /></label>
              <label>To&apos;lov KPI (%)<input type="number" step="0.5" value={kpiForm.paymentKpiPct} onChange={(e) => setKpiForm((p) => ({ ...p, paymentKpiPct: Number(e.target.value) }))} className={`${inputCls} w-full mt-1`} /></label>
              <label>Muddat (oyning kuni)<input type="number" min={1} max={31} value={kpiForm.cutoffDay} onChange={(e) => setKpiForm((p) => ({ ...p, cutoffDay: Number(e.target.value) }))} className={`${inputCls} w-full mt-1`} /></label>
              <label>SLA (daqiqa)<input type="number" min={1} value={kpiForm.leadSlaMinutes} onChange={(e) => setKpiForm((p) => ({ ...p, leadSlaMinutes: Number(e.target.value) }))} className={`${inputCls} w-full mt-1`} /></label>
              <label>Ish boshlanishi<input type="time" value={kpiForm.workHoursStart} onChange={(e) => setKpiForm((p) => ({ ...p, workHoursStart: e.target.value }))} className={`${inputCls} w-full mt-1`} /></label>
              <label>Ish tugashi<input type="time" value={kpiForm.workHoursEnd} onChange={(e) => setKpiForm((p) => ({ ...p, workHoursEnd: e.target.value }))} className={`${inputCls} w-full mt-1`} /></label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setKpiOpen(false)} className={`h-9 px-3 rounded-lg border text-xs cursor-pointer ${borderCls}`}>Bekor</button>
              <button type="submit" className="h-9 px-4 rounded-lg bg-[#2563EB] text-white text-xs font-semibold cursor-pointer">Saqlash</button>
            </div>
          </form>
        </div>
      )}

      {/* Staff Salary Breakdown Drawer ("Maosh oynasi") */}
      {refreshedActiveStaff && (
        <div className="fixed inset-0 z-[350] bg-black/60 flex justify-end" onClick={() => setActiveStaff(null)}>
          <div onClick={(e) => e.stopPropagation()} className={`w-full max-w-lg h-full overflow-y-auto p-5 space-y-4 ${cardCls}`}>
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold">{refreshedActiveStaff.fullName} — Maosh oynasi</h3>
                <p className={`text-xs ${muted}`}>{month} · {refreshedActiveStaff.positionTitle}</p>
              </div>
              <button type="button" onClick={() => setActiveStaff(null)} className="cursor-pointer"><X size={18} /></button>
            </div>

            <div className={`rounded-xl p-3.5 border space-y-1.5 text-xs ${borderCls}`}>
              <div className="flex justify-between"><span>Qat&apos;iy oylik:</span><strong className="tabular-nums">{fmtMoney(refreshedActiveStaff.fixedSalarySom)}</strong></div>
              <div className="flex justify-between"><span>Lidlar KPI ({refreshedActiveStaff.leadKpiItems?.length || 0} ta):</span><strong className="tabular-nums">{fmtMoney(refreshedActiveStaff.leadKpiSom)}</strong></div>
              <div className="flex justify-between"><span>To&apos;lov KPI ({refreshedActiveStaff.paymentKpiItems?.length || 0} ta):</span><strong className="tabular-nums">{fmtMoney(refreshedActiveStaff.paymentKpiSom)}</strong></div>
              <div className="flex justify-between text-[#27a644]"><span>Bonuslar:</span><strong className="tabular-nums">+{fmtMoney(refreshedActiveStaff.bonusSom)}</strong></div>
              <div className="flex justify-between text-rose-500"><span>Jarimalar:</span><strong className="tabular-nums">-{fmtMoney(refreshedActiveStaff.fineSom)}</strong></div>
              <div className={`flex justify-between pt-2 border-t text-sm font-bold ${borderCls}`}><span>Hisoblangan:</span><span className="tabular-nums">{fmtMoney(refreshedActiveStaff.totalEarnedSom)}</span></div>
              <div className="flex justify-between"><span>To&apos;langan / Qoldiq:</span><span className="tabular-nums">{fmtMoney(refreshedActiveStaff.paidSom)} / {fmtMoney(refreshedActiveStaff.remainingSom)}</span></div>
            </div>

            <form onSubmit={handleAddAdj} className={`rounded-xl p-3.5 border space-y-2 ${borderCls}`}>
              <div className="text-xs font-semibold">Bonus yoki jarima qo&apos;shish</div>
              <div className="grid grid-cols-3 gap-2">
                <Select value={adjForm.type} onChange={(v) => setAdjForm((p) => ({ ...p, type: v }))} options={[{ value: 'bonus', label: 'Bonus (+)' }, { value: 'fine', label: 'Jarima (-)' }]} />
                <input type="number" required min={1} placeholder="Summa" value={adjForm.amountSom} onChange={(e) => setAdjForm((p) => ({ ...p, amountSom: e.target.value }))} className={inputCls} />
                <button type="submit" className="h-9 rounded-lg bg-[#2563EB] text-white text-xs font-semibold cursor-pointer">Qo&apos;shish</button>
              </div>
              <input type="text" required placeholder="Sababi (masalan: Reja bajarildi / Kechikish)" value={adjForm.reason} onChange={(e) => setAdjForm((p) => ({ ...p, reason: e.target.value }))} className={`${inputCls} w-full`} />
            </form>

            <form onSubmit={handleAddPayout} className={`rounded-xl p-3.5 border space-y-2 ${borderCls}`}>
              <div className="text-xs font-semibold">Avans / Maosh to&apos;lash</div>
              <div className="grid grid-cols-2 gap-2">
                <input type="number" required min={1} placeholder="Summa" value={payForm.amountSom} onChange={(e) => setPayForm((p) => ({ ...p, amountSom: e.target.value }))} className={inputCls} />
                <Select value={payForm.cashboxId} onChange={(v) => setPayForm((p) => ({ ...p, cashboxId: v }))} options={cashboxes.map((b) => ({ value: b.id, label: b.name }))} />
              </div>
              <div className="flex gap-2">
                <input type="text" placeholder="Izoh (masalan: Avans)" value={payForm.note} onChange={(e) => setPayForm((p) => ({ ...p, note: e.target.value }))} className={`${inputCls} flex-1`} />
                <button type="submit" className="h-9 px-4 rounded-lg bg-[#27a644] text-white text-xs font-semibold cursor-pointer">To&apos;lash</button>
              </div>
            </form>

            <div className="space-y-2 text-xs">
              <div className="font-semibold">To&apos;lovlar tarixi</div>
              {(refreshedActiveStaff.payouts || []).map((po) => (
                <div key={po.id} className={`rounded-lg p-2.5 border flex items-center justify-between ${borderCls}`}>
                  <div>
                    <div className="font-semibold tabular-nums">{fmtMoney(po.amountSom)} · {po.payoutDate}</div>
                    <div className={muted}>{po.note} {po.status === 'cancelled' ? `(Bekor: ${po.cancelReason})` : ''}</div>
                  </div>
                  {po.status === 'active' && (
                    <button
                      type="button"
                      onClick={() => {
                        setCancelTarget({ kind: 'payout', id: po.id, title: `${fmtMoney(po.amountSom)} maosh to'lovi` });
                        setCancelReason('');
                      }}
                      className="text-rose-500 font-semibold cursor-pointer"
                    >
                      Bekor
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
