import React, { useEffect, useState, useCallback } from 'react';
import { Link, useNavigate, useOutletContext } from 'react-router-dom';
import {
  Users,
  CalendarCheck,
  Award,
  AlertTriangle,
  ShieldAlert,
  PhoneCall,
  Wallet,
  ClipboardCheck,
  Radio,
  ArrowRight,
  Phone,
  Clock,
  RefreshCw,
  CheckCircle2,
  X,
  Loader2,
} from 'lucide-react';
import receptionApi from '../../services/receptionApi';
import { useToast } from '../../shared/hooks/useToast';
import Select from '../../shared/components/ui/Select';

const OUTCOME_OPTIONS = [
  { value: 'excused', label: 'Sababli qilish' },
  { value: 'warned', label: 'Ogohlantirildi' },
  { value: 'no_answer', label: "Ko'tarmadi" },
  { value: 'will_attend_next', label: 'Keyingi darsga keladi' },
  { value: 'risk_dropout', label: 'Ketib qolish xavfi' },
  { value: 'resolved', label: 'Hal qilindi' },
];

export default function ReceptionDashboard() {
  const { toast } = useToast();
  const navigate = useNavigate();
  const outlet = useOutletContext() || {};

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Quick call modal state
  const [callTarget, setCallTarget] = useState(null);
  const [outcome, setOutcome] = useState('excused');
  const [excuseReason, setExcuseReason] = useState('');
  const [notes, setNotes] = useState('');
  const [sendSms, setSendSms] = useState(false);
  const [savingCall, setSavingCall] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await receptionApi.getOverview();
      setData(res);
    } catch (err) {
      setError(err?.message || "Ma'lumotlarni yuklab bo'lmadi.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData, outlet.refreshTick]);

  const handleSaveQuickCall = async (e) => {
    e.preventDefault();
    if (!callTarget) return;
    setSavingCall(true);
    try {
      await receptionApi.logCall({
        studentId: callTarget.studentId,
        groupId: callTarget.groupId,
        lessonDate: callTarget.date || data?.date,
        outcome,
        excuseReason,
        notes,
        sendSms,
        calledPhone: callTarget.parent?.primaryPhone,
        parentName: callTarget.parent?.primaryName,
      });
      toast.success("Qo'ng'iroq natijasi saqlandi", { force: true });
      setCallTarget(null);
      setExcuseReason('');
      setNotes('');
      setSendSms(false);
      await loadData();
      outlet.triggerRefresh?.();
    } catch (err) {
      toast.error(err?.message || "Saqlashda xatolik yuz berdi.");
    } finally {
      setSavingCall(false);
    }
  };

  const kpis = data?.kpis || {};
  const hw = data?.homeworkStats || {};
  const urgentCalls = Array.isArray(data?.urgentCalls) ? data.urgentCalls.slice(0, 6) : [];
  const churnRiskStudents = Array.isArray(data?.churnRiskStudents) ? data.churnRiskStudents : [];
  const liveLessonsNow = Array.isArray(data?.liveLessonsNow) ? data.liveLessonsNow : [];
  const todayScheduledLessons = Array.isArray(data?.todayScheduledLessons)
    ? data.todayScheduledLessons
    : [];

  const attendanceDisplay =
    kpis.attendancePct === null || kpis.attendancePct === undefined
      ? '—'
      : `${kpis.attendancePct}%`;
  const attendanceSub =
    kpis.attendancePct === null || kpis.attendancePct === undefined
      ? 'Bugun hali belgilanmagan'
      : `${kpis.unexcusedCount ?? 0} besabab · ${kpis.excusedCount ?? 0} sababli`;

  const hwDisplay =
    hw.completionPct === null || hw.completionPct === undefined ? '—' : `${hw.completionPct}%`;
  const hwSub =
    hw.totalAssigned > 0
      ? `${hw.doneCount ?? 0} bajargan · ${hw.notDoneCount ?? 0} bajarmagan`
      : "Vazifa ma'lumoti yo'q";

  const kpiCards = [
    {
      label: "Jami o'quvchilar",
      value: String(kpis.totalStudents ?? 0),
      sub: `${kpis.totalGroups ?? 0} faol guruh · ${kpis.totalTeachers ?? 0} ustoz`,
      icon: Users,
      accent: '#2563EB',
      softBg: 'rgba(37, 99, 235, 0.10)',
      to: '/reception/students',
    },
    {
      label: 'Sinov darsidagilar',
      value: String(kpis.trialCount ?? 0),
      sub:
        (kpis.uncontactedTrialsCount || 0) > 0
          ? `${kpis.uncontactedTrialsCount} tasi bilan bog'lanilmagan`
          : 'Barcha sinovlar nazoratda',
      icon: CalendarCheck,
      accent: '#0284C7',
      softBg: 'rgba(2, 132, 199, 0.10)',
      to: '/reception/trials',
    },
    {
      label: "A'lochilar",
      value: String(kpis.excellentCount ?? 0),
      sub: '85%+ reyting va qarzsiz',
      icon: Award,
      accent: '#059669',
      softBg: 'rgba(5, 150, 105, 0.10)',
      to: '/reception/students?status=excellent',
    },
    {
      label: 'Nazorat & Ketish xavfi',
      value: String(kpis.churnRiskCount ?? kpis.riskStudentsCount ?? 0),
      sub: `${kpis.watchlistCount ?? 0} nazoratda`,
      icon: AlertTriangle,
      accent: '#D97706',
      softBg: 'rgba(217, 119, 6, 0.10)',
      to: '/reception/students?status=churn_risk',
    },
    {
      label: 'Red list',
      value: String(kpis.redListCount ?? 0),
      sub: 'Alohida ogohlantirishdagi talabalar',
      icon: ShieldAlert,
      accent: '#DC2626',
      softBg: 'rgba(220, 38, 38, 0.10)',
      to: '/reception/students?status=red_list',
    },
    {
      label: 'Bugungi davomat',
      value: attendanceDisplay,
      sub: attendanceSub,
      icon: PhoneCall,
      accent: '#DC2626',
      softBg: 'rgba(220, 38, 38, 0.10)',
      to: '/reception/calls',
    },
    {
      label: 'Qarzdorlar',
      value: String(kpis.debtorsCount ?? 0),
      sub:
        (kpis.totalDebtUzs || 0) > 0
          ? `${Number(kpis.totalDebtUzs).toLocaleString('uz-UZ')} so'm qarz`
          : "Qarzdorlik yo'q",
      icon: Wallet,
      accent: '#EA580C',
      softBg: 'rgba(234, 88, 12, 0.10)',
      to: '/reception/finance',
    },
    {
      label: 'Uyga vazifa',
      value: hwDisplay,
      sub: hwSub,
      icon: ClipboardCheck,
      accent: '#7C3AED',
      softBg: 'rgba(124, 58, 237, 0.10)',
      to: '/reception/students?status=hw_missing',
    },
  ];

  const cardStyle = {
    background: 'var(--bg-card)',
    border: '1px solid var(--border-primary)',
    color: 'var(--text-primary)',
  };
  const subRowStyle = {
    background: 'var(--bg-secondary)',
    border: '1px solid var(--border-primary)',
  };

  return (
    <div className="space-y-6 pb-8" data-testid="reception-dashboard">
      {/* Sub-header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
            {data?.weekdayUz
              ? `${data.weekdayUz}, ${data.date} · Tashkent ${data.tashkentTimeStr || ''}`
              : 'Bugungi real markaz holati'}
          </p>
        </div>
        <button
          type="button"
          onClick={loadData}
          disabled={loading}
          className="h-9 px-3.5 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 self-start sm:self-auto transition-colors"
          style={{
            background: 'var(--bg-card)',
            border: '1px solid var(--border-primary)',
            color: 'var(--text-primary)',
          }}
        >
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          <span>Yangilash</span>
        </button>
      </div>

      {error && (
        <div
          className="rounded-xl px-4 py-3 text-sm"
          style={{
            background: 'var(--danger-soft)',
            border: '1px solid var(--danger)',
            color: 'var(--danger)',
          }}
        >
          {error}
        </div>
      )}

      {/* 8 Teacher-style Clickable KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5">
        {kpiCards.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <button
              key={kpi.label}
              type="button"
              onClick={() => navigate(kpi.to)}
              className="rounded-2xl p-4 text-left transition-colors group"
              style={cardStyle}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium truncate" style={{ color: 'var(--text-secondary)' }}>
                  {kpi.label}
                </span>
                <span
                  className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
                  style={{ background: kpi.softBg, color: kpi.accent }}
                >
                  <Icon size={16} strokeWidth={1.65} />
                </span>
              </div>
              <div className="mt-3 text-2xl sm:text-[26px] font-bold tabular-nums tracking-[-0.02em]">
                {kpi.value}
              </div>
              <div className="mt-1 text-xs truncate" style={{ color: 'var(--text-secondary)' }}>
                {kpi.sub}
              </div>
            </button>
          );
        })}
      </div>

      {/* 3 Operational Blocks */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* (1) Urgent Parent Calls Queue */}
        <section className="lg:col-span-6 rounded-2xl p-5 flex flex-col" style={cardStyle}>
          <div className="flex items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="text-[15px] font-semibold">Tezkor qo&apos;ng&apos;iroq navbati</h2>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                Bugun besabab kelmagan o&apos;quvchilar va ota-ona raqamlari
              </p>
            </div>
            <Link
              to="/reception/calls"
              className="text-xs font-semibold inline-flex items-center gap-1 shrink-0"
              style={{ color: 'var(--accent-primary)' }}
            >
              <span>Barchasi</span>
              <ArrowRight size={14} />
            </Link>
          </div>

          {loading && !data ? (
            <div className="py-10 text-center text-sm" style={{ color: 'var(--text-secondary)' }}>
              Yuklanmoqda...
            </div>
          ) : urgentCalls.length === 0 ? (
            <div className="rounded-xl p-7 text-center" style={subRowStyle}>
              <CheckCircle2 size={22} className="mx-auto mb-2" style={{ color: 'var(--success)' }} />
              <div className="text-sm font-semibold">Bugun besabab kelmaganlar yo&apos;q</div>
              <p className="text-xs mt-1" style={{ color: 'var(--text-secondary)' }}>
                Ustozlar davomat belgilashi bilan qo&apos;ng&apos;iroq navbati avtomatik shu yerda chiqadi.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {urgentCalls.map((item, idx) => (
                <div
                  key={item.id || `${item.groupId || 'g'}-${item.studentId || idx}`}
                  className="rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  style={subRowStyle}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold truncate">{item.studentName}</span>
                      <span
                        className="px-2 py-0.5 rounded-md text-[11px] font-medium"
                        style={{
                          background: 'var(--bg-card)',
                          border: '1px solid var(--border-primary)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        {item.groupCode}
                      </span>
                    </div>
                    <div className="text-xs mt-1" style={{ color: 'var(--text-secondary)' }}>
                      Ota-ona: {item.parent?.primaryName || '—'} ·{' '}
                      <span className="tabular-nums font-medium">
                        {item.parent?.primaryPhone || 'Raqam kiritilmagan'}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {item.parent?.primaryPhone && (
                      <a
                        href={`tel:${item.parent.primaryPhone}`}
                        className="h-8 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1"
                        style={{
                          background: 'var(--bg-card)',
                          border: '1px solid var(--border-primary)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        <Phone size={13} />
                        <span>Terish</span>
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setCallTarget(item);
                        setOutcome('excused');
                      }}
                      className="h-8 px-3 rounded-lg text-white text-xs font-semibold"
                      style={{ background: 'var(--accent-primary)' }}
                    >
                      Qayd etish
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* (2) Churn Risk & Watchlist */}
        <section className="lg:col-span-6 rounded-2xl p-5 flex flex-col" style={cardStyle}>
          <div className="flex items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="text-[15px] font-semibold">Ketish xavfi va Nazoratdagi o&apos;quvchilar</h2>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                Real baho, ketma-ket dars qoldirish va qarzdorlik bo&apos;yicha aniqlandi
              </p>
            </div>
            <Link
              to="/reception/students?status=churn_risk"
              className="text-xs font-semibold inline-flex items-center gap-1 shrink-0"
              style={{ color: 'var(--accent-primary)' }}
            >
              <span>Barchasi</span>
              <ArrowRight size={14} />
            </Link>
          </div>

          {loading && !data ? (
            <div className="py-10 text-center text-sm" style={{ color: 'var(--text-secondary)' }}>
              Yuklanmoqda...
            </div>
          ) : churnRiskStudents.length === 0 ? (
            <div className="rounded-xl p-7 text-center" style={subRowStyle}>
              <CheckCircle2 size={22} className="mx-auto mb-2" style={{ color: 'var(--success)' }} />
              <div className="text-sm font-semibold">Ketish xavfidagi o&apos;quvchi aniqlanmadi</div>
              <p className="text-xs mt-1" style={{ color: 'var(--text-secondary)' }}>
                Barcha faol o&apos;quvchilarning davomat, vazifa va reyting ko&apos;rsatkichlari barqaror.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {churnRiskStudents.slice(0, 6).map((st) => (
                <div
                  key={`${st.studentId}-${st.groupId}`}
                  className="rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                  style={subRowStyle}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold truncate">{st.studentName || st.fullName}</span>
                      <span
                        className="px-2 py-0.5 rounded-md text-[11px] font-medium"
                        style={{
                          background: 'var(--bg-card)',
                          border: '1px solid var(--border-primary)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        {st.groupCode}
                      </span>
                      {st.isRedList && (
                        <span
                          className="px-2 py-0.5 rounded-md text-[11px] font-semibold"
                          style={{ background: 'var(--danger-soft)', color: 'var(--danger)' }}
                        >
                          Red list
                        </span>
                      )}
                    </div>
                    <div className="text-xs mt-1" style={{ color: 'var(--danger)' }}>
                      {(st.xavfReasons || st.riskReasons || []).slice(0, 2).join(' · ')}
                    </div>
                    <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                      Ustoz: {st.teacherName || '—'} · Ota-ona: {st.parentPhone || '—'}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {st.parentPhone && (
                      <a
                        href={`tel:${st.parentPhone}`}
                        className="h-8 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1"
                        style={{
                          background: 'var(--bg-card)',
                          border: '1px solid var(--border-primary)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        <Phone size={12} />
                        <span>Aloqa</span>
                      </a>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* (3) Live Lessons Now + Today's Schedule (Strictly Separated!) */}
        <section className="lg:col-span-12 rounded-2xl p-5 space-y-4" style={cardStyle}>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-[15px] font-semibold flex items-center gap-2">
                <Radio
                  size={15}
                  style={{ color: liveLessonsNow.length > 0 ? 'var(--success)' : 'var(--text-tertiary)' }}
                />
                <span>
                  {liveLessonsNow.length > 0
                    ? `Hozir jonli ketayotgan darslar (${liveLessonsNow.length})`
                    : "Hozir jonli dars yo'q (0)"}
                </span>
              </h2>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                Faqat ustoz tomonidan real boshlangan jonli sessiyalar yuqorida ko&apos;rsatiladi
              </p>
            </div>
            <Link
              to="/reception/groups"
              className="text-xs font-semibold inline-flex items-center gap-1 shrink-0"
              style={{ color: 'var(--accent-primary)' }}
            >
              <span>Barcha guruhlar</span>
              <ArrowRight size={14} />
            </Link>
          </div>

          {liveLessonsNow.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {liveLessonsNow.map((lesson) => (
                <div
                  key={`live-${lesson.groupId}`}
                  className="rounded-xl p-3.5 flex items-center justify-between gap-3"
                  style={{
                    background: 'var(--success-soft)',
                    border: '1px solid var(--success)',
                  }}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold">{lesson.groupCode}</span>
                      <span
                        className="px-1.5 py-0.5 rounded text-[10px] font-bold uppercase"
                        style={{ background: 'var(--success)', color: '#fff' }}
                      >
                        Jonli
                      </span>
                    </div>
                    <div className="text-xs mt-1 truncate" style={{ color: 'var(--text-secondary)' }}>
                      {lesson.teacherName} · Xona {lesson.roomNumber} · {lesson.startTime}–{lesson.endTime}
                    </div>
                  </div>
                  <div className="text-right shrink-0 text-xs font-semibold tabular-nums">
                    {lesson.studentsCount} talaba
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Today's Scheduled Groups */}
          <div>
            <div
              className="text-[11px] font-semibold uppercase tracking-wider mb-2.5 flex items-center gap-1.5"
              style={{ color: 'var(--text-tertiary)' }}
            >
              <Clock size={13} />
              <span>Rejadagi guruhlar jadvali ({todayScheduledLessons.length})</span>
            </div>
            {todayScheduledLessons.length === 0 ? (
              <div className="rounded-xl p-6 text-center text-xs" style={{ ...subRowStyle, color: 'var(--text-secondary)' }}>
                Hozircha faol guruhlar jadvali mavjud emas.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-2.5">
                {todayScheduledLessons.slice(0, 8).map((lesson) => (
                  <button
                    key={lesson.groupId}
                    type="button"
                    onClick={() => navigate(`/reception/groups?group=${encodeURIComponent(lesson.groupId)}`)}
                    className="rounded-xl p-3 text-left transition-colors"
                    style={subRowStyle}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold truncate">{lesson.groupCode}</span>
                      <span className="text-[11px] font-medium tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                        {lesson.startTime}–{lesson.endTime}
                      </span>
                    </div>
                    <div className="text-xs mt-1 truncate" style={{ color: 'var(--text-secondary)' }}>
                      {lesson.teacherName}
                      {lesson.roomNumber && lesson.roomNumber !== '—' ? ` · Xona ${lesson.roomNumber}` : ''}
                    </div>
                    <div className="flex items-center justify-between mt-2 text-[11px]">
                      <span className="tabular-nums font-medium">{lesson.studentsCount} o&apos;quvchi</span>
                      <span
                        style={{
                          color:
                            lesson.absentCount > 0
                              ? 'var(--danger)'
                              : lesson.attendanceMarked
                                ? 'var(--success)'
                                : 'var(--text-tertiary)',
                        }}
                      >
                        {lesson.absentCount > 0
                          ? `${lesson.absentCount} besabab`
                          : lesson.attendanceMarked
                            ? 'Davomat bor'
                            : 'Kutilmoqda'}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Quick Call Outcome Modal */}
      {callTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setCallTarget(null);
          }}
        >
          <div className="w-full max-w-md rounded-2xl p-5" style={cardStyle}>
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-base font-semibold">Qo&apos;ng&apos;iroq natijasini qayd etish</h3>
                <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                  {callTarget.studentName} ({callTarget.groupCode})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCallTarget(null)}
                className="w-8 h-8 rounded-lg flex items-center justify-center"
                aria-label="Yopish"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSaveQuickCall} className="space-y-4">
              <div>
                <label className="block text-xs font-medium mb-1.5">Natija</label>
                <Select value={outcome} onChange={setOutcome} options={OUTCOME_OPTIONS} fullWidth />
              </div>

              {outcome === 'excused' && (
                <div>
                  <label className="block text-xs font-medium mb-1.5">Sabab izohi</label>
                  <input
                    type="text"
                    value={excuseReason}
                    onChange={(e) => setExcuseReason(e.target.value)}
                    placeholder="Shifokorga borgan, oilaviy sabab..."
                    className="w-full h-10 px-3 rounded-xl text-sm"
                    style={subRowStyle}
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium mb-1.5">Qo&apos;shimcha izoh</label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Ota-ona bilan suhbat tafsilotlari..."
                  className="w-full p-3 rounded-xl text-sm"
                  style={subRowStyle}
                />
              </div>

              <label className="flex items-center gap-2.5 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={sendSms}
                  onChange={(e) => setSendSms(e.target.checked)}
                />
                <span>Ota-ona raqamiga SMS xabarnoma ham yuborish</span>
              </label>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCallTarget(null)}
                  className="h-9 px-4 rounded-xl text-xs font-medium"
                  style={subRowStyle}
                >
                  Bekor qilish
                </button>
                <button
                  type="submit"
                  disabled={savingCall}
                  className="h-9 px-4 rounded-xl text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
                  style={{ background: 'var(--accent-primary)' }}
                >
                  {savingCall && <Loader2 size={14} className="animate-spin" />}
                  <span>Saqlash</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
