import React, { useEffect, useState, useCallback, useRef } from 'react';
import { Link, useNavigate, useOutletContext } from 'react-router-dom';
import {
  Users,
  CalendarCheck,
  Award,
  AlertTriangle,
  ShieldAlert,
  PhoneCall,
  Wallet,
  Radio,
  ArrowRight,
  Phone,
  Clock,
  RefreshCw,
  CheckCircle2,
  UserX,
  X,
  Loader2,
} from 'lucide-react';
import receptionApi from '../../services/receptionApi';
import { useToast } from '../../shared/hooks/useToast';
import Select from '../../shared/components/ui/Select';
import { stripRoleParentheses } from '../../shared/utils/validation';
import { resolveApiUrl } from '../../shared/utils/apiBase';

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
  const liveSectionRef = useRef(null);

  const [data, setData] = useState(null);
  const [adoptionSummary, setAdoptionSummary] = useState(null);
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
      const [res, adoptRes] = await Promise.all([
        receptionApi.getOverview(),
        fetch(resolveApiUrl('/api/adoption/stats'), {
          headers: localStorage.getItem('bis_access_token')
            ? { Authorization: `Bearer ${localStorage.getItem('bis_access_token')}` }
            : {},
        })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
      ]);
      setData(res);
      if (adoptRes?.ok && adoptRes.summary) setAdoptionSummary(adoptRes.summary);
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
      toast.error(err?.message || 'Saqlashda xatolik yuz berdi.');
    } finally {
      setSavingCall(false);
    }
  };

  const kpis = data?.kpis || {};
  const urgentCalls = Array.isArray(data?.urgentCalls) ? data.urgentCalls.slice(0, 6) : [];
  const redListStudents = Array.isArray(data?.redListStudents)
    ? data.redListStudents
    : Array.isArray(data?.churnRiskStudents)
      ? data.churnRiskStudents.filter((s) => s.isRedList || s.isHwMissing)
      : [];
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
      ? 'Bugun belgilanmagan'
      : `${kpis.unexcusedCount ?? 0} besabab · ${kpis.excusedCount ?? 0} sababli`;

  const kpiCards = [
    {
      label: "Jami o'quvchilar",
      value: String(kpis.totalStudents ?? 0),
      sub: `${kpis.totalGroups ?? 0} guruh · ${kpis.totalTeachers ?? 0} ustoz`,
      icon: Users,
      tone: 'accent',
      onClick: () => navigate('/reception/students'),
    },
    {
      label: 'Jonli darslar',
      value: String(liveLessonsNow.length),
      sub:
        liveLessonsNow.length > 0
          ? liveLessonsNow
            .slice(0, 2)
            .map((l) => l.groupCode)
            .join(', ')
          : "Hozir jonli dars yo'q",
      icon: Radio,
      tone: liveLessonsNow.length > 0 ? 'success' : 'neutral',
      onClick: () => liveSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
    },
    {
      label: 'Sinov darslari',
      value: String(kpis.trialCount ?? 0),
      sub:
        (kpis.uncontactedTrialsCount || 0) > 0
          ? `${kpis.uncontactedTrialsCount} tasi kutilmoqda`
          : 'Barchasi nazoratda',
      icon: CalendarCheck,
      tone: 'accent',
      onClick: () => navigate('/reception/trials'),
    },
    {
      label: 'Bugungi davomat',
      value: attendanceDisplay,
      sub: attendanceSub,
      icon: PhoneCall,
      tone: 'neutral',
      onClick: () => navigate('/reception/calls?filter=all'),
    },
    {
      label: 'Kelganlar',
      value: String((kpis.presentCount ?? 0) + (kpis.lateCount ?? 0)),
      sub: (kpis.lateCount ?? 0) > 0 ? `${kpis.presentCount ?? 0} vaqtida · ${kpis.lateCount} kechikkan` : 'Bugun darsda',
      icon: CheckCircle2,
      tone: 'neutral',
      onClick: () => navigate('/reception/calls?filter=present'),
    },
    {
      label: 'Kelmaganlar',
      value: String((kpis.unexcusedCount ?? 0) + (kpis.excusedCount ?? 0)),
      sub: `${kpis.unexcusedCount ?? 0} besabab · ${kpis.excusedCount ?? 0} sababli`,
      icon: UserX,
      tone: 'neutral',
      onClick: () => navigate('/reception/calls?filter=unexcused'),
    },
    {
      label: 'Red List',
      value: String(kpis.redListCount ?? redListStudents.length ?? 0),
      sub: "Vazifa bajarmagan va qizil ro'yxat",
      icon: ShieldAlert,
      tone: 'neutral',
      onClick: () => navigate('/reception/students?status=red_list'),
    },
    {
      label: 'Ketish xavfi',
      value: String(kpis.churnRiskCount ?? kpis.riskStudentsCount ?? 0),
      sub: `${kpis.watchlistCount ?? 0} nazoratda`,
      icon: AlertTriangle,
      tone: 'neutral',
      onClick: () => navigate('/reception/students?status=churn_risk'),
    },
    {
      label: 'Qarzdorlar',
      value: String(kpis.debtorsCount ?? 0),
      sub:
        (kpis.totalDebtUzs || 0) > 0
          ? `${Number(kpis.totalDebtUzs).toLocaleString('uz-UZ')} so'm`
          : "Qarzdorlik yo'q",
      icon: Wallet,
      tone: 'neutral',
      onClick: () => navigate('/reception/finance'),
    },
    {
      label: "A'lochilar",
      value: String(kpis.excellentCount ?? 0),
      sub: '85%+ reyting',
      icon: Award,
      tone: 'neutral',
      onClick: () => navigate('/reception/students?status=excellent'),
    },
  ];

  // Strictly monochrome matte icon tiles on the main dashboard (zero bright colors per DESIGN.md)
  const getToneStyle = () => ({
    background: 'var(--bg-secondary)',
    color: 'var(--text-secondary)',
    border: '1px solid var(--border-primary)',
  });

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
      {/* Compact Date Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <p className="text-xs font-medium tabular-nums" style={{ color: 'var(--text-secondary)' }}>
          {data?.weekdayUz
            ? `${data.weekdayUz}, ${data.date} · ${data.tashkentTimeStr || ''}`
            : 'Bugungi holat'}
        </p>
        <button
          type="button"
          onClick={loadData}
          disabled={loading}
          className="h-8 px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 self-start sm:self-auto transition-colors"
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

      {/* 10 Monochrome Matte KPI Cards (including Kelganlar & Kelmaganlar) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
        {kpiCards.map((kpi) => {
          const Icon = kpi.icon;
          const iconTone = getToneStyle(kpi.tone);
          return (
            <button
              key={kpi.label}
              type="button"
              onClick={kpi.onClick}
              className="rounded-2xl p-4 text-left transition-colors"
              style={cardStyle}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium truncate" style={{ color: 'var(--text-secondary)' }}>
                  {kpi.label}
                </span>
                <span
                  className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
                  style={iconTone}
                >
                  <Icon size={15} strokeWidth={1.7} />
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

      {/* App Adoption & Parent Telegram Bot Coverage Strip (real DB stats) */}
      {adoptionSummary && (
        <div
          className="rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3"
          style={cardStyle}
          data-testid="reception-adoption-strip"
        >
          <div className="flex flex-wrap items-center gap-4 text-xs">
            <div className="flex items-center gap-2">
              <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                Ilova o&apos;rnatganlar:
              </span>
              <span className="tabular-nums font-bold" style={{ color: 'var(--accent-primary)' }}>
                {adoptionSummary.studentsAppInstalled}/{adoptionSummary.totalStudents} ({adoptionSummary.studentsAppPct}%)
              </span>
            </div>
            <div className="flex items-center gap-2">
              <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                Ota-ona TG bot ulangan:
              </span>
              <span className="tabular-nums font-bold" style={{ color: '#27a644' }}>
                {adoptionSummary.studentsParentLinked}/{adoptionSummary.totalStudents} ({adoptionSummary.studentsParentPct}%)
              </span>
            </div>
            {adoptionSummary.studentsParentUnlinked > 0 && (
              <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-rose-500/10 text-rose-600 dark:text-rose-400 tabular-nums">
                {adoptionSummary.studentsParentUnlinked} ta ota-ona ulanmagan
              </span>
            )}
          </div>
          <Link
            to="/reception/messages"
            className="text-xs font-semibold inline-flex items-center gap-1"
            style={{ color: 'var(--accent-primary)' }}
          >
            <span>Bot aloqa</span>
            <ArrowRight size={13} />
          </Link>
        </div>
      )}

      {/* Prominent Live Lessons Now + Today's Schedule */}
      <section
        ref={liveSectionRef}
        className="rounded-2xl p-5 space-y-4"
        style={cardStyle}
        data-testid="reception-live-lessons"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Radio
              size={15}
              style={{ color: liveLessonsNow.length > 0 ? 'var(--accent-primary)' : 'var(--text-tertiary)' }}
            />
            <h2 className="text-[15px] font-semibold">
              {liveLessonsNow.length > 0
                ? `Hozirgi jonli darslar (${liveLessonsNow.length})`
                : "Hozir jonli dars yo'q (0)"}
            </h2>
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
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {liveLessonsNow.map((lesson) => (
              <button
                key={`live-${lesson.groupId}`}
                type="button"
                onClick={() => navigate(`/reception/groups?group=${encodeURIComponent(lesson.groupId)}`)}
                className="rounded-xl p-4 text-left flex flex-col justify-between gap-2.5 transition-all cursor-pointer hover:opacity-95"
                style={{
                  background: 'var(--accent-soft)',
                  border: '1px solid var(--accent-primary)',
                }}
              >
                <div className="flex items-start justify-between gap-2 w-full">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-bold truncate" style={{ color: 'var(--text-primary)' }}>
                        {lesson.groupCode}
                      </span>
                      <span
                        className="px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide"
                        style={{ background: 'var(--accent-primary)', color: '#fff' }}
                      >
                        Jonli
                      </span>
                    </div>
                    <div className="text-xs mt-1 truncate" style={{ color: 'var(--text-secondary)' }}>
                      {stripRoleParentheses(lesson.teacherName)}
                    </div>
                  </div>
                  <span className="text-[11px] font-semibold tabular-nums shrink-0 px-2 py-0.5 rounded-md" style={{ background: 'var(--bg-card)', color: 'var(--text-primary)', border: '1px solid var(--border-primary)' }}>
                    {lesson.startTime}–{lesson.endTime}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 text-[11.5px] pt-2 border-t w-full" style={{ borderColor: 'rgba(37, 99, 235, 0.22)', color: 'var(--text-secondary)' }}>
                  <span className="truncate">
                    Xona {lesson.roomNumber || '—'}{lesson.currentUnitCode ? ` · ${lesson.currentUnitCode}` : ''}
                  </span>
                  <span className="font-semibold tabular-nums shrink-0" style={{ color: 'var(--text-primary)' }}>
                    {lesson.studentsCount} talaba
                  </span>
                </div>
              </button>
            ))}
          </div>
        )}

        <div>
          <div
            className="text-[11px] font-semibold uppercase tracking-wider mb-2.5 flex items-center gap-1.5"
            style={{ color: 'var(--text-tertiary)' }}
          >
            <Clock size={12} />
            <span>Bugungi jadval ({todayScheduledLessons.length})</span>
          </div>
          {todayScheduledLessons.length === 0 ? (
            <div className="rounded-xl p-5 text-center text-xs" style={{ ...subRowStyle, color: 'var(--text-secondary)' }}>
              Bugungi jadvalda guruhlar topilmadi.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {todayScheduledLessons.slice(0, 9).map((lesson) => (
                <button
                  key={lesson.groupId}
                  type="button"
                  onClick={() => navigate(`/reception/groups?group=${encodeURIComponent(lesson.groupId)}`)}
                  className="rounded-xl p-3.5 text-left transition-all cursor-pointer hover:border-[var(--accent-primary)]"
                  style={subRowStyle}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold truncate" style={{ color: 'var(--text-primary)' }}>
                      {lesson.groupCode}
                    </span>
                    <span className="text-[11px] font-semibold tabular-nums shrink-0" style={{ color: 'var(--text-secondary)' }}>
                      {lesson.startTime}–{lesson.endTime}
                    </span>
                  </div>
                  <div className="text-xs mt-1 truncate" style={{ color: 'var(--text-secondary)' }}>
                    {stripRoleParentheses(lesson.teacherName)}
                    {lesson.roomNumber && lesson.roomNumber !== '—' ? ` · Xona ${lesson.roomNumber}` : ''}
                    {lesson.currentUnitCode ? ` · ${lesson.currentUnitCode}` : ''}
                  </div>
                  <div className="flex items-center justify-between mt-2.5 pt-2 border-t text-[11px]" style={{ borderColor: 'var(--border-primary)' }}>
                    <span className="tabular-nums font-semibold" style={{ color: 'var(--text-primary)' }}>
                      {lesson.studentsCount} talaba
                    </span>
                    <span
                      className="font-semibold"
                      style={{
                        color:
                          lesson.absentCount > 0
                            ? 'var(--danger)'
                            : lesson.attendanceMarked
                              ? 'var(--accent-primary)'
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

      {/* 2 Operational Columns: Urgent Calls + Unified Red List */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* (1) Urgent Parent Calls */}
        <section className="lg:col-span-6 rounded-2xl p-5 flex flex-col" style={cardStyle}>
          <div className="flex items-center justify-between gap-3 mb-4">
            <h2 className="text-[15px] font-semibold">Qo&apos;ng&apos;iroq navbati</h2>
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
              <CheckCircle2 size={20} className="mx-auto mb-2" style={{ color: 'var(--text-tertiary)' }} />
              <div className="text-sm font-semibold">Bugun besabab kelmaganlar yo&apos;q</div>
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
                      <span className="text-sm font-semibold truncate">{stripRoleParentheses(item.studentName)}</span>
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
                      {item.parent?.primaryName || 'Ota-ona'} ·{' '}
                      <span className="tabular-nums font-medium">
                        {item.parent?.primaryPhone || 'Raqam yo\'q'}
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

        {/* (2) Unified Red List (includes homework non-submitters & manual Red List) */}
        <section className="lg:col-span-6 rounded-2xl p-5 flex flex-col" style={cardStyle}>
          <div className="flex items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="text-[15px] font-semibold">Red List</h2>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                Uyga vazifa bajarmagan va alohida nazoratdagi o&apos;quvchilar
              </p>
            </div>
            <Link
              to="/reception/students?status=red_list"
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
          ) : redListStudents.length === 0 ? (
            <div className="rounded-xl p-7 text-center" style={subRowStyle}>
              <CheckCircle2 size={20} className="mx-auto mb-2" style={{ color: 'var(--text-tertiary)' }} />
              <div className="text-sm font-semibold">Red List bo&apos;sh</div>
            </div>
          ) : (
            <div className="space-y-2.5">
              {redListStudents.slice(0, 6).map((st) => (
                <div
                  key={`${st.studentId}-${st.groupId}`}
                  className="rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                  style={subRowStyle}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold truncate">
                        {stripRoleParentheses(st.studentName || st.fullName)}
                      </span>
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
                    </div>
                    <div className="text-xs mt-1" style={{ color: 'var(--danger)' }}>
                      {st.redListReason ||
                        (st.xavfReasons || st.riskReasons || []).slice(0, 2).join(' · ') ||
                        'Uyga vazifa bajarilmagan'}
                    </div>
                    <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                      Ustoz: {stripRoleParentheses(st.teacherName) || '—'} · {st.parentPhone || '—'}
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
      </div>

      {/* Quick Call Outcome Modal */}
      {callTarget && (
        <div
          className="fixed inset-0 z-[320] bg-black/55 flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setCallTarget(null);
          }}
        >
          <div className="w-full max-w-md rounded-2xl p-5" style={cardStyle}>
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-base font-semibold">Qo&apos;ng&apos;iroq natijasini qayd etish</h3>
                <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                  {stripRoleParentheses(callTarget.studentName)} ({callTarget.groupCode})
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
                <span>Ota-ona raqamiga SMS xabarnoma yuborish</span>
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
