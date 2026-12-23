import React, { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Users,
  Wallet,
  AlertCircle,
  TrendingUp,
  Smartphone,
  Send,
  Activity,
  Loader2,
  RefreshCw,
  Sun,
  Moon,
  LogOut,
  Search,
  CheckCircle2,
  XCircle,
} from 'lucide-react';
import { resolveApiUrl } from '../../shared/utils/apiBase';
import { useTheme } from '../../shared/hooks/useTheme';
import { useAuth } from '../auth/AuthContext';
import ActiveSessionsCard from '../../shared/components/ActiveSessionsCard';
import TelegramSecurityCard from '../../shared/components/TelegramSecurityCard';
import InstallAppCard from '../../shared/components/InstallAppCard';

const FUNNEL_LABELS = [
  { key: 'new', label: 'Yangi lid', color: '#2563EB' },
  { key: 'contacted', label: "Bog'lanildi", color: '#0284C7' },
  { key: 'trial_booked', label: 'Sinovga yozildi', color: '#4F46E5' },
  { key: 'trial_attended', label: 'Sinovga keldi', color: '#7C3AED' },
  { key: 'payment_pending', label: "To'lov kutilmoqda", color: '#D97706' },
  { key: 'enrolled', label: "O'quvchi bo'ldi", color: '#16A34A' },
  { key: 'lost', label: 'Otkaz', color: '#DC2626' },
];

function formatMoney(n) {
  return `${Math.round(Number(n) || 0).toLocaleString('uz-UZ')} so'm`;
}

function formatDurationMinutes(totalSec) {
  const s = Math.max(0, Math.round(Number(totalSec) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h} soat ${m} daq`;
  return `${m} daq`;
}

function authHeaders() {
  const token = localStorage.getItem('bis_access_token') || '';
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export default function DirectorDashboardPage({ tab = 'overview' }) {
  const { isDark, toggleTheme } = useTheme();
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const [overview, setOverview] = useState(null);
  const [adoption, setAdoption] = useState(null);
  const [activity, setActivity] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [searchQ, setSearchQ] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      if (tab === 'overview') {
        const res = await fetch(resolveApiUrl('/api/director/overview'), { headers: authHeaders() });
        const data = await res.json();
        if (!res.ok || !data.ok) throw new Error(data.error || "Ma'lumotlarni yuklab bo'lmadi.");
        setOverview(data);
      } else if (tab === 'adoption') {
        const res = await fetch(resolveApiUrl('/api/adoption/stats'), { headers: authHeaders() });
        const data = await res.json();
        if (!res.ok || !data.ok) throw new Error(data.error || "Qamrov ma'lumotlarini yuklab bo'lmadi.");
        setAdoption(data);
      } else if (tab === 'activity') {
        const res = await fetch(resolveApiUrl('/api/admin/user-activity'), { headers: authHeaders() });
        const data = await res.json();
        if (!res.ok || !data.ok) throw new Error(data.error || "Faollik tarixini yuklab bo'lmadi.");
        setActivity(Array.isArray(data.items) ? data.items : []);
      }
    } catch (err) {
      setError(err?.message || "Xatolik yuz berdi.");
    } finally {
      setLoading(false);
    }
  }, [tab]);

  useEffect(() => {
    if (tab === 'cabinet') {
      setLoading(false);
      return;
    }
    loadData();
  }, [tab, loadData]);

  const cardCls = isDark
    ? 'bg-[#0F1011] border border-[#23252A] text-[#F7F8F8]'
    : 'bg-white border border-slate-200 text-slate-900';
  const muted = isDark ? 'text-[#8A8F98]' : 'text-slate-600';
  const borderCls = isDark ? 'border-[#23252A]' : 'border-slate-200';

  if (tab === 'cabinet') {
    return (
      <div className="max-w-4xl space-y-5" data-testid="director-cabinet">
        <div>
          <h1 className="text-xl font-bold tracking-[-0.02em]">Rahbariyat kabineti</h1>
          <p className={`text-xs mt-0.5 ${muted}`}>Shaxsiy ma&apos;lumotlar, faol qurilmalar va ko&apos;rinish sozlamalari</p>
        </div>

        <div className={`rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4 ${cardCls}`}>
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-xl bg-[#2563EB]/15 text-[#2563EB] flex items-center justify-center text-base font-bold">
              {String(user?.name || 'D').slice(0, 1).toUpperCase()}
            </div>
            <div>
              <div className="text-base font-bold">{user?.name || 'Direktor'}</div>
              <div className={`text-xs tabular-nums ${muted}`}>
                {user?.id || 'D-01'} · Direktor · {user?.phone || 'Telefon kiritilmagan'}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleTheme}
              className={`h-9 px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${borderCls}`}
            >
              {isDark ? <Sun size={14} /> : <Moon size={14} />}
              <span>{isDark ? 'Kunduzgi' : 'Tungi'}</span>
            </button>
            <button
              type="button"
              onClick={async () => {
                await logout();
                navigate('/login/director', { replace: true });
              }}
              className="h-9 px-3 rounded-lg border border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer hover:bg-rose-500/10"
            >
              <LogOut size={14} />
              <span>Chiqish</span>
            </button>
          </div>
        </div>

        <TelegramSecurityCard compact />
        <ActiveSessionsCard compact />
        <InstallAppCard compact />
      </div>
    );
  }

  if (loading) {
    return (
      <div className="py-20 flex items-center justify-center gap-2 text-sm" style={{ color: 'var(--text-secondary)' }}>
        <Loader2 size={18} className="animate-spin" />
        <span>Ma&apos;lumotlar yuklanmoqda...</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className={`rounded-2xl p-8 text-center space-y-3 ${cardCls}`}>
        <AlertCircle size={26} className="mx-auto text-rose-500" />
        <div className="text-sm font-semibold">{error}</div>
        <button
          type="button"
          onClick={loadData}
          className="h-9 px-4 rounded-lg bg-[#2563EB] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw size={13} />
          <span>Qayta urinish</span>
        </button>
      </div>
    );
  }

  if (tab === 'adoption' && adoption) {
    const q = searchQ.trim().toLowerCase();
    const filteredStudents = (adoption.students || []).filter(
      (s) =>
        !q ||
        `${s.fullName} ${s.displayCode} ${s.phone} ${(s.groups || []).join(' ')} ${s.appPlatformLabel}`
          .toLowerCase()
          .includes(q)
    );
    const sum = adoption.summary || {};

    return (
      <div className="space-y-5" data-testid="director-adoption">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold tracking-[-0.02em]">Ilova va Ota-ona Bot qamrovi</h1>
            <p className={`text-xs mt-0.5 ${muted}`}>
              Kim Blue ilovasini o&apos;rnatgan va kimning ota-onasi Telegram botga ulanganini real ko&apos;rsatkichda kuzating
            </p>
          </div>
          <button
            type="button"
            onClick={loadData}
            className={`h-9 px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${borderCls}`}
          >
            <RefreshCw size={13} />
            <span>Yangilash</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          <div className={`rounded-2xl p-4 ${cardCls}`}>
            <div className={`text-xs font-medium ${muted}`}>O&apos;quvchilar ilova o&apos;rnatgan</div>
            <div className="text-2xl font-bold mt-1 tabular-nums">
              {sum.studentsAppInstalled || 0} / {sum.totalStudents || 0}
            </div>
            <div className="text-xs font-semibold text-[#2563EB] mt-1 tabular-nums">
              {sum.studentsAppPct || 0}% qamrov
            </div>
          </div>
          <div className={`rounded-2xl p-4 ${cardCls}`}>
            <div className={`text-xs font-medium ${muted}`}>Ota-ona TG botga ulangan</div>
            <div className="text-2xl font-bold mt-1 tabular-nums">
              {sum.studentsParentLinked || 0} / {sum.totalStudents || 0}
            </div>
            <div className="text-xs font-semibold text-[#27a644] mt-1 tabular-nums">
              {sum.studentsParentPct || 0}% ulangan · {sum.studentsParentUnlinked || 0} ta ulanmagan
            </div>
          </div>
          <div className={`rounded-2xl p-4 ${cardCls}`}>
            <div className={`text-xs font-medium ${muted}`}>Xodimlar ilova o&apos;rnatgan</div>
            <div className="text-2xl font-bold mt-1 tabular-nums">
              {sum.staffAppInstalled || 0} / {sum.totalStaff || 0}
            </div>
            <div className={`text-xs mt-1 tabular-nums ${muted}`}>
              {sum.staffAppPct || 0}% qamrov
            </div>
          </div>
        </div>

        <div className={`rounded-2xl overflow-hidden ${cardCls}`}>
          <div className={`p-4 border-b flex flex-wrap items-center justify-between gap-3 ${borderCls}`}>
            <div className="text-sm font-semibold">O&apos;quvchilar kesimida ({filteredStudents.length})</div>
            <div className={`flex items-center gap-2 h-9 px-3 rounded-lg border w-full sm:w-64 ${borderCls}`}>
              <Search size={14} className={muted} />
              <input
                type="text"
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                placeholder="Ism, ID yoki guruh..."
                className="w-full bg-transparent text-xs outline-none"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className={`border-b ${borderCls} ${muted}`}>
                <tr>
                  <th className="px-4 py-3 font-semibold">O&apos;quvchi</th>
                  <th className="px-4 py-3 font-semibold">Guruh</th>
                  <th className="px-4 py-3 font-semibold">Qurilma / Ilova</th>
                  <th className="px-4 py-3 font-semibold">Ota-ona Telegram bot</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-500/10">
                {filteredStudents.length === 0 ? (
                  <tr>
                    <td colSpan={4} className={`px-4 py-8 text-center ${muted}`}>
                      Ma&apos;lumot topilmadi
                    </td>
                  </tr>
                ) : (
                  filteredStudents.map((s) => (
                    <tr key={s.userId}>
                      <td className="px-4 py-3">
                        <div className="font-semibold">{s.fullName}</div>
                        <div className={`text-[11px] tabular-nums ${muted}`}>
                          {s.displayCode} {s.phone ? `· ${s.phone}` : ''}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        {(s.groups || []).length > 0 ? s.groups.join(', ') : '—'}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-semibold text-[11px] ${
                            s.appInstalled
                              ? 'bg-[#2563EB]/12 text-[#2563EB]'
                              : 'bg-slate-500/12 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          <Smartphone size={11} />
                          {s.appPlatformLabel}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        {s.parentTelegramLinked ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-semibold text-[11px] bg-emerald-500/12 text-emerald-700 dark:text-emerald-400">
                            <CheckCircle2 size={11} />
                            Ulangan
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-semibold text-[11px] bg-rose-500/12 text-rose-600 dark:text-rose-400">
                            <XCircle size={11} />
                            Ulanmagan
                          </span>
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
    );
  }

  if (tab === 'activity') {
    const q = searchQ.trim().toLowerCase();
    const list = activity.filter(
      (u) => !q || `${u.fullName || u.name || ''} ${u.displayCode || ''} ${u.role || ''}`.toLowerCase().includes(q)
    );
    return (
      <div className="space-y-5" data-testid="director-activity">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold tracking-[-0.02em]">Xodimlar va foydalanuvchilar faolligi</h1>
            <p className={`text-xs mt-0.5 ${muted}`}>Jonli onlayn holat, oxirgi kirish va sarflangan vaqt</p>
          </div>
          <div className="flex items-center gap-2">
            <div className={`flex items-center gap-2 h-9 px-3 rounded-lg border w-56 ${borderCls}`}>
              <Search size={14} className={muted} />
              <input
                type="text"
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                placeholder="Qidirish..."
                className="w-full bg-transparent text-xs outline-none"
              />
            </div>
            <button
              type="button"
              onClick={loadData}
              className={`h-9 px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${borderCls}`}
            >
              <RefreshCw size={13} />
            </button>
          </div>
        </div>

        <div className={`rounded-2xl overflow-hidden ${cardCls}`}>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className={`border-b ${borderCls} ${muted}`}>
                <tr>
                  <th className="px-4 py-3 font-semibold">Foydalanuvchi</th>
                  <th className="px-4 py-3 font-semibold">Holat</th>
                  <th className="px-4 py-3 font-semibold">Bugun</th>
                  <th className="px-4 py-3 font-semibold">Jami vaqt</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-500/10">
                {list.length === 0 ? (
                  <tr>
                    <td colSpan={4} className={`px-4 py-8 text-center ${muted}`}>Ma&apos;lumot yo&apos;q</td>
                  </tr>
                ) : (
                  list.map((u, idx) => (
                    <tr key={u.userId || idx}>
                      <td className="px-4 py-3">
                        <div className="font-semibold">{u.fullName || u.name || 'Foydalanuvchi'}</div>
                        <div className={`text-[11px] ${muted}`}>{u.role || '—'} {u.displayCode ? `· ${u.displayCode}` : ''}</div>
                      </td>
                      <td className="px-4 py-3">
                        {u.isOnline ? (
                          <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-semibold">
                            <span className="w-2 h-2 rounded-full bg-[#27a644]" />
                            Onlayn
                          </span>
                        ) : (
                          <span className={muted}>
                            {u.lastSeenAt ? new Date(u.lastSeenAt).toLocaleString('uz-UZ') : 'Oflayn'}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 tabular-nums">{formatDurationMinutes(u.todayActiveSeconds || 0)}</td>
                      <td className="px-4 py-3 tabular-nums">{formatDurationMinutes(u.totalActiveSeconds || 0)}</td>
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

  // Executive Overview tab
  const kpis = overview?.kpis || {};
  const funnel = overview?.funnel || {};
  const adopt = overview?.adoption || {};
  const maxFunnel = Math.max(1, ...FUNNEL_LABELS.map((f) => funnel[f.key] || 0));

  return (
    <div className="space-y-5" data-testid="director-overview">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-[-0.02em]">Rahbariyat boshqaruv paneli</h1>
          <p className={`text-xs mt-0.5 ${muted}`}>
            {overview?.month || ''} oyi bo&apos;yicha moliyaviy tahlil, ustozlar KPI va real voronka ko&apos;rsatkichlari
          </p>
        </div>
        <button
          type="button"
          onClick={loadData}
          className={`h-9 px-3.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${borderCls}`}
        >
          <RefreshCw size={13} />
          <span>Yangilash</span>
        </button>
      </div>

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className={`rounded-2xl p-4 space-y-1.5 ${cardCls}`}>
          <div className={`flex items-center justify-between text-xs font-medium ${muted}`}>
            <span>Oylik tushum</span>
            <Wallet size={15} className="text-[#2563EB]" />
          </div>
          <div className="text-xl font-bold tabular-nums">{formatMoney(kpis.monthlyRevenueSom)}</div>
          <div className={`text-[11px] tabular-nums ${muted}`}>
            Jami qarz: {formatMoney(kpis.totalDebtSom)} ({kpis.debtorCount || 0} ta)
          </div>
        </div>

        <div className={`rounded-2xl p-4 space-y-1.5 ${cardCls}`}>
          <div className={`flex items-center justify-between text-xs font-medium ${muted}`}>
            <span>Faol o&apos;quvchilar</span>
            <Users size={15} className="text-[#2563EB]" />
          </div>
          <div className="text-xl font-bold tabular-nums">{kpis.activeStudents || 0}</div>
          <div className={`text-[11px] tabular-nums ${muted}`}>
            {kpis.activeGroups || 0} guruh · {kpis.activeTeachers || 0} ustoz
          </div>
        </div>

        <div className={`rounded-2xl p-4 space-y-1.5 ${cardCls}`}>
          <div className={`flex items-center justify-between text-xs font-medium ${muted}`}>
            <span>Lidlar konversiyasi</span>
            <TrendingUp size={15} className="text-[#27a644]" />
          </div>
          <div className="text-xl font-bold tabular-nums">{kpis.conversionPct || 0}%</div>
          <div className={`text-[11px] tabular-nums ${muted}`}>
            Jami {kpis.totalLeads || 0} lid · Bugun +{kpis.newLeadsToday || 0}
          </div>
        </div>

        <div className={`rounded-2xl p-4 space-y-1.5 ${cardCls}`}>
          <div className={`flex items-center justify-between text-xs font-medium ${muted}`}>
            <span>Qamrov (Ilova / Bot)</span>
            <Smartphone size={15} className="text-[#2563EB]" />
          </div>
          <div className="text-xl font-bold tabular-nums">{adopt.studentsAppPct || 0}% / {adopt.studentsParentPct || 0}%</div>
          <div className={`text-[11px] tabular-nums ${muted}`}>
            TG ulangan: {adopt.studentsParentLinked || 0}/{adopt.totalStudents || 0}
          </div>
        </div>
      </div>

      {/* Funnel + Lost Reasons */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className={`lg:col-span-7 rounded-2xl p-5 space-y-3.5 ${cardCls}`}>
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Sotuv voronkasi (7 bosqich)</h2>
            <span className={`text-xs tabular-nums ${muted}`}>Jami: {kpis.totalLeads || 0}</span>
          </div>
          <div className="space-y-2.5">
            {FUNNEL_LABELS.map((step) => {
              const cnt = funnel[step.key] || 0;
              const pct = Math.round((cnt / maxFunnel) * 100);
              return (
                <div key={step.key} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium">{step.label}</span>
                    <span className="tabular-nums font-semibold">{cnt}</span>
                  </div>
                  <div className={`h-2 rounded-full overflow-hidden ${isDark ? 'bg-white/[0.06]' : 'bg-slate-100'}`}>
                    <div
                      className="h-full rounded-full transition-all"
                      style={{ width: `${cnt > 0 ? Math.max(6, pct) : 0}%`, background: step.color }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className={`lg:col-span-5 rounded-2xl p-5 space-y-3.5 ${cardCls}`}>
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Otkaz sabablari tahlili</h2>
            <Activity size={14} className={muted} />
          </div>
          {(overview?.lostReasons || []).length === 0 ? (
            <div className={`py-8 text-center text-xs ${muted}`}>
              Hozircha otkaz qilingan lidlar yo&apos;q.
            </div>
          ) : (
            <div className="space-y-2">
              {overview.lostReasons.map((lr) => (
                <div
                  key={lr.reason}
                  className={`flex items-center justify-between px-3 py-2 rounded-lg border text-xs ${borderCls}`}
                >
                  <span className="font-medium">{lr.reason}</span>
                  <span className="font-semibold tabular-nums text-rose-600 dark:text-rose-400">{lr.count}</span>
                </div>
              ))}
            </div>
          )}

          <div className={`pt-3 border-t flex items-center justify-between text-xs ${borderCls}`}>
            <span className={`inline-flex items-center gap-1.5 ${muted}`}>
              <Send size={13} />
              Umumiy davomat (belgilangan)
            </span>
            <span className="font-semibold tabular-nums">
              {kpis.overallAttendancePct !== null && kpis.overallAttendancePct !== undefined
                ? `${kpis.overallAttendancePct}%`
                : '—'}
            </span>
          </div>
        </div>
      </div>

      {/* Teacher KPI Leaderboard */}
      <div className={`rounded-2xl overflow-hidden ${cardCls}`}>
        <div className={`px-5 py-4 border-b flex items-center justify-between ${borderCls}`}>
          <h2 className="text-sm font-semibold">Ustozlar KPI ko&apos;rsatkichlari</h2>
          <span className={`text-xs tabular-nums ${muted}`}>{kpis.onlineNowCount || 0} nafar hozir onlayn</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className={`border-b ${borderCls} ${muted}`}>
              <tr>
                <th className="px-5 py-3 font-semibold">Ustoz</th>
                <th className="px-4 py-3 font-semibold">Guruhlar</th>
                <th className="px-4 py-3 font-semibold">O&apos;quvchilar</th>
                <th className="px-4 py-3 font-semibold">Davomat</th>
                <th className="px-5 py-3 font-semibold text-right">Oylik tushum</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-500/10">
              {(overview?.teacherKpis || []).length === 0 ? (
                <tr>
                  <td colSpan={5} className={`px-5 py-8 text-center ${muted}`}>Ustozlar topilmadi.</td>
                </tr>
              ) : (
                overview.teacherKpis.map((t) => (
                  <tr key={t.teacherId}>
                    <td className="px-5 py-3">
                      <div className="font-semibold">{t.fullName}</div>
                      <div className={`text-[11px] ${muted}`}>
                        {t.displayCode} · {t.role === 'support_teacher' ? 'Support ustoz' : 'Asosiy ustoz'}
                      </div>
                    </td>
                    <td className="px-4 py-3 tabular-nums">{t.groupsCount}</td>
                    <td className="px-4 py-3 tabular-nums">{t.studentsCount}</td>
                    <td className="px-4 py-3 tabular-nums">
                      {t.attendancePct !== null && t.attendancePct !== undefined ? `${t.attendancePct}%` : '—'}
                    </td>
                    <td className="px-5 py-3 tabular-nums text-right font-semibold">
                      {formatMoney(t.monthlyRevenueSom)}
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

