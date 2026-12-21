import React, { useEffect, useState, useCallback } from 'react';
import { RefreshCw } from 'lucide-react';
import adminApi from '../../services/adminApi';
import { useToast } from '../../shared/hooks/useToast';

export default function AdminSystemPage() {
  const { toast } = useToast();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminApi.getSystem();
      setData(res);
    } catch (err) {
      toast.error(err?.message || "Tizim ma'lumotlarini yuklab bo'lmadi.");
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    load();
  }, [load]);

  const cardStyle = { background: 'var(--bg-card)', border: '1px solid var(--border-primary)' };

  if (loading && !data) {
    return <div className="p-10 text-center text-sm" style={{ color: 'var(--text-secondary)' }}>Yuklanmoqda...</div>;
  }

  const node = data?.node || {};
  const pg = data?.postgres || {};
  const telemetry = data?.aiRouter?.telemetry || {};

  return (
    <div className="space-y-5">
      <div className="flex justify-end">
        <button
          type="button"
          onClick={load}
          className="h-9 px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
          style={{ background: 'var(--bg-card)', border: '1px solid var(--border-primary)', color: 'var(--text-primary)' }}
        >
          <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
          <span>Yangilash</span>
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-xl p-4 space-y-2.5 text-xs" style={cardStyle}>
          <h2 className="text-sm font-semibold">Node.js server</h2>
          <div className="flex justify-between"><span>Versiya</span><span className="font-mono">{node.version || '—'}</span></div>
          <div className="flex justify-between"><span>Uptime</span><span className="tabular-nums">{Math.round((node.uptimeSec || 0) / 60)} daqiqa</span></div>
          <div className="flex justify-between"><span>RSS xotira</span><span className="tabular-nums">{node.rssMb || 0} MB</span></div>
          <div className="flex justify-between"><span>Heap ishlatilmoqda</span><span className="tabular-nums">{node.heapUsedMb || 0} / {node.heapTotalMb || 0} MB</span></div>
        </div>

        <div className="rounded-xl p-4 space-y-2.5 text-xs" style={cardStyle}>
          <h2 className="text-sm font-semibold">PostgreSQL</h2>
          <div className="flex justify-between"><span>Faol ulanishlar</span><span className="tabular-nums font-semibold">{pg.activeConnections || 0}</span></div>
          {(pg.settings || []).map((s) => (
            <div key={s.name} className="flex justify-between">
              <span className="font-mono" style={{ color: 'var(--text-secondary)' }}>{s.name}</span>
              <span className="tabular-nums">{s.setting} {s.unit || ''}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="rounded-xl overflow-hidden" style={cardStyle}>
        <div className="p-4 border-b text-sm font-semibold" style={{ borderColor: 'var(--border-primary)' }}>
          AI Router jonli telemetriya (xotiradagi so&apos;nggi holat)
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[720px] text-xs">
            <thead>
              <tr style={{ background: 'var(--bg-secondary)', borderBottom: '1px solid var(--border-primary)', color: 'var(--text-secondary)' }}>
                <th className="py-2 px-4 font-semibold">Model</th>
                <th className="py-2 px-4 font-semibold">So&apos;rovlar</th>
                <th className="py-2 px-4 font-semibold">OK / Xato</th>
                <th className="py-2 px-4 font-semibold">O&apos;rtacha tezlik</th>
                <th className="py-2 px-4 font-semibold">Holat</th>
              </tr>
            </thead>
            <tbody>
              {Object.keys(telemetry).length === 0 ? (
                <tr><td colSpan={5} className="p-6 text-center" style={{ color: 'var(--text-secondary)' }}>Konteyner ishga tushganidan beri hali so&apos;rov yuborilmagan.</td></tr>
              ) : (
                Object.entries(telemetry).map(([id, st]) => (
                  <tr key={id} style={{ borderBottom: '1px solid var(--border-primary)' }}>
                    <td className="py-2 px-4 font-mono text-[11px]">{id}</td>
                    <td className="py-2 px-4 tabular-nums">{st.requests}</td>
                    <td className="py-2 px-4 tabular-nums">{st.ok} / {st.errors}</td>
                    <td className="py-2 px-4 tabular-nums">{st.avgLatencyMs} ms</td>
                    <td className="py-2 px-4">
                      <span style={{ color: st.coolingDown ? '#B45309' : '#27a644', fontWeight: 600 }}>
                        {st.coolingDown ? 'Kutishda' : 'Faol'}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

