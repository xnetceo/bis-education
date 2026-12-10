import React, { useEffect, useState, useCallback } from 'react';
import { Headphones, Plus, Loader2, CheckCircle2, Calendar } from 'lucide-react';
import studentApi from '../../services/studentApi';
import { useTheme } from '../../shared/hooks/useTheme';
import { useToast } from '../../shared/hooks/useToast';
import Select from '../../shared/components/ui/Select';

export default function StudentSupportScreen() {
  const { isDark } = useTheme();
  const { toast } = useToast();

  const [slots, setSlots] = useState([]);
  const [teachers, setTeachers] = useState([]);
  const [loading, setLoading] = useState(true);

  const [weakTopic, setWeakTopic] = useState('');
  const [slotDate, setSlotDate] = useState('');
  const [slotTime, setSlotTime] = useState('15:00');
  const [supportTeacherId, setSupportTeacherId] = useState('');
  const [booking, setBooking] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await studentApi.getSupport();
      setSlots(Array.isArray(res.items) ? res.items : []);
      setTeachers(Array.isArray(res.supportTeachers) ? res.supportTeachers : []);
      if (!supportTeacherId && res.defaultSupportTeacherId) {
        setSupportTeacherId(res.defaultSupportTeacherId);
      }
    } catch (err) {
      toast.error(err?.message || "Support ma'lumotlarini yuklab bo'lmadi.");
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleBook = async (e) => {
    e.preventDefault();
    if (weakTopic.trim().length < 3) {
      toast.error("Yordam kerak bo'lgan mavzu yoki savolingizni yozing.");
      return;
    }
    setBooking(true);
    try {
      const res = await studentApi.bookSupport({
        weakTopic: weakTopic.trim(),
        slotDate: slotDate || undefined,
        slotTime,
        supportTeacherId: supportTeacherId || undefined,
      });
      toast.success(res.message || 'Support darsiga yozildingiz', { force: true });
      setWeakTopic('');
      await loadData();
    } catch (err) {
      toast.error(err?.message || "Yozilishda xatolik yuz berdi.");
    } finally {
      setBooking(false);
    }
  };

  const cardClass = isDark
    ? 'bg-[#0E1525] border-white/[0.08] text-slate-100'
    : 'bg-white border-slate-200 text-slate-900';
  const muted = isDark ? 'text-slate-400' : 'text-slate-600';
  const subBg = isDark ? 'bg-[#060A14] border-white/[0.08]' : 'bg-slate-50 border-slate-200';
  const inputCls = isDark
    ? 'bg-[#060A14] border-white/[0.1] text-white placeholder:text-slate-400'
    : 'bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-500';

  const teacherOptions = [
    { value: '', label: 'Avtomatik biriktirish' },
    ...teachers.map((t) => ({ value: t.id, label: t.name })),
  ];

  return (
    <div className="space-y-6" data-testid="student-support-screen">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold tracking-[-0.02em]">Support Teacher</h1>
        <p className={`text-sm mt-0.5 ${muted}`}>
          Tushunmagan mavzular bo&apos;yicha qo&apos;shimcha individual darsga yozilish
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Booking form */}
        <section className={`lg:col-span-5 rounded-2xl border p-5 ${cardClass}`}>
          <div className="flex items-center gap-2 mb-4">
            <Plus size={16} className="text-blue-500" />
            <h2 className="text-base font-semibold">Support darsiga yozilish</h2>
          </div>

          <form onSubmit={handleBook} className="space-y-3.5">
            <div>
              <label className="block text-xs font-medium mb-1">Mavzu yoki savolingiz *</label>
              <textarea
                rows={3}
                required
                value={weakTopic}
                onChange={(e) => setWeakTopic(e.target.value)}
                placeholder="Masalan: Unit 4 grammar — Present Perfect va Past Simple farqi"
                className={`w-full p-3 rounded-xl border text-sm ${inputCls}`}
              />
            </div>

            {teachers.length > 0 && (
              <div>
                <label className="block text-xs font-medium mb-1">Support ustoz</label>
                <Select
                  value={supportTeacherId}
                  onChange={setSupportTeacherId}
                  options={teacherOptions}
                  fullWidth
                />
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Qulay kun</label>
                <input
                  type="date"
                  value={slotDate}
                  onChange={(e) => setSlotDate(e.target.value)}
                  className={`w-full h-10 px-3 rounded-xl border text-sm ${inputCls}`}
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Qulay vaqt</label>
                <input
                  type="time"
                  value={slotTime}
                  onChange={(e) => setSlotTime(e.target.value)}
                  className={`w-full h-10 px-3 rounded-xl border text-sm ${inputCls}`}
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={booking}
              className="w-full h-10 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
            >
              {booking ? <Loader2 size={14} className="animate-spin" /> : <Headphones size={14} />}
              <span>So&apos;rov yuborish</span>
            </button>
          </form>
        </section>

        {/* History */}
        <section className={`lg:col-span-7 rounded-2xl border p-5 ${cardClass}`}>
          <div className="flex items-center gap-2 mb-4">
            <Calendar size={16} className="text-blue-500" />
            <h2 className="text-base font-semibold">Yozuvlar tarixi</h2>
          </div>

          {loading ? (
            <div className={`py-8 text-center text-sm ${muted}`}>Yuklanmoqda...</div>
          ) : slots.length === 0 ? (
            <div className={`rounded-xl border p-8 text-center ${subBg}`}>
              <Headphones size={24} className={`mx-auto mb-2 ${muted}`} />
              <div className="text-sm font-semibold">Hozircha Support yozuvlari yo&apos;q</div>
              <p className={`text-xs mt-1 ${muted}`}>
                Chapdagi forma orqali qulay vaqt tanlab yozilishingiz mumkin.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {slots.map((s) => (
                <div key={s.id} className={`rounded-xl border p-4 ${subBg}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="font-semibold text-sm">{s.weakTopic || "Qo'shimcha dars"}</div>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[11px] font-semibold shrink-0 ${
                        s.status === 'completed'
                          ? 'bg-emerald-500/15 text-emerald-500'
                          : s.status === 'no_show'
                            ? 'bg-rose-500/15 text-rose-500'
                            : 'bg-blue-500/15 text-blue-500'
                      }`}
                    >
                      {s.status === 'completed'
                        ? 'Yakunlangan'
                        : s.status === 'no_show'
                          ? 'Kelmadi'
                          : 'Rejalashtirilgan'}
                    </span>
                  </div>
                  <div className={`text-xs mt-1 ${muted}`}>
                    {s.slotDate} · {s.slotTime} · {s.roomNumber} · {s.supportTeacherName}
                  </div>
                  {s.outcomeNotes && (
                    <div className="mt-2 pt-2 border-t border-white/[0.06] text-xs flex items-center gap-1.5 text-emerald-500">
                      <CheckCircle2 size={13} />
                      <span>
                        {s.outcomeNotes}
                        {s.masteryAfterPct !== null ? ` (${s.masteryAfterPct}%)` : ''}
                      </span>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
