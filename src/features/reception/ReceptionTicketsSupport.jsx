import React, { useEffect, useState, useCallback } from 'react';
import { useOutletContext } from 'react-router-dom';
import {
  Plus,
  Headphones,
  AlertTriangle,
  Phone,
  CheckCircle2,
  X,
  Loader2,
} from 'lucide-react';
import receptionApi from '../../services/receptionApi';
import { useTheme } from '../../shared/hooks/useTheme';
import { useToast } from '../../shared/hooks/useToast';
import Select from '../../shared/components/ui/Select';

export default function ReceptionTicketsSupport() {
  const { isDark } = useTheme();
  const { toast } = useToast();
  const outlet = useOutletContext() || {};

  const [tab, setTab] = useState('complaints'); // 'complaints' | 'support'
  const [complaints, setComplaints] = useState([]);
  const [slots, setSlots] = useState([]);
  const [students, setStudents] = useState([]);
  const [teachers, setTeachers] = useState([]);
  const [loading, setLoading] = useState(true);

  // Book support modal
  const [bookOpen, setBookOpen] = useState(false);
  const [slotForm, setSlotForm] = useState({
    studentId: '',
    supportTeacherId: '',
    slotDate: '',
    slotTime: '15:00',
    roomNumber: 'Support xonasi',
    weakTopic: '',
    sendSms: true,
  });
  const [booking, setBooking] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [csRes, stuRes, teaRes] = await Promise.all([
        receptionApi.getComplaintsAndSupport(),
        receptionApi.getStudents({ status: 'all' }),
        receptionApi.getTeachers(),
      ]);
      setComplaints(Array.isArray(csRes.complaints) ? csRes.complaints : []);
      setSlots(Array.isArray(csRes.supportSlots) ? csRes.supportSlots : []);
      setStudents(Array.isArray(stuRes.items) ? stuRes.items : []);
      setTeachers(Array.isArray(teaRes.items) ? teaRes.items : []);
    } catch (err) {
      toast.error(err?.message || "Ma'lumotlarni yuklab bo'lmadi.");
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadData();
  }, [loadData, outlet.refreshTick]);

  const handleUpdateComplaint = async (id, status) => {
    try {
      await receptionApi.updateComplaint(id, { status });
      toast.success('Murojaat holati yangilandi', { force: true });
      await loadData();
      outlet.triggerRefresh?.();
    } catch (err) {
      toast.error(err?.message || 'Holatni yangilashda xatolik.');
    }
  };

  const handleBookSupport = async (e) => {
    e.preventDefault();
    if (!slotForm.studentId) {
      toast.error("O'quvchini tanlang.");
      return;
    }
    setBooking(true);
    try {
      await receptionApi.createSupportSlot(slotForm);
      toast.success('Support darsiga yozildi', { force: true });
      setBookOpen(false);
      setSlotForm({
        studentId: '',
        supportTeacherId: '',
        slotDate: '',
        slotTime: '15:00',
        roomNumber: 'Support xonasi',
        weakTopic: '',
        sendSms: true,
      });
      await loadData();
      outlet.triggerRefresh?.();
    } catch (err) {
      toast.error(err?.message || 'Supportga yozishda xatolik.');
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

  const studentOptions = students.map((s) => ({
    value: s.id,
    label: `${s.fullName} (${s.groupCode})`,
  }));

  const supportTeacherOptions = teachers.map((t) => ({
    value: t.id,
    label: `${t.fullName} (${t.roleLabel})`,
  }));

  return (
    <div className="space-y-5" data-testid="reception-tickets-support">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-[-0.02em]">
            Shikoyat &amp; Support
          </h1>
          <p className={`text-sm mt-0.5 ${muted}`}>
            Ustozlardan tushgan murojaatlar va Support Teacher qo&apos;shimcha dars yozuvlari
          </p>
        </div>
        <button
          type="button"
          onClick={() => setBookOpen(true)}
          className="h-9 px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold inline-flex items-center gap-1.5 self-start sm:self-auto"
        >
          <Plus size={15} strokeWidth={2.2} />
          <span>Supportga yozish</span>
        </button>
      </div>

      {/* 2 Tabs */}
      <div className="flex items-center gap-2">
        {[
          { id: 'complaints', label: `Ustoz shikoyatlari (${complaints.length})` },
          { id: 'support', label: `Support yozuvlari (${slots.length})` },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`h-9 px-4 rounded-xl border text-xs font-semibold transition-colors ${
              tab === item.id
                ? 'bg-[#2563EB] border-[#2563EB] text-white'
                : isDark
                  ? 'bg-[#0E1525] border-white/[0.08] text-slate-300'
                  : 'bg-white border-slate-200 text-slate-700'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className={`rounded-2xl border p-10 text-center text-sm ${cardClass} ${muted}`}>
          Yuklanmoqda...
        </div>
      ) : tab === 'complaints' ? (
        <div className="space-y-3">
          {complaints.length === 0 ? (
            <div className={`rounded-2xl border p-10 text-center ${cardClass}`}>
              <CheckCircle2 size={26} className="mx-auto text-emerald-500 mb-2" />
              <div className="text-sm font-semibold">Ochiq shikoyatlar yo&apos;q</div>
            </div>
          ) : (
            complaints.map((c) => (
              <div
                key={c.id}
                className={`rounded-2xl border p-4 sm:p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-4 ${cardClass}`}
              >
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <AlertTriangle size={15} className="text-amber-500 shrink-0" />
                    <span className="text-sm font-semibold">{c.summary}</span>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                        c.status === 'resolved'
                          ? 'bg-emerald-500/15 text-emerald-500'
                          : 'bg-amber-500/15 text-amber-500'
                      }`}
                    >
                      {c.status === 'resolved' ? 'Yopilgan' : 'Ochiq'}
                    </span>
                  </div>
                  <div className={`text-xs ${muted}`}>
                    O&apos;quvchi: <strong>{c.studentName}</strong> ({c.groupCode}) · Ustoz: {c.teacherName}
                  </div>
                  {c.details && <p className={`text-xs leading-relaxed ${muted}`}>{c.details}</p>}
                  {c.parentPhone && (
                    <a
                      href={`tel:${c.parentPhone}`}
                      className="inline-flex items-center gap-1 text-xs font-medium text-blue-500 pt-1"
                    >
                      <Phone size={12} />
                      <span>
                        {c.parentName}: {c.parentPhone}
                      </span>
                    </a>
                  )}
                </div>

                {c.status !== 'resolved' && (
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleUpdateComplaint(c.id, 'in_review')}
                      className={`h-8 px-3 rounded-lg border text-xs font-medium ${
                        isDark ? 'border-white/[0.1] text-slate-200' : 'border-slate-200 text-slate-700'
                      }`}
                    >
                      Ko&apos;rilmoqda
                    </button>
                    <button
                      type="button"
                      onClick={() => handleUpdateComplaint(c.id, 'resolved')}
                      className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                    >
                      Yopish
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      ) : (
        <div className={`rounded-2xl border overflow-hidden ${cardClass}`}>
          {slots.length === 0 ? (
            <div className="p-10 text-center">
              <Headphones size={26} className={`mx-auto mb-2 ${muted}`} />
              <div className="text-sm font-semibold">Support yozuvlari hali yo&apos;q</div>
            </div>
          ) : (
            <div className="divide-y divide-white/[0.06]">
              {slots.map((s) => (
                <div
                  key={s.id}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold">{s.studentName}</span>
                      <span className={`px-2 py-0.5 rounded-md text-[11px] font-medium ${subBg}`}>
                        {s.groupCode}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${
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
                      Support ustoz: {s.supportTeacherName} · {s.slotDate} {s.slotTime} · {s.roomNumber}
                    </div>
                    {s.weakTopic && <div className="text-xs mt-1">Mavzu: {s.weakTopic}</div>}
                  </div>
                  {s.masteryAfterPct !== null && (
                    <div className="text-xs font-semibold text-emerald-500 tabular-nums shrink-0">
                      O&apos;zlashtirish: {s.masteryAfterPct}%
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Book Support Modal */}
      {bookOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setBookOpen(false);
          }}
        >
          <div className={`w-full max-w-md rounded-2xl border p-5 ${cardClass}`}>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-semibold">Support darsiga yozish</h2>
              <button type="button" onClick={() => setBookOpen(false)} aria-label="Yopish">
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleBookSupport} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium mb-1">O&apos;quvchi *</label>
                <Select
                  value={slotForm.studentId}
                  onChange={(v) => setSlotForm({ ...slotForm, studentId: v })}
                  options={studentOptions}
                  placeholder="O'quvchini tanlang..."
                  searchable
                  fullWidth
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Support ustoz</label>
                <Select
                  value={slotForm.supportTeacherId}
                  onChange={(v) => setSlotForm({ ...slotForm, supportTeacherId: v })}
                  options={supportTeacherOptions}
                  placeholder="Support ustozni tanlang..."
                  fullWidth
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Sana</label>
                  <input
                    type="date"
                    value={slotForm.slotDate}
                    onChange={(e) => setSlotForm({ ...slotForm, slotDate: e.target.value })}
                    className={`w-full h-10 px-3 rounded-xl border text-sm ${inputCls}`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Vaqt</label>
                  <input
                    type="time"
                    value={slotForm.slotTime}
                    onChange={(e) => setSlotForm({ ...slotForm, slotTime: e.target.value })}
                    className={`w-full h-10 px-3 rounded-xl border text-sm ${inputCls}`}
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Xona</label>
                <input
                  type="text"
                  value={slotForm.roomNumber}
                  onChange={(e) => setSlotForm({ ...slotForm, roomNumber: e.target.value })}
                  className={`w-full h-10 px-3 rounded-xl border text-sm ${inputCls}`}
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Zaif mavzu / savol</label>
                <input
                  type="text"
                  value={slotForm.weakTopic}
                  onChange={(e) => setSlotForm({ ...slotForm, weakTopic: e.target.value })}
                  placeholder="Masalan: Present Perfect zamoni"
                  className={`w-full h-10 px-3 rounded-xl border text-sm ${inputCls}`}
                />
              </div>
              <label className="flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={slotForm.sendSms}
                  onChange={(e) => setSlotForm({ ...slotForm, sendSms: e.target.checked })}
                />
                <span>O&apos;quvchiga SMS eslatma yuborish</span>
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setBookOpen(false)}
                  className={`h-9 px-4 rounded-xl border text-xs font-medium ${
                    isDark ? 'border-white/[0.1] text-slate-300' : 'border-slate-200 text-slate-700'
                  }`}
                >
                  Bekor qilish
                </button>
                <button
                  type="submit"
                  disabled={booking}
                  className="h-9 px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  {booking && <Loader2 size={14} className="animate-spin" />}
                  <span>Yozish</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
