import React, { useEffect, useState, useCallback } from 'react';
import { useOutletContext } from 'react-router-dom';
import { Plus, Layers, Settings2, X, Loader2 } from 'lucide-react';
import receptionApi from '../../services/receptionApi';
import { useTheme } from '../../shared/hooks/useTheme';
import { useToast } from '../../shared/hooks/useToast';
import Select from '../../shared/components/ui/Select';

const SCHEDULE_OPTIONS = [
  { value: 'odd', label: 'Dushanba · Chorshanba · Juma (Toq)' },
  { value: 'even', label: 'Seshanba · Payshanba · Shanba (Juft)' },
  { value: 'daily', label: 'Har kuni (Dush–Shan)' },
];

const LEVEL_OPTIONS = [
  { value: 'Starter', label: 'Starter' },
  { value: 'Beginner', label: 'Beginner' },
  { value: 'Elementary', label: 'Elementary' },
  { value: 'Pre-Intermediate', label: 'Pre-Intermediate' },
  { value: 'Intermediate', label: 'Intermediate' },
  { value: 'Upper-Intermediate', label: 'Upper-Intermediate' },
  { value: 'IELTS', label: 'IELTS' },
];

const EMPTY_FORM = {
  groupCode: '',
  direction: 'General English',
  level: 'Elementary',
  mainTeacherId: '',
  supportTeacherId: '',
  scheduleType: 'odd',
  lessonStartTime: '09:00',
  lessonEndTime: '10:30',
  roomNumber: '101',
  monthlyPriceSom: '550000',
  startDate: '',
  isActive: true,
};

export default function ReceptionGroupsPage() {
  const { isDark } = useTheme();
  const { toast } = useToast();
  const outlet = useOutletContext() || {};

  const [groups, setGroups] = useState([]);
  const [teachers, setTeachers] = useState([]);
  const [loading, setLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [grpRes, teaRes] = await Promise.all([
        receptionApi.getGroups(),
        receptionApi.getTeachers(),
      ]);
      setGroups(Array.isArray(grpRes.items) ? grpRes.items : []);
      setTeachers(Array.isArray(teaRes.items) ? teaRes.items : []);
    } catch (err) {
      toast.error(err?.message || "Guruhlarni yuklab bo'lmadi.");
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadData();
  }, [loadData, outlet.refreshTick]);

  const openCreate = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setModalOpen(true);
  };

  const openEdit = (g) => {
    setEditingId(g.id);
    setForm({
      groupCode: g.groupCode || '',
      direction: g.direction || 'General English',
      level: g.level || 'Elementary',
      mainTeacherId: g.mainTeacherId || '',
      supportTeacherId: g.supportTeacherId || '',
      scheduleType: g.scheduleType || 'odd',
      lessonStartTime: g.lessonStartTime || '09:00',
      lessonEndTime: g.lessonEndTime || '10:30',
      roomNumber: g.roomNumber || '',
      monthlyPriceSom: String(g.monthlyPriceSom || 550000),
      startDate: g.startDate || '',
      isActive: g.isActive !== false,
    });
    setModalOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!form.groupCode.trim()) {
      toast.error('Guruh kodini kiriting.');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        ...form,
        monthlyPriceSom: Number(form.monthlyPriceSom) || 0,
      };
      if (editingId) {
        await receptionApi.updateGroup(editingId, payload);
        toast.success('Guruh sozlamalari saqlandi', { force: true });
      } else {
        await receptionApi.createGroup(payload);
        toast.success('Yangi guruh yaratildi', { force: true });
      }
      setModalOpen(false);
      await loadData();
      outlet.triggerRefresh?.();
    } catch (err) {
      toast.error(err?.message || 'Guruhni saqlashda xatolik.');
    } finally {
      setSaving(false);
    }
  };

  const mainTeacherOptions = [
    { value: '', label: 'Belgilanmagan' },
    ...teachers
      .filter((t) => t.role === 'main_teacher' || !t.role)
      .map((t) => ({ value: t.id, label: `${t.fullName} (${t.displayCode})` })),
  ];

  const supportTeacherOptions = [
    { value: '', label: 'Belgilanmagan' },
    ...teachers.map((t) => ({
      value: t.id,
      label: `${t.fullName} (${t.roleLabel})`,
    })),
  ];

  const cardClass = isDark
    ? 'bg-[#0E1525] border-white/[0.08] text-slate-100'
    : 'bg-white border-slate-200 text-slate-900';
  const muted = isDark ? 'text-slate-400' : 'text-slate-600';
  const inputCls = isDark
    ? 'bg-[#060A14] border-white/[0.1] text-white placeholder:text-slate-400'
    : 'bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-500';

  return (
    <div className="space-y-5" data-testid="reception-groups-page">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-[-0.02em]">Guruhlar</h1>
          <p className={`text-sm mt-0.5 ${muted}`}>
            Guruhlar jadvali, asosiy va support ustozlarni biriktirish, xonalar va tariflar
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="h-9 px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold inline-flex items-center gap-1.5 self-start sm:self-auto"
        >
          <Plus size={15} strokeWidth={2.2} />
          <span>Yangi guruh</span>
        </button>
      </div>

      <div className={`rounded-2xl border overflow-hidden ${cardClass}`}>
        {loading ? (
          <div className={`p-10 text-center text-sm ${muted}`}>Yuklanmoqda...</div>
        ) : groups.length === 0 ? (
          <div className="p-10 text-center">
            <Layers size={26} className={`mx-auto mb-2 ${muted}`} />
            <div className="text-sm font-semibold">Guruhlar hali yaratilmagan</div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[880px]">
              <thead>
                <tr
                  className={`border-b text-[11px] font-semibold uppercase tracking-wider ${
                    isDark
                      ? 'border-white/[0.08] text-slate-400 bg-[#060A14]/60'
                      : 'border-slate-200 text-slate-500 bg-slate-50'
                  }`}
                >
                  <th className="py-3 px-4">Guruh / Daraja</th>
                  <th className="py-3 px-4">Asosiy &amp; Support ustoz</th>
                  <th className="py-3 px-4">Jadval / Xona</th>
                  <th className="py-3 px-4">O&apos;quvchilar</th>
                  <th className="py-3 px-4">Oylik narx</th>
                  <th className="py-3 px-4">Holat</th>
                  <th className="py-3 px-4 text-right">Sozlash</th>
                </tr>
              </thead>
              <tbody className={`divide-y ${isDark ? 'divide-white/[0.06]' : 'divide-slate-200/80'}`}>
                {groups.map((g) => (
                  <tr
                    key={g.id}
                    className={isDark ? 'hover:bg-white/[0.02]' : 'hover:bg-slate-50/70'}
                  >
                    <td className="py-3.5 px-4">
                      <div className="text-sm font-semibold">{g.groupCode}</div>
                      <div className={`text-xs ${muted}`}>{g.level}</div>
                    </td>
                    <td className="py-3.5 px-4 text-xs">
                      <div className="font-medium">{g.mainTeacherName}</div>
                      <div className={muted}>Support: {g.supportTeacherName}</div>
                    </td>
                    <td className="py-3.5 px-4 text-xs">
                      <div className="font-medium">{g.scheduleLabel}</div>
                      <div className={`tabular-nums ${muted}`}>
                        {g.lessonStartTime}–{g.lessonEndTime} · Xona {g.roomNumber || '—'}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-sm font-semibold tabular-nums">
                      {g.studentsCount}
                    </td>
                    <td className="py-3.5 px-4 text-xs font-medium tabular-nums">
                      {Number(g.monthlyPriceSom || 0).toLocaleString('uz-UZ')} so&apos;m
                    </td>
                    <td className="py-3.5 px-4">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-md text-xs font-semibold ${
                          g.isActive
                            ? 'bg-emerald-500/15 text-emerald-500'
                            : 'bg-slate-500/15 text-slate-400'
                        }`}
                      >
                        {g.isActive ? 'Faol' : 'Arxiv'}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => openEdit(g)}
                        className={`h-8 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 ${
                          isDark
                            ? 'border-white/[0.1] text-slate-200 hover:bg-white/[0.06]'
                            : 'border-slate-200 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        <Settings2 size={13} />
                        <span>Sozlash</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create / Edit Group Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto"
          onClick={(e) => {
            if (e.target === e.currentTarget) setModalOpen(false);
          }}
        >
          <div className={`w-full max-w-lg rounded-2xl border p-5 my-auto ${cardClass}`}>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-semibold">
                {editingId ? 'Guruhni sozlash' : 'Yangi guruh yaratish'}
              </h2>
              <button type="button" onClick={() => setModalOpen(false)} aria-label="Yopish">
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Guruh kodi *</label>
                  <input
                    type="text"
                    required
                    value={form.groupCode}
                    onChange={(e) => setForm({ ...form, groupCode: e.target.value })}
                    placeholder="ENG-804"
                    className={`w-full h-10 px-3 rounded-xl border text-sm ${inputCls}`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Daraja</label>
                  <Select
                    value={form.level}
                    onChange={(v) => setForm({ ...form, level: v })}
                    options={LEVEL_OPTIONS}
                    fullWidth
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Asosiy ustoz</label>
                  <Select
                    value={form.mainTeacherId}
                    onChange={(v) => setForm({ ...form, mainTeacherId: v })}
                    options={mainTeacherOptions}
                    fullWidth
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Support ustoz</label>
                  <Select
                    value={form.supportTeacherId}
                    onChange={(v) => setForm({ ...form, supportTeacherId: v })}
                    options={supportTeacherOptions}
                    fullWidth
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Dars kunlari</label>
                <Select
                  value={form.scheduleType}
                  onChange={(v) => setForm({ ...form, scheduleType: v })}
                  options={SCHEDULE_OPTIONS}
                  fullWidth
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Boshlanish</label>
                  <input
                    type="time"
                    value={form.lessonStartTime}
                    onChange={(e) => setForm({ ...form, lessonStartTime: e.target.value })}
                    className={`w-full h-10 px-3 rounded-xl border text-sm ${inputCls}`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Tugash</label>
                  <input
                    type="time"
                    value={form.lessonEndTime}
                    onChange={(e) => setForm({ ...form, lessonEndTime: e.target.value })}
                    className={`w-full h-10 px-3 rounded-xl border text-sm ${inputCls}`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Xona</label>
                  <input
                    type="text"
                    value={form.roomNumber}
                    onChange={(e) => setForm({ ...form, roomNumber: e.target.value })}
                    placeholder="101"
                    className={`w-full h-10 px-3 rounded-xl border text-sm ${inputCls}`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Oylik narx (so&apos;m)</label>
                  <input
                    type="number"
                    value={form.monthlyPriceSom}
                    onChange={(e) => setForm({ ...form, monthlyPriceSom: e.target.value })}
                    className={`w-full h-10 px-3 rounded-xl border text-sm ${inputCls}`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Boshlanish sanasi</label>
                  <input
                    type="date"
                    value={form.startDate}
                    onChange={(e) => setForm({ ...form, startDate: e.target.value })}
                    className={`w-full h-10 px-3 rounded-xl border text-sm ${inputCls}`}
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs pt-1">
                <input
                  type="checkbox"
                  checked={Boolean(form.isActive)}
                  onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
                />
                <span>Faol guruh (belgilanmasa arxivga o&apos;tadi)</span>
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className={`h-9 px-4 rounded-xl border text-xs font-medium ${
                    isDark ? 'border-white/[0.1] text-slate-300' : 'border-slate-200 text-slate-700'
                  }`}
                >
                  Bekor qilish
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="h-9 px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold inline-flex items-center gap-1.5"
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
