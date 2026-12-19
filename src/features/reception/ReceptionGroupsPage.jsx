import React, { useEffect, useState, useCallback } from 'react';
import { useNavigate, useOutletContext, useSearchParams } from 'react-router-dom';
import {
  Plus,
  Layers,
  Settings2,
  BookOpen,
  Users,
  MessageSquare,
  ArrowRightLeft,
  X,
  Loader2,
  ChevronRight,
  Trash2,
} from 'lucide-react';
import receptionApi from '../../services/receptionApi';
import { useToast } from '../../shared/hooks/useToast';
import Select from '../../shared/components/ui/Select';
import { stripRoleParentheses } from '../../shared/utils/validation';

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
  thirdTeacherId: '',
  scheduleType: 'odd',
  lessonStartTime: '09:00',
  lessonEndTime: '10:30',
  roomNumber: '101',
  monthlyPriceSom: '550000',
  maxStudents: '15',
  startDate: '',
  isActive: true,
};

export default function ReceptionGroupsPage() {
  const { toast } = useToast();
  const navigate = useNavigate();
  const outlet = useOutletContext() || {};
  const [searchParams, setSearchParams] = useSearchParams();

  const [groups, setGroups] = useState([]);
  const [teachers, setTeachers] = useState([]);
  const [libraryBooks, setLibraryBooks] = useState([]);
  const [loading, setLoading] = useState(true);

  // Create / Edit Group modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  // Delete group confirmation
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  // Side Drawer for selected group
  const [selectedGroup, setSelectedGroup] = useState(null);
  const [groupStudents, setGroupStudents] = useState([]);
  const [loadingStudents, setLoadingStudents] = useState(false);
  const [curriculumBookId, setCurriculumBookId] = useState('');
  const [curriculumUnitNum, setCurriculumUnitNum] = useState('1');
  const [savingCurriculum, setSavingCurriculum] = useState(false);

  // Quick Transfer from drawer
  const [transferStudent, setTransferStudent] = useState(null);
  const [toGroupId, setToGroupId] = useState('');
  const [transferReason, setTransferReason] = useState('');
  const [transferring, setTransferring] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [grpRes, teaRes, libRes] = await Promise.all([
        receptionApi.getGroups(),
        receptionApi.getTeachers(),
        receptionApi.getLibrary().catch(() => ({ items: [] })),
      ]);
      const grpItems = Array.isArray(grpRes.items) ? grpRes.items : [];
      setGroups(grpItems);
      setTeachers(Array.isArray(teaRes.items) ? teaRes.items : []);
      setLibraryBooks(Array.isArray(libRes.items) ? libRes.items : []);

      setSelectedGroup((prev) => {
        if (!prev) return prev;
        return grpItems.find((g) => g.id === prev.id) || null;
      });
    } catch (err) {
      toast.error(err?.message || "Guruhlarni yuklab bo'lmadi.");
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadData();
  }, [loadData, outlet.refreshTick]);

  const closeGroupDrawer = useCallback(() => {
    setSelectedGroup(null);
    if (searchParams.get('group')) {
      const next = new URLSearchParams(searchParams);
      next.delete('group');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const openGroupDrawer = useCallback(async (g) => {
    setSelectedGroup(g);
    setCurriculumBookId(g.currentBookId || '');
    setCurriculumUnitNum(String(g.currentUnitNumber || 1));
    setLoadingStudents(true);
    try {
      const res = await receptionApi.getGroupStudents(g.id);
      setGroupStudents(Array.isArray(res.items) ? res.items : []);
    } catch {
      setGroupStudents([]);
    } finally {
      setLoadingStudents(false);
    }
  }, []);

  useEffect(() => {
    const grpParam = searchParams.get('group');
    if (grpParam && groups.length > 0 && !selectedGroup) {
      const match = groups.find((g) => g.id === grpParam || g.groupCode === grpParam);
      if (match) openGroupDrawer(match);
    }
  }, [searchParams, groups, selectedGroup, openGroupDrawer]);

  const openCreate = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setModalOpen(true);
  };

  const openEdit = (g, e) => {
    e?.stopPropagation();
    setEditingId(g.id);
    setForm({
      groupCode: g.groupCode || '',
      direction: g.direction || 'General English',
      level: g.level || 'Elementary',
      mainTeacherId: g.mainTeacherId || '',
      supportTeacherId: g.supportTeacherId || '',
      thirdTeacherId: g.thirdTeacherId || '',
      scheduleType: g.scheduleType || 'odd',
      lessonStartTime: g.lessonStartTime || '09:00',
      lessonEndTime: g.lessonEndTime || '10:30',
      roomNumber: g.roomNumber || '',
      monthlyPriceSom: String(g.monthlyPriceSom || 550000),
      maxStudents: String(g.maxStudents || 15),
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
    const maxStu = Math.max(1, Math.min(60, Number(form.maxStudents) || 15));
    setSaving(true);
    try {
      const payload = {
        ...form,
        monthlyPriceSom: Number(form.monthlyPriceSom) || 0,
        maxStudents: maxStu,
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

  const handleDeleteGroup = async () => {
    if (!deleteTarget?.id) return;
    setDeleting(true);
    try {
      await receptionApi.deleteGroup(deleteTarget.id);
      toast.success(`${deleteTarget.groupCode} o'chirildi`, { force: true });
      if (selectedGroup?.id === deleteTarget.id) closeGroupDrawer();
      setDeleteTarget(null);
      await loadData();
      outlet.triggerRefresh?.();
    } catch (err) {
      toast.error(err?.message || "Guruhni o'chirishda xatolik.");
    } finally {
      setDeleting(false);
    }
  };

  const handleSaveCurriculum = async (e) => {
    e.preventDefault();
    if (!selectedGroup) return;
    setSavingCurriculum(true);
    try {
      const matchedBook = libraryBooks.find((b) => b.id === curriculumBookId);
      const unitNum = Math.max(1, Math.min(60, Number(curriculumUnitNum) || 1));
      await receptionApi.updateGroupCurriculum(selectedGroup.id, {
        bookId: matchedBook?.id || curriculumBookId || selectedGroup.currentBookId || '',
        bookTitle: matchedBook?.title || selectedGroup.currentBookTitle || '',
        currentUnit: unitNum,
        currentUnitCode: `Unit ${unitNum}`,
        totalUnits: matchedBook?.totalUnits || selectedGroup.totalUnits || 12,
      });
      toast.success('Guruh kitobi va uniti saqlandi', { force: true });
      await loadData();
      outlet.triggerRefresh?.();
    } catch (err) {
      toast.error(err?.message || "O'quv dasturini saqlashda xatolik.");
    } finally {
      setSavingCurriculum(false);
    }
  };

  const handleTransferStudent = async (e) => {
    e.preventDefault();
    if (!transferStudent || !selectedGroup || !toGroupId) return;
    setTransferring(true);
    try {
      const res = await receptionApi.transferStudent(transferStudent.id, {
        fromGroupId: selectedGroup.id,
        toGroupId,
        reason: transferReason,
      });
      toast.success(res.message || "O'quvchi boshqa guruhga ko'chirildi", { force: true });
      setTransferStudent(null);
      setToGroupId('');
      setTransferReason('');
      await openGroupDrawer(selectedGroup);
      await loadData();
      outlet.triggerRefresh?.();
    } catch (err) {
      toast.error(err?.message || "Guruhga ko'chirishda xatolik.");
    } finally {
      setTransferring(false);
    }
  };

  const mainTeacherOptions = [
    { value: '', label: 'Belgilanmagan' },
    ...teachers
      .filter((t) => t.role === 'main_teacher' || !t.role)
      .map((t) => ({ value: t.id, label: `${stripRoleParentheses(t.fullName)} · ${t.displayCode}` })),
  ];

  const supportTeacherOptions = [
    { value: '', label: 'Belgilanmagan' },
    ...teachers.map((t) => ({
      value: t.id,
      label: `${stripRoleParentheses(t.fullName)} · ${t.displayCode}`,
    })),
  ];

  const bookOptions = [
    { value: '', label: 'Kitob tanlang...' },
    ...libraryBooks.map((b) => ({
      value: b.id,
      label: `${b.title} (${b.totalUnits || 12} unit)`,
    })),
  ];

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

  return (
    <div className="space-y-5 pb-8" data-testid="reception-groups-page">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
          Jami {groups.length} guruh
        </p>
        <button
          type="button"
          onClick={openCreate}
          className="h-9 px-4 rounded-xl text-white text-xs font-semibold inline-flex items-center gap-1.5"
          style={{ background: 'var(--accent-primary)' }}
        >
          <Plus size={15} strokeWidth={2.2} />
          <span>Yangi guruh</span>
        </button>
      </div>

      <div className="rounded-2xl overflow-hidden" style={cardStyle}>
        {loading ? (
          <div className="p-10 text-center text-sm" style={{ color: 'var(--text-secondary)' }}>
            Yuklanmoqda...
          </div>
        ) : groups.length === 0 ? (
          <div className="p-10 text-center">
            <Layers size={26} className="mx-auto mb-2" style={{ color: 'var(--text-tertiary)' }} />
            <div className="text-sm font-semibold">Guruhlar hali yaratilmagan</div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[980px]">
              <thead>
                <tr
                  className="text-[11px] font-semibold uppercase tracking-wider"
                  style={{
                    background: 'var(--bg-secondary)',
                    borderBottom: '1px solid var(--border-primary)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <th className="py-3 px-4">Guruh / Daraja</th>
                  <th className="py-3 px-4">Ustozlar</th>
                  <th className="py-3 px-4">Kitob &amp; Unit</th>
                  <th className="py-3 px-4">Jadval / Xona</th>
                  <th className="py-3 px-4">Sig&apos;im</th>
                  <th className="py-3 px-4">Oylik narx</th>
                  <th className="py-3 px-4 text-right">Amallar</th>
                </tr>
              </thead>
              <tbody>
                {groups.map((g) => {
                  const maxCap = Number(g.maxStudents || 15);
                  const isFull = Number(g.studentsCount || 0) >= maxCap;
                  return (
                    <tr
                      key={g.id}
                      onClick={() => openGroupDrawer(g)}
                      className="cursor-pointer transition-colors"
                      style={{ borderBottom: '1px solid var(--border-primary)' }}
                    >
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold">{g.groupCode}</span>
                          {g.isLiveNow && (
                            <span
                              className="px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase text-white"
                              style={{ background: 'var(--accent-primary)' }}
                            >
                              Jonli
                            </span>
                          )}
                        </div>
                        <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                          {g.level}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-xs">
                        <div className="font-medium">{stripRoleParentheses(g.mainTeacherName)}</div>
                        <div style={{ color: 'var(--text-secondary)' }}>
                          Support: {stripRoleParentheses(g.supportTeacherName)}
                        </div>
                        {g.thirdTeacherName ? (
                          <div style={{ color: 'var(--text-secondary)' }}>
                            3-ustoz: {stripRoleParentheses(g.thirdTeacherName)}
                          </div>
                        ) : null}
                      </td>
                      <td className="py-3.5 px-4 text-xs">
                        {g.currentBookTitle || g.currentUnitCode ? (
                          <div>
                            <div className="font-medium truncate max-w-[190px]">
                              {g.currentBookTitle || 'Darslik'}
                            </div>
                            <div className="tabular-nums" style={{ color: 'var(--accent-primary)' }}>
                              {g.currentUnitCode || `Unit ${g.currentUnitNumber || 1}`}
                              {g.totalUnits ? ` / ${g.totalUnits}` : ''}
                            </div>
                          </div>
                        ) : (
                          <span style={{ color: 'var(--text-tertiary)' }}>—</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-xs">
                        <div className="font-medium">{g.scheduleLabel}</div>
                        <div className="tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                          {g.lessonStartTime}–{g.lessonEndTime} · Xona {g.roomNumber || '—'}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-xs font-semibold tabular-nums">
                        <span
                          className="px-2 py-0.5 rounded-md"
                          style={{
                            background: isFull ? 'var(--danger-soft)' : 'var(--bg-secondary)',
                            color: isFull ? 'var(--danger)' : 'var(--text-primary)',
                          }}
                        >
                          {g.studentsCount ?? 0} / {maxCap}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-xs font-medium tabular-nums">
                        {Number(g.monthlyPriceSom || 0).toLocaleString('uz-UZ')} so&apos;m
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              navigate(`/reception/messages?chat=${encodeURIComponent(g.groupCode)}`);
                            }}
                            className="w-8 h-8 rounded-lg flex items-center justify-center"
                            style={{
                              background: 'var(--accent-soft)',
                              color: 'var(--accent-primary)',
                            }}
                            title="Guruh chati"
                            aria-label={`${g.groupCode} chati`}
                          >
                            <MessageSquare size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => openEdit(g, e)}
                            className="w-8 h-8 rounded-lg flex items-center justify-center"
                            style={inputStyle}
                            title="Sozlash"
                            aria-label={`${g.groupCode} sozlash`}
                          >
                            <Settings2 size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setDeleteTarget(g);
                            }}
                            className="w-8 h-8 rounded-lg flex items-center justify-center"
                            style={{
                              background: 'var(--danger-soft)',
                              color: 'var(--danger)',
                            }}
                            title="Guruhni o'chirish"
                            aria-label={`${g.groupCode} o'chirish`}
                          >
                            <Trash2 size={14} />
                          </button>
                          <ChevronRight size={15} style={{ color: 'var(--text-tertiary)' }} />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Group Detail Slide-over Drawer */}
      {selectedGroup && (
        <div
          className="fixed inset-0 z-[320] bg-black/55 flex justify-end"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeGroupDrawer();
          }}
        >
          <aside className="w-full max-w-lg h-full p-5 overflow-y-auto space-y-5" style={cardStyle}>
            <div
              className="flex items-start justify-between gap-3 pb-4"
              style={{ borderBottom: '1px solid var(--border-primary)' }}
            >
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-lg font-bold">{selectedGroup.groupCode}</h2>
                  <span
                    className="px-2 py-0.5 rounded-md text-[11px] font-semibold"
                    style={{ background: 'var(--accent-soft)', color: 'var(--accent-primary)' }}
                  >
                    {selectedGroup.level}
                  </span>
                </div>
                <p className="text-xs mt-1 tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                  {stripRoleParentheses(selectedGroup.mainTeacherName)} · {selectedGroup.scheduleLabel} ·{' '}
                  {selectedGroup.lessonStartTime}–{selectedGroup.lessonEndTime} · Sig&apos;im:{' '}
                  {selectedGroup.studentsCount ?? 0}/{selectedGroup.maxStudents || 15}
                </p>
              </div>
              <button
                type="button"
                onClick={closeGroupDrawer}
                className="w-8 h-8 rounded-lg flex items-center justify-center"
                aria-label="Yopish"
              >
                <X size={16} />
              </button>
            </div>

            {/* 1-click Chat, Edit, Delete */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => navigate(`/reception/messages?chat=${encodeURIComponent(selectedGroup.groupCode)}`)}
                className="flex-1 h-9 px-3.5 rounded-xl text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                style={{ background: 'var(--accent-primary)' }}
              >
                <MessageSquare size={14} />
                <span>Guruh chati</span>
              </button>
              <button
                type="button"
                onClick={() => openEdit(selectedGroup)}
                className="h-9 px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5"
                style={inputStyle}
              >
                <Settings2 size={14} />
                <span>Sozlash</span>
              </button>
              <button
                type="button"
                onClick={() => setDeleteTarget(selectedGroup)}
                className="h-9 px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5"
                style={{ background: 'var(--danger-soft)', color: 'var(--danger)' }}
                aria-label="Guruhni o'chirish"
              >
                <Trash2 size={14} />
              </button>
            </div>

            {/* Book & Unit Manager */}
            <form onSubmit={handleSaveCurriculum} className="rounded-xl p-4 space-y-3" style={inputStyle}>
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider">
                <BookOpen size={14} style={{ color: 'var(--accent-primary)' }} />
                <span>Kitob va Joriy Unit</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                    Biriktirilgan kitob
                  </label>
                  <Select
                    value={curriculumBookId}
                    onChange={setCurriculumBookId}
                    options={bookOptions}
                    placeholder="Kitob tanlang..."
                    fullWidth
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                    Joriy Unit №
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={60}
                    value={curriculumUnitNum}
                    onChange={(e) => setCurriculumUnitNum(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl text-sm tabular-nums"
                    style={{
                      background: 'var(--bg-card)',
                      border: '1px solid var(--border-primary)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </div>
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={savingCurriculum}
                  className="h-8 px-3.5 rounded-lg text-white text-xs font-semibold inline-flex items-center gap-1.5"
                  style={{ background: 'var(--accent-primary)' }}
                >
                  {savingCurriculum && <Loader2 size={13} className="animate-spin" />}
                  <span>Saqlash</span>
                </button>
              </div>
            </form>

            {/* Enrolled Students */}
            <div className="space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider">
                <Users size={14} style={{ color: 'var(--accent-primary)' }} />
                <span>
                  O&apos;quvchilar ({groupStudents.length} / {selectedGroup.maxStudents || 15})
                </span>
              </div>
              {loadingStudents ? (
                <div className="py-6 text-center text-xs" style={{ color: 'var(--text-secondary)' }}>
                  Yuklanmoqda...
                </div>
              ) : groupStudents.length === 0 ? (
                <div className="rounded-xl p-6 text-center text-xs" style={{ ...inputStyle, color: 'var(--text-secondary)' }}>
                  Bu guruhda hali o&apos;quvchi yo&apos;q.
                </div>
              ) : (
                <div className="space-y-2">
                  {groupStudents.map((st) => (
                    <div
                      key={st.id}
                      className="rounded-xl p-3 flex items-center justify-between gap-2.5"
                      style={inputStyle}
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-semibold truncate">
                          {stripRoleParentheses(st.fullName)}
                        </div>
                        <div className="text-[11px] tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                          {st.displayCode} · Reyting: {st.ratingPct}%
                          {st.debtAmountSom > 0 && (
                            <span style={{ color: 'var(--danger)' }}>
                              {' '}
                              · Qarz: {st.debtAmountSom.toLocaleString('uz-UZ')} so&apos;m
                            </span>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setTransferStudent(st);
                          setToGroupId('');
                          setTransferReason('');
                        }}
                        className="h-8 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1 shrink-0"
                        style={{
                          background: 'var(--bg-card)',
                          border: '1px solid var(--border-primary)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        <ArrowRightLeft size={12} />
                        <span>Ko&apos;chirish</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </aside>
        </div>
      )}

      {/* Delete Confirm Modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-[335] bg-black/60 flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDeleteTarget(null);
          }}
        >
          <div className="w-full max-w-sm rounded-2xl p-5 space-y-4" style={cardStyle}>
            <h3 className="text-base font-semibold">Guruhni o&apos;chirish</h3>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              <strong>{deleteTarget.groupCode}</strong> guruhini o&apos;chirishni tasdiqlaysizmi?
              Guruhdagi o&apos;quvchilarning shaxsiy hisoblari saqlanib qoladi.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="h-9 px-4 rounded-xl text-xs font-medium"
                style={inputStyle}
              >
                Bekor qilish
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleDeleteGroup}
                className="h-9 px-4 rounded-xl text-white text-xs font-semibold inline-flex items-center gap-1.5"
                style={{ background: 'var(--danger)' }}
              >
                {deleting && <Loader2 size={13} className="animate-spin" />}
                <span>O&apos;chirish</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Transfer Student Modal from Group Drawer */}
      {transferStudent && selectedGroup && (
        <div
          className="fixed inset-0 z-[330] bg-black/55 flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setTransferStudent(null);
          }}
        >
          <div className="w-full max-w-md rounded-2xl p-5" style={cardStyle}>
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-base font-semibold">Boshqa guruhga ko&apos;chirish</h3>
                <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                  {stripRoleParentheses(transferStudent.fullName)} ({selectedGroup.groupCode})
                </p>
              </div>
              <button type="button" onClick={() => setTransferStudent(null)} aria-label="Yopish">
                <X size={16} />
              </button>
            </div>
            <form onSubmit={handleTransferStudent} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium mb-1">Yangi guruh</label>
                <Select
                  value={toGroupId}
                  onChange={setToGroupId}
                  options={groups
                    .filter((g) => g.id !== selectedGroup.id)
                    .map((g) => ({
                      value: g.id,
                      label: `${g.groupCode} · ${stripRoleParentheses(g.mainTeacherName)} (${g.studentsCount}/${g.maxStudents || 15})`,
                    }))}
                  placeholder="Guruhni tanlang..."
                  fullWidth
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Sabab</label>
                <input
                  type="text"
                  value={transferReason}
                  onChange={(e) => setTransferReason(e.target.value)}
                  placeholder="Daraja o'zgardi, vaqt qulayligi..."
                  className="w-full h-10 px-3 rounded-xl text-sm"
                  style={inputStyle}
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setTransferStudent(null)}
                  className="h-9 px-4 rounded-xl text-xs font-medium"
                  style={inputStyle}
                >
                  Bekor qilish
                </button>
                <button
                  type="submit"
                  disabled={transferring || !toGroupId}
                  className="h-9 px-4 rounded-xl text-white text-xs font-semibold disabled:opacity-50"
                  style={{ background: 'var(--accent-primary)' }}
                >
                  Ko&apos;chirish
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Create / Edit Group Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-[330] bg-black/55 flex items-center justify-center p-4 overflow-y-auto"
          onClick={(e) => {
            if (e.target === e.currentTarget) setModalOpen(false);
          }}
        >
          <div className="w-full max-w-lg rounded-2xl p-5 my-auto" style={cardStyle}>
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
                    className="w-full h-10 px-3 rounded-xl text-sm"
                    style={inputStyle}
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
                <label className="block text-xs font-medium mb-1">3-ustoz (ixtiyoriy — bot orqali bog&apos;lanish)</label>
                <Select
                  value={form.thirdTeacherId}
                  onChange={(v) => setForm({ ...form, thirdTeacherId: v })}
                  options={supportTeacherOptions}
                  fullWidth
                />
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
                    className="w-full h-10 px-3 rounded-xl text-sm"
                    style={inputStyle}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Tugash</label>
                  <input
                    type="time"
                    value={form.lessonEndTime}
                    onChange={(e) => setForm({ ...form, lessonEndTime: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl text-sm"
                    style={inputStyle}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Xona</label>
                  <input
                    type="text"
                    value={form.roomNumber}
                    onChange={(e) => setForm({ ...form, roomNumber: e.target.value })}
                    placeholder="101"
                    className="w-full h-10 px-3 rounded-xl text-sm"
                    style={inputStyle}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Oylik narx (so&apos;m)</label>
                  <input
                    type="number"
                    value={form.monthlyPriceSom}
                    onChange={(e) => setForm({ ...form, monthlyPriceSom: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl text-sm tabular-nums"
                    style={inputStyle}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Maks. o&apos;quvchi</label>
                  <input
                    type="number"
                    min={1}
                    max={200}
                    value={form.maxStudents}
                    onChange={(e) => setForm({ ...form, maxStudents: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl text-sm tabular-nums"
                    style={inputStyle}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">
                    Boshlanish sanasi {editingId ? '(qulflangan)' : ''}
                  </label>
                  <input
                    type="date"
                    value={form.startDate}
                    disabled={Boolean(editingId && form.startDate)}
                    readOnly={Boolean(editingId && form.startDate)}
                    onChange={(e) => {
                      if (!editingId) setForm({ ...form, startDate: e.target.value });
                    }}
                    className="w-full h-10 px-3 rounded-xl text-sm"
                    style={{
                      ...inputStyle,
                      ...(editingId && form.startDate
                        ? { opacity: 0.72, cursor: 'not-allowed' }
                        : {}),
                    }}
                  />
                  {editingId ? (
                    <p className="text-[11px] mt-1" style={{ color: 'var(--text-secondary)' }}>
                      Guruh boshlangan sanasi hisob-kitob aniqligi uchun o&apos;zgartirilmaydi.
                    </p>
                  ) : null}
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs pt-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(form.isActive)}
                  onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
                />
                <span>Faol guruh</span>
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="h-9 px-4 rounded-xl text-xs font-medium"
                  style={inputStyle}
                >
                  Bekor qilish
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="h-9 px-4 rounded-xl text-white text-xs font-semibold inline-flex items-center gap-1.5"
                  style={{ background: 'var(--accent-primary)' }}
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
