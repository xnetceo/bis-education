import React, { useEffect, useState, useCallback } from 'react';
import { useOutletContext } from 'react-router-dom';
import {
  Phone,
  Copy,
  Check,
  X,
  Loader2,
  Calendar,
  PhoneCall,
} from 'lucide-react';
import receptionApi from '../../services/receptionApi';
import { useTheme } from '../../shared/hooks/useTheme';
import { useToast } from '../../shared/hooks/useToast';
import Select from '../../shared/components/ui/Select';

const FILTER_TABS = [
  { id: 'unexcused', label: 'Besabab (gaplashish kerak)' },
  { id: 'excused', label: 'Sababli' },
  { id: 'late', label: 'Kechikkan' },
  { id: 'present', label: 'Kelganlar' },
  { id: 'all', label: 'Barchasi' },
];

const OUTCOME_OPTIONS = [
  { value: 'excused', label: 'Sababli qilish (izoh bilan)' },
  { value: 'warned', label: 'Ogohlantirildi' },
  { value: 'no_answer', label: "Ko'tarmadi" },
  { value: 'will_attend_next', label: 'Keyingi darsga keladi' },
  { value: 'risk_dropout', label: 'Ketib qolish xavfi' },
  { value: 'resolved', label: 'Hal qilindi' },
];

const STATUS_BADGE = {
  absent: { label: 'Besabab', cls: 'bg-rose-500/15 text-rose-500' },
  excused: { label: 'Sababli', cls: 'bg-amber-500/15 text-amber-500' },
  late: { label: 'Kechikkan', cls: 'bg-sky-500/15 text-sky-500' },
  present: { label: 'Kelgan', cls: 'bg-emerald-500/15 text-emerald-500' },
  unmarked: { label: 'Belgilanmagan', cls: 'bg-slate-500/15 text-slate-400' },
};

export default function ReceptionAttendanceCalls() {
  const { isDark } = useTheme();
  const { toast } = useToast();
  const outlet = useOutletContext() || {};

  const [date, setDate] = useState('');
  const [filter, setFilter] = useState('unexcused');
  const [items, setItems] = useState([]);
  const [counts, setCounts] = useState({});
  const [loading, setLoading] = useState(true);
  const [copiedId, setCopiedId] = useState('');

  // Modal state
  const [selected, setSelected] = useState(null);
  const [outcome, setOutcome] = useState('excused');
  const [excuseReason, setExcuseReason] = useState('');
  const [notes, setNotes] = useState('');
  const [sendSms, setSendSms] = useState(false);
  const [saving, setSaving] = useState(false);

  const loadRows = useCallback(async () => {
    setLoading(true);
    try {
      const res = await receptionApi.getAttendanceCalls({ date: date || undefined, filter });
      setItems(Array.isArray(res.items) ? res.items : []);
      setCounts(res.counts || {});
      if (!date && res.date) setDate(res.date);
    } catch (err) {
      toast.error(err?.message || "Qo'ng'iroq navbatini yuklab bo'lmadi.");
    } finally {
      setLoading(false);
    }
  }, [date, filter, toast]);

  useEffect(() => {
    loadRows();
  }, [loadRows, outlet.refreshTick]);

  const copyPhone = async (phone, key) => {
    if (!phone) return;
    try {
      await navigator.clipboard?.writeText(phone);
      setCopiedId(key);
      setTimeout(() => setCopiedId(''), 1800);
    } catch {
      // ignore
    }
  };

  const handleSubmitCall = async (e) => {
    e.preventDefault();
    if (!selected) return;
    setSaving(true);
    try {
      await receptionApi.logCall({
        studentId: selected.studentId,
        groupId: selected.groupId,
        lessonDate: date || selected.date,
        outcome,
        excuseReason,
        notes,
        sendSms,
        calledPhone: selected.parent?.primaryPhone,
        parentName: selected.parent?.primaryName,
      });
      toast.success("Qo'ng'iroq natijasi saqlandi", { force: true });
      setSelected(null);
      setExcuseReason('');
      setNotes('');
      setSendSms(false);
      await loadRows();
      outlet.triggerRefresh?.();
    } catch (err) {
      toast.error(err?.message || "Saqlashda xatolik yuz berdi.");
    } finally {
      setSaving(false);
    }
  };

  const cardClass = isDark
    ? 'bg-[#0E1525] border-white/[0.08] text-slate-100'
    : 'bg-white border-slate-200 text-slate-900';
  const muted = isDark ? 'text-slate-400' : 'text-slate-600';

  return (
    <div className="space-y-5" data-testid="reception-attendance-calls">
      {/* Header + Date picker */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-[-0.02em]">
            Qo&apos;ng&apos;iroq navbati va Davomat
          </h1>
          <p className={`text-sm mt-0.5 ${muted}`}>
            Besabab kelmaganlar bo&apos;yicha ota-onalar bilan bog&apos;lanish va sababli qilish
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex items-center">
            <Calendar size={14} className={`absolute left-3 pointer-events-none ${muted}`} />
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              aria-label="Sana tanlash"
              className={`h-9 pl-9 pr-3 rounded-xl border text-xs font-medium tabular-nums ${
                isDark
                  ? 'bg-[#0E1525] border-white/[0.1] text-white'
                  : 'bg-white border-slate-200 text-slate-900'
              }`}
            />
          </div>
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {FILTER_TABS.map((tab) => {
          const active = filter === tab.id;
          const cnt = counts[tab.id];
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`h-9 px-3.5 rounded-xl border text-xs font-semibold whitespace-nowrap inline-flex items-center gap-2 transition-colors shrink-0 ${
                active
                  ? 'bg-[#2563EB] border-[#2563EB] text-white'
                  : isDark
                    ? 'bg-[#0E1525] border-white/[0.08] text-slate-300 hover:bg-white/[0.05]'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <span>{tab.label}</span>
              {cnt !== undefined && (
                <span
                  className={`px-1.5 py-0.5 rounded-md text-[11px] tabular-nums ${
                    active
                      ? 'bg-white/20 text-white'
                      : isDark
                        ? 'bg-white/[0.06] text-slate-300'
                        : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {cnt}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Table / Cards */}
      <div className={`rounded-2xl border overflow-hidden ${cardClass}`}>
        {loading ? (
          <div className={`p-10 text-center text-sm ${muted}`}>Yuklanmoqda...</div>
        ) : items.length === 0 ? (
          <div className="p-10 text-center">
            <PhoneCall size={24} className={`mx-auto mb-2 ${muted}`} />
            <div className="text-sm font-semibold">Ushbu filtr bo&apos;yicha yozuvlar topilmadi</div>
            <p className={`text-xs mt-1 ${muted}`}>Boshqa sana yoki filtrni tanlab ko&apos;ring.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[760px]">
              <thead>
                <tr
                  className={`border-b text-[11px] font-semibold uppercase tracking-wider ${
                    isDark
                      ? 'border-white/[0.08] text-slate-400 bg-[#060A14]/60'
                      : 'border-slate-200 text-slate-500 bg-slate-50'
                  }`}
                >
                  <th className="py-3 px-4">O&apos;quvchi</th>
                  <th className="py-3 px-4">Guruh / Ustoz</th>
                  <th className="py-3 px-4">Holat</th>
                  <th className="py-3 px-4">Ota-ona aloqasi</th>
                  <th className="py-3 px-4">Oxirgi qo&apos;ng&apos;iroq</th>
                  <th className="py-3 px-4 text-right">Amal</th>
                </tr>
              </thead>
              <tbody className={`divide-y ${isDark ? 'divide-white/[0.06]' : 'divide-slate-200/80'}`}>
                {items.map((row) => {
                  const st = STATUS_BADGE[row.status] || STATUS_BADGE.unmarked;
                  return (
                    <tr
                      key={row.id}
                      className={isDark ? 'hover:bg-white/[0.02]' : 'hover:bg-slate-50/70'}
                    >
                      <td className="py-3.5 px-4">
                        <div className="text-sm font-semibold">{row.studentName}</div>
                        <div className={`text-xs tabular-nums ${muted}`}>{row.studentCode}</div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="text-sm font-medium">{row.groupCode}</div>
                        <div className={`text-xs ${muted}`}>{row.teacherName}</div>
                      </td>
                      <td className="py-3.5 px-4">
                        <span className={`inline-flex px-2 py-0.5 rounded-md text-xs font-semibold ${st.cls}`}>
                          {st.label}
                        </span>
                        {row.reason && (
                          <div className={`text-xs mt-1 max-w-[200px] truncate ${muted}`}>
                            {row.reason}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="text-xs font-medium">{row.parent?.primaryName || 'Ota-ona'}</div>
                        {row.parent?.primaryPhone ? (
                          <div className="mt-1 flex items-center gap-1.5">
                            <a
                              href={`tel:${row.parent.primaryPhone}`}
                              className="inline-flex items-center gap-1 text-xs font-medium text-blue-500 hover:underline tabular-nums"
                            >
                              <Phone size={12} />
                              <span>{row.parent.primaryPhone}</span>
                            </a>
                            <button
                              type="button"
                              onClick={() => copyPhone(row.parent.primaryPhone, row.id)}
                              aria-label="Raqamni nusxalash"
                              className={`p-1 rounded-md ${
                                isDark ? 'hover:bg-white/[0.08]' : 'hover:bg-slate-200/70'
                              }`}
                            >
                              {copiedId === row.id ? (
                                <Check size={12} className="text-emerald-500" />
                              ) : (
                                <Copy size={12} className={muted} />
                              )}
                            </button>
                          </div>
                        ) : (
                          <span className={`text-xs ${muted}`}>Raqam kiritilmagan</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        {row.lastCall ? (
                          <div className="text-xs">
                            <div className="font-medium">{row.lastCall.outcome}</div>
                            <div className={muted}>
                              {row.lastCall.excuseReason || row.lastCall.notes || row.lastCall.lessonDate}
                            </div>
                          </div>
                        ) : (
                          <span className={`text-xs ${muted}`}>Qo&apos;ng&apos;iroq qilinmagan</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setSelected(row);
                            setOutcome(row.status === 'absent' ? 'excused' : 'resolved');
                            setExcuseReason(row.reason || '');
                            setNotes('');
                            setSendSms(false);
                          }}
                          className="h-8 px-3 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold transition-colors"
                        >
                          Qo&apos;ng&apos;iroqni qayd etish
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Log Call Modal */}
      {selected && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelected(null);
          }}
        >
          <div className={`w-full max-w-md rounded-2xl border p-5 ${cardClass}`}>
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-base font-semibold">Qo&apos;ng&apos;iroq natijasi</h2>
                <p className={`text-xs mt-0.5 ${muted}`}>
                  {selected.studentName} · {selected.groupCode}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="w-8 h-8 rounded-lg flex items-center justify-center"
                aria-label="Yopish"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSubmitCall} className="space-y-4">
              <div>
                <label className="block text-xs font-medium mb-1.5">Qo&apos;ng&apos;iroq natijasi</label>
                <Select
                  value={outcome}
                  onChange={setOutcome}
                  options={OUTCOME_OPTIONS}
                  fullWidth
                />
              </div>

              <div>
                <label className="block text-xs font-medium mb-1.5">Sabab / Izoh</label>
                <input
                  type="text"
                  value={excuseReason}
                  onChange={(e) => setExcuseReason(e.target.value)}
                  placeholder="Masalan: Betob, ota-onasi ruxsat so'radi"
                  className={`w-full h-10 px-3 rounded-xl border text-sm ${
                    isDark
                      ? 'bg-[#060A14] border-white/[0.1] text-white'
                      : 'bg-slate-50 border-slate-200 text-slate-900'
                  }`}
                />
              </div>

              <div>
                <label className="block text-xs font-medium mb-1.5">Qo&apos;shimcha qayd</label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Keyingi qadam yoki kelishuv..."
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
                />
                <span>Ota-onaga SMS xabarnoma yuborish</span>
              </label>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  className={`h-9 px-4 rounded-xl border text-xs font-medium ${
                    isDark ? 'border-white/[0.1] text-slate-300' : 'border-slate-200 text-slate-700'
                  }`}
                >
                  Bekor qilish
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="h-9 px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
                >
                  {saving && <Loader2 size={14} className="animate-spin" />}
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
