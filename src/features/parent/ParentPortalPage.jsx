import React, { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Wallet,
  CalendarCheck,
  TrendingUp,
  Trophy,
  Bell,
  Loader2,
  AlertCircle,
  CheckCircle2,
  Clock,
  XCircle,
  Copy,
  Check,
  Sun,
  Moon,
  LogOut,
  Users,
} from 'lucide-react';
import { resolveApiUrl } from '../../shared/utils/apiBase';
import { useTheme } from '../../shared/hooks/useTheme';
import { useAuth } from '../auth/AuthContext';
import { socketService } from '../../services/socket';
import ActiveSessionsCard from '../../shared/components/ActiveSessionsCard';
import TelegramSecurityCard from '../../shared/components/TelegramSecurityCard';
import InstallAppCard from '../../shared/components/InstallAppCard';
import DirectParentChatPanel from './DirectParentChatPanel';
import VerifiedBadge from '../../shared/components/ui/VerifiedBadge';

function authHeaders() {
  const token = localStorage.getItem('bis_access_token') || '';
  return token ? { Authorization: `Bearer ${token}` } : {};
}

function formatMoney(n) {
  return `${Math.round(Number(n) || 0).toLocaleString('uz-UZ')} so'm`;
}

export default function ParentPortalPage({ section = 'home' }) {
  const { isDark, toggleTheme } = useTheme();
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const [children, setChildren] = useState([]);
  const [selectedId, setSelectedId] = useState(() => localStorage.getItem('blue_parent_active_child') || '');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notifFilter, setNotifFilter] = useState('all');
  const [prepayMonths, setPrepayMonths] = useState(1);
  const [payMethod, setPayMethod] = useState('click');
  const [submittingPay, setSubmittingPay] = useState(false);
  const [payMessage, setPayMessage] = useState('');
  const [copiedCard, setCopiedCard] = useState(false);

  const loadChildren = useCallback(async () => {
    try {
      const r = await fetch(resolveApiUrl('/api/parent/children'), { headers: authHeaders() });
      const d = await r.json();
      if (!r.ok || !d.ok) throw new Error(d.error || "Farzandlar ro'yxatini yuklab bo'lmadi.");
      const list = Array.isArray(d.items) ? d.items : [];
      setChildren(list);
      setSelectedId((prev) => {
        if (prev && list.some((c) => c.studentId === prev)) return prev;
        return list[0]?.studentId || '';
      });
      if (list.length === 0) setLoading(false);
    } catch (err) {
      setError(err?.message || 'Xatolik yuz berdi.');
      setLoading(false);
    }
  }, []);

  const loadOverview = useCallback(async (sid) => {
    if (!sid) return;
    setLoading(true);
    setError('');
    try {
      const r = await fetch(resolveApiUrl(`/api/parent/child/${encodeURIComponent(sid)}/overview`), {
        headers: authHeaders(),
      });
      const d = await r.json();
      if (!r.ok || !d.ok) throw new Error(d.error || "Ma'lumotlarni yuklab bo'lmadi.");
      setData(d);
    } catch (err) {
      setError(err?.message || 'Xatolik yuz berdi.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadChildren();
  }, [loadChildren]);

  useEffect(() => {
    if (!selectedId) return;
    localStorage.setItem('blue_parent_active_child', selectedId);
    loadOverview(selectedId);
  }, [selectedId, loadOverview]);

  useEffect(() => {
    const unsub = socketService.onPlatformEvent((evt) => {
      if (evt.type === 'parent:notification' && (!selectedId || evt.payload?.studentId === selectedId)) {
        loadOverview(selectedId);
      }
    });
    return () => unsub();
  }, [selectedId, loadOverview]);

  const cardCls = isDark
    ? 'bg-[#0F1011] border border-[#23252A] text-[#F7F8F8]'
    : 'bg-white border border-slate-200 text-slate-900';
  const muted = isDark ? 'text-[#8A8F98]' : 'text-slate-600';
  const borderCls = isDark ? 'border-[#23252A]' : 'border-slate-200';

  if (section === 'chat') {
    return (
      <div className="h-[calc(100vh-140px)] lg:h-[calc(100vh-64px)] min-h-[500px]">
        <DirectParentChatPanel mode="parent" />
      </div>
    );
  }

  const handleMarkAllRead = async () => {
    if (!selectedId) return;
    await fetch(resolveApiUrl('/api/parent/notifications/read'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders() },
      body: JSON.stringify({ studentId: selectedId }),
    }).catch(() => {});
    setData((prev) =>
      prev
        ? {
            ...prev,
            summary: { ...prev.summary, unreadNotifications: 0 },
            notifications: (prev.notifications || []).map((n) => ({ ...n, isRead: true })),
          }
        : prev
    );
  };

  const handlePayRequest = async () => {
    if (!selectedId || !data) return;
    const baseFee = Number(data.summary?.monthlyFeeSom) || Number(data.summary?.totalDebtSom) || 0;
    const amountSom = baseFee > 0 ? baseFee * prepayMonths : 0;
    if (amountSom <= 0) {
      setPayMessage("To'lov summasi belgilanmagan. Qabulxona bilan bog'laning.");
      return;
    }
    setSubmittingPay(true);
    setPayMessage('');
    try {
      const r = await fetch(resolveApiUrl('/api/parent/payment-request'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ studentId: selectedId, months: prepayMonths, amountSom, method: payMethod }),
      });
      const d = await r.json();
      if (!r.ok || !d.ok) throw new Error(d.error || 'So‘rov yuborilmadi.');
      setPayMessage(d.message || "To'lov so'rovi qabulxonaga yuborildi.");
    } catch (err) {
      setPayMessage(err?.message || 'Xatolik yuz berdi.');
    } finally {
      setSubmittingPay(false);
    }
  };

  // Multi-child Switcher Header (shown across all sections)
  const childSwitcher = children.length > 0 && (
    <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
        {children.map((c) => {
          const active = c.studentId === selectedId;
          return (
            <button
              key={c.studentId}
              type="button"
              onClick={() => setSelectedId(c.studentId)}
              className={`h-9 px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-2 shrink-0 cursor-pointer border transition-colors ${
                active
                  ? 'bg-[#2563EB] border-[#2563EB] text-white'
                  : isDark
                    ? 'bg-[#0F1011] border-[#23252A] text-[#D0D6E0] hover:border-[#2563EB]'
                    : 'bg-white border-slate-200 text-slate-700 hover:border-[#2563EB]'
              }`}
            >
              <span>{c.fullName}</span>
              <span className={`text-[10.5px] opacity-80`}>{c.primaryGroupCode}</span>
            </button>
          );
        })}
      </div>
      {data?.summary?.unreadNotifications > 0 && section !== 'notifications' && (
        <button
          type="button"
          onClick={() => navigate('/parent/notifications')}
          className="h-8 px-2.5 rounded-lg bg-rose-500/12 text-rose-600 dark:text-rose-400 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
        >
          <Bell size={12} />
          <span>{data.summary.unreadNotifications} yangi xabar</span>
        </button>
      )}
    </div>
  );

  if (section === 'profile') {
    return (
      <div className="max-w-3xl space-y-5" data-testid="parent-profile">
        {childSwitcher}
        <div>
          <h1 className="text-xl font-bold tracking-[-0.02em]">Ota-ona profili</h1>
          <p className={`text-xs mt-0.5 ${muted}`}>Biriktirilgan farzandlar, qurilmalar va sozlamalar</p>
        </div>

        <div className={`rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4 ${cardCls}`}>
          <div>
            <div className="text-base font-bold">{user?.name || 'Ota-ona'}</div>
            <div className={`text-xs mt-0.5 tabular-nums ${muted}`}>{user?.id || 'P-101'} · {user?.phone || '—'}</div>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={toggleTheme} className={`h-9 px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${borderCls}`}>
              {isDark ? <Sun size={14} /> : <Moon size={14} />}
              <span>{isDark ? 'Kunduzgi' : 'Tungi'}</span>
            </button>
            <button
              type="button"
              onClick={async () => {
                await logout();
                navigate('/login/parent', { replace: true });
              }}
              className="h-9 px-3 rounded-lg border border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <LogOut size={14} />
              <span>Chiqish</span>
            </button>
          </div>
        </div>

        <div className={`rounded-2xl p-5 space-y-2.5 ${cardCls}`}>
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Users size={15} className="text-[#2563EB]" />
            <span>Biriktirilgan farzandlar ({children.length})</span>
          </div>
          {children.length === 0 ? (
            <p className={`text-xs ${muted}`}>Farzand biriktirish uchun markaz qabulxonasiga murojaat qiling.</p>
          ) : (
            <div className="space-y-2">
              {children.map((c) => (
                <div key={c.studentId} className={`rounded-xl p-3 border flex items-center justify-between text-xs ${borderCls}`}>
                  <div>
                    <div className="font-semibold inline-flex items-center gap-1.5">
                      <span>{c.fullName}</span>
                      <VerifiedBadge verified={c.isVerifiedStudent} reason={c.verifiedBadgeReason} size={14} />
                    </div>
                    <div className={muted}>{c.displayCode} · {c.primaryGroupCode} {c.primaryLevel}</div>
                  </div>
                  <span className="font-semibold tabular-nums">{c.totalDebtSom > 0 ? formatMoney(c.totalDebtSom) : 'Qarzdorlik yo\'q'}</span>
                </div>
              ))}
            </div>
          )}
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
        <span>Yuklanmoqda...</span>
      </div>
    );
  }

  if (children.length === 0) {
    return (
      <div className={`rounded-2xl p-10 text-center space-y-2 ${cardCls}`}>
        <Users size={28} className={`mx-auto ${muted}`} />
        <div className="text-base font-semibold">Farzandingiz hali biriktirilmagan</div>
        <p className={`text-xs max-w-md mx-auto ${muted}`}>
          Markaz qabulxonasi ID raqamingiz ({user?.id || 'P-101'}) ga farzandingizni biriktirgach, barcha natija, davomat va to&apos;lovlar shu yerda ko&apos;rinadi.
        </p>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className={`rounded-2xl p-8 text-center space-y-2 ${cardCls}`}>
        <AlertCircle size={24} className="mx-auto text-rose-500" />
        <div className="text-sm font-semibold">{error || "Ma'lumot topilmadi"}</div>
      </div>
    );
  }

  const sum = data.summary || {};

  if (section === 'attendance') {
    return (
      <div className="space-y-4" data-testid="parent-attendance">
        {childSwitcher}
        <div>
          <h1 className="text-xl font-bold tracking-[-0.02em]">Davomat tarixi</h1>
          <p className={`text-xs mt-0.5 ${muted}`}>
            Shu oy: {sum.attendancePresentCount}/{sum.attendanceTotalCount} dars {sum.attendancePct !== null ? `(${sum.attendancePct}%)` : ''}
          </p>
        </div>

        <div className={`rounded-2xl overflow-hidden ${cardCls}`}>
          <div className="divide-y divide-slate-500/10">
            {(data.attendanceHistory || []).length === 0 ? (
              <div className={`p-10 text-center text-xs ${muted}`}>Hozircha davomat qaydlari yo&apos;q.</div>
            ) : (
              data.attendanceHistory.map((r) => {
                const st = String(r.status || '').toLowerCase();
                const isOk = st === 'present';
                const isLate = st === 'late';
                return (
                  <div key={r.id} className="px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-3">
                      {isOk ? (
                        <CheckCircle2 size={17} className="text-[#27a644] shrink-0" />
                      ) : isLate ? (
                        <Clock size={17} className="text-amber-500 shrink-0" />
                      ) : (
                        <XCircle size={17} className="text-rose-500 shrink-0" />
                      )}
                      <div>
                        <div className="font-semibold">
                          {isOk ? 'Darsga keldi' : isLate ? `Kech qoldi (${r.lateMinutes || 0} daq)` : 'Kelmadi'}
                        </div>
                        <div className={`tabular-nums ${muted}`}>{r.date} · {r.groupCode}{r.reason ? ` · ${r.reason}` : ''}</div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 tabular-nums">
                      {r.dailyGrade !== null && (
                        <span className={`px-2 py-0.5 rounded border font-semibold ${borderCls}`}>Baho: {r.dailyGrade}/5</span>
                      )}
                      {r.vocabScore !== null && (
                        <span className={`px-2 py-0.5 rounded border font-semibold ${borderCls}`}>Lug&apos;at: {r.vocabScore}/10</span>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    );
  }

  if (section === 'payments') {
    const baseFee = Number(sum.monthlyFeeSom) || Number(sum.totalDebtSom) || 0;
    const payCard = data.paymentCard || {};
    return (
      <div className="space-y-4" data-testid="parent-payments">
        {childSwitcher}
        <div>
          <h1 className="text-xl font-bold tracking-[-0.02em]">To&apos;lovlar va balans</h1>
          <p className={`text-xs mt-0.5 ${muted}`}>Qarzni yopish yoki 1–3 oyga oldindan to&apos;lash (Click / Payme / Karta)</p>
        </div>

        {/* Single combined debt alert if debtor across multiple groups */}
        {sum.totalDebtSom > 0 && (
          <div className="rounded-2xl p-4 bg-rose-500/10 border border-rose-500/30 space-y-1 text-xs">
            <div className="font-bold text-rose-600 dark:text-rose-400">
              Umumiy qarzdorlik: {formatMoney(sum.totalDebtSom)}
            </div>
            <div className={muted}>
              {(sum.debtorGroups || []).map((g) => `${g.groupCode}: ${formatMoney(g.debtSom)}`).join(' • ')}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className={`lg:col-span-7 rounded-2xl p-5 space-y-4 ${cardCls}`}>
            <div className="text-sm font-semibold">Oldindan to&apos;lov / So&apos;rov yuborish</div>
            <div className="grid grid-cols-3 gap-2">
              {[1, 2, 3].map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setPrepayMonths(m)}
                  className={`h-11 rounded-xl border text-xs font-semibold cursor-pointer ${
                    prepayMonths === m
                      ? 'bg-[#2563EB] border-[#2563EB] text-white'
                      : `${borderCls} hover:border-[#2563EB]`
                  }`}
                >
                  {m} oy
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              {[
                { id: 'click', label: 'Click' },
                { id: 'payme', label: 'Payme' },
                { id: 'card', label: 'Karta o\'tkazma' },
              ].map((pm) => (
                <button
                  key={pm.id}
                  type="button"
                  onClick={() => setPayMethod(pm.id)}
                  className={`flex-1 h-9 rounded-lg border text-xs font-semibold cursor-pointer ${
                    payMethod === pm.id ? 'border-[#2563EB] bg-[#2563EB]/12 text-[#2563EB]' : borderCls
                  }`}
                >
                  {pm.label}
                </button>
              ))}
            </div>

            <div className={`rounded-xl p-3.5 border flex items-center justify-between text-xs ${borderCls}`}>
              <span className={muted}>Jami summa ({prepayMonths} oy):</span>
              <span className="text-base font-bold tabular-nums">{baseFee > 0 ? formatMoney(baseFee * prepayMonths) : 'Belgilanmagan'}</span>
            </div>

            <button
              type="button"
              disabled={submittingPay || baseFee <= 0}
              onClick={handlePayRequest}
              className="w-full h-11 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold disabled:opacity-50 cursor-pointer"
            >
              {submittingPay ? 'Yuborilmoqda...' : "To'lov so'rovini yuborish"}
            </button>

            {payMessage && (
              <div className={`rounded-xl p-3 border text-xs ${borderCls}`}>{payMessage}</div>
            )}
          </div>

          <div className={`lg:col-span-5 rounded-2xl p-5 space-y-3 ${cardCls}`}>
            <div className="text-sm font-semibold">Markaz rekvizitlari</div>
            {payCard.cardNumber ? (
              <div className={`rounded-xl p-3.5 border space-y-2 ${borderCls}`}>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-sm font-bold">{payCard.cardNumber}</span>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(payCard.cardNumber);
                      setCopiedCard(true);
                      setTimeout(() => setCopiedCard(false), 1500);
                    }}
                    className="cursor-pointer"
                    aria-label="Nusxa"
                  >
                    {copiedCard ? <Check size={14} className="text-[#27a644]" /> : <Copy size={14} />}
                  </button>
                </div>
                <div className={`text-xs ${muted}`}>{payCard.cardHolder} · {payCard.bankName}</div>
              </div>
            ) : (
              <p className={`text-xs ${muted}`}>Markaz karta raqami hali sozlanmagan. Qabulxona bilan bog&apos;laning.</p>
            )}
            <p className={`text-[11px] ${muted}`}>
              {payCard.clickReady && payCard.paymeReady
                ? 'Click va Payme avtomatik qabul qilish ulangan.'
                : "Click / Payme onlayn kassa hali ulanmagan — yuborilgan so'rov qabulxonada tasdiqlanadi."}
            </p>
          </div>
        </div>

        <div className={`rounded-2xl overflow-hidden ${cardCls}`}>
          <div className={`px-5 py-3.5 border-b text-sm font-semibold ${borderCls}`}>To&apos;lovlar tarixi</div>
          <div className="divide-y divide-slate-500/10">
            {(data.payments || []).length === 0 ? (
              <div className={`p-8 text-center text-xs ${muted}`}>Hozircha to&apos;lovlar qayd etilmagan.</div>
            ) : (
              data.payments.map((p) => (
                <div key={p.id} className="px-5 py-3 flex items-center justify-between gap-3 text-xs">
                  <div>
                    <div className="font-semibold">{p.billingMonth} · {String(p.method || '').toUpperCase()}</div>
                    <div className={muted}>{String(p.paidAt || '').slice(0, 10)} {p.receiptNo ? `· Chek #${p.receiptNo}` : ''}</div>
                  </div>
                  <div className="font-bold tabular-nums">{formatMoney(p.amountSom)}</div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    );
  }

  if (section === 'progress') {
    return (
      <div className="space-y-4" data-testid="parent-progress">
        {childSwitcher}
        <div>
          <h1 className="text-xl font-bold tracking-[-0.02em]">O&apos;zlashtirish, imtihon va reyting</h1>
          <p className={`text-xs mt-0.5 inline-flex items-center gap-1.5 ${muted}`}>
            <span>{data.child?.fullName}</span>
            <VerifiedBadge verified={data.child?.isVerifiedStudent} reason={data.child?.verifiedBadgeReason} size={13} />
            <span>· {data.child?.groupCode} ({data.child?.level})</span>
          </p>
        </div>

        {/* 4 Skills */}
        <div className={`rounded-2xl p-5 space-y-3.5 ${cardCls}`}>
          <div className="text-sm font-semibold">Ko&apos;nikmalar kesimida o&apos;zlashtirish</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {(data.skills || []).map((sk) => (
              <div key={sk.key} className={`rounded-xl p-3.5 border space-y-2 ${borderCls}`}>
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold">{sk.label}</span>
                  <div className="flex items-center gap-1.5">
                    {sk.needsAttention && (
                      <span className="text-[10.5px] font-semibold px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-600 dark:text-amber-400">
                        E&apos;tibor kerak
                      </span>
                    )}
                    <span className="font-bold tabular-nums">{sk.scorePct !== null ? `${sk.scorePct}%` : '—'}</span>
                    {sk.delta !== null && (
                      <span className={`text-[10.5px] tabular-nums font-semibold ${sk.delta >= 0 ? 'text-[#27a644]' : 'text-rose-500'}`}>
                        {sk.delta >= 0 ? `+${sk.delta}%` : `${sk.delta}%`}
                      </span>
                    )}
                  </div>
                </div>
                <div className={`h-2 rounded-full overflow-hidden ${isDark ? 'bg-white/[0.06]' : 'bg-slate-100'}`}>
                  <div className="h-full rounded-full bg-[#2563EB]" style={{ width: `${sk.scorePct || 0}%` }} />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Exams + Roadmap */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className={`lg:col-span-7 rounded-2xl p-5 space-y-3 ${cardCls}`}>
            <div className="text-sm font-semibold">Imtihon natijalari</div>
            {(data.exams || []).length === 0 ? (
              <div className={`py-8 text-center text-xs ${muted}`}>Hozircha imtihon natijalari yo&apos;q.</div>
            ) : (
              <div className="space-y-2">
                {data.exams.map((ex) => (
                  <div key={ex.id} className={`rounded-xl p-3 border flex items-center justify-between text-xs ${borderCls}`}>
                    <div>
                      <div className="font-semibold">{ex.type}</div>
                      <div className={muted}>
                        {String(ex.createdAt || '').slice(0, 10)}
                        {ex.groupAvgPct !== null ? ` · Guruh o'rtachasi: ${ex.groupAvgPct}%` : ''}
                        {ex.groupMaxPct !== null ? ` · Eng yuqori: ${ex.groupMaxPct}%` : ''}
                      </div>
                    </div>
                    <span className="text-base font-bold tabular-nums text-[#2563EB]">{ex.scorePct}/100</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className={`lg:col-span-5 rounded-2xl p-5 space-y-3 ${cardCls}`}>
            <div className="text-sm font-semibold">O&apos;quv yo&apos;li (Maqsad: IELTS 6.5+)</div>
            <div className="space-y-2">
              {(data.roadmap || []).map((lv) => (
                <div
                  key={lv.level}
                  className={`rounded-xl px-3.5 py-2.5 border flex items-center justify-between text-xs ${
                    lv.status === 'current' ? 'border-[#2563EB] bg-[#2563EB]/10 font-semibold' : borderCls
                  }`}
                >
                  <span>{lv.level}</span>
                  <span className={lv.status === 'completed' ? 'text-[#27a644] font-semibold' : lv.status === 'current' ? 'text-[#2563EB]' : muted}>
                    {lv.status === 'completed' ? 'Tugatilgan' : lv.status === 'current' ? 'Hozirgi' : 'Keyingi'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Group Ranking */}
        <div className={`rounded-2xl overflow-hidden ${cardCls}`}>
          <div className={`px-5 py-3.5 border-b text-sm font-semibold flex items-center gap-2 ${borderCls}`}>
            <Trophy size={15} className="text-amber-500" />
            <span>Guruh reytingi</span>
          </div>
          <div className="divide-y divide-slate-500/10">
            {(data.ranking || []).length === 0 ? (
              <div className={`p-8 text-center text-xs ${muted}`}>Reyting hali shakllanmagan.</div>
            ) : (
              data.ranking.map((r) => (
                <div
                  key={r.studentId}
                  className={`px-5 py-3 flex items-center justify-between text-xs ${
                    r.isMyChild ? 'bg-[#2563EB]/10 font-semibold' : ''
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <span className="w-6 font-bold tabular-nums">#{r.rank}</span>
                    <span>{r.fullName}{r.isMyChild ? ' (Farzandingiz)' : ''}</span>
                  </div>
                  <span className="font-bold tabular-nums">{r.score}%</span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    );
  }

  if (section === 'notifications') {
    const list = (data.notifications || []).filter((n) => notifFilter === 'all' || n.type === notifFilter);
    return (
      <div className="space-y-4" data-testid="parent-notifications">
        {childSwitcher}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-xl font-bold tracking-[-0.02em]">Bildirishnomalar</h1>
          <button
            type="button"
            onClick={handleMarkAllRead}
            className={`h-8 px-3 rounded-lg border text-xs font-semibold cursor-pointer ${borderCls}`}
          >
            Barchasini o&apos;qilgan qilish
          </button>
        </div>

        <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
          {[
            { id: 'all', label: 'Hammasi' },
            { id: 'attendance', label: 'Davomat' },
            { id: 'grade', label: 'Baholar' },
            { id: 'exam', label: 'Imtihon' },
            { id: 'payment', label: "To'lov" },
          ].map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setNotifFilter(f.id)}
              className={`h-8 px-3 rounded-lg border text-xs font-semibold shrink-0 cursor-pointer ${
                notifFilter === f.id ? 'bg-[#2563EB] border-[#2563EB] text-white' : borderCls
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className={`rounded-2xl overflow-hidden ${cardCls}`}>
          <div className="divide-y divide-slate-500/10">
            {list.length === 0 ? (
              <div className={`p-10 text-center text-xs ${muted}`}>Xabarlar yo&apos;q.</div>
            ) : (
              list.map((n) => (
                <div key={n.id} className={`p-4 space-y-1 text-xs ${!n.isRead ? 'bg-[#2563EB]/6' : ''}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold">{n.title}</span>
                    <span className={`tabular-nums text-[11px] ${muted}`}>{String(n.createdAt || '').slice(0, 16).replace('T', ' ')}</span>
                  </div>
                  <div className={muted}>{n.body}</div>
                  {n.teacherNote && (
                    <div className="text-[11px] italic pt-0.5">Ustoz izohi: {n.teacherNote}</div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    );
  }

  // HOME — All on one screen!
  return (
    <div className="space-y-4" data-testid="parent-home">
      {childSwitcher}
      <div>
        <h1 className="text-xl sm:text-2xl font-bold tracking-[-0.02em] inline-flex items-center gap-2">
          <span>{data.child?.fullName}</span>
          <VerifiedBadge verified={data.child?.isVerifiedStudent} reason={data.child?.verifiedBadgeReason} size={19} />
        </h1>
        <p className={`text-xs mt-0.5 ${muted}`}>{data.child?.displayCode} · {data.child?.groupCode} ({data.child?.level})</p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className={`rounded-2xl p-4 space-y-2 ${cardCls}`}>
          <div className={`flex items-center justify-between text-xs font-medium ${muted}`}>
            <span>Qarzdorlik</span>
            <Wallet size={15} className={sum.totalDebtSom > 0 ? 'text-rose-500' : 'text-[#27a644]'} />
          </div>
          <div className="text-xl font-bold tabular-nums">{sum.totalDebtSom > 0 ? formatMoney(sum.totalDebtSom) : '0 so\'m'}</div>
          <button
            type="button"
            onClick={() => navigate('/parent/payments')}
            className="h-8 px-3 rounded-lg bg-[#2563EB] text-white text-xs font-semibold cursor-pointer"
          >
            {sum.totalDebtSom > 0 ? "To'lash" : "Oldindan to'lash"}
          </button>
        </div>

        <div className={`rounded-2xl p-4 space-y-1.5 ${cardCls}`}>
          <div className={`flex items-center justify-between text-xs font-medium ${muted}`}>
            <span>Oylik davomat</span>
            <CalendarCheck size={15} className="text-[#2563EB]" />
          </div>
          <div className="text-xl font-bold tabular-nums">
            {sum.attendancePct !== null ? `${sum.attendancePct}%` : '—'}
          </div>
          <div className={`text-[11px] tabular-nums ${muted}`}>
            {sum.attendancePresentCount || 0} / {sum.attendanceTotalCount || 0} dars
          </div>
        </div>

        <div className={`rounded-2xl p-4 space-y-1.5 ${cardCls}`}>
          <div className={`flex items-center justify-between text-xs font-medium ${muted}`}>
            <span>O&apos;zlashtirish</span>
            <TrendingUp size={15} className="text-[#27a644]" />
          </div>
          <div className="text-xl font-bold tabular-nums">
            {sum.masteryPct !== null ? `${sum.masteryPct}%` : '—'}
          </div>
          <div className={`text-[11px] ${muted}`}>4 ta ko&apos;nikma o&apos;rtachasi</div>
        </div>

        <div className={`rounded-2xl p-4 space-y-1.5 ${cardCls}`}>
          <div className={`flex items-center justify-between text-xs font-medium ${muted}`}>
            <span>Guruhdagi o&apos;rni</span>
            <Trophy size={15} className="text-amber-500" />
          </div>
          <div className="text-xl font-bold tabular-nums">
            {sum.groupRank ? `#${sum.groupRank}` : '—'}
          </div>
          <div className={`text-[11px] tabular-nums ${muted}`}>
            {sum.groupSize || 0} nafar o&apos;quvchidan
          </div>
        </div>
      </div>

      {/* Latest notifications preview */}
      <div className={`rounded-2xl p-5 space-y-3 ${cardCls}`}>
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">So&apos;nggi xabarnomalar</h2>
          <button
            type="button"
            onClick={() => navigate('/parent/notifications')}
            className="text-xs font-semibold text-[#2563EB] cursor-pointer"
          >
            Barchasi
          </button>
        </div>
        {(data.notifications || []).length === 0 ? (
          <p className={`text-xs ${muted}`}>Ustoz davomat yoki baho qo&apos;yishi bilan shu yerda darhol ko&apos;rinadi.</p>
        ) : (
          <div className="space-y-2">
            {data.notifications.slice(0, 4).map((n) => (
              <div key={n.id} className={`rounded-xl p-3 border text-xs ${borderCls}`}>
                <div className="font-semibold">{n.title}</div>
                <div className={`mt-0.5 ${muted}`}>{n.body}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

