import React, { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, RefreshCw, ShieldCheck, ShieldOff } from 'lucide-react';
import adminApi from '../../services/adminApi';
import { useToast } from '../../shared/hooks/useToast';

function fmtNum(v) {
  return Number(v || 0).toLocaleString('uz-UZ');
}

export default function AdminDashboardPage() {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminApi.getOverview();
      setData(res);
    } catch (err) {
      toast.error(err?.message || "Ma'lumotlarni yuklab bo'lmadi.");
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    load();
  }, [load]);

  const cardStyle = {
    background: 'var(--bg-card)',
    border: '1px solid var(--border-primary)',
  };

  if (loading && !data) {
    return (
      <div className="p-10 text-center text-sm" style={{ color: 'var(--text-secondary)' }}>
        Yuklanmoqda...
      </div>
    );
  }

  const ai = data?.ai || {};
  const users = data?.users || {};
  const groups = data?.groups || {};
  const providers = data?.aiRouter?.providers || {};

  const kpis = [
    { label: 'Onlayn hozir', value: fmtNum(data?.onlineNow), sub: `Jami ${fmtNum(users.total_users)} foydalanuvchi` },
    { label: "O'quvchilar / Ustozlar", value: `${fmtNum(users.students)} / ${fmtNum(users.teachers)}`, sub: `Reception: ${fmtNum(users.reception)} · Direktor: ${fmtNum(users.directors)}` },
    { label: 'Faol guruhlar', value: fmtNum(groups.active_groups), sub: `So'rov: ${fmtNum(groups.pending_groups)} · Yig'ilmoqda: ${fmtNum(groups.recruiting_groups)}` },
    { label: 'Bugungi AI tokenlar', value: fmtNum(ai.todayTokens), sub: `${fmtNum(ai.todayRequests)} so'rov · ${fmtNum(ai.todayVoiceTurns)} ovozli` },
    { label: 'Oylik AI tokenlar', value: fmtNum(ai.monthTokens), sub: `${fmtNum(ai.monthRequests)} ta so'rov` },
    { label: 'Oylik taxminiy xarajat', value: `$${Number(ai.monthCostUsd || 0).toFixed(4)}`, sub: `≈ ${fmtNum(ai.monthCostUzs)} so'm` },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium"
          style={{
            background: ai.globalEnabled ? 'var(--bg-card)' : 'rgba(220,38,38,0.1)',
            border: '1px solid var(--border-primary)',
            color: ai.globalEnabled ? 'var(--text-primary)' : 'var(--danger, #DC2626)',
          }}
        >
          {ai.globalEnabled ? <ShieldCheck size={14} /> : <ShieldOff size={14} />}
          <span>{ai.globalEnabled ? 'Global AI tizimi faol' : "Global AI to'xtatilgan"}</span>
        </div>
        <button
          type="button"
          onClick={load}
          className="h-9 px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
          style={{
            background: 'var(--bg-card)',
            border: '1px solid var(--border-primary)',
            color: 'var(--text-primary)',
          }}
        >
          <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
          <span>Yangilash</span>
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3.5">
        {kpis.map((k) => (
          <div key={k.label} className="rounded-xl p-4 space-y-1.5" style={cardStyle}>
            <div className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              {k.label}
            </div>
            <div className="text-2xl font-semibold tabular-nums tracking-tight">{k.value}</div>
            <div className="text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>
              {k.sub}
            </div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl p-4 space-y-3" style={cardStyle}>
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">AI provayderlar holati</h2>
            <button
              type="button"
              onClick={() => navigate('/admin/ai-usage')}
              className="text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
              style={{ color: 'var(--accent-primary)' }}
            >
              <span>Batafsil sarf</span>
              <ArrowRight size={13} />
            </button>
          </div>
          <div className="space-y-2">
            {Object.entries(providers).map(([name, info]) => (
              <div
                key={name}
                className="rounded-lg p-3 flex items-center justify-between gap-3"
                style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-primary)' }}
              >
                <div className="min-w-0">
                  <div className="text-sm font-semibold uppercase">{name}</div>
                  <div className="text-xs truncate" style={{ color: 'var(--text-secondary)' }}>
                    {(info?.primaryRoles || []).join(' · ')}
                  </div>
                </div>
                <span
                  className="shrink-0 px-2 py-0.5 rounded-md text-[11px] font-semibold"
                  style={{
                    background: info?.configured ? 'rgba(39,166,68,0.14)' : 'rgba(220,38,38,0.12)',
                    color: info?.configured ? '#27a644' : '#DC2626',
                  }}
                >
                  {info?.configured ? 'Ulangan' : 'Ulanmagan'}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl p-4 space-y-3" style={cardStyle}>
          <h2 className="text-sm font-semibold">Tezkor boshqaruv</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {[
              { label: 'Token va oylik hisobot', desc: 'Kim qaysi modeldan qancha ishlatgan', to: '/admin/ai-usage' },
              { label: 'AI limitlarni sozlash', desc: "O'quvchilar va xodimlar uchun cheklov", to: '/admin/ai-limits' },
              { label: 'Barcha foydalanuvchilar', desc: 'Parol, bloklash va faollik nazorati', to: '/admin/users' },
              { label: 'Server va PostgreSQL', desc: 'Ulanishlar, RAM va modellar holati', to: '/admin/system' },
            ].map((item) => (
              <button
                key={item.to}
                type="button"
                onClick={() => navigate(item.to)}
                className="text-left rounded-lg p-3 space-y-1 cursor-pointer transition-colors"
                style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-primary)' }}
              >
                <div className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                  {item.label}
                </div>
                <div className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                  {item.desc}
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

