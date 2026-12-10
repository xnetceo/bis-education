import React, { useEffect, useState, useCallback } from 'react';
import {
  Headphones,
  Plus,
  CheckCircle2,
  AlertTriangle,
  Clock,
  TrendingUp,
  X,
  Loader2,
} from 'lucide-react';
import supportApi from '../../services/supportApi';
import { useTheme } from '../../shared/hooks/useTheme';
import { useToast } from '../../shared/hooks/useToast';
import Select from '../../shared/components/ui/Select';

const COMPLETION_STATUS_OPTIONS = [
  { value: 'completed', label: 'Yakunlandi (Dars o\'tildi)' },
  { value: 'no_show', label: 'Kelmadi (Receptionga ogohlantirish)' },
  { value: 'cancelled', label: 'Bekor qilindi' },
];

export default function SupportWorkspaceScreen() {
  const { isDark } = useTheme();
  const { toast } = useToast();

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('active'); // 'active' | 'completed' | 'all'

  // Complete modal
  const [completeTarget, setCompleteTarget] = useState(null);
  const [compStatus, setCompStatus] = useState('completed');
  const [masteryPct, setMasteryPct] = useState('85');
  const [outcomeNotes, setOutcomeNotes] = useState('');
  const [savingComplete, setSavingComplete] = useState(false);

  // Create modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newForm, setNewForm] = useState({
    studentId: '',
    slotDate: '',
    slotTime: '15:00',
    roomNumber: 'Support xonasi',
    weakTopic: '',
  });
  const [creating, setCreating] = useState(false);

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    try {
      const res = await supportApi.getWorkspace();
      setData(res);
    } catch (err) {
      toast.error(err?.message || "Support xonasini yuklab bo'lmadi.");
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  const handleComplete = async (e) => {
    e.preventDefault();
    if (!completeTarget) return;
    setSavingComplete(true);
    try {
      const res = await supportApi.completeSlot(completeTarget.id, {
        status: compStatus,
        masteryAfterPct: compStatus === 'completed' ? Number(masteryPct) : undefined,
        outcomeNotes,
      });
      toast.success(res.message || 'Natija saqlandi', { force: true });
      setCompleteTarget(null);
      setOutcomeNotes('');
      await loadWorkspace();
    } catch (err) {
      toast.error(err?.message || 'Natijani saqlashda xatolik.');
    } finally {
      setSavingComplete(false);
    }
  };

  const handleCreateSlot = async (e) => {
    e.preventDefault();
    if (!newForm.studentId) {
      toast.error("O'quvchini tanlang.");
      return;
    }
    setCreating(true);
    try {
      const res = await supportApi.createSlot(newForm);
      toast.success(res.message || "Support yozuvi qo'shildi", { force: true });
      setCreateOpen(false);
      setNewForm({
        studentId: '',
        slotDate: '',
        slotTime: '15:00',
        roomNumber: 'Support xonasi',
        weakTopic: '',
      });
      await loadWorkspace();
    } catch (err) {
      toast.error(err?.message || "Yozuv yaratishda xatolik.");
    } finally {
      setCreating(false);
    }
  };

  const kpis = data?.kpis || {};
  const allSlots = Array.isArray(data?.slots) ? data.slots : [];
  const students = Array.isArray(data?.students) ? data.students : [];

  const filteredSlots = allSlots.filter((s) => {
    if (filter === 'active') return s.status === 'booked' || s.status === 'scheduled';
    if (filter === 'completed') return s.status === 'completed';
    return true;
  });

  const cardClass = isDark
    ? 'bg-[#0E1525] border-white/[0.08] text-slate-100'
    : 'bg-white border-slate-200 text-slate-900';
  const muted = isDark ? 'text-slate-400' : 'text-slate-600';
  const subBg = isDark ? 'bg-[#060A14] border-white/[0.08]' : 'bg-slate-50 border-slate-200';
  const inputCls = isDark
    ? 'bg-[#060A14] border-white/[0.1] text-white'
    : 'bg-slate-50 border-slate-200 text-slate-900';

  const studentOptions = students.map((s) => ({
    value: s.id,
    label: `${s.name}${s.groupCode ? ` (${s.groupCode})` : ''}`,
  }));

  return (
    <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-6" data-testid="support-workspace-screen">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-[-0.02em]">Support xonasi</h1>
          <p className={`text-sm mt-0.5 ${muted}`}>
            Individual qo&apos;shimcha darslar navbati, natijalarni qayd etish va asosiy ustozga hisobot
          </p>
        </div>
        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="h-9 px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold inline-flex items-center gap-1.5 self-start sm:self-auto"
        >
          <Plus size={15} strokeWidth={2.2} />
          <span>Yangi Support yozuvi</span>
        </button>
      </div>

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        {[
          { label: 'Bugungi darslar', value: String(kpis.todayTotal ?? 0), icon: Clock, tone: 'text-blue-500 bg-blue-500/10' },
          { label: 'Faol navbat', value: String(kpis.activeQueueCount ?? 0), icon: Headphones, tone: 'text-amber-500 bg-amber-500/10' },
          { label: 'Yakunlangan', value: String(kpis.completedCount ?? 0), icon: CheckCircle2, tone: 'text-emerald-500 bg-emerald-500/10' },
          { label: "O'rtacha o'zlashtirish", value: `${kpis.avgMasteryPct ?? 0}%`, icon: TrendingUp, tone: 'text-sky-500 bg-sky-500/10' },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <div key={item.label} className={`rounded-2xl border p-4 sm:p-5 ${cardClass}`}>
              <div className="flex items-center justify-between">
                <span className={`text-xs font-medium ${muted}`}>{item.label}</span>
                <span className={`w-8 h-8 rounded-lg flex items-center justify-center ${item.tone}`}>
                  <Icon size={16} />
                </span>
              </div>
              <div className="mt-3 text-2xl font-bold tabular-nums">{item.value}</div>
            </div>
          );
        })}
      </div>

      {/* Filter Tabs */}
      <div className="flex items-center gap-2">
        {[
          { id: 'active', label: 'Faol navbat' },
          { id: 'completed', label: 'Yakunlangan' },
          { id: 'all', label: 'Barchasi' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setFilter(t.id)}
            className={`h-9 px-4 rounded-xl border text-xs font-semibold transition-colors ${
              filter === t.id
                ? 'bg-[#2563EB] border-[#2563EB] text-white'
                : isDark
                  ? 'bg-[#0E1525] border-white/[0.08] text-slate-300'
                  : 'bg-white border-slate-200 text-slate-700'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Queue List */}
      <div className={`rounded-2xl border overflow-hidden ${cardClass}`}>
        {loading ? (
          <div className={`p-10 text-center text-sm ${muted}`}>Yuklanmoqda...</div>
        ) : filteredSlots.length === 0 ? (
          <div className="p-10 text-center">
            <Headphones size={26} className={`mx-auto mb-2 ${muted}`} />
            <div className="text-sm font-semibold">Ushbu bo&apos;limda yozuvlar yo&apos;q</div>
          </div>
        ) : (
          <div className="divide-y divide-white/[0.06]">
            {filteredSlots.map((slot) => (
              <div
                key={slot.id}
                className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-semibold">{slot.studentName}</span>
                    <span className={`px-2 py-0.5 rounded-md text-[11px] font-medium ${subBg}`}>
                      {slot.groupCode}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                        slot.status === 'completed'
                          ? 'bg-emerald-500/15 text-emerald-500'
                          : slot.status === 'no_show'
                            ? 'bg-rose-500/15 text-rose-500'
                            : 'bg-blue-500/15 text-blue-500'
                      }`}
                    >
                      {slot.status === 'completed'
                        ? 'Yakunlangan'
                        : slot.status === 'no_show'
                          ? 'Kelmadi'
                          : 'Kutilmoqda'}
                    </span>
                  </div>
                  <div className={`text-xs ${muted}`}>
                    {slot.slotDate} · {slot.slotTime} · {slot.roomNumber} · Asosiy ustoz: {slot.mainTeacherName}
                  </div>
                  <div className="text-xs font-medium">Mavzu: {slot.weakTopic || 'Umumiy takrorlash'}</div>
                  {slot.outcomeNotes && (
                    <div className="text-xs text-emerald-500">
                      Xulosa: {slot.outcomeNotes}
                      {slot.masteryAfterPct !== null ? ` (${slot.masteryAfterPct}%)` : ''}
                    </div>
                  )}
                </div>

                {(slot.status === 'booked' || slot.status === 'scheduled') && (
                  <button
                    type="button"
                    onClick={() => {
                      setCompleteTarget(slot);
                      setCompStatus('completed');
                      setMasteryPct('85');
                      setOutcomeNotes('');
                    }}
                    className="h-9 px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold shrink-0"
                  >
                    Darsni yakunlash
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Complete Slot Modal */}
      {completeTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setCompleteTarget(null);
          }}
        >
          <div className={`w-full max-w-md rounded-2xl border p-5 ${cardClass}`}>
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-base font-semibold">Support darsini yakunlash</h2>
                <p className={`text-xs mt-0.5 ${muted}`}>
                  {completeTarget.studentName} · {completeTarget.weakTopic}
                </p>
              </div>
              <button type="button" onClick={() => setCompleteTarget(null)} aria-label="Yopish">
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleComplete} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium mb-1">Natija holati</label>
                <Select
                  value={compStatus}
                  onChange={setCompStatus}
                  options={COMPLETION_STATUS_OPTIONS}
                  fullWidth
                />
              </div>

              {compStatus === 'completed' && (
                <div>
                  <label className="block text-xs font-medium mb-1">
                    O&apos;zlashtirish darajasi (%)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    value={masteryPct}
                    onChange={(e) => setMasteryPct(e.target.value)}
                    className={`w-full h-10 px-3 rounded-xl border text-sm tabular-nums ${inputCls}`}
                  />
                </div>
              )}

              {compStatus === 'no_show' && (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-500 flex items-start gap-2">
                  <AlertTriangle size={15} className="shrink-0 mt-0.5" />
                  <span>
                    &quot;Kelmadi&quot; belgilanganda avtomatik ravishda Reception qo&apos;ng&apos;iroq navbatiga ogohlantirish yuboriladi.
                  </span>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium mb-1">Ustoz izohi</label>
                <textarea
                  rows={3}
                  value={outcomeNotes}
                  onChange={(e) => setOutcomeNotes(e.target.value)}
                  placeholder="O'quvchi qaysi qismni yaxshi tushundi va nimaga e'tibor berish kerak..."
                  className={`w-full p-3 rounded-xl border text-sm ${inputCls}`}
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCompleteTarget(null)}
                  className={`h-9 px-4 rounded-xl border text-xs font-medium ${
                    isDark ? 'border-white/[0.1] text-slate-300' : 'border-slate-200 text-slate-700'
                  }`}
                >
                  Bekor qilish
                </button>
                <button
                  type="submit"
                  disabled={savingComplete}
                  className="h-9 px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  {savingComplete && <Loader2 size={14} className="animate-spin" />}
                  <span>Saqlash</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Create New Support Slot Modal */}
      {createOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setCreateOpen(false);
          }}
        >
          <div className={`w-full max-w-md rounded-2xl border p-5 ${cardClass}`}>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-semibold">Yangi Support yozuvi</h2>
              <button type="button" onClick={() => setCreateOpen(false)} aria-label="Yopish">
                <X size={16} />
              </button>
            </div>
            <form onSubmit={handleCreateSlot} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium mb-1">O&apos;quvchi *</label>
                <Select
                  value={newForm.studentId}
                  onChange={(v) => setNewForm({ ...newForm, studentId: v })}
                  options={studentOptions}
                  placeholder="O'quvchini tanlang..."
                  searchable
                  fullWidth
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Sana</label>
                  <input
                    type="date"
                    value={newForm.slotDate}
                    onChange={(e) => setNewForm({ ...newForm, slotDate: e.target.value })}
                    className={`w-full h-10 px-3 rounded-xl border text-sm ${inputCls}`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Vaqt</label>
                  <input
                    type="time"
                    value={newForm.slotTime}
                    onChange={(e) => setNewForm({ ...newForm, slotTime: e.target.value })}
                    className={`w-full h-10 px-3 rounded-xl border text-sm ${inputCls}`}
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Xona</label>
                <input
                  type="text"
                  value={newForm.roomNumber}
                  onChange={(e) => setNewForm({ ...newForm, roomNumber: e.target.value })}
                  className={`w-full h-10 px-3 rounded-xl border text-sm ${inputCls}`}
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Mavzu</label>
                <input
                  type="text"
                  value={newForm.weakTopic}
                  onChange={(e) => setNewForm({ ...newForm, weakTopic: e.target.value })}
                  placeholder="Masalan: Reading matching headings"
                  className={`w-full h-10 px-3 rounded-xl border text-sm ${inputCls}`}
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className={`h-9 px-4 rounded-xl border text-xs font-medium ${
                    isDark ? 'border-white/[0.1] text-slate-300' : 'border-slate-200 text-slate-700'
                  }`}
                >
                  Bekor qilish
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="h-9 px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  {creating && <Loader2 size={14} className="animate-spin" />}
                  <span>Qo&apos;shish</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
