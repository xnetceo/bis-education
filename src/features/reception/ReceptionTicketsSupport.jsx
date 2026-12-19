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
  Users,
} from 'lucide-react';
import receptionApi from '../../services/receptionApi';
import { useToast } from '../../shared/hooks/useToast';
import Select from '../../shared/components/ui/Select';
import { stripRoleParentheses } from '../../shared/utils/validation';

function currentMonthIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export default function ReceptionTicketsSupport() {
  const { toast } = useToast();
  const outlet = useOutletContext() || {};

  const [tab, setTab] = useState('monthly_support'); // 'monthly_support' | 'support' | 'complaints' | 'parent_requests'
  const [month, setMonth] = useState(currentMonthIso());
  const [complaints, setComplaints] = useState([]);
  const [parentRequests, setParentRequests] = useState([]);
  const [replyDraftById, setReplyDraftById] = useState({});
  const [slots, setSlots] = useState([]);
  const [monthlySupportStudents, setMonthlySupportStudents] = useState([]);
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
      const [csRes, stuRes, teaRes, prRes] = await Promise.all([
        receptionApi.getComplaintsAndSupport(month),
        receptionApi.getStudents({ status: 'all' }),
        receptionApi.getTeachers(),
        receptionApi.getParentChangeRequests().catch(() => ({ items: [] })),
      ]);
      setComplaints(Array.isArray(csRes.complaints) ? csRes.complaints : []);
      setParentRequests(Array.isArray(prRes?.items) ? prRes.items : []);
      setSlots(Array.isArray(csRes.supportSlots) ? csRes.supportSlots : []);
      setMonthlySupportStudents(
        Array.isArray(csRes.monthlySupportStudents) ? csRes.monthlySupportStudents : []
      );
      setStudents(Array.isArray(stuRes.items) ? stuRes.items : []);
      setTeachers(Array.isArray(teaRes.items) ? teaRes.items : []);
    } catch (err) {
      toast.error(err?.message || "Ma'lumotlarni yuklab bo'lmadi.");
    } finally {
      setLoading(false);
    }
  }, [month, toast]);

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

  const cardStyle = {
    background: 'var(--bg-card)',
    border: '1px solid var(--border-primary)',
    color: 'var(--text-primary)',
  };
  const inputStyle = {
    background: 'var(--bg-secondary)',
    border: '1px solid var(--border-primary)',
    color: 'var(--text-primary)',
  };

  const studentOptions = students.map((s) => ({
    value: s.id,
    label: `${stripRoleParentheses(s.fullName)} (${s.groupCode})`,
  }));

  const supportTeacherOptions = teachers.map((t) => ({
    value: t.id,
    label: `${stripRoleParentheses(t.fullName)} · ${t.displayCode}`,
  }));

  return (
    <div className="space-y-5 pb-8" data-testid="reception-tickets-support">
      {/* Header Bar (no duplicate H1) */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'monthly_support', label: `1 oylik support (${monthlySupportStudents.length})` },
            { id: 'support', label: `Yozuvlar (${slots.length})` },
            {
              id: 'complaints',
              label: `Murojaat / Shikoyat (${complaints.filter((c) => c.status !== 'resolved').length})`,
            },
            {
              id: 'parent_requests',
              label: `Ota-ona so'rovlari (${parentRequests.filter((p) => p.status === 'open').length})`,
            },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className="h-9 px-3.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
              style={{
                background: tab === item.id ? 'var(--accent-primary)' : 'var(--bg-card)',
                border:
                  tab === item.id
                    ? '1px solid var(--accent-primary)'
                    : '1px solid var(--border-primary)',
                color: tab === item.id ? '#FFFFFF' : 'var(--text-primary)',
              }}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <input
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value || currentMonthIso())}
            className="h-9 px-3 rounded-xl text-xs font-semibold tabular-nums outline-none"
            style={cardStyle}
            aria-label="Oy tanlash"
          />
          <button
            type="button"
            onClick={() => setBookOpen(true)}
            className="h-9 px-4 rounded-xl text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            style={{ background: 'var(--accent-primary)' }}
          >
            <Plus size={15} strokeWidth={2.2} />
            <span>Supportga yozish</span>
          </button>
        </div>
      </div>

      {loading ? (
        <div className="rounded-2xl p-10 text-center text-sm" style={{ ...cardStyle, color: 'var(--text-secondary)' }}>
          Yuklanmoqda...
        </div>
      ) : tab === 'monthly_support' ? (
        <div className="rounded-2xl overflow-hidden" style={cardStyle} data-testid="monthly-support-list">
          {monthlySupportStudents.length === 0 ? (
            <div className="p-10 text-center">
              <Users size={24} className="mx-auto mb-2" style={{ color: 'var(--text-tertiary)' }} />
              <div className="text-sm font-semibold">
                {month} oyida supportga yozilgan o&apos;quvchilar yo&apos;q
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[760px]">
                <thead>
                  <tr
                    className="text-[11px] font-semibold uppercase tracking-wider"
                    style={{
                      background: 'var(--bg-secondary)',
                      borderBottom: '1px solid var(--border-primary)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    <th className="py-3 px-4">O&apos;quvchi</th>
                    <th className="py-3 px-4">Guruh</th>
                    <th className="py-3 px-4">Yozilishlar</th>
                    <th className="py-3 px-4">Yakunlangan</th>
                    <th className="py-3 px-4">Mavzular</th>
                    <th className="py-3 px-4 text-right">Oxirgi sana</th>
                  </tr>
                </thead>
                <tbody>
                  {monthlySupportStudents.map((st) => (
                    <tr
                      key={st.studentId || st.studentName}
                      style={{ borderBottom: '1px solid var(--border-primary)' }}
                    >
                      <td className="py-3.5 px-4 text-sm font-semibold">
                        {stripRoleParentheses(st.studentName)}
                      </td>
                      <td className="py-3.5 px-4 text-xs" style={{ color: 'var(--text-secondary)' }}>
                        {st.groupCode || '—'}
                      </td>
                      <td className="py-3.5 px-4 text-xs font-bold tabular-nums">
                        {st.bookingsCount} marta
                      </td>
                      <td className="py-3.5 px-4 text-xs tabular-nums" style={{ color: 'var(--accent-primary)' }}>
                        {st.completedCount} ta
                      </td>
                      <td className="py-3.5 px-4 text-xs max-w-[260px] truncate" style={{ color: 'var(--text-secondary)' }}>
                        {(st.topics || []).join(', ') || '—'}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-right tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                        {st.lastSlotDate || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : tab === 'complaints' ? (
        <div className="space-y-3">
          {complaints.length === 0 ? (
            <div className="rounded-2xl p-10 text-center" style={cardStyle}>
              <CheckCircle2 size={24} className="mx-auto mb-2" style={{ color: 'var(--text-tertiary)' }} />
              <div className="text-sm font-semibold">Ochiq shikoyatlar yo&apos;q</div>
            </div>
          ) : (
            complaints.map((c) => (
              <div
                key={c.id}
                className="rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-4"
                style={cardStyle}
              >
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <AlertTriangle size={14} style={{ color: 'var(--warning)' }} />
                    <span className="text-sm font-semibold">{c.summary}</span>
                    <span
                      className="px-2 py-0.5 rounded-md text-[11px] font-semibold"
                      style={
                        c.status === 'resolved'
                          ? { background: 'var(--bg-secondary)', color: 'var(--text-secondary)' }
                          : { background: 'var(--warning-soft)', color: 'var(--warning)' }
                      }
                    >
                      {c.status === 'resolved' ? 'Yopilgan' : 'Ochiq'}
                    </span>
                  </div>
                  <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                    <strong>{stripRoleParentheses(c.studentName)}</strong> ({c.groupCode}) · Ustoz:{' '}
                    {stripRoleParentheses(c.teacherName)}
                  </div>
                  {c.details && (
                    <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                      {c.details}
                    </p>
                  )}
                  {c.parentPhone && (
                    <a
                      href={`tel:${c.parentPhone}`}
                      className="inline-flex items-center gap-1 text-xs font-medium pt-1 tabular-nums"
                      style={{ color: 'var(--accent-primary)' }}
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
                      className="h-8 px-3 rounded-lg text-xs font-medium cursor-pointer"
                      style={inputStyle}
                    >
                      Ko&apos;rilmoqda
                    </button>
                    <button
                      type="button"
                      onClick={() => handleUpdateComplaint(c.id, 'resolved')}
                      className="h-8 px-3 rounded-lg text-white text-xs font-semibold cursor-pointer"
                      style={{ background: 'var(--accent-primary)' }}
                    >
                      Yopish
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      ) : tab === 'parent_requests' ? (
        <div className="rounded-2xl overflow-hidden divide-y" style={{ ...cardStyle, borderColor: 'var(--border-primary)' }}>
          {parentRequests.length === 0 ? (
            <div className="p-10 text-center text-sm" style={{ color: 'var(--text-secondary)' }}>
              Telegram bot orqali yuborilgan vaqt / guruh o&apos;zgartirish so&apos;rovlari hali yo&apos;q.
            </div>
          ) : (
            parentRequests.map((pr) => (
              <div key={pr.id} className="p-4 sm:p-5 space-y-2.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold">
                      {pr.studentName} · {pr.groupCode}
                    </div>
                    <div className="text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                      Ota-ona: {pr.parentName || '—'} {pr.parentPhone ? `· ${pr.parentPhone}` : ''} ·{' '}
                      {String(pr.createdAt || '').slice(0, 16).replace('T', ' ')}
                    </div>
                  </div>
                  <span
                    className="px-2 py-0.5 rounded-md text-[11px] font-semibold"
                    style={{
                      background: pr.status === 'resolved' ? 'rgba(22,163,74,0.12)' : 'rgba(217,119,6,0.14)',
                      color: pr.status === 'resolved' ? 'var(--success, #16a34a)' : 'var(--warning, #d97706)',
                    }}
                  >
                    {pr.status === 'resolved' ? 'Hal qilindi' : 'Ochiq'}
                  </span>
                </div>
                <p className="text-sm">{pr.messageText}</p>
                {pr.replyText && (
                  <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                    Javob: {pr.replyText}
                  </p>
                )}
                {pr.status !== 'resolved' && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <input
                      type="text"
                      value={replyDraftById[pr.id] || ''}
                      onChange={(e) => setReplyDraftById((p) => ({ ...p, [pr.id]: e.target.value }))}
                      placeholder="Telegram orqali ota-onaga javob..."
                      className="flex-1 min-w-[200px] h-9 px-3 rounded-lg text-xs outline-none"
                      style={inputStyle}
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await receptionApi.updateParentChangeRequest(pr.id, {
                            status: 'resolved',
                            replyText: (replyDraftById[pr.id] || '').trim(),
                          });
                          toast.success("Javob yuborildi va so'rov yopildi", { force: true });
                          await loadData();
                          outlet.triggerRefresh?.();
                        } catch (err) {
                          toast.error(err?.message || "Yangilab bo'lmadi");
                        }
                      }}
                      className="h-9 px-3.5 rounded-lg text-white text-xs font-semibold cursor-pointer"
                      style={{ background: 'var(--accent-primary)' }}
                    >
                      Javob berish va yopish
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      ) : (
        <div className="rounded-2xl overflow-hidden" style={cardStyle}>
          {slots.length === 0 ? (
            <div className="p-10 text-center">
              <Headphones size={24} className="mx-auto mb-2" style={{ color: 'var(--text-tertiary)' }} />
              <div className="text-sm font-semibold">Support yozuvlari hali yo&apos;q</div>
            </div>
          ) : (
            <div>
              {slots.map((s) => (
                <div
                  key={s.id}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  style={{ borderBottom: '1px solid var(--border-primary)' }}
                >
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold">{stripRoleParentheses(s.studentName)}</span>
                      <span className="px-2 py-0.5 rounded-md text-[11px] font-medium" style={inputStyle}>
                        {s.groupCode}
                      </span>
                      <span
                        className="px-2 py-0.5 rounded-md text-[11px] font-semibold"
                        style={
                          s.status === 'completed'
                            ? { background: 'var(--accent-soft)', color: 'var(--accent-primary)' }
                            : s.status === 'no_show'
                              ? { background: 'var(--danger-soft)', color: 'var(--danger)' }
                              : { background: 'var(--bg-secondary)', color: 'var(--text-secondary)' }
                        }
                      >
                        {s.status === 'completed'
                          ? 'Yakunlangan'
                          : s.status === 'no_show'
                            ? 'Kelmadi'
                            : 'Rejalashtirilgan'}
                      </span>
                    </div>
                    <div className="text-xs mt-1 tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                      {stripRoleParentheses(s.supportTeacherName)} · {s.slotDate} {s.slotTime} · {s.roomNumber}
                    </div>
                    {s.weakTopic && <div className="text-xs mt-1">Mavzu: {s.weakTopic}</div>}
                  </div>
                  {s.masteryAfterPct !== null && s.masteryAfterPct !== undefined && (
                    <div className="text-xs font-semibold tabular-nums shrink-0" style={{ color: 'var(--accent-primary)' }}>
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
          className="fixed inset-0 z-[320] bg-black/55 flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setBookOpen(false);
          }}
        >
          <div className="w-full max-w-md rounded-2xl p-5" style={cardStyle}>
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
                    className="w-full h-10 px-3 rounded-xl text-sm"
                    style={inputStyle}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Vaqt</label>
                  <input
                    type="time"
                    value={slotForm.slotTime}
                    onChange={(e) => setSlotForm({ ...slotForm, slotTime: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl text-sm"
                    style={inputStyle}
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Xona</label>
                <input
                  type="text"
                  value={slotForm.roomNumber}
                  onChange={(e) => setSlotForm({ ...slotForm, roomNumber: e.target.value })}
                  className="w-full h-10 px-3 rounded-xl text-sm"
                  style={inputStyle}
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Zaif mavzu / savol</label>
                <input
                  type="text"
                  value={slotForm.weakTopic}
                  onChange={(e) => setSlotForm({ ...slotForm, weakTopic: e.target.value })}
                  placeholder="Masalan: Present Perfect zamoni"
                  className="w-full h-10 px-3 rounded-xl text-sm"
                  style={inputStyle}
                />
              </div>
              <label className="flex items-center gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={slotForm.sendSms}
                  onChange={(e) => setSlotForm({ ...slotForm, sendSms: e.target.checked })}
                />
                <span>SMS eslatma yuborish</span>
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setBookOpen(false)}
                  className="h-9 px-4 rounded-xl text-xs font-medium cursor-pointer"
                  style={inputStyle}
                >
                  Bekor qilish
                </button>
                <button
                  type="submit"
                  disabled={booking}
                  className="h-9 px-4 rounded-xl text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  style={{ background: 'var(--accent-primary)' }}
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
