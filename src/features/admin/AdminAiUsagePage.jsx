import React, { useEffect, useState, useCallback } from 'react';
import { Download, RefreshCw } from 'lucide-react';
import adminApi from '../../services/adminApi';
import { useToast } from '../../shared/hooks/useToast';

function currentMonthKey() {
  const d = new Date(Date.now() + 5 * 3600 * 1000);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

function fmtNum(v) {
  return Number(v || 0).toLocaleString('uz-UZ');
}

function fmtRole(r) {
  const low = String(r || '').toLowerCase();
  if (low === 'student') return "O'quvchi";
  if (low === 'main_teacher') return 'Asosiy ustoz';
  if (low === 'support_teacher') return 'Support ustoz';
  if (low === 'reception') return 'Reception';
  if (low === 'director') return 'Direktor';
  if (low === 'admin') return 'Admin';
  return r || "Noma'lum";
}

function fmtTime(iso) {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('uz-UZ', {
      timeZone: 'Asia/Tashkent',
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return String(iso).slice(0, 16);
  }
}

export default function AdminAiUsagePage() {
  const { toast } = useToast();
  const [month, setMonth] = useState(currentMonthKey);
  const [tab, setTab] = useState('users'); // users | models | roles | logs
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminApi.getAiUsage(month);
      setData(res);
    } catch (err) {
      toast.error(err?.message || "AI sarfini yuklab bo'lmadi.");
    } finally {
      setLoading(false);
    }
  }, [month, toast]);

  useEffect(() => {
    load();
  }, [load]);

  const handleExport = async () => {
    setExporting(true);
    try {
      await adminApi.downloadAiUsageCsv(month);
      toast.success('CSV hisobot yuklandi', { force: true });
    } catch (err) {
      toast.error(err?.message || 'Yuklab olishda xatolik.');
    } finally {
      setExporting(false);
    }
  };

  const cardStyle = {
    background: 'var(--bg-card)',
    border: '1px solid var(--border-primary)',
  };
  const inputStyle = {
    background: 'var(--bg-secondary)',
    border: '1px solid var(--border-primary)',
    color: 'var(--text-primary)',
  };

  const s = data?.summary || {};
  const daily = Array.isArray(data?.dailySeries) ? data.dailySeries : [];
  const maxDayTokens = Math.max(1, ...daily.map((d) => Number(d.totalTokens) || 0));

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <input
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="h-9 px-3 rounded-lg text-xs font-medium tabular-nums"
            style={inputStyle}
            aria-label="Hisobot oyi"
          />
          <button
            type="button"
            onClick={load}
            className="h-9 px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
            style={inputStyle}
          >
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
            <span>Yangilash</span>
          </button>
        </div>

        <button
          type="button"
          disabled={exporting}
          onClick={handleExport}
          className="h-9 px-3.5 rounded-lg text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          style={{ background: 'var(--accent-primary)' }}
        >
          <Download size={14} />
          <span>{exporting ? 'Yuklanmoqda...' : 'Oylik CSV eksport'}</span>
        </button>
      </div>

      {/* Summary KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl p-4" style={cardStyle}>
          <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>Jami token ({month})</div>
          <div className="text-xl font-semibold tabular-nums mt-1">{fmtNum(s.totalTokens)}</div>
          <div className="text-[11px] tabular-nums mt-0.5" style={{ color: 'var(--text-secondary)' }}>
            Kirish: {fmtNum(s.promptTokens)} · Chiqish: {fmtNum(s.completionTokens)}
          </div>
        </div>
        <div className="rounded-xl p-4" style={cardStyle}>
          <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>Taxminiy xarajat</div>
          <div className="text-xl font-semibold tabular-nums mt-1">${Number(s.costUsd || 0).toFixed(4)}</div>
          <div className="text-[11px] tabular-nums mt-0.5" style={{ color: 'var(--text-secondary)' }}>
            ≈ {fmtNum(s.costUzs)} so&apos;m (kurs: {fmtNum(data?.usdToUzsRate || 12800)})
          </div>
        </div>
        <div className="rounded-xl p-4" style={cardStyle}>
          <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>Jami so&apos;rovlar</div>
          <div className="text-xl font-semibold tabular-nums mt-1">{fmtNum(s.requests)}</div>
          <div className="text-[11px] tabular-nums mt-0.5" style={{ color: 'var(--text-secondary)' }}>
            Xatolar: {fmtNum(s.errors)} · O&apos;rtacha: {fmtNum(s.avgLatencyMs)} ms
          </div>
        </div>
        <div className="rounded-xl p-4" style={cardStyle}>
          <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>Ovozli suhbatlar</div>
          <div className="text-xl font-semibold tabular-nums mt-1">{fmtNum(s.voiceTurns)}</div>
          <div className="text-[11px] tabular-nums mt-0.5" style={{ color: 'var(--text-secondary)' }}>
            Audio: {(Number(s.audioSeconds || 0) / 60).toFixed(1)} daqiqa
          </div>
        </div>
      </div>

      {/* Daily Token Chart */}
      {daily.length > 0 && (
        <div className="rounded-xl p-4 space-y-3" style={cardStyle}>
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">Kunlik token sarfi</h2>
            <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              «:free» modellar $0.00 sifatida hisoblanadi; qolganlari taxminiy tarifda
            </span>
          </div>
          <div className="flex items-end gap-1.5 h-32 overflow-x-auto pb-1">
            {daily.map((d) => {
              const hPct = Math.max(4, Math.round(((Number(d.totalTokens) || 0) / maxDayTokens) * 100));
              return (
                <div
                  key={d.day}
                  className="flex-1 min-w-[18px] flex flex-col items-center justify-end h-full gap-1"
                  title={`${d.day}: ${fmtNum(d.totalTokens)} token · ${d.requests} so'rov · $${Number(d.costUsd || 0).toFixed(4)}`}
                >
                  <div
                    className="w-full rounded-t"
                    style={{ height: `${hPct}%`, background: 'var(--accent-primary)', opacity: 0.88 }}
                  />
                  <span className="text-[10px] tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                    {String(d.day).slice(8)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Breakdown Tabs */}
      <div className="inline-flex flex-wrap gap-1 p-1 rounded-xl" style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-primary)' }}>
        {[
          { id: 'users', label: 'Foydalanuvchilar' },
          { id: 'models', label: 'Modellar & Provayderlar' },
          { id: 'roles', label: 'Rollar' },
          { id: 'logs', label: "So'nggi so'rovlar" },
        ].map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className="h-8 px-3 rounded-lg text-xs font-semibold cursor-pointer"
              style={{
                background: active ? 'var(--bg-card)' : 'transparent',
                color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                border: active ? '1px solid var(--border-primary)' : '1px solid transparent',
              }}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Data Tables */}
      <div className="rounded-xl overflow-hidden" style={cardStyle}>
        {loading ? (
          <div className="p-8 text-center text-xs" style={{ color: 'var(--text-secondary)' }}>Yuklanmoqda...</div>
        ) : tab === 'users' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[820px] text-xs">
              <thead>
                <tr style={{ background: 'var(--bg-secondary)', borderBottom: '1px solid var(--border-primary)', color: 'var(--text-secondary)' }}>
                  <th className="py-2.5 px-4 font-semibold">Foydalanuvchi</th>
                  <th className="py-2.5 px-4 font-semibold">Rol</th>
                  <th className="py-2.5 px-4 font-semibold">So&apos;rov / Ovozli</th>
                  <th className="py-2.5 px-4 font-semibold">Jami token</th>
                  <th className="py-2.5 px-4 font-semibold">Oxirgi model</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Taxminiy narx</th>
                </tr>
              </thead>
              <tbody>
                {(data?.byUser || []).length === 0 ? (
                  <tr><td colSpan={6} className="p-8 text-center" style={{ color: 'var(--text-secondary)' }}>Bu oyda hali AI so&apos;rovlari qayd etilmagan.</td></tr>
                ) : (
                  (data?.byUser || []).map((u) => (
                    <tr key={u.userId || u.fullName} style={{ borderBottom: '1px solid var(--border-primary)' }}>
                      <td className="py-2.5 px-4">
                        <div className="font-semibold flex items-center gap-1.5">
                          <span>{u.fullName}</span>
                          {u.isBlocked && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold" style={{ background: 'rgba(220,38,38,0.12)', color: '#DC2626' }}>Bloklangan</span>
                          )}
                        </div>
                        <div className="text-[11px] tabular-nums" style={{ color: 'var(--text-secondary)' }}>{u.displayCode || '—'}</div>
                      </td>
                      <td className="py-2.5 px-4">{fmtRole(u.role)}</td>
                      <td className="py-2.5 px-4 tabular-nums">{fmtNum(u.requests)} / {fmtNum(u.voiceTurns)}</td>
                      <td className="py-2.5 px-4 tabular-nums font-semibold">
                        {fmtNum(u.totalTokens)}
                        <div className="text-[10.5px] font-normal" style={{ color: 'var(--text-secondary)' }}>
                          {fmtNum(u.promptTokens)} in · {fmtNum(u.completionTokens)} out
                        </div>
                      </td>
                      <td className="py-2.5 px-4 font-mono text-[11px]">{u.lastModel || '—'}</td>
                      <td className="py-2.5 px-4 text-right tabular-nums">
                        <div className="font-semibold">${Number(u.costUsd || 0).toFixed(4)}</div>
                        <div className="text-[10.5px]" style={{ color: 'var(--text-secondary)' }}>{fmtNum(u.costUzs)} so&apos;m</div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        ) : tab === 'models' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[820px] text-xs">
              <thead>
                <tr style={{ background: 'var(--bg-secondary)', borderBottom: '1px solid var(--border-primary)', color: 'var(--text-secondary)' }}>
                  <th className="py-2.5 px-4 font-semibold">Provayder</th>
                  <th className="py-2.5 px-4 font-semibold">Model</th>
                  <th className="py-2.5 px-4 font-semibold">So&apos;rov (Xato)</th>
                  <th className="py-2.5 px-4 font-semibold">Tokenlar</th>
                  <th className="py-2.5 px-4 font-semibold">Audio / Tezlik</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Taxminiy narx</th>
                </tr>
              </thead>
              <tbody>
                {(data?.byModel || []).length === 0 ? (
                  <tr><td colSpan={6} className="p-8 text-center" style={{ color: 'var(--text-secondary)' }}>Ma&apos;lumot yo&apos;q.</td></tr>
                ) : (
                  (data?.byModel || []).map((m) => (
                    <tr key={`${m.provider}:${m.model}`} style={{ borderBottom: '1px solid var(--border-primary)' }}>
                      <td className="py-2.5 px-4 font-semibold uppercase">{m.provider}</td>
                      <td className="py-2.5 px-4 font-mono text-[11px]">{m.model}</td>
                      <td className="py-2.5 px-4 tabular-nums">{fmtNum(m.requests)} ({fmtNum(m.errors)})</td>
                      <td className="py-2.5 px-4 tabular-nums">
                        <span className="font-semibold">{fmtNum(m.totalTokens)}</span>
                        <div className="text-[10.5px]" style={{ color: 'var(--text-secondary)' }}>
                          {fmtNum(m.promptTokens)} in · {fmtNum(m.completionTokens)} out
                        </div>
                      </td>
                      <td className="py-2.5 px-4 tabular-nums">
                        {m.audioSeconds > 0 ? `${(m.audioSeconds / 60).toFixed(1)} daq · ` : ''}
                        {fmtNum(m.avgLatencyMs)} ms
                      </td>
                      <td className="py-2.5 px-4 text-right tabular-nums">
                        <div className="font-semibold">${Number(m.costUsd || 0).toFixed(4)}</div>
                        <div className="text-[10.5px]" style={{ color: 'var(--text-secondary)' }}>{fmtNum(m.costUzs)} so&apos;m</div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        ) : tab === 'roles' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[600px] text-xs">
              <thead>
                <tr style={{ background: 'var(--bg-secondary)', borderBottom: '1px solid var(--border-primary)', color: 'var(--text-secondary)' }}>
                  <th className="py-2.5 px-4 font-semibold">Rol</th>
                  <th className="py-2.5 px-4 font-semibold">So&apos;rovlar</th>
                  <th className="py-2.5 px-4 font-semibold">Ovozli suhbat</th>
                  <th className="py-2.5 px-4 font-semibold">Jami token</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Taxminiy narx</th>
                </tr>
              </thead>
              <tbody>
                {(data?.byRole || []).map((r) => (
                  <tr key={r.role} style={{ borderBottom: '1px solid var(--border-primary)' }}>
                    <td className="py-2.5 px-4 font-semibold">{fmtRole(r.role)}</td>
                    <td className="py-2.5 px-4 tabular-nums">{fmtNum(r.requests)}</td>
                    <td className="py-2.5 px-4 tabular-nums">{fmtNum(r.voiceTurns)}</td>
                    <td className="py-2.5 px-4 tabular-nums font-semibold">{fmtNum(r.totalTokens)}</td>
                    <td className="py-2.5 px-4 text-right tabular-nums">${Number(r.costUsd || 0).toFixed(4)} ({fmtNum(r.costUzs)} so&apos;m)</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[880px] text-xs">
              <thead>
                <tr style={{ background: 'var(--bg-secondary)', borderBottom: '1px solid var(--border-primary)', color: 'var(--text-secondary)' }}>
                  <th className="py-2.5 px-3 font-semibold">Vaqt</th>
                  <th className="py-2.5 px-3 font-semibold">Foydalanuvchi</th>
                  <th className="py-2.5 px-3 font-semibold">Model</th>
                  <th className="py-2.5 px-3 font-semibold">Vazifa</th>
                  <th className="py-2.5 px-3 font-semibold">Token</th>
                  <th className="py-2.5 px-3 font-semibold">Tezlik</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Holat</th>
                </tr>
              </thead>
              <tbody>
                {(data?.recentLogs || []).map((l) => (
                  <tr key={l.id} style={{ borderBottom: '1px solid var(--border-primary)' }}>
                    <td className="py-2 px-3 tabular-nums whitespace-nowrap">{fmtTime(l.createdAt)}</td>
                    <td className="py-2 px-3">{l.userName} <span style={{ color: 'var(--text-secondary)' }}>({fmtRole(l.userRole)})</span></td>
                    <td className="py-2 px-3 font-mono text-[11px]">{l.provider}:{l.model}</td>
                    <td className="py-2 px-3">{l.task}</td>
                    <td className="py-2 px-3 tabular-nums">{fmtNum(l.totalTokens)}{l.isEstimated ? '*' : ''}</td>
                    <td className="py-2 px-3 tabular-nums">{fmtNum(l.latencyMs)} ms</td>
                    <td className="py-2 px-3 text-right tabular-nums">
                      <span style={{ color: l.isError ? '#DC2626' : '#27a644', fontWeight: 600 }}>
                        {l.statusCode}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

