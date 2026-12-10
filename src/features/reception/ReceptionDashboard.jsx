import React, { useEffect, useState, useCallback } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import {
  PhoneCall,
  Radio,
  Headphones,
  CheckCircle2,
  ArrowRight,
  Phone,
  Clock,
  RefreshCw,
  X,
  Loader2,
} from 'lucide-react';
import receptionApi from '../../services/receptionApi';
import { useTheme } from '../../shared/hooks/useTheme';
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
  const { isDark } = useTheme();
  const { toast } = useToast();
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

  const cardClass = isDark
    ? 'bg-[#0E1525] border-white/[0.08] text-slate-100'
    : 'bg-white border-slate-200 text-slate-900';
  const muted = isDark ? 'text-slate-400' : 'text-slate-600';
  const subRowBg = isDark
    ? 'bg-[#060A14] border-white/[0.07]'
    : 'bg-slate-50 border-slate-200/80';

  const kpis = data?.kpis || {};
  const urgentCalls = Array.isArray(data?.urgentCalls) ? data.urgentCalls.slice(0, 6) : [];
  const liveLessons = Array.isArray(data?.liveLessons) ? data.liveLessons : [];

  return (
    <div className="space-y-6" data-testid="reception-dashboard">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-[-0.02em]">
            Boshqaruv markazi
          </h1>
          <p className={`text-sm mt-0.5 ${muted}`}>
            {data?.weekdayUz ? `${data.weekdayUz}, ${data.date}` : 'Bugungi jonli holat'}
          </p>
        </div>
        <button
          type="button"
          onClick={loadData}
          disabled={loading}
          className={`h-9 px-3.5 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 self-start sm:self-auto transition-colors ${
            isDark
              ? 'border-white/[0.1] text-slate-200 hover:bg-white/[0.05]'
              : 'border-slate-200 text-slate-700 hover:bg-slate-100'
          }`}
        >
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          <span>Yangilash</span>
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-500 px-4 py-3 text-sm">
          {error}
        </div>
      )}

      {/* 4 KPI cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        {[
          {
            label: 'Bugungi davomat',
            value: `${kpis.attendancePct ?? 100}%`,
            sub: `${kpis.totalStudents ?? 0} nafar faol o'quvchi`,
            icon: CheckCircle2,
            tone: 'text-emerald-500 bg-emerald-500/10',
          },
          {
            label: "Besabab / Qo'ng'iroq",
            value: String(kpis.unexcusedCount ?? 0),
            sub: `${kpis.needsCallCount ?? 0} ta qo'ng'iroq kutmoqda`,
            icon: PhoneCall,
            tone: 'text-rose-500 bg-rose-500/10',
          },
          {
            label: 'Jonli darslar',
            value: String(kpis.liveLessonsCount ?? 0),
            sub: `${kpis.totalGroups ?? 0} ta faol guruh`,
            icon: Radio,
            tone: 'text-blue-500 bg-blue-500/10',
          },
          {
            label: 'Ochiq shikoyat & Support',
            value: String(kpis.openTicketsCount ?? 0),
            sub: `${kpis.openComplaintsCount ?? 0} shikoyat · ${kpis.openSupportCount ?? 0} support`,
            icon: Headphones,
            tone: 'text-amber-500 bg-amber-500/10',
          },
        ].map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div key={kpi.label} className={`rounded-2xl border p-4 sm:p-5 ${cardClass}`}>
              <div className="flex items-center justify-between gap-2">
                <span className={`text-xs font-medium ${muted}`}>{kpi.label}</span>
                <span className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${kpi.tone}`}>
                  <Icon size={16} strokeWidth={1.75} />
                </span>
              </div>
              <div className="mt-3 text-2xl sm:text-3xl font-bold tabular-nums tracking-[-0.02em]">
                {kpi.value}
              </div>
              <div className={`mt-1 text-xs ${muted}`}>{kpi.sub}</div>
            </div>
          );
        })}
      </div>

      {/* 2 Live Blocks */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* (a) Urgent parent calls queue */}
        <section className={`lg:col-span-6 rounded-2xl border p-5 flex flex-col ${cardClass}`}>
          <div className="flex items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="text-base font-semibold">Tezkor qo&apos;ng&apos;iroq navbati</h2>
              <p className={`text-xs mt-0.5 ${muted}`}>
                Bugun besabab kelmagan o&apos;quvchilar va ota-ona raqamlari
              </p>
            </div>
            <Link
              to="/reception/calls"
              className="text-xs font-semibold text-blue-500 hover:text-blue-400 inline-flex items-center gap-1 shrink-0"
            >
              <span>Barchasi</span>
              <ArrowRight size={14} />
            </Link>
          </div>

          {loading && !data ? (
            <div className={`py-10 text-center text-sm ${muted}`}>Yuklanmoqda...</div>
          ) : urgentCalls.length === 0 ? (
            <div className={`rounded-xl border p-8 text-center ${subRowBg}`}>
              <CheckCircle2 size={24} className="mx-auto text-emerald-500 mb-2" />
              <div className="text-sm font-semibold">Hozircha besabab kelmaganlar yo&apos;q</div>
              <p className={`text-xs mt-1 ${muted}`}>
                Ustozlar davomat belgilashi bilan qo&apos;ng&apos;iroq navbati avtomatik shu yerda paydo bo&apos;ladi.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {urgentCalls.map((item, idx) => (
                <div
                  key={item.id || `${item.groupId || 'g'}-${item.studentId || idx}`}
                  className={`rounded-xl border p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${subRowBg}`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold truncate">{item.studentName}</span>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[11px] font-medium ${
                          isDark ? 'bg-white/[0.06] text-slate-300' : 'bg-slate-200/80 text-slate-700'
                        }`}
                      >
                        {item.groupCode}
                      </span>
                    </div>
                    <div className={`text-xs mt-1 ${muted}`}>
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
                        className={`h-8 px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1 ${
                          isDark
                            ? 'border-white/[0.1] text-slate-200 hover:bg-white/[0.06]'
                            : 'border-slate-200 text-slate-700 hover:bg-slate-100'
                        }`}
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
                      className="h-8 px-3 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold transition-colors"
                    >
                      Qayd etish
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* (b) Live lessons & teachers status */}
        <section className={`lg:col-span-6 rounded-2xl border p-5 flex flex-col ${cardClass}`}>
          <div className="flex items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="text-base font-semibold">Jonli darslar &amp; Ustozlar holati</h2>
              <p className={`text-xs mt-0.5 ${muted}`}>
                Faol guruhlar jadvali va davomat holati
              </p>
            </div>
            <Link
              to="/reception/groups"
              className="text-xs font-semibold text-blue-500 hover:text-blue-400 inline-flex items-center gap-1 shrink-0"
            >
              <span>Guruhlar</span>
              <ArrowRight size={14} />
            </Link>
          </div>

          {loading && !data ? (
            <div className={`py-10 text-center text-sm ${muted}`}>Yuklanmoqda...</div>
          ) : liveLessons.length === 0 ? (
            <div className={`rounded-xl border p-8 text-center ${subRowBg}`}>
              <Clock size={22} className={`mx-auto mb-2 ${muted}`} />
              <div className="text-sm font-semibold">Hozircha faol guruhlar yo&apos;q</div>
            </div>
          ) : (
            <div className="space-y-2.5">
              {liveLessons.slice(0, 7).map((lesson) => (
                <div
                  key={lesson.groupId}
                  className={`rounded-xl border p-3.5 flex items-center justify-between gap-3 ${subRowBg}`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold">{lesson.groupCode}</span>
                      {lesson.isLiveNow && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-500 text-[11px] font-semibold">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                          Jonli
                        </span>
                      )}
                      <span className={`text-xs ${muted}`}>{lesson.level}</span>
                    </div>
                    <div className={`text-xs mt-1 ${muted}`}>
                      Ustoz: {lesson.teacherName} · Xona {lesson.roomNumber} ·{' '}
                      <span className="tabular-nums">
                        {lesson.startTime}–{lesson.endTime}
                      </span>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-xs font-semibold tabular-nums">
                      {lesson.studentsCount} o&apos;quvchi
                    </div>
                    <div
                      className={`text-[11px] mt-0.5 ${
                        lesson.absentCount > 0
                          ? 'text-rose-500 font-medium'
                          : lesson.attendanceMarked
                            ? 'text-emerald-500'
                            : muted
                      }`}
                    >
                      {lesson.absentCount > 0
                        ? `${lesson.absentCount} besabab`
                        : lesson.attendanceMarked
                          ? 'Davomat belgilangan'
                          : 'Kutilmoqda'}
                    </div>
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
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setCallTarget(null);
          }}
        >
          <div className={`w-full max-w-md rounded-2xl border p-5 ${cardClass}`}>
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-base font-semibold">Qo&apos;ng&apos;iroq natijasini qayd etish</h3>
                <p className={`text-xs mt-0.5 ${muted}`}>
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
                <Select
                  value={outcome}
                  onChange={setOutcome}
                  options={OUTCOME_OPTIONS}
                  fullWidth
                />
              </div>

              {outcome === 'excused' && (
                <div>
                  <label className="block text-xs font-medium mb-1.5">Sabab izohi</label>
                  <input
                    type="text"
                    value={excuseReason}
                    onChange={(e) => setExcuseReason(e.target.value)}
                    placeholder="Masalan: Shifokorga borgan, oilaviy sabab"
                    className={`w-full h-10 px-3 rounded-xl border text-sm ${
                      isDark
                        ? 'bg-[#060A14] border-white/[0.1] text-white'
                        : 'bg-slate-50 border-slate-200 text-slate-900'
                    }`}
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
                  className={`w-full p-3 rounded-xl border text-sm ${
                    isDark
                      ? 'bg-[#060A14] border-white/[0.1] text-white'
                      : 'bg-slate-50 border-slate-200 text-slate-900'
                  }`}
                />
              </div>

              <label className="flex items-center gap-2.5 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={sendSms}
                  onChange={(e) => setSendSms(e.target.checked)}
                  className="rounded border-slate-400"
                />
                <span>Ota-ona raqamiga SMS xabarnoma ham yuborish</span>
              </label>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCallTarget(null)}
                  className={`h-9 px-4 rounded-xl border text-xs font-medium ${
                    isDark ? 'border-white/[0.1] text-slate-300' : 'border-slate-200 text-slate-700'
                  }`}
                >
                  Bekor qilish
                </button>
                <button
                  type="submit"
                  disabled={savingCall}
                  className="h-9 px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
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
