import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useOutletContext, useSearchParams } from 'react-router-dom';
import {
  Plus,
  Search,
  Phone,
  CheckCircle2,
  XCircle,
  Clock,
  UserCheck,
  X,
  Copy,
  Check,
  Calendar,
  SlidersHorizontal,
  MessageSquare,
} from 'lucide-react';
import receptionApi from '../../services/receptionApi';
import Select from '../../shared/components/ui/Select';
import { useToast } from '../../shared/hooks/useToast';
import {
  stripRoleParentheses,
  formatUzPhoneInput,
  isValidStrictUzPhone,
  normalizeStrictUzPhone,
  formatLevelUz,
} from '../../shared/utils/validation';

const TABS = [
  { key: 'all', label: 'Barchasi' },
  { key: 'scheduled', label: 'Rejalashtirilgan' },
  { key: 'attended', label: 'Sinovga kelgan' },
  { key: 'absent', label: 'Kelmagan' },
  { key: 'follow_up', label: 'Qayta sinov' },
  { key: 'thinking', label: "O'ylab ko'raman" },
  { key: 'declined', label: 'Rad etdi' },
  { key: 'not_contacted', label: "Bog'lanilmagan" },
  { key: 'enrolled', label: "O'quvchi bo'lgan" },
];

const LEVEL_OPTIONS = [
  { value: '', label: 'Daraja belgilanmagan' },
  { value: 'Beginner', label: 'Beginner' },
  { value: 'Elementary', label: 'Elementary' },
  { value: 'Pre-Intermediate', label: 'Pre-Intermediate' },
  { value: 'Intermediate', label: 'Intermediate' },
  { value: 'Upper-Intermediate', label: 'Upper-Intermediate' },
  { value: 'IELTS', label: 'IELTS' },
];

const STATUS_OPTIONS = [
  { value: 'scheduled', label: 'Rejalashtirilgan' },
  { value: 'attended', label: 'Sinovga keldi' },
  { value: 'absent', label: 'Sinovga kelmadi' },
  { value: 'follow_up', label: 'Qayta sinov' },
  { value: 'thinking', label: "O'ylab ko'raman" },
  { value: 'declined', label: 'Rad etdi' },
];

const TRI_STATE_OPTIONS = [
  { value: 'null', label: 'Belgilanmagan' },
  { value: 'true', label: 'Ha, keldi' },
  { value: 'false', label: "Yo'q, kelmadi" },
];

const INPUT_CLS =
  'w-full h-10 px-3 rounded-lg text-[13.5px] bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent-primary)] transition';

const LABEL_CLS =
  'block text-[12px] font-semibold text-[var(--text-secondary)] mb-1.5';

function todayIsoLocal() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getStatusBadge(trial) {
  if (trial.status === 'enrolled') {
    return {
      label: "Doimiy o'quvchi",
      cls: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25',
    };
  }
  if (trial.status === 'declined') {
    return {
      label: 'Rad etdi',
      cls: 'bg-slate-500/12 text-slate-600 dark:text-slate-300 border border-slate-500/20',
    };
  }
  if (trial.status === 'follow_up') {
    return {
      label: 'Qayta sinov',
      cls: 'bg-indigo-500/12 text-indigo-700 dark:text-indigo-300 border border-indigo-500/25',
    };
  }
  if (trial.status === 'thinking') {
    return {
      label: "O'ylab ko'raman",
      cls: 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border border-amber-500/25',
    };
  }
  if (trial.status === 'absent' || trial.attendedTrial === false) {
    return {
      label: 'Kelmadi',
      cls: 'bg-rose-500/12 text-rose-700 dark:text-rose-300 border border-rose-500/25',
    };
  }
  if (trial.status === 'attended' || trial.attendedTrial === true) {
    return {
      label: 'Keldi',
      cls: 'bg-blue-500/12 text-blue-700 dark:text-blue-300 border border-blue-500/25',
    };
  }
  return {
    label: 'Rejalashtirilgan',
    cls: 'bg-[var(--bg-secondary)] text-[var(--text-secondary)] border border-[var(--border-primary)]',
  };
}

export default function ReceptionTrialsPage() {
  const outlet = useOutletContext() || {};
  const { toast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState([]);
  const [counts, setCounts] = useState({
    all: 0,
    scheduled: 0,
    attended: 0,
    absent: 0,
    not_contacted: 0,
    enrolled: 0,
  });
  const [teachers, setTeachers] = useState([]);
  const [groups, setGroups] = useState([]);

  // Create modal
  const [createOpen, setCreateOpen] = useState(false);
  const [createSaving, setCreateSaving] = useState(false);
  const [createErrors, setCreateErrors] = useState({});
  const [createForm, setCreateForm] = useState({
    studentName: '',
    studentPhone: '+998 ',
    parentName: '',
    parentPhone: '',
    teacherId: '',
    groupId: '',
    trialDate: todayIsoLocal(),
    trialTime: '14:00',
    assessedLevel: '',
    contactNote: '',
  });

  // Update result/contact modal
  const [editTarget, setEditTarget] = useState(null);
  const [editSaving, setEditSaving] = useState(false);
  const [editForm, setEditForm] = useState({
    attendedTrial: 'null',
    testScore: '',
    assessedLevel: '',
    teacherFeedback: '',
    attendedNextLesson: 'null',
    contacted: false,
    contactNote: '',
    status: 'scheduled',
  });

  // Enroll modal & credentials result
  const [enrollTarget, setEnrollTarget] = useState(null);
  const [enrollGroupId, setEnrollGroupId] = useState('');
  const [enrollSendSms, setEnrollSendSms] = useState(true);
  const [enrollSaving, setEnrollSaving] = useState(false);
  const [enrolledCreds, setEnrolledCreds] = useState(null);
  const [copiedCreds, setCopiedCreds] = useState(false);

  // Quick 3-outcome No-Show / Absent follow-up modal
  const [absentTarget, setAbsentTarget] = useState(null);
  const [absentReason, setAbsentReason] = useState('');
  const [absentDecision, setAbsentDecision] = useState('reschedule'); // 'reschedule' | 'thinking' | 'decline'
  const [absentNextDate, setAbsentNextDate] = useState(todayIsoLocal());
  const [absentSaving, setAbsentSaving] = useState(false);

  const handleQuickMarkAttended = async (trial) => {
    try {
      await receptionApi.updateTrial(trial.id, { attendedTrial: true, status: 'attended' });
      toast.success(`${trial.studentName}: sinov darsiga KELDI deb belgilandi.`, { force: true });
      await loadData();
      outlet.triggerRefresh?.();
    } catch (err) {
      toast.error(err?.message || "Saqlab bo'lmadi.");
    }
  };

  const openAbsentFollowupModal = (trial) => {
    setAbsentTarget(trial);
    setAbsentReason(trial.absenceReason || '');
    setAbsentDecision(
      trial.nextDecision === 'thinking' || trial.nextDecision === 'decline'
        ? trial.nextDecision
        : 'reschedule'
    );
    setAbsentNextDate(trial.nextTrialDate || todayIsoLocal());
  };

  const handleSubmitAbsentFollowup = async (e) => {
    e.preventDefault();
    if (!absentTarget?.id) return;
    if (!absentReason.trim()) {
      toast.error("Kelmashlik sababini kiriting.");
      return;
    }
    setAbsentSaving(true);
    try {
      await receptionApi.updateTrial(absentTarget.id, {
        attendedTrial: false,
        absenceReason: absentReason.trim(),
        nextDecision: absentDecision,
        nextTrialDate: absentDecision === 'reschedule' ? absentNextDate : undefined,
        contactNote: absentReason.trim(),
        contacted: true,
      });
      const msgMap = {
        reschedule: "Qayta sinov darsiga belgilandi!",
        thinking: "O'ylab ko'rish holatiga o'tkazildi.",
        decline: "Rad etilganlar ro'yxatiga olindi.",
      };
      toast.success(msgMap[absentDecision] || "Saqlandi.", { force: true });
      setAbsentTarget(null);
      await loadData();
      outlet.triggerRefresh?.();
    } catch (err) {
      toast.error(err?.message || "Saqlab bo'lmadi.");
    } finally {
      setAbsentSaving(false);
    }
  };

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [trialsRes, teachersRes, groupsRes] = await Promise.all([
        receptionApi.getTrials({ filter, q: search.trim() }),
        receptionApi.getTeachers(),
        receptionApi.getGroups(),
      ]);
      setItems(trialsRes.items || []);
      if (trialsRes.counts) setCounts(trialsRes.counts);
      setTeachers(teachersRes.items || []);
      setGroups(groupsRes.items || []);
    } catch (err) {
      toast.error(err.message || "Sinov darslarini yuklab bo'lmadi.");
    } finally {
      setLoading(false);
    }
  }, [filter, search, toast]);

  useEffect(() => {
    loadData();
  }, [loadData, outlet.refreshTick]);

  useEffect(() => {
    if (searchParams.get('new') === '1') {
      setCreateOpen(true);
      const next = new URLSearchParams(searchParams);
      next.delete('new');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const teacherOptions = useMemo(
    () => [
      { value: '', label: 'Ustoz tanlanmagan' },
      ...teachers.map((t) => ({
        value: t.id,
        label: stripRoleParentheses(t.fullName),
        description: t.displayCode || (t.role === 'support_teacher' ? 'Support' : 'Asosiy'),
      })),
    ],
    [teachers]
  );

  const filteredGroupsForCreate = useMemo(() => {
    if (!createForm.teacherId) return groups;
    return groups.filter(
      (g) =>
        g.mainTeacherId === createForm.teacherId ||
        g.supportTeacherId === createForm.teacherId ||
        g.thirdTeacherId === createForm.teacherId
    );
  }, [groups, createForm.teacherId]);

  const groupOptionsForCreate = useMemo(
    () => [
      { value: '', label: 'Guruh tanlanmagan' },
      ...filteredGroupsForCreate.map((g) => ({
        value: g.id,
        label: g.groupCode,
        description: [formatLevelUz(g.level), g.scheduleLabel || g.lessonDays, g.lessonStartTime].filter(Boolean).join(' · '),
      })),
    ],
    [filteredGroupsForCreate]
  );

  const allGroupOptions = useMemo(
    () => [
      { value: '', label: 'Guruhsiz (keyinroq biriktirish)' },
      ...groups.map((g) => ({
        value: g.id,
        label: g.groupCode,
        description: [formatLevelUz(g.level), g.mainTeacherName, g.lessonStartTime].filter(Boolean).join(' · '),
      })),
    ],
    [groups]
  );

  const handleTeacherChangeInCreate = (teacherId) => {
    const teacherGroups = teacherId
      ? groups.filter((g) => g.mainTeacherId === teacherId || g.supportTeacherId === teacherId)
      : groups;
    const stillValid = teacherGroups.some((g) => g.id === createForm.groupId);
    setCreateForm((prev) => ({
      ...prev,
      teacherId,
      groupId: stillValid ? prev.groupId : '',
    }));
  };

  const handleGroupChangeInCreate = (groupId) => {
    const grp = groups.find((g) => g.id === groupId);
    setCreateForm((prev) => ({
      ...prev,
      groupId,
      teacherId: grp?.mainTeacherId || prev.teacherId,
      trialTime: grp?.lessonStartTime ? String(grp.lessonStartTime).slice(0, 5) : prev.trialTime,
      assessedLevel: grp?.level || prev.assessedLevel,
    }));
  };

  const handleCreateSubmit = async (e) => {
    e.preventDefault();
    const errs = {};
    if (createForm.studentName.trim().length < 2) {
      errs.studentName = "O'quvchi ismini kiriting.";
    }
    const sp = String(createForm.studentPhone || '').trim();
    const pp = String(createForm.parentPhone || '').trim();
    if (sp && sp !== '+998' && !isValidStrictUzPhone(sp)) {
      errs.studentPhone = "Telefon +998 bilan boshlanib, 9 ta raqamdan iborat bo'lishi kerak.";
    }
    if (pp && pp !== '+998' && !isValidStrictUzPhone(pp)) {
      errs.parentPhone = "Ota-ona telefoni +998 va 9 ta raqamdan iborat bo'lishi kerak.";
    }
    if (Object.keys(errs).length > 0) {
      setCreateErrors(errs);
      return;
    }
    setCreateErrors({});
    setCreateSaving(true);
    try {
      const res = await receptionApi.createTrial({
        ...createForm,
        studentPhone: isValidStrictUzPhone(sp) ? normalizeStrictUzPhone(sp) : '',
        parentPhone: isValidStrictUzPhone(pp) ? normalizeStrictUzPhone(pp) : '',
      });
      toast.success(res.message || 'Sinov darsi yaratildi.', { force: true });
      setCreateOpen(false);
      setCreateForm({
        studentName: '',
        studentPhone: '+998 ',
        parentName: '',
        parentPhone: '',
        teacherId: '',
        groupId: '',
        trialDate: todayIsoLocal(),
        trialTime: '14:00',
        assessedLevel: '',
        contactNote: '',
      });
      await loadData();
      outlet.triggerRefresh?.();
    } catch (err) {
      if (err?.field) setCreateErrors({ [err.field]: err.message });
      toast.error(err.message || "Sinov darsini saqlab bo'lmadi.");
    } finally {
      setCreateSaving(false);
    }
  };

  const openEditModal = (trial) => {
    setEditTarget(trial);
    setEditForm({
      attendedTrial:
        trial.attendedTrial === null || trial.attendedTrial === undefined
          ? 'null'
          : trial.attendedTrial
            ? 'true'
            : 'false',
      testScore:
        trial.testScore === null || trial.testScore === undefined ? '' : String(trial.testScore),
      assessedLevel: trial.assessedLevel || '',
      teacherFeedback: trial.teacherFeedback || '',
      attendedNextLesson:
        trial.attendedNextLesson === null || trial.attendedNextLesson === undefined
          ? 'null'
          : trial.attendedNextLesson
            ? 'true'
            : 'false',
      contacted: Boolean(trial.contacted),
      contactNote: trial.contactNote || '',
      status: trial.status === 'enrolled' ? 'attended' : trial.status || 'scheduled',
    });
  };

  const handleEditSubmit = async (e) => {
    e.preventDefault();
    if (!editTarget) return;
    setEditSaving(true);
    try {
      const payload = {
        attendedTrial:
          editForm.attendedTrial === 'null' ? null : editForm.attendedTrial === 'true',
        testScore: editForm.testScore === '' ? null : Number(editForm.testScore),
        assessedLevel: editForm.assessedLevel,
        teacherFeedback: editForm.teacherFeedback,
        attendedNextLesson:
          editForm.attendedNextLesson === 'null' ? null : editForm.attendedNextLesson === 'true',
        contacted: Boolean(editForm.contacted),
        contactNote: editForm.contactNote,
        status: editForm.status,
      };
      const res = await receptionApi.updateTrial(editTarget.id, payload);
      toast.success(res.message || "Sinov darsi ma'lumotlari saqlandi.", { force: true });
      setEditTarget(null);
      await loadData();
      outlet.triggerRefresh?.();
    } catch (err) {
      toast.error(err.message || "Sinov darsini yangilab bo'lmadi.");
    } finally {
      setEditSaving(false);
    }
  };

  const handleQuickToggleContacted = async (trial) => {
    try {
      await receptionApi.updateTrial(trial.id, { contacted: !trial.contacted });
      toast.success(
        !trial.contacted ? "Bog'lanildi deb belgilandi." : "Bog'lanilmagan holatga qaytarildi.",
        { force: true }
      );
      await loadData();
      outlet.triggerRefresh?.();
    } catch (err) {
      toast.error(err.message || "Holatni yangilab bo'lmadi.");
    }
  };

  const openEnrollModal = (trial) => {
    setEnrollTarget(trial);
    setEnrollGroupId(trial.groupId || '');
    setEnrollSendSms(true);
    setEnrolledCreds(null);
    setCopiedCreds(false);
  };

  const handleEnrollSubmit = async (e) => {
    e.preventDefault();
    if (!enrollTarget) return;
    setEnrollSaving(true);
    try {
      const res = await receptionApi.enrollTrial(enrollTarget.id, {
        groupId: enrollGroupId,
        sendSms: enrollSendSms,
      });
      toast.success(res.message || "Doimiy o'quvchi sifatida ro'yxatga olindi.", { force: true });
      setEnrolledCreds({
        fullName: res.student?.fullName || enrollTarget.studentName,
        groupCode: res.student?.groupCode || 'Guruhsiz',
        displayCode: res.credentials?.displayCode || '',
        password: res.credentials?.password || '',
      });
      await loadData();
      outlet.triggerRefresh?.();
    } catch (err) {
      toast.error(err.message || "Doimiy o'quvchi qilishda xatolik.");
    } finally {
      setEnrollSaving(false);
    }
  };

  const handleCopyCredentials = async () => {
    if (!enrolledCreds) return;
    const text = `Blue O'quvchi kirish ma'lumotlari\nIsm: ${enrolledCreds.fullName}\nID: ${enrolledCreds.displayCode}\nParol: ${enrolledCreds.password}\nGuruh: ${enrolledCreds.groupCode}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCreds(true);
      toast.success("Kirish ma'lumotlari nusxalandi.", { force: true });
    } catch {
      toast.error("Nusxalab bo'lmadi.");
    }
  };

  return (
    <div className="w-full space-y-5 pb-8">
      {/* Sub-header Bar (no duplicate H1 repeating topbar title) */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <p className="text-[13.5px] text-[var(--text-secondary)]">
          Yangi qiziquvchilarni sinov darsiga yozish, test natijasi, qayta aloqa va 1 bosishda doimiy o'quvchi qilish.
        </p>
        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="inline-flex items-center justify-center gap-2 h-9 px-3.5 rounded-lg bg-[var(--accent-primary)] text-white text-[13px] font-semibold hover:opacity-95 transition cursor-pointer shrink-0 self-start sm:self-auto"
        >
          <Plus size={15} strokeWidth={1.8} />
          Yangi sinov darsi
        </button>
      </div>

      {/* Filter Tabs + Search */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-xl p-3 space-y-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {TABS.map((t) => {
            const active = filter === t.key;
            const count = counts[t.key] ?? 0;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setFilter(t.key)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12.5px] font-semibold transition cursor-pointer ${
                  active
                    ? 'bg-[var(--accent-primary)] text-white'
                    : 'bg-[var(--bg-secondary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-primary)]'
                }`}
              >
                <span>{t.label}</span>
                <span
                  className={`text-[11px] font-bold tabular-nums px-1.5 py-0.5 rounded ${
                    active ? 'bg-white/20 text-white' : 'bg-[var(--bg-card)] text-[var(--text-primary)]'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="relative max-w-md">
          <Search
            size={15}
            strokeWidth={1.65}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Ism, telefon, ustoz yoki guruh bo'yicha qidirish..."
            className={`${INPUT_CLS} pl-9`}
          />
        </div>
      </div>

      {/* Table */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-xl overflow-hidden">
        {loading ? (
          <div className="py-16 flex items-center justify-center">
            <div className="animate-spin rounded-full h-7 w-7 border-2 border-[var(--accent-primary)] border-t-transparent" />
          </div>
        ) : items.length === 0 ? (
          <div className="py-16 px-4 text-center">
            <Calendar size={32} strokeWidth={1.5} className="mx-auto text-[var(--text-muted)] mb-2.5" />
            <p className="text-[14px] font-semibold text-[var(--text-primary)]">
              Sinov darslari topilmadi
            </p>
            <p className="text-[12.5px] text-[var(--text-secondary)] mt-1">
              Yangi sinov darsiga yozish uchun yuqoridagi tugmani bosing.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[920px]">
              <thead>
                <tr className="border-b border-[var(--border-primary)] bg-[var(--bg-secondary)]/60 text-[11.5px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                  <th className="py-3 px-4">O'quvchi va aloqa</th>
                  <th className="py-3 px-4">Ustoz / Guruh / Vaqt</th>
                  <th className="py-3 px-4">Holat</th>
                  <th className="py-3 px-4">Test va daraja</th>
                  <th className="py-3 px-4">Aloqa va keyingi dars</th>
                  <th className="py-3 px-4 text-right">Amallar</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-primary)] text-[13px]">
                {items.map((trial) => {
                  const badge = getStatusBadge(trial);
                  const isEnrolled = trial.status === 'enrolled';
                  return (
                    <tr
                      key={trial.id}
                      className="hover:bg-[var(--bg-secondary)]/40 transition-colors"
                    >
                      <td className="py-3.5 px-4 align-top">
                        <div className="font-semibold text-[var(--text-primary)]">
                          {trial.studentName}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 mt-1 text-[12px] text-[var(--text-secondary)]">
                          {trial.studentPhone ? (
                            <a
                              href={`tel:${trial.studentPhone}`}
                              className="inline-flex items-center gap-1 hover:text-[var(--accent-primary)] tabular-nums"
                            >
                              <Phone size={12} strokeWidth={1.65} />
                              {trial.studentPhone}
                            </a>
                          ) : (
                            <span className="text-[var(--text-muted)]">Telefon yo'q</span>
                          )}
                        </div>
                        {(trial.parentName || trial.parentPhone) && (
                          <div className="text-[11.5px] text-[var(--text-secondary)] mt-0.5 tabular-nums">
                            Ota-ona: {[trial.parentName, trial.parentPhone].filter(Boolean).join(' · ')}
                          </div>
                        )}
                      </td>

                      <td className="py-3.5 px-4 align-top">
                        <div className="font-medium text-[var(--text-primary)]">
                          {stripRoleParentheses(trial.teacherName) || 'Ustoz belgilanmagan'}
                        </div>
                        <div className="text-[12px] text-[var(--text-secondary)] mt-0.5">
                          {trial.groupCode ? (
                            <span className="font-semibold text-[var(--text-primary)]">
                              {trial.groupCode}
                            </span>
                          ) : (
                            <span>Guruhsiz</span>
                          )}
                          {' · '}
                          <span className="tabular-nums">
                            {trial.trialDate || '—'} {trial.trialTime || ''}
                          </span>
                        </div>
                      </td>

                      <td className="py-3.5 px-4 align-top">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11.5px] font-semibold ${badge.cls}`}
                        >
                          {trial.status === 'enrolled' || trial.attendedTrial === true ? (
                            <CheckCircle2 size={12} strokeWidth={1.8} />
                          ) : trial.attendedTrial === false ? (
                            <XCircle size={12} strokeWidth={1.8} />
                          ) : (
                            <Clock size={12} strokeWidth={1.8} />
                          )}
                          {badge.label}
                        </span>
                        {trial.absenceReason && (
                          <p className="text-[11.5px] text-rose-600 dark:text-rose-400 mt-1 max-w-[220px] line-clamp-2">
                            Sabab: {trial.absenceReason}
                          </p>
                        )}
                        {trial.nextTrialDate && trial.status === 'follow_up' && (
                          <p className="text-[11px] text-indigo-600 dark:text-indigo-400 mt-0.5 tabular-nums">
                            Qayta sinov: {trial.nextTrialDate}
                          </p>
                        )}
                        {trial.teacherFeedback && (
                          <p className="text-[11.5px] text-[var(--text-secondary)] mt-1.5 max-w-[220px] line-clamp-2">
                            {trial.teacherFeedback}
                          </p>
                        )}
                      </td>

                      <td className="py-3.5 px-4 align-top">
                        <div className="font-bold tabular-nums text-[var(--text-primary)]">
                          {trial.testScore !== null && trial.testScore !== undefined
                            ? `${trial.testScore} ball`
                            : '—'}
                        </div>
                        <div className="text-[12px] text-[var(--text-secondary)] mt-0.5">
                          {trial.assessedLevel || 'Daraja belgilanmagan'}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 align-top space-y-1.5">
                        <button
                          type="button"
                          onClick={() => handleQuickToggleContacted(trial)}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11.5px] font-semibold cursor-pointer transition ${
                            trial.contacted
                              ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25'
                              : 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border border-amber-500/25 hover:opacity-85'
                          }`}
                        >
                          <MessageSquare size={11} strokeWidth={1.75} />
                          {trial.contacted ? "Bog'lanilgan" : "Bog'lanilmagan"}
                        </button>
                        <div className="text-[11.5px] text-[var(--text-secondary)]">
                          Keyingi dars:{' '}
                          <span className="font-medium text-[var(--text-primary)]">
                            {trial.attendedNextLesson === true
                              ? 'Keldi'
                              : trial.attendedNextLesson === false
                                ? 'Kelmadi'
                                : '—'}
                          </span>
                        </div>
                        {trial.contactNote && (
                          <p className="text-[11.5px] text-[var(--text-secondary)] max-w-[200px] line-clamp-1">
                            {trial.contactNote}
                          </p>
                        )}
                      </td>

                      <td className="py-3.5 px-4 align-top text-right">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          {!isEnrolled && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleQuickMarkAttended(trial)}
                                className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-[12px] font-semibold cursor-pointer hover:opacity-90"
                              >
                                <CheckCircle2 size={13} />
                                Keldi
                              </button>
                              <button
                                type="button"
                                onClick={() => openAbsentFollowupModal(trial)}
                                className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300 text-[12px] font-semibold cursor-pointer hover:opacity-90"
                              >
                                <XCircle size={13} />
                                Kelmadi
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => openEditModal(trial)}
                            className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] text-[12px] font-semibold text-[var(--text-primary)] hover:border-[var(--accent-primary)] transition cursor-pointer"
                          >
                            <SlidersHorizontal size={13} strokeWidth={1.65} />
                            Natija
                          </button>
                          {!isEnrolled && (
                            <button
                              type="button"
                              onClick={() => openEnrollModal(trial)}
                              className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg bg-[var(--accent-primary)] text-white text-[12px] font-semibold hover:opacity-95 transition cursor-pointer"
                            >
                              <UserCheck size={13} strokeWidth={1.75} />
                              Doimiy o'quvchi →
                            </button>
                          )}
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

      {/* Create Trial Modal */}
      {createOpen && (
        <div
          className="fixed inset-0 z-[320] bg-black/60 flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setCreateOpen(false);
          }}
        >
          <div className="w-full max-w-xl bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-2xl overflow-hidden max-h-[92vh] flex flex-col">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-primary)]">
              <div>
                <h2 className="text-[16px] font-bold text-[var(--text-primary)]">
                  Yangi sinov darsiga yozish
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)] cursor-pointer"
                aria-label="Yopish"
              >
                <X size={18} strokeWidth={1.65} />
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="p-5 space-y-4 overflow-y-auto" noValidate>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className={LABEL_CLS}>O&apos;quvchi ism-familiyasi *</label>
                  <input
                    type="text"
                    value={createForm.studentName}
                    onChange={(e) => {
                      setCreateForm((p) => ({ ...p, studentName: e.target.value }));
                      if (createErrors.studentName) setCreateErrors({ ...createErrors, studentName: '' });
                    }}
                    placeholder="Masalan: Jasur Karimov"
                    className={INPUT_CLS}
                    style={createErrors.studentName ? { borderColor: 'var(--danger)' } : undefined}
                  />
                  {createErrors.studentName && (
                    <p className="text-[11px] mt-1" style={{ color: 'var(--danger)' }}>
                      {createErrors.studentName}
                    </p>
                  )}
                </div>
                <div>
                  <label className={LABEL_CLS}>O&apos;quvchi telefoni</label>
                  <input
                    type="tel"
                    value={createForm.studentPhone}
                    onChange={(e) => {
                      setCreateForm((p) => ({ ...p, studentPhone: formatUzPhoneInput(e.target.value) }));
                      if (createErrors.studentPhone) setCreateErrors({ ...createErrors, studentPhone: '' });
                    }}
                    placeholder="+998 90 123 45 67"
                    className={`${INPUT_CLS} tabular-nums`}
                    style={createErrors.studentPhone ? { borderColor: 'var(--danger)' } : undefined}
                  />
                  {createErrors.studentPhone && (
                    <p className="text-[11px] mt-1" style={{ color: 'var(--danger)' }}>
                      {createErrors.studentPhone}
                    </p>
                  )}
                </div>
                <div>
                  <label className={LABEL_CLS}>Ota-ona ismi</label>
                  <input
                    type="text"
                    value={createForm.parentName}
                    onChange={(e) =>
                      setCreateForm((p) => ({ ...p, parentName: e.target.value }))
                    }
                    placeholder="Ota yoki ona ismi"
                    className={INPUT_CLS}
                  />
                </div>
                <div>
                  <label className={LABEL_CLS}>Ota-ona telefoni</label>
                  <input
                    type="tel"
                    value={createForm.parentPhone}
                    onChange={(e) => {
                      setCreateForm((p) => ({ ...p, parentPhone: formatUzPhoneInput(e.target.value) }));
                      if (createErrors.parentPhone) setCreateErrors({ ...createErrors, parentPhone: '' });
                    }}
                    placeholder="+998 90 987 65 43"
                    className={`${INPUT_CLS} tabular-nums`}
                    style={createErrors.parentPhone ? { borderColor: 'var(--danger)' } : undefined}
                  />
                  {createErrors.parentPhone && (
                    <p className="text-[11px] mt-1" style={{ color: 'var(--danger)' }}>
                      {createErrors.parentPhone}
                    </p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className={LABEL_CLS}>Ustoz</label>
                  <Select
                    value={createForm.teacherId}
                    onChange={handleTeacherChangeInCreate}
                    options={teacherOptions}
                    placeholder="Ustozni tanlang"
                  />
                </div>
                <div>
                  <label className={LABEL_CLS}>Guruh</label>
                  <Select
                    value={createForm.groupId}
                    onChange={handleGroupChangeInCreate}
                    options={groupOptionsForCreate}
                    placeholder="Guruhni tanlang"
                  />
                </div>
                <div>
                  <label className={LABEL_CLS}>Sinov sanasi</label>
                  <input
                    type="date"
                    value={createForm.trialDate}
                    onChange={(e) =>
                      setCreateForm((p) => ({ ...p, trialDate: e.target.value }))
                    }
                    className={INPUT_CLS}
                  />
                </div>
                <div>
                  <label className={LABEL_CLS}>Sinov vaqti</label>
                  <input
                    type="time"
                    value={createForm.trialTime}
                    onChange={(e) =>
                      setCreateForm((p) => ({ ...p, trialTime: e.target.value }))
                    }
                    className={INPUT_CLS}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className={LABEL_CLS}>Taxminiy daraja</label>
                  <Select
                    value={createForm.assessedLevel}
                    onChange={(v) => setCreateForm((p) => ({ ...p, assessedLevel: v }))}
                    options={LEVEL_OPTIONS}
                    placeholder="Darajani tanlang"
                  />
                </div>
                <div>
                  <label className={LABEL_CLS}>Izoh / Eslatma</label>
                  <input
                    type="text"
                    value={createForm.contactNote}
                    onChange={(e) =>
                      setCreateForm((p) => ({ ...p, contactNote: e.target.value }))
                    }
                    placeholder="Qayerdan kelgani yoki talabi"
                    className={INPUT_CLS}
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[var(--border-primary)]">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="h-9 px-4 rounded-lg border border-[var(--border-primary)] text-[13px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  Bekor qilish
                </button>
                <button
                  type="submit"
                  disabled={createSaving}
                  className="h-9 px-4 rounded-lg bg-[var(--accent-primary)] text-white text-[13px] font-semibold hover:opacity-95 disabled:opacity-50 cursor-pointer"
                >
                  {createSaving ? 'Saqlanmoqda...' : 'Sinov darsini saqlash'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Trial Result / Contact Modal */}
      {editTarget && (
        <div className="fixed inset-0 z-[320] bg-black/60 flex items-center justify-center p-4">
          <div className="w-full max-w-xl bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-2xl overflow-hidden max-h-[92vh] flex flex-col">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-primary)]">
              <div>
                <h2 className="text-[16px] font-bold text-[var(--text-primary)]">
                  Sinov natijasi va aloqa — {editTarget.studentName}
                </h2>
                <p className="text-[12px] text-[var(--text-secondary)]">
                  {editTarget.teacherName || 'Ustoz belgilanmagan'} · {editTarget.groupCode || 'Guruhsiz'} ·{' '}
                  {editTarget.trialDate} {editTarget.trialTime}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)] cursor-pointer"
                aria-label="Yopish"
              >
                <X size={18} strokeWidth={1.65} />
              </button>
            </div>

            <form onSubmit={handleEditSubmit} className="p-5 space-y-4 overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className={LABEL_CLS}>Sinov darsiga kirdimi?</label>
                  <Select
                    value={editForm.attendedTrial}
                    onChange={(v) => setEditForm((p) => ({ ...p, attendedTrial: v }))}
                    options={TRI_STATE_OPTIONS}
                  />
                </div>
                <div>
                  <label className={LABEL_CLS}>Holat</label>
                  <Select
                    value={editForm.status}
                    onChange={(v) => setEditForm((p) => ({ ...p, status: v }))}
                    options={STATUS_OPTIONS}
                  />
                </div>
                <div>
                  <label className={LABEL_CLS}>Test natijasi (0–100)</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={editForm.testScore}
                    onChange={(e) => setEditForm((p) => ({ ...p, testScore: e.target.value }))}
                    placeholder="Bo'sh qoldirsa —"
                    className={INPUT_CLS}
                  />
                </div>
                <div>
                  <label className={LABEL_CLS}>Aniqlangan daraja</label>
                  <Select
                    value={editForm.assessedLevel}
                    onChange={(v) => setEditForm((p) => ({ ...p, assessedLevel: v }))}
                    options={LEVEL_OPTIONS}
                  />
                </div>
              </div>

              <div>
                <label className={LABEL_CLS}>Ustoz xulosasi</label>
                <textarea
                  rows={2}
                  value={editForm.teacherFeedback}
                  onChange={(e) =>
                    setEditForm((p) => ({ ...p, teacherFeedback: e.target.value }))
                  }
                  placeholder="Sinov darsida qanday qatnashdi, qaysi guruh mos?"
                  className="w-full p-3 rounded-lg text-[13.5px] bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent-primary)]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 items-end">
                <div>
                  <label className={LABEL_CLS}>Keyingi darsga keldimi?</label>
                  <Select
                    value={editForm.attendedNextLesson}
                    onChange={(v) => setEditForm((p) => ({ ...p, attendedNextLesson: v }))}
                    options={TRI_STATE_OPTIONS}
                  />
                </div>
                <label className="flex items-center gap-2.5 h-10 px-3 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editForm.contacted}
                    onChange={(e) =>
                      setEditForm((p) => ({ ...p, contacted: e.target.checked }))
                    }
                    className="h-4 w-4 accent-[var(--accent-primary)]"
                  />
                  <span className="text-[13px] font-medium text-[var(--text-primary)]">
                    Ota-ona / o'quvchi bilan bog'lanildi
                  </span>
                </label>
              </div>

              <div>
                <label className={LABEL_CLS}>Aloqa izohi</label>
                <input
                  type="text"
                  value={editForm.contactNote}
                  onChange={(e) =>
                    setEditForm((p) => ({ ...p, contactNote: e.target.value }))
                  }
                  placeholder="Qabulxona qo'ng'irog'i natijasi..."
                  className={INPUT_CLS}
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[var(--border-primary)]">
                <button
                  type="button"
                  onClick={() => setEditTarget(null)}
                  className="h-9 px-4 rounded-lg border border-[var(--border-primary)] text-[13px] font-semibold text-[var(--text-secondary)] cursor-pointer"
                >
                  Bekor qilish
                </button>
                <button
                  type="submit"
                  disabled={editSaving}
                  className="h-9 px-4 rounded-lg bg-[var(--accent-primary)] text-white text-[13px] font-semibold hover:opacity-95 disabled:opacity-50 cursor-pointer"
                >
                  {editSaving ? 'Saqlanmoqda...' : 'Natijani saqlash'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Enroll Confirmation & Credentials Modal */}
      {enrollTarget && (
        <div className="fixed inset-0 z-[320] bg-black/60 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-primary)]">
              <h2 className="text-[16px] font-bold text-[var(--text-primary)]">
                {enrolledCreds ? "O'quvchi hisobi yaratildi" : "Doimiy o'quvchi qilish"}
              </h2>
              <button
                type="button"
                onClick={() => {
                  setEnrollTarget(null);
                  setEnrolledCreds(null);
                }}
                className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)] cursor-pointer"
              >
                <X size={18} strokeWidth={1.65} />
              </button>
            </div>

            {enrolledCreds ? (
              <div className="p-5 space-y-4">
                <p className="text-[13px] text-[var(--text-secondary)]">
                  <strong className="text-[var(--text-primary)]">{enrolledCreds.fullName}</strong>{' '}
                  muvaffaqiyatli ro'yxatga olindi. Quyidagi kirish ma'lumotlarini o'quvchiga bering:
                </p>
                <div className="p-4 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-primary)] space-y-2 text-[13.5px]">
                  <div className="flex justify-between">
                    <span className="text-[var(--text-secondary)]">O'quvchi ID:</span>
                    <span className="font-bold font-mono text-[var(--text-primary)]">
                      {enrolledCreds.displayCode}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--text-secondary)]">Vaqtinchalik parol:</span>
                    <span className="font-bold font-mono text-[var(--text-primary)]">
                      {enrolledCreds.password}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--text-secondary)]">Guruh:</span>
                    <span className="font-semibold text-[var(--text-primary)]">
                      {enrolledCreds.groupCode}
                    </span>
                  </div>
                </div>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={handleCopyCredentials}
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] text-[13px] font-semibold text-[var(--text-primary)] cursor-pointer"
                  >
                    {copiedCreds ? <Check size={15} /> : <Copy size={15} />}
                    {copiedCreds ? 'Nusxalandi' : 'Nusxalash'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEnrollTarget(null);
                      setEnrolledCreds(null);
                    }}
                    className="h-9 px-4 rounded-lg bg-[var(--accent-primary)] text-white text-[13px] font-semibold cursor-pointer"
                  >
                    Tayyor
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleEnrollSubmit} className="p-5 space-y-4">
                <p className="text-[13px] text-[var(--text-secondary)]">
                  <strong className="text-[var(--text-primary)]">{enrollTarget.studentName}</strong>{' '}
                  uchun avtomatik Blue o'quvchi ID va vaqtinchalik parol yaratiladi.
                </p>

                <div>
                  <label className={LABEL_CLS}>Guruhga biriktirish</label>
                  <Select
                    value={enrollGroupId}
                    onChange={setEnrollGroupId}
                    options={allGroupOptions}
                    placeholder="Guruhni tanlang"
                  />
                </div>

                <label className="flex items-center gap-2.5 p-3 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={enrollSendSms}
                    onChange={(e) => setEnrollSendSms(e.target.checked)}
                    className="h-4 w-4 accent-[var(--accent-primary)]"
                  />
                  <span className="text-[13px] font-medium text-[var(--text-primary)]">
                    Login va parolni SMS orqali yuborish
                  </span>
                </label>

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-primary)]">
                  <button
                    type="button"
                    onClick={() => setEnrollTarget(null)}
                    className="h-9 px-4 rounded-lg border border-[var(--border-primary)] text-[13px] font-semibold text-[var(--text-secondary)] cursor-pointer"
                  >
                    Bekor qilish
                  </button>
                  <button
                    type="submit"
                    disabled={enrollSaving}
                    className="h-9 px-4 rounded-lg bg-[var(--accent-primary)] text-white text-[13px] font-semibold hover:opacity-95 disabled:opacity-50 cursor-pointer"
                  >
                    {enrollSaving ? 'Rasmiylashtirilmoqda...' : "Doimiy o'quvchi qilish"}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* 3-Outcome Absent Trial Follow-up Modal */}
      {absentTarget && (
        <div
          className="fixed inset-0 z-[350] bg-black/60 flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !absentSaving) setAbsentTarget(null);
          }}
        >
          <div className="w-full max-w-md bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-primary)]">
              <div>
                <h2 className="text-[15px] font-bold text-[var(--text-primary)]">
                  Sinov darsiga kelmadi — Qo&apos;ng&apos;iroq natijasi
                </h2>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                  {absentTarget.studentName}
                  {absentTarget.studentPhone && (
                    <>
                      {' · '}
                      <a href={`tel:${absentTarget.studentPhone}`} className="underline text-[var(--accent-primary)]">
                        {absentTarget.studentPhone}
                      </a>
                    </>
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAbsentTarget(null)}
                className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)] cursor-pointer"
                aria-label="Yopish"
              >
                <X size={16} />
              </button>
            </div>
            <form onSubmit={handleSubmitAbsentFollowup} className="p-5 space-y-4">
              <div>
                <label className={LABEL_CLS}>Nima sababdan kelmadi? *</label>
                <textarea
                  rows={2}
                  required
                  value={absentReason}
                  onChange={(e) => setAbsentReason(e.target.value)}
                  placeholder="Masalan: Ishdan ulgurmadi, betob, vaqti to'g'ri kelmadi..."
                  className="w-full p-3 rounded-lg text-[13px] bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-[var(--text-primary)] outline-none focus:border-[var(--accent-primary)]"
                />
              </div>
              <div className="space-y-2">
                <label className={LABEL_CLS}>Keyingi darsga kelasizmi?</label>
                <div className="grid grid-cols-1 gap-2">
                  {[
                    { id: 'reschedule', label: 'Ha, boraman (Qayta sinovga yozish)' },
                    { id: 'thinking', label: "O'ylab ko'raman (Qayta aloqa)" },
                    { id: 'decline', label: "Yo'q, o'qimayman (Rad etdi)" },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setAbsentDecision(opt.id)}
                      className="h-10 px-3.5 rounded-xl text-left text-xs font-semibold cursor-pointer transition-colors"
                      style={{
                        background: absentDecision === opt.id ? 'var(--accent-primary)' : 'var(--bg-secondary)',
                        border: absentDecision === opt.id ? '1px solid var(--accent-primary)' : '1px solid var(--border-primary)',
                        color: absentDecision === opt.id ? '#FFFFFF' : 'var(--text-primary)',
                      }}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
              {absentDecision === 'reschedule' && (
                <div>
                  <label className={LABEL_CLS}>Qayta sinov sanasi</label>
                  <input
                    type="date"
                    value={absentNextDate}
                    onChange={(e) => setAbsentNextDate(e.target.value)}
                    className={INPUT_CLS}
                  />
                </div>
              )}
              <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-primary)]">
                <button
                  type="button"
                  onClick={() => setAbsentTarget(null)}
                  className="h-9 px-4 rounded-lg border border-[var(--border-primary)] text-xs font-semibold cursor-pointer"
                >
                  Bekor qilish
                </button>
                <button
                  type="submit"
                  disabled={absentSaving}
                  className="h-9 px-4 rounded-lg bg-[var(--accent-primary)] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  {absentSaving ? 'Saqlanmoqda...' : 'Saqlash'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
