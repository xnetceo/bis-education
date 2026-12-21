import React, { useCallback, useEffect, useState } from 'react';
import {
  TrendingUp,
  Wallet,
  AlertTriangle,
  Users,
  UserPlus,
  CalendarCheck,
  Download,
  Loader2,
  BarChart3,
  CreditCard,
} from 'lucide-react';
import receptionApi from '../../services/receptionApi';
import { useToast } from '../../shared/hooks/useToast';

function currentMonthIso() {
  const d = new Date(Date.now() + 5 * 60 * 60 * 1000);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

function fmtMoney(n) {
  return `${Math.round(Number(n || 0)).toLocaleString('uz-UZ')} so'm`;
}

const METHOD_LABELS = {
  cash: 'Naqd pul',
  card: 'Karta / Bank',
  click: 'Click',
  payme: 'Payme',
  transfer: "O'tkazma",
};

export default function ReceptionReportsPage() {
  const { toast } = useToast();
  const [month, setMonth] = useState(currentMonthIso);
  const [monthsWindow, setMonthsWindow] = useState(6);
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await receptionApi.getMonthlyReport(month, monthsWindow);
      setData(res);
    } catch (err) {
      setError(err?.message || "Hisobotni yuklab bo'lmadi.");
    } finally {
      setLoading(false);
    }
  }, [month, monthsWindow]);

  useEffect(() => {
    load();
  }, [load]);

  const exportCsv = () => {
    if (!data?.byGroup?.length) {
      toast.info("Yuklab olish uchun ma'lumot yo'q.");
      return;
    }
    const headers = ['Guruh', "O'quvchilar", "To'lagan", "To'lamagan", 'Kutilgan', 'Tushgan', 'Qarz'];
    const rows = data.byGroup.map((g) => [
      g.groupCode,
      g.studentsCount,
      g.paidCount,
      g.unpaidCount,
      g.expectedUzs,
      g.collectedUzs,
      g.debtUzs,
    ]);
    const esc = (v) => {
      const raw = String(v ?? '');
      const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const csv = [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\n');
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bis-oylik-hisobot-${month}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const s = data?.summary || {};
  const trend = Array.isArray(data?.trend) ? data.trend : [];
  const maxCollected = Math.max(1, ...trend.map((t) => Number(t.collectedUzs || 0)));
  const cardStyle = {
    background: 'var(--bg-card)',
    border: '1px solid var(--border-primary)',
    color: 'var(--text-primary)',
  };

  return (
    <div className="space-y-5 pb-10" data-testid="director-reports-page">
      {/* Header Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
            Real PostgreSQL to&apos;lovlari, xarajatlar, lid konversiyasi va guruh kesimi
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="month"
            value={month}
            onChange={(e) => e.target.value && setMonth(e.target.value)}
            className="h-9 px-3 rounded-xl text-xs font-medium outline-none cursor-pointer"
            style={{
              background: 'var(--bg-card)',
              border: '1px solid var(--border-primary)',
              color: 'var(--text-primary)',
            }}
          />
          <div
            className="inline-flex rounded-xl p-0.5"
            style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-primary)' }}
          >
            {[3, 6, 12].map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => setMonthsWindow(w)}
                className="h-8 px-2.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors"
                style={{
                  background: monthsWindow === w ? 'var(--bg-card)' : 'transparent',
                  color: monthsWindow === w ? 'var(--text-primary)' : 'var(--text-secondary)',
                  border: monthsWindow === w ? '1px solid var(--border-primary)' : '1px solid transparent',
                }}
              >
                {w} oy
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={exportCsv}
            className="h-9 px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            style={cardStyle}
          >
            <Download size={14} />
            <span>CSV yuklash</span>
          </button>
        </div>
      </div>

      {loading && !data ? (
        <div className="rounded-2xl p-12 flex items-center justify-center gap-2 text-sm" style={cardStyle}>
          <Loader2 size={16} className="animate-spin" />
          <span>Hisobot tayyorlanmoqda...</span>
        </div>
      ) : error ? (
        <div className="rounded-2xl p-6 text-sm" style={{ ...cardStyle, color: 'var(--danger)' }}>
          {error}
        </div>
      ) : (
        <>
          {/* Summary KPI Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
            <div className="rounded-2xl p-4" style={cardStyle}>
              <div className="flex items-center justify-between text-xs" style={{ color: 'var(--text-secondary)' }}>
                <span>Oylik tushum</span>
                <Wallet size={15} style={{ color: 'var(--success, #10B981)' }} />
              </div>
              <div className="mt-2 text-xl font-semibold tabular-nums">{fmtMoney(s.collectedTotalUzs)}</div>
              <div className="mt-1 text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                Reja: {fmtMoney(s.expectedTotalUzs)} · {s.collectionRatePct ?? 0}%
              </div>
            </div>

            <div className="rounded-2xl p-4" style={cardStyle}>
              <div className="flex items-center justify-between text-xs" style={{ color: 'var(--text-secondary)' }}>
                <span>Qarzdorlik (Black List)</span>
                <AlertTriangle size={15} style={{ color: 'var(--danger, #EF4444)' }} />
              </div>
              <div className="mt-2 text-xl font-semibold tabular-nums">{fmtMoney(s.totalDebtUzs)}</div>
              <div className="mt-1 text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                {s.unpaidCount ?? 0} to&apos;lamagan · {s.paidCount ?? 0} to&apos;lagan
              </div>
            </div>

            <div className="rounded-2xl p-4" style={cardStyle}>
              <div className="flex items-center justify-between text-xs" style={{ color: 'var(--text-secondary)' }}>
                <span>Sof qoldiq (Oylikdan so&apos;ng)</span>
                <TrendingUp size={15} style={{ color: 'var(--accent-primary)' }} />
              </div>
              <div className="mt-2 text-xl font-semibold tabular-nums">{fmtMoney(s.netCashUzs)}</div>
              <div className="mt-1 text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                Ustoz to&apos;lovlari: {fmtMoney(s.teacherPayoutsMonthUzs)}
              </div>
            </div>

            <div className="rounded-2xl p-4" style={cardStyle}>
              <div className="flex items-center justify-between text-xs" style={{ color: 'var(--text-secondary)' }}>
                <span>Lid va Sinov konversiyasi</span>
                <UserPlus size={15} style={{ color: 'var(--accent-primary)' }} />
              </div>
              <div className="mt-2 text-xl font-semibold tabular-nums">
                {s.newLeadsCount ?? 0} lid · {s.trialsCount ?? 0} sinov
              </div>
              <div className="mt-1 text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                Yozilganlar: {s.enrolledTrialsCount ?? 0} sinovdan · {s.convertedLeadsCount ?? 0} liddan
              </div>
            </div>
          </div>

          {/* Multi-Month Revenue Trend + Payment Method Breakdown */}
          <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
            <div className="xl:col-span-2 rounded-2xl p-5" style={cardStyle}>
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                  <BarChart3 size={16} style={{ color: 'var(--accent-primary)' }} />
                  <h2 className="text-sm font-semibold">Oxirgi {monthsWindow} oylik tushum dinamikasi</h2>
                </div>
                <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                  Faol: {s.activeStudentsCount ?? 0} o&apos;quvchi · {s.activeGroupsCount ?? 0} guruh
                </span>
              </div>

              {trend.length === 0 ? (
                <div className="text-xs py-8 text-center" style={{ color: 'var(--text-secondary)' }}>
                  Ma&apos;lumot yo&apos;q
                </div>
              ) : (
                <div className="flex items-end gap-2 sm:gap-3 h-48 pt-6">
                  {trend.map((item) => {
                    const pct = Math.max(
                      item.collectedUzs > 0 ? 8 : 2,
                      Math.round((Number(item.collectedUzs || 0) / maxCollected) * 100)
                    );
                    const isSelected = item.month === month;
                    return (
                      <button
                        key={item.month}
                        type="button"
                        onClick={() => setMonth(item.month)}
                        className="flex-1 min-w-0 h-full flex flex-col items-center justify-end gap-1.5 cursor-pointer group"
                        title={`${item.month}: ${fmtMoney(item.collectedUzs)} (${item.paymentsCount} ta to'lov)`}
                      >
                        <span className="text-[10px] tabular-nums truncate max-w-full" style={{ color: 'var(--text-secondary)' }}>
                          {item.collectedUzs > 0 ? `${Math.round(item.collectedUzs / 1000)}k` : '0'}
                        </span>
                        <div
                          className="w-full rounded-t-lg transition-all"
                          style={{
                            height: `${pct}%`,
                            background: isSelected
                              ? 'var(--accent-primary)'
                              : item.collectedUzs > 0
                                ? 'var(--bg-secondary)'
                                : 'transparent',
                            border: item.collectedUzs > 0
                              ? isSelected
                                ? '1px solid var(--accent-primary)'
                                : '1px solid var(--border-primary)'
                              : '1px dashed var(--border-primary)',
                          }}
                        />
                        <span
                          className="text-[10px] font-medium tabular-nums"
                          style={{ color: isSelected ? 'var(--text-primary)' : 'var(--text-secondary)' }}
                        >
                          {item.month.slice(5)}/{item.month.slice(2, 4)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="rounded-2xl p-5" style={cardStyle}>
              <div className="flex items-center gap-2 mb-4">
                <CreditCard size={16} style={{ color: 'var(--accent-primary)' }} />
                <h2 className="text-sm font-semibold">To&apos;lov turlari bo&apos;yicha</h2>
              </div>
              {(!data?.byMethod || data.byMethod.length === 0) ? (
                <div className="text-xs py-8 text-center" style={{ color: 'var(--text-secondary)' }}>
                  Ushbu oyda to&apos;lov qayd etilmagan.
                </div>
              ) : (
                <div className="space-y-3">
                  {data.byMethod.map((m) => {
                    const share =
                      s.collectedTotalUzs > 0
                        ? Math.round((m.amountUzs / s.collectedTotalUzs) * 100)
                        : 0;
                    return (
                      <div key={m.method} className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium">{METHOD_LABELS[m.method] || m.method}</span>
                          <span className="tabular-nums font-semibold">{fmtMoney(m.amountUzs)}</span>
                        </div>
                        <div className="h-2 rounded-full overflow-hidden" style={{ background: 'var(--bg-secondary)' }}>
                          <div
                            className="h-full rounded-full"
                            style={{ width: `${Math.max(4, share)}%`, background: 'var(--accent-primary)' }}
                          />
                        </div>
                        <div className="text-[11px] tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                          {m.count} ta to&apos;lov · {share}%
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="mt-5 pt-4 flex items-center justify-between text-xs" style={{ borderTop: '1px solid var(--border-primary)', color: 'var(--text-secondary)' }}>
                <span className="inline-flex items-center gap-1.5">
                  <Users size={13} /> Akademik Red List
                </span>
                <span className="font-semibold tabular-nums" style={{ color: 'var(--text-primary)' }}>
                  {s.redListCount ?? 0} nafar
                </span>
              </div>
              <div className="mt-2 flex items-center justify-between text-xs" style={{ color: 'var(--text-secondary)' }}>
                <span className="inline-flex items-center gap-1.5">
                  <CalendarCheck size={13} /> Sinovdan o&apos;quvchiga
                </span>
                <span className="font-semibold tabular-nums" style={{ color: 'var(--text-primary)' }}>
                  {s.trialsCount > 0 ? `${Math.round(((s.enrolledTrialsCount || 0) / s.trialsCount) * 100)}%` : '—'}
                </span>
              </div>
            </div>
          </div>

          {/* Group Breakdown Table */}
          <div className="rounded-2xl overflow-hidden" style={cardStyle}>
            <div className="px-5 py-3.5 flex items-center justify-between" style={{ borderBottom: '1px solid var(--border-primary)' }}>
              <h2 className="text-sm font-semibold">Guruhlar kesimida tushum va qarzdorlik ({month})</h2>
              <span className="text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                {data?.byGroup?.length || 0} guruh
              </span>
            </div>
            {(!data?.byGroup || data.byGroup.length === 0) ? (
              <div className="p-8 text-center text-xs" style={{ color: 'var(--text-secondary)' }}>
                Ushbu oy uchun guruh ma&apos;lumotlari yo&apos;q.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr style={{ background: 'var(--bg-secondary)', color: 'var(--text-secondary)' }}>
                      <th className="px-4 py-2.5 font-semibold">Guruh</th>
                      <th className="px-4 py-2.5 font-semibold">O&apos;quvchilar</th>
                      <th className="px-4 py-2.5 font-semibold">To&apos;lagan / To&apos;lamagan</th>
                      <th className="px-4 py-2.5 font-semibold text-right">Kutilgan</th>
                      <th className="px-4 py-2.5 font-semibold text-right">Tushgan</th>
                      <th className="px-4 py-2.5 font-semibold text-right">Qarz</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.byGroup.map((g) => (
                      <tr key={g.groupId} style={{ borderTop: '1px solid var(--border-primary)' }}>
                        <td className="px-4 py-3 font-semibold">{g.groupCode}</td>
                        <td className="px-4 py-3 tabular-nums">{g.studentsCount}</td>
                        <td className="px-4 py-3 tabular-nums">
                          <span style={{ color: 'var(--success, #10B981)' }}>{g.paidCount} to&apos;lagan</span>
                          {' · '}
                          <span style={{ color: g.unpaidCount > 0 ? 'var(--danger, #EF4444)' : 'var(--text-secondary)' }}>
                            {g.unpaidCount} qarzdor
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums">{fmtMoney(g.expectedUzs)}</td>
                        <td className="px-4 py-3 text-right tabular-nums font-semibold" style={{ color: 'var(--success, #10B981)' }}>
                          {fmtMoney(g.collectedUzs)}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums font-semibold" style={{ color: g.debtUzs > 0 ? 'var(--danger, #EF4444)' : 'var(--text-secondary)' }}>
                          {fmtMoney(g.debtUzs)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

