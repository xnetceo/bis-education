import React, { useCallback, useEffect, useState } from 'react';
import { X, Loader2, Download, Calendar, Wallet, CheckCircle2, AlertTriangle } from 'lucide-react';
import receptionApi from '../../services/receptionApi';
import { useToast } from '../../shared/hooks/useToast';

function fmtDate(iso) {
  if (!iso) return '—';
  const s = String(iso).slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const [y, m, d] = s.split('-');
    return `${d}.${m}.${y}`;
  }
  return s;
}

const ATT_LABELS = {
  present: { label: 'Keldi', color: '#10B981' },
  late: { label: 'Kechikdi', color: '#F59E0B' },
  excused: { label: 'Sababli', color: '#6366F1' },
  absent_excused: { label: 'Sababli', color: '#6366F1' },
  absent: { label: 'Besabab', color: '#EF4444' },
  absent_unexcused: { label: 'Besabab', color: '#EF4444' },
  unexcused: { label: 'Besabab', color: '#EF4444' },
};

export default function StudentHistoryDrawer({ studentId, studentName, onClose }) {
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState(null);
  const [tab, setTab] = useState('monthly'); // 'monthly' | 'yearly' | 'events' | 'payments'
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!studentId) return;
    setLoading(true);
    setError('');
    try {
      const res = await receptionApi.getStudentAttendanceHistory(studentId);
      setData(res);
    } catch (err) {
      setError(err?.message || "Tarixni yuklab bo'lmadi.");
    } finally {
      setLoading(false);
    }
  }, [studentId]);

  useEffect(() => {
    load();
  }, [load]);

  const exportCsv = () => {
    const evs = Array.isArray(data?.events) ? data.events : [];
    if (evs.length === 0) {
      toast.info("Eksport uchun davomat yozuvlari yo'q.");
      return;
    }
    const headers = ['Sana', 'Guruh', 'Holat', 'Kechikish (daq)', 'Faollik (1-5)', 'Lugat (10)', 'Izoh'];
    const esc = (v) => {
      const raw = String(v ?? '');
      const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const rows = evs.map((e) => [
      e.date,
      e.groupCode,
      ATT_LABELS[e.attendance]?.label || e.attendance,
      e.lateMinutes || 0,
      e.grade ?? '',
      e.vocabScore ?? '',
      e.reason || '',
    ]);
    const csv = [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\n');
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `davomat-${data?.student?.displayCode || studentId}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  if (!studentId) return null;

  const life = data?.lifetime || {};
  const stu = data?.student || {};
  const cardStyle = {
    background: 'var(--bg-secondary)',
    border: '1px solid var(--border-primary)',
  };

  return (
    <div
      className="fixed inset-0 z-[360] bg-black/60 flex justify-end"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div
        className="w-full max-w-2xl h-full flex flex-col overflow-hidden"
        style={{
          background: 'var(--bg-card)',
          borderLeft: '1px solid var(--border-primary)',
          color: 'var(--text-primary)',
        }}
      >
        <div
          className="px-5 py-4 flex items-center justify-between gap-3 shrink-0"
          style={{ borderBottom: '1px solid var(--border-primary)' }}
        >
          <div className="min-w-0">
            <h2 className="text-base font-semibold truncate">{stu.fullName || studentName || "O'quvchi"}</h2>
            <div className="text-xs mt-0.5 flex flex-wrap items-center gap-2" style={{ color: 'var(--text-secondary)' }}>
              {stu.displayCode && <span className="tabular-nums font-medium">{stu.displayCode}</span>}
              <span>•</span>
              <span className="inline-flex items-center gap-1">
                <Calendar size={12} /> Kelgan sana: {fmtDate(stu.enrolledAt)}
              </span>
              {stu.leftAt ? (
                <>
                  <span>•</span>
                  <span style={{ color: 'var(--danger, #EF4444)' }}>Ketgan sana: {fmtDate(stu.leftAt)}</span>
                </>
              ) : (
                <span className="inline-flex items-center gap-1" style={{ color: '#10B981' }}>
                  <CheckCircle2 size={12} /> Faol
                </span>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={exportCsv}
              className="h-8 px-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              style={cardStyle}
              title="To'liq tarixni CSV yuklash"
            >
              <Download size={13} />
              <span className="hidden sm:inline">CSV</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer"
              style={cardStyle}
              aria-label="Yopish"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {loading ? (
            <div className="py-12 flex items-center justify-center gap-2 text-sm" style={{ color: 'var(--text-secondary)' }}>
              <Loader2 size={16} className="animate-spin" />
              <span>To&apos;liq davomat va to&apos;lov tarixi yuklanmoqda...</span>
            </div>
          ) : error ? (
            <div className="p-4 rounded-xl text-xs flex items-center gap-2" style={{ ...cardStyle, color: 'var(--danger, #EF4444)' }}>
              <AlertTriangle size={15} /> {error}
            </div>
          ) : (
            <>
              {/* Lifetime Summary */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                {[
                  { label: 'Davomat %', val: life.attendancePct !== null && life.attendancePct !== undefined ? `${life.attendancePct}%` : '—' },
                  { label: 'Jami dars', val: life.total ?? 0 },
                  { label: 'Keldi', val: (life.present ?? 0) + (life.late ?? 0), color: '#10B981' },
                  { label: 'Sababli', val: life.excused ?? 0, color: '#6366F1' },
                  { label: 'Besabab', val: life.unexcused ?? 0, color: '#EF4444' },
                ].map((k) => (
                  <div key={k.label} className="rounded-xl p-3 text-center" style={cardStyle}>
                    <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>{k.label}</div>
                    <div className="mt-1 text-lg font-bold tabular-nums" style={{ color: k.color || 'var(--text-primary)' }}>
                      {k.val}
                    </div>
                  </div>
                ))}
              </div>

              {/* Tabs */}
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { id: 'monthly', label: `Oylik (${data?.monthlySummaries?.length || 0})` },
                  { id: 'yearly', label: `Yillik (${data?.yearlySummaries?.length || 0})` },
                  { id: 'events', label: `Kunma-kun (${data?.events?.length || 0})` },
                  { id: 'payments', label: `To'lovlar (${data?.payments?.length || 0})` },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTab(t.id)}
                    className="h-8 px-3 rounded-lg text-xs font-semibold cursor-pointer transition-colors"
                    style={{
                      background: tab === t.id ? 'var(--accent-primary)' : 'var(--bg-secondary)',
                      border: tab === t.id ? '1px solid var(--accent-primary)' : '1px solid var(--border-primary)',
                      color: tab === t.id ? '#FFFFFF' : 'var(--text-primary)',
                    }}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {tab === 'monthly' && (
                <div className="rounded-xl overflow-hidden" style={{ border: '1px solid var(--border-primary)' }}>
                  {(!data?.monthlySummaries || data.monthlySummaries.length === 0) ? (
                    <div className="p-6 text-center text-xs" style={{ color: 'var(--text-secondary)' }}>Davomat yozuvlari hali yo&apos;q.</div>
                  ) : (
                    <table className="w-full text-xs text-left">
                      <thead style={{ background: 'var(--bg-secondary)', color: 'var(--text-secondary)' }}>
                        <tr>
                          <th className="px-3 py-2 font-semibold">Oy</th>
                          <th className="px-3 py-2 font-semibold">Keldi</th>
                          <th className="px-3 py-2 font-semibold">Sababli</th>
                          <th className="px-3 py-2 font-semibold">Besabab</th>
                          <th className="px-3 py-2 font-semibold text-right">Davomat</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.monthlySummaries.map((m) => (
                          <tr key={m.month} style={{ borderTop: '1px solid var(--border-primary)' }}>
                            <td className="px-3 py-2.5 font-semibold tabular-nums">{m.month}</td>
                            <td className="px-3 py-2.5 tabular-nums" style={{ color: '#10B981' }}>{m.present + m.late}</td>
                            <td className="px-3 py-2.5 tabular-nums" style={{ color: '#6366F1' }}>{m.excused}</td>
                            <td className="px-3 py-2.5 tabular-nums" style={{ color: '#EF4444' }}>{m.unexcused}</td>
                            <td className="px-3 py-2.5 text-right tabular-nums font-semibold">
                              {m.attendancePct !== null ? `${m.attendancePct}%` : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              )}

              {tab === 'yearly' && (
                <div className="rounded-xl overflow-hidden" style={{ border: '1px solid var(--border-primary)' }}>
                  {(!data?.yearlySummaries || data.yearlySummaries.length === 0) ? (
                    <div className="p-6 text-center text-xs" style={{ color: 'var(--text-secondary)' }}>Yillik yozuvlar hali yo&apos;q.</div>
                  ) : (
                    <table className="w-full text-xs text-left">
                      <thead style={{ background: 'var(--bg-secondary)', color: 'var(--text-secondary)' }}>
                        <tr>
                          <th className="px-3 py-2 font-semibold">Yil</th>
                          <th className="px-3 py-2 font-semibold">Jami dars</th>
                          <th className="px-3 py-2 font-semibold">Keldi</th>
                          <th className="px-3 py-2 font-semibold">Sababli</th>
                          <th className="px-3 py-2 font-semibold">Besabab</th>
                          <th className="px-3 py-2 font-semibold text-right">%</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.yearlySummaries.map((y) => (
                          <tr key={y.year} style={{ borderTop: '1px solid var(--border-primary)' }}>
                            <td className="px-3 py-2.5 font-semibold tabular-nums">{y.year}</td>
                            <td className="px-3 py-2.5 tabular-nums">{y.total}</td>
                            <td className="px-3 py-2.5 tabular-nums" style={{ color: '#10B981' }}>{y.present + y.late}</td>
                            <td className="px-3 py-2.5 tabular-nums" style={{ color: '#6366F1' }}>{y.excused}</td>
                            <td className="px-3 py-2.5 tabular-nums" style={{ color: '#EF4444' }}>{y.unexcused}</td>
                            <td className="px-3 py-2.5 text-right tabular-nums font-semibold">
                              {y.attendancePct !== null ? `${y.attendancePct}%` : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              )}

              {tab === 'events' && (
                <div className="space-y-2">
                  {(!data?.events || data.events.length === 0) ? (
                    <div className="p-6 text-center text-xs rounded-xl" style={{ ...cardStyle, color: 'var(--text-secondary)' }}>
                      Hozircha davomat yozuvlari yo&apos;q.
                    </div>
                  ) : (
                    data.events.map((ev) => {
                      const meta = ATT_LABELS[ev.attendance] || { label: ev.attendance || '—', color: 'var(--text-secondary)' };
                      return (
                        <div key={ev.id} className="rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs" style={cardStyle}>
                          <div className="min-w-0">
                            <div className="font-semibold tabular-nums">
                              {fmtDate(ev.date)} · {ev.groupCode}
                            </div>
                            {(ev.reason || ev.grade !== null || ev.vocabScore !== null) && (
                              <div className="text-[11px] mt-0.5 truncate" style={{ color: 'var(--text-secondary)' }}>
                                {ev.grade !== null ? `Faollik: ${ev.grade}/5 ` : ''}
                                {ev.vocabScore !== null ? `· Lug'at: ${ev.vocabScore}/10 ` : ''}
                                {ev.reason ? `· ${ev.reason}` : ''}
                              </div>
                            )}
                          </div>
                          <span className="font-semibold shrink-0" style={{ color: meta.color }}>
                            {meta.label}
                          </span>
                        </div>
                      );
                    })
                  )}
                </div>
              )}

              {tab === 'payments' && (
                <div className="space-y-2">
                  {(!data?.payments || data.payments.length === 0) ? (
                    <div className="p-6 text-center text-xs rounded-xl" style={{ ...cardStyle, color: 'var(--text-secondary)' }}>
                      To&apos;lov tarixi yo&apos;q.
                    </div>
                  ) : (
                    data.payments.map((p) => (
                      <div key={p.id} className="rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs" style={cardStyle}>
                        <div>
                          <div className="font-semibold flex items-center gap-1.5">
                            <Wallet size={12} style={{ color: '#10B981' }} />
                            <span>{Math.round(p.amountUzs).toLocaleString('uz-UZ')} so&apos;m</span>
                            <span style={{ color: 'var(--text-secondary)' }}>({p.billingMonth})</span>
                          </div>
                          <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                            {p.groupCode} · {p.method} · {fmtDate(p.paidAt)}{p.note ? ` · ${p.note}` : ''}
                          </div>
                        </div>
                        <span className="text-[11px] tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                          {p.coverageEndDate ? `gacha: ${fmtDate(p.coverageEndDate)}` : ''}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

