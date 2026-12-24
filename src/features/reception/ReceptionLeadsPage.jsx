import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate, useOutletContext } from 'react-router-dom';
import {
  Search,
  Plus,
  Phone,
  Copy,
  Check,
  ArrowLeft,
  Clock,
  CalendarPlus,
  UserPlus,
  X,
  Inbox,
  MessageSquare,
  PhoneCall,
  Loader2,
  Send,
  PhoneIncoming,
  GraduationCap,
} from 'lucide-react';
import receptionApi from '../../services/receptionApi';
import Select from '../../shared/components/ui/Select';
import { useToast } from '../../shared/hooks/useToast';
import {
  formatUzPhoneInput,
  isValidStrictUzPhone,
  normalizeStrictUzPhone,
} from '../../shared/utils/validation';

const SOURCE_TABS = [
  { id: 'all', label: 'Barchasi' },
  { id: 'instagram_ads', label: 'Target (Reklama)' },
  { id: 'instagram_dm', label: 'Instagram Direct' },
  { id: 'telegram', label: 'Telegram' },
  { id: 'website', label: 'Sayt' },
  { id: 'phone', label: "Qo'ng'iroq" },
];

const ALLOWED_TRANSITIONS_UI = {
  new: ['contacted', 'lost'],
  contacted: ['trial_booked', 'payment_pending', 'lost'],
  callback: ['trial_booked', 'payment_pending', 'lost'],
  trial_booked: ['trial_attended', 'contacted', 'lost'],
  trial: ['trial_attended', 'contacted', 'lost'],
  trial_attended: ['payment_pending', 'trial_booked', 'lost'],
  payment_pending: ['enrolled', 'contacted', 'lost'],
  enrolled: [],
  lost: ['contacted'],
};

const KANBAN_STAGES = [
  { value: 'new', label: 'Yangi lid', dot: '#2563EB' },
  { value: 'contacted', label: "Bog'lanildi", dot: '#0284C7' },
  { value: 'trial_booked', label: 'Sinovga yozildi', dot: '#4F46E5' },
  { value: 'trial_attended', label: 'Sinovga keldi', dot: '#7C3AED' },
  { value: 'payment_pending', label: "To'lov kutilmoqda", dot: '#D97706' },
  { value: 'enrolled', label: "O'quvchi bo'ldi", dot: '#16A34A' },
  { value: 'lost', label: 'Otkaz (Rad etildi)', dot: '#DC2626' },
];

const LOST_REASONS = [
  'Narxi qimmat',
  "Vaqti to'g'ri kelmadi",
  'Joylashuv uzoq',
  "Onlayn kurs yo'q",
  'Raqobatchiga ketdi',
  'Javob bermadi',
  'Boshqa',
];

const STAGE_OPTIONS = [
  { value: 'all', label: 'Barcha bosqichlar' },
  ...KANBAN_STAGES.map((s) => ({ value: s.value, label: s.label })),
];

const LEAD_STAGE_EDIT_OPTIONS = KANBAN_STAGES.map((s) => ({ value: s.value, label: s.label }));

function getAllowedStageOptions(rawStage) {
  const norm =
    rawStage === 'callback' ? 'contacted' : rawStage === 'trial' ? 'trial_booked' : rawStage || 'new';
  const allowed = ALLOWED_TRANSITIONS_UI[norm] || [];
  const validSet = new Set([norm, ...allowed]);
  return LEAD_STAGE_EDIT_OPTIONS.filter((opt) => validSet.has(opt.value));
}

const SOURCE_CREATE_OPTIONS = [
  { value: 'phone', label: "Qo'ng'iroq" },
  { value: 'instagram', label: 'Instagram' },
  { value: 'telegram', label: 'Telegram' },
  { value: 'website', label: 'Sayt' },
  { value: 'walk_in', label: 'Markazga kelgan' },
];

const OUTCOME_CHIPS = [
  { id: 'answered', label: 'Gaplashdim' },
  { id: 'no_answer', label: "Ko'tarmadi" },
  { id: 'busy', label: 'Band edi' },
  { id: 'thinking', label: "O'ylab ko'radi" },
  { id: 'trial_agreed', label: 'Sinovga keladi' },
  { id: 'declined', label: 'Rad etdi' },
];

const SOURCE_LABELS = {
  instagram: 'Instagram',
  telegram: 'Telegram',
  website: 'Sayt',
  phone: "Qo'ng'iroq",
  walk_in: 'Tashrif',
};

const STAGE_META = {
  new: { label: 'Yangi lid', dot: '#2563EB' },
  contacted: { label: "Bog'lanildi", dot: '#0284C7' },
  callback: { label: "Bog'lanildi", dot: '#0284C7' },
  trial_booked: { label: 'Sinovga yozildi', dot: '#4F46E5' },
  trial: { label: 'Sinovga yozildi', dot: '#4F46E5' },
  trial_attended: { label: 'Sinovga keldi', dot: '#7C3AED' },
  payment_pending: { label: "To'lov kutilmoqda", dot: '#D97706' },
  enrolled: { label: "O'quvchi bo'ldi", dot: '#16A34A' },
  lost: { label: 'Otkaz', dot: '#DC2626' },
};

const OUTCOME_LABELS = {
  answered: 'Gaplashildi',
  no_answer: "Ko'tarmadi",
  busy: 'Band edi',
  thinking: "O'ylab ko'radi",
  trial_agreed: 'Sinovga keladi',
  declined: 'Rad etdi',
};

function formatShortDateTime(iso) {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  const now = new Date();
  const sameDay =
    dt.getFullYear() === now.getFullYear() &&
    dt.getMonth() === now.getMonth() &&
    dt.getDate() === now.getDate();
  const hh = String(dt.getHours()).padStart(2, '0');
  const mm = String(dt.getMinutes()).padStart(2, '0');
  if (sameDay) return `${hh}:${mm}`;
  const dd = String(dt.getDate()).padStart(2, '0');
  const mo = String(dt.getMonth() + 1).padStart(2, '0');
  return `${dd}.${mo} ${hh}:${mm}`;
}

function todayIsoLocal() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export default function ReceptionLeadsPage() {
  const navigate = useNavigate();
  const outlet = useOutletContext() || {};
  const { refreshTick = 0, triggerRefresh } = outlet;
  const { toast } = useToast();

  const [sourceTab, setSourceTab] = useState('all');
  const [stageFilter, setStageFilter] = useState('all');
  const [lostReasonFilter, setLostReasonFilter] = useState('all');
  const [viewMode, setViewMode] = useState(() =>
    typeof window !== 'undefined' && window.innerWidth >= 1024 ? 'kanban' : 'list'
  );
  const [dragLeadId, setDragLeadId] = useState('');
  const [dragOverStage, setDragOverStage] = useState('');
  const [lostReasonCounts, setLostReasonCounts] = useState({});
  const [lostModalTarget, setLostModalTarget] = useState(null);
  const [lostReasonInput, setLostReasonInput] = useState(LOST_REASONS[0]);
  const [lostNoteInput, setLostNoteInput] = useState('');
  const [savingLost, setSavingLost] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const [leads, setLeads] = useState([]);
  const [countsBySource, setCountsBySource] = useState({
    all: 0,
    instagram: 0,
    telegram: 0,
    website: 0,
    phone: 0,
  });
  const [loadingList, setLoadingList] = useState(true);

  const [selectedId, setSelectedId] = useState('');
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);
  const [detailLead, setDetailLead] = useState(null);
  const [detailLogs, setDetailLogs] = useState([]);
  const [loadingDetail, setLoadingDetail] = useState(false);

  // Call answer form state
  const [outcome, setOutcome] = useState('answered');
  const [answerText, setAnswerText] = useState('');
  const [nextCallAt, setNextCallAt] = useState('');
  const [savingCall, setSavingCall] = useState(false);
  const [copiedPhone, setCopiedPhone] = useState(false);

  // Groups for trial & student conversion modals
  const [groups, setGroups] = useState([]);

  // Create lead modal
  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState({
    fullName: '',
    phone: '',
    source: 'phone',
    interestedCourse: '',
    preferredTime: '',
    note: '',
  });
  const [createError, setCreateError] = useState('');
  const [creatingLead, setCreatingLead] = useState(false);

  // Book trial modal
  const [trialModalOpen, setTrialModalOpen] = useState(false);
  const [trialForm, setTrialForm] = useState({
    groupId: '',
    trialDate: todayIsoLocal(),
    trialTime: '15:00',
    note: '',
    sendSms: true,
  });
  const [bookingTrial, setBookingTrial] = useState(false);

  // Convert student modal
  const [convertModalOpen, setConvertModalOpen] = useState(false);
  const [convertForm, setConvertForm] = useState({ groupId: '', sendSms: true });
  const [convertingStudent, setConvertingStudent] = useState(false);
  const [createdCredentials, setCreatedCredentials] = useState(null);

  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [igState, setIgState] = useState({ connected: false, setupHint: '', threads: [], loaded: false });
  const [igThreadId, setIgThreadId] = useState('');
  const [igMessages, setIgMessages] = useState([]);
  const [igReplyText, setIgReplyText] = useState('');
  const [igSending, setIgSending] = useState(false);

  // Instant caller lookup (last digits / full phone / name) across leads + students + trials
  const [callerQuery, setCallerQuery] = useState('');
  const [callerLoading, setCallerLoading] = useState(false);
  const [callerResult, setCallerResult] = useState(null);
  const [extraPhoneTarget, setExtraPhoneTarget] = useState(null); // { studentId, fullName }
  const [extraPhoneVal, setExtraPhoneVal] = useState('');
  const [extraPhoneLabel, setExtraPhoneLabel] = useState("Qo'shimcha raqam");
  const [savingExtraPhone, setSavingExtraPhone] = useState(false);

  useEffect(() => {
    const q = callerQuery.trim();
    if (q.length < 2) {
      setCallerResult(null);
      setCallerLoading(false);
      return;
    }
    let alive = true;
    setCallerLoading(true);
    const timer = setTimeout(() => {
      receptionApi
        .lookupCaller(q)
        .then((res) => {
          if (alive) setCallerResult(res || { leads: [], students: [], trials: [] });
        })
        .catch(() => {
          if (alive) setCallerResult({ leads: [], students: [], trials: [], error: true });
        })
        .finally(() => {
          if (alive) setCallerLoading(false);
        });
    }, 220);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [callerQuery]);

  const handleSaveExtraPhone = async (e) => {
    e.preventDefault();
    if (!extraPhoneTarget?.studentId || !extraPhoneVal.trim()) return;
    setSavingExtraPhone(true);
    try {
      const res = await receptionApi.addStudentExtraPhone(extraPhoneTarget.studentId, {
        phone: extraPhoneVal.trim(),
        label: extraPhoneLabel.trim() || "Qo'shimcha raqam",
      });
      toast.success(res?.message || "Qo'shimcha raqam saqlandi.", { force: true });
      setExtraPhoneTarget(null);
      setExtraPhoneVal('');
      if (callerQuery.trim().length >= 2) {
        const refreshed = await receptionApi.lookupCaller(callerQuery.trim()).catch(() => null);
        if (refreshed) setCallerResult(refreshed);
      }
      triggerRefresh?.();
    } catch (err) {
      toast.error(err?.message || "Raqamni saqlab bo'lmadi.");
    } finally {
      setSavingExtraPhone(false);
    }
  };

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(searchQuery.trim()), 250);
    return () => clearTimeout(t);
  }, [searchQuery]);

  const loadIgThreads = useCallback(async (signal) => {
    try {
      const res = await receptionApi.getInstagramThreads({ signal });
      const threads = Array.isArray(res?.threads) ? res.threads : [];
      setIgState({
        connected: Boolean(res?.connected),
        setupHint: res?.setupHint || '',
        threads,
        loaded: true,
      });
      setIgThreadId((prev) => (prev && threads.some((th) => th.threadId === prev) ? prev : threads[0]?.threadId || ''));
    } catch (err) {
      if (err?.name === 'AbortError') return;
      setIgState((prev) => ({ ...prev, loaded: true, setupHint: err?.message || "Instagram Direct holatini yuklab bo'lmadi." }));
    }
  }, []);

  const loadLeads = useCallback(async () => {
    if (sourceTab === 'instagram_dm') {
      await loadIgThreads();
      setLoadingList(false);
      return;
    }
    setLoadingList(true);
    try {
      const res = await receptionApi.getLeads({
        source: sourceTab,
        stage: stageFilter,
        lostReason: lostReasonFilter !== 'all' ? lostReasonFilter : undefined,
        q: debouncedQuery || undefined,
      });
      const items = Array.isArray(res?.items) ? res.items : [];
      setLeads(items);
      if (res?.countsBySource) setCountsBySource(res.countsBySource);
      if (res?.lostReasonCounts) setLostReasonCounts(res.lostReasonCounts);
      setSelectedId((prev) => {
        if (prev && items.some((i) => i.id === prev)) return prev;
        return items[0]?.id || '';
      });
    } catch (err) {
      toast.error(err?.message || "Lidlarni yuklab bo'lmadi");
    } finally {
      setLoadingList(false);
    }
  }, [sourceTab, stageFilter, lostReasonFilter, debouncedQuery, loadIgThreads, toast]);

  useEffect(() => {
    if (sourceTab !== 'instagram_dm' || !igThreadId) {
      setIgMessages([]);
      return;
    }
    const ctrl = new AbortController();
    receptionApi.getInstagramThreadMessages(igThreadId, { signal: ctrl.signal })
      .then((res) => setIgMessages(Array.isArray(res?.items) ? res.items : []))
      .catch(() => {});
    return () => ctrl.abort();
  }, [sourceTab, igThreadId, refreshTick]);

  const handleSendIgReply = async (e) => {
    e.preventDefault();
    if (!igThreadId || !igReplyText.trim()) return;
    setIgSending(true);
    try {
      const res = await receptionApi.replyInstagramThread(igThreadId, { text: igReplyText.trim() });
      setIgReplyText('');
      if (res?.message) setIgMessages((prev) => [...prev, res.message]);
      toast.success('Instagram Direct javobi yuborildi', { force: true });
    } catch (err) {
      toast.error(err?.message || "Instagram javobini yuborib bo'lmadi");
    } finally {
      setIgSending(false);
    }
  };

  const loadDetail = useCallback(
    async (id) => {
      if (!id) {
        setDetailLead(null);
        setDetailLogs([]);
        return;
      }
      setLoadingDetail(true);
      try {
        const res = await receptionApi.getLeadDetail(id);
        setDetailLead(res?.lead || null);
        setDetailLogs(Array.isArray(res?.logs) ? res.logs : []);
      } catch (err) {
        toast.error(err?.message || "Lid tafsilotini yuklab bo'lmadi");
      } finally {
        setLoadingDetail(false);
      }
    },
    [toast]
  );

  useEffect(() => {
    loadLeads();
  }, [loadLeads, refreshTick]);

  useEffect(() => {
    loadDetail(selectedId);
  }, [selectedId, loadDetail]);

  useEffect(() => {
    receptionApi
      .getGroups()
      .then((res) => {
        const list = Array.isArray(res?.items) ? res.items : Array.isArray(res?.groups) ? res.groups : [];
        setGroups(list);
      })
      .catch(() => {});
  }, []);

  const groupSelectOptions = useMemo(() => {
    return [
      { value: '', label: 'Guruh tanlanmagan (ixtiyoriy)' },
      ...groups.map((g) => ({
        value: g.id || g.groupId,
        label: `${g.code || g.groupCode} · ${g.mainTeacherName || g.teacherName || 'Belgilanmagan'} (${g.studentsCount ?? 0}/${g.maxStudents ?? g.maxCapacity ?? 15})`,
      })),
    ];
  }, [groups]);

  const activeLead = detailLead || leads.find((l) => l.id === selectedId) || null;

  const handleSelectLead = (lead) => {
    setSelectedId(lead.id);
    setMobileDetailOpen(true);
    setAnswerText('');
    setNextCallAt('');
    setOutcome('answered');
  };

  const handleCopyPhone = async (phone) => {
    if (!phone) return;
    try {
      await navigator.clipboard?.writeText(phone);
      setCopiedPhone(true);
      setTimeout(() => setCopiedPhone(false), 1600);
    } catch {
      // ignore
    }
  };

  const handleSaveCallAnswer = async (e) => {
    e.preventDefault();
    if (!activeLead || savingCall) return;
    if (outcome === 'answered' && !answerText.trim()) {
      toast.error('Mijoz javobini kiriting');
      return;
    }
    setSavingCall(true);
    try {
      const res = await receptionApi.logLeadCall(activeLead.id, {
        outcome,
        answerText: answerText.trim(),
        nextCallAt: nextCallAt ? new Date(nextCallAt).toISOString() : null,
      });
      toast.success(res?.message || "Javob saqlandi", { force: true });
      setAnswerText('');
      setNextCallAt('');
      if (res?.lead) setDetailLead(res.lead);
      await Promise.all([loadDetail(activeLead.id), loadLeads()]);
      triggerRefresh?.();
    } catch (err) {
      toast.error(err?.message || "Javobni saqlab bo'lmadi");
    } finally {
      setSavingCall(false);
    }
  };

  const moveLeadToStage = async (leadObj, newStage, extra = {}) => {
    if (!leadObj || !newStage || leadObj.stage === newStage) return;
    const fromStage = leadObj.stage === 'callback' ? 'contacted' : leadObj.stage === 'trial' ? 'trial_booked' : leadObj.stage || 'new';
    const allowedNext = ALLOWED_TRANSITIONS_UI[fromStage] || [];
    if (!allowedNext.includes(newStage)) {
      const fromLabel = STAGE_META[fromStage]?.label || fromStage;
      const toLabel = STAGE_META[newStage]?.label || newStage;
      const allowedNames = allowedNext.map((s) => STAGE_META[s]?.label || s).join(', ') || "yo'q";
      toast.error(`«${fromLabel}» dan to'g'ridan-to'g'ri «${toLabel}» ga o'tkazib bo'lmaydi. Ruxsat etilgan: ${allowedNames}`);
      return;
    }
    if (newStage === 'lost' && !extra.lostReason) {
      setLostModalTarget(leadObj);
      setLostReasonInput(leadObj.lostReason || LOST_REASONS[0]);
      setLostNoteInput(leadObj.lostNote || '');
      return;
    }
    if (newStage === 'trial_booked' && !extra.skipModal) {
      setSelectedId(leadObj.id);
      setDetailLead(leadObj);
      setTrialModalOpen(true);
      return;
    }
    if (newStage === 'enrolled' && !extra.skipModal) {
      setSelectedId(leadObj.id);
      setDetailLead(leadObj);
      setCreatedCredentials(null);
      setConvertModalOpen(true);
      return;
    }
    try {
      const payload = { stage: newStage };
      if (extra.lostReason) payload.lostReason = extra.lostReason;
      if (extra.lostNote !== undefined) payload.lostNote = extra.lostNote;
      const res = await receptionApi.updateLead(leadObj.id, payload);
      const updated = res?.lead || { ...leadObj, stage: newStage, ...extra };
      if (selectedId === leadObj.id) setDetailLead(updated);
      setLeads((prev) => prev.map((l) => (l.id === leadObj.id ? updated : l)));
      toast.success('Bosqich yangilandi');
      loadLeads();
      triggerRefresh?.();
    } catch (err) {
      toast.error(err?.message || "Bosqichni yangilab bo'lmadi");
    }
  };

  const handleStageChange = async (newStage) => {
    await moveLeadToStage(activeLead, newStage);
  };

  const handleConfirmLost = async (e) => {
    e.preventDefault();
    if (!lostModalTarget || !lostReasonInput.trim()) return;
    setSavingLost(true);
    try {
      const res = await receptionApi.updateLead(lostModalTarget.id, {
        stage: 'lost',
        lostReason: lostReasonInput.trim(),
        lostNote: lostNoteInput.trim(),
      });
      const updated = res?.lead || {
        ...lostModalTarget,
        stage: 'lost',
        lostReason: lostReasonInput.trim(),
        lostNote: lostNoteInput.trim(),
      };
      setLeads((prev) => prev.map((l) => (l.id === lostModalTarget.id ? updated : l)));
      if (selectedId === lostModalTarget.id) setDetailLead(updated);
      setLostModalTarget(null);
      toast.success("Lid otkazga o'tkazildi va sababi saqlandi");
      loadLeads();
      triggerRefresh?.();
    } catch (err) {
      toast.error(err?.message || "Otkaz sababini saqlab bo'lmadi");
    } finally {
      setSavingLost(false);
    }
  };

  const handleCreateLead = async (e) => {
    e.preventDefault();
    setCreateError('');
    const name = createForm.fullName.trim();
    if (name.length < 2) {
      setCreateError('Mijoz ismini kiriting.');
      return;
    }
    if (createForm.phone.trim() && !isValidStrictUzPhone(createForm.phone)) {
      setCreateError("Telefon +998 dan boshlanib, jami 9 ta raqamdan iborat bo'lishi kerak.");
      return;
    }
    setCreatingLead(true);
    try {
      const res = await receptionApi.createLead({
        fullName: name,
        phone: createForm.phone.trim() ? normalizeStrictUzPhone(createForm.phone) : '',
        source: createForm.source,
        interestedCourse: createForm.interestedCourse.trim(),
        preferredTime: createForm.preferredTime.trim(),
        note: createForm.note.trim(),
      });
      toast.success(res?.message || "Yangi lid qo'shildi", { force: true });
      setCreateOpen(false);
      setCreateForm({
        fullName: '',
        phone: '',
        source: 'phone',
        interestedCourse: '',
        preferredTime: '',
        note: '',
      });
      await loadLeads();
      if (res?.lead?.id) {
        setSelectedId(res.lead.id);
        setMobileDetailOpen(true);
      }
      triggerRefresh?.();
    } catch (err) {
      setCreateError(err?.message || "Lid qo'shishda xatolik");
    } finally {
      setCreatingLead(false);
    }
  };

  const handleBookTrial = async (e) => {
    e.preventDefault();
    if (!activeLead || bookingTrial) return;
    setBookingTrial(true);
    try {
      const res = await receptionApi.bookLeadTrial(activeLead.id, {
        groupId: trialForm.groupId || undefined,
        trialDate: trialForm.trialDate,
        trialTime: trialForm.trialTime,
        note: trialForm.note.trim(),
        sendSms: trialForm.sendSms,
      });
      toast.success(res?.message || 'Sinov darsiga yozildi', { force: true });
      setTrialModalOpen(false);
      await Promise.all([loadDetail(activeLead.id), loadLeads()]);
      triggerRefresh?.();
    } catch (err) {
      toast.error(err?.message || "Sinov darsiga yozib bo'lmadi");
    } finally {
      setBookingTrial(false);
    }
  };

  const handleConvertStudent = async (e) => {
    e.preventDefault();
    if (!activeLead || convertingStudent) return;
    setConvertingStudent(true);
    try {
      const res = await receptionApi.convertLeadToStudent(activeLead.id, {
        groupId: convertForm.groupId || undefined,
        sendSms: convertForm.sendSms,
      });
      toast.success(res?.message || "Doimiy o'quvchi qilindi", { force: true });
      setCreatedCredentials(res?.student || null);
      await Promise.all([loadDetail(activeLead.id), loadLeads()]);
      triggerRefresh?.();
    } catch (err) {
      toast.error(err?.message || "O'quvchiga aylantirib bo'lmadi");
    } finally {
      setConvertingStudent(false);
    }
  };

  return (
    <div className="space-y-4" data-testid="reception-leads-page">
      {/* Instant Caller Lookup — search by last 3–9 digits, full number, or name */}
      <div
        className="rounded-2xl p-3 space-y-3"
        style={{ background: 'var(--bg-card)', border: '1px solid var(--border-primary)' }}
        data-testid="caller-lookup-panel"
      >
        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
          <div className="flex items-center gap-2 shrink-0 text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
            <PhoneIncoming size={15} className="text-[var(--accent-primary)]" />
            <span>Qo&apos;ng&apos;iroq qidiruvi</span>
          </div>
          <div
            className="flex items-center gap-2 h-9 px-3 rounded-lg flex-1"
            style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-primary)' }}
          >
            <Search size={14} style={{ color: 'var(--text-tertiary)' }} />
            <input
              type="text"
              value={callerQuery}
              onChange={(e) => setCallerQuery(e.target.value)}
              placeholder="Oxirgi raqamlar (masalan: 4567), to'liq telefon yoki ism..."
              className="w-full bg-transparent text-xs outline-none tabular-nums"
              style={{ color: 'var(--text-primary)' }}
              data-testid="caller-lookup-input"
            />
            {callerLoading && <Loader2 size={13} className="animate-spin text-[var(--accent-primary)]" />}
            {callerQuery && (
              <button
                type="button"
                onClick={() => {
                  setCallerQuery('');
                  setCallerResult(null);
                  setExtraPhoneTarget(null);
                }}
                className="text-[var(--text-tertiary)] hover:text-[var(--text-primary)] cursor-pointer"
                aria-label="Tozalash"
              >
                <X size={13} />
              </button>
            )}
          </div>
        </div>

        {callerResult && (
          <div
            className="rounded-xl p-3 space-y-3 text-xs"
            style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-primary)' }}
          >
            {callerResult.students?.length === 0 &&
            callerResult.leads?.length === 0 &&
            callerResult.trials?.length === 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span style={{ color: 'var(--text-secondary)' }}>
                  &ldquo;{callerQuery}&rdquo; bo&apos;yicha oldingi lid, o&apos;quvchi yoki sinov darsi topilmadi.
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setCreateError('');
                    setCreateForm((p) => ({
                      ...p,
                      phone: /\d{4,}/.test(callerQuery) ? formatUzPhoneInput(callerQuery) : p.phone,
                      fullName: /\d{4,}/.test(callerQuery) ? p.fullName : callerQuery.trim(),
                      source: 'phone',
                    }));
                    setCreateOpen(true);
                  }}
                  className="h-8 px-3 rounded-lg text-xs font-semibold text-white inline-flex items-center gap-1 cursor-pointer"
                  style={{ background: 'var(--accent-primary)' }}
                >
                  <Plus size={13} /> Yangi lid qo&apos;shish
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {callerResult.students?.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="font-semibold flex items-center gap-1.5" style={{ color: 'var(--text-primary)' }}>
                      <GraduationCap size={14} className="text-[var(--accent-primary)]" />
                      O&apos;quvchilar ({callerResult.students.length})
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                      {callerResult.students.map((st) => (
                        <div
                          key={st.studentId}
                          className="rounded-lg p-2.5 space-y-1.5"
                          style={{ background: 'var(--bg-card)', border: '1px solid var(--border-primary)' }}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                                {st.fullName}
                              </div>
                              <div className="tabular-nums text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                                {st.groupCode} · {st.phone || st.displayCode}
                                {st.debtSom > 0 ? ` · Qarz: ${Math.round(st.debtSom).toLocaleString('uz-UZ')} so'm` : ''}
                              </div>
                            </div>
                            <span
                              className="px-1.5 py-0.5 rounded text-[10.5px] font-semibold shrink-0"
                              style={{
                                background: st.isFormer ? 'rgba(100,116,139,0.16)' : 'rgba(22,163,74,0.12)',
                                color: st.isFormer ? 'var(--text-secondary)' : '#15803d',
                              }}
                            >
                              {st.statusLabel}
                            </span>
                          </div>
                          {(st.extraPhones?.length > 0 || st.hasTelegram) && (
                            <div className="flex flex-wrap gap-1">
                              {st.hasTelegram && (
                                <span className="px-1.5 py-0.5 rounded bg-[var(--accent-soft)] text-[var(--accent-primary)] text-[10.5px] font-semibold">
                                  TG ulangan
                                </span>
                              )}
                              {st.extraPhones?.map((ep, idx) => (
                                <span
                                  key={`${st.studentId}-ep-${idx}`}
                                  className="px-1.5 py-0.5 rounded text-[10.5px] tabular-nums"
                                  style={{ background: 'var(--bg-secondary)', color: 'var(--text-secondary)' }}
                                >
                                  {ep.label || "Qo'shimcha"}: {ep.phone}
                                </span>
                              ))}
                            </div>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setExtraPhoneTarget({ studentId: st.studentId, fullName: st.fullName });
                              setExtraPhoneVal(/\d{7,}/.test(callerQuery) ? callerQuery.trim() : '');
                              setExtraPhoneLabel("Qo'shimcha raqam");
                            }}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--accent-primary)] hover:underline cursor-pointer"
                          >
                            <Plus size={11} /> Qo&apos;shimcha raqam saqlash
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {callerResult.leads?.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="font-semibold flex items-center gap-1.5" style={{ color: 'var(--text-primary)' }}>
                      <PhoneCall size={13.5} className="text-[var(--accent-primary)]" />
                      Oldingi lidlar ({callerResult.leads.length})
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                      {callerResult.leads.map((l) => {
                        const stageInfo = STAGE_META[l.stage] || STAGE_META.new;
                        return (
                          <button
                            key={l.id}
                            type="button"
                            onClick={() => {
                              setSourceTab('all');
                              setSelectedId(l.id);
                              setMobileDetailOpen(true);
                            }}
                            className="text-left rounded-lg p-2.5 hover:border-[var(--accent-primary)] transition cursor-pointer"
                            style={{ background: 'var(--bg-card)', border: '1px solid var(--border-primary)' }}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                                {l.fullName}
                              </span>
                              <span className="text-[10.5px] font-semibold shrink-0" style={{ color: stageInfo.dot }}>
                                {stageInfo.label}
                              </span>
                            </div>
                            <div className="text-[11px] tabular-nums mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                              {l.phone || '—'} · {SOURCE_LABELS[l.source] || l.source}
                              {l.interestedCourse ? ` · ${l.interestedCourse}` : ''}
                            </div>
                            {l.lastAnswer && (
                              <div className="text-[11px] truncate mt-0.5" style={{ color: 'var(--text-tertiary)' }}>
                                So&apos;rov / Javob: {l.lastAnswer}
                              </div>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {callerResult.trials?.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                      Sinov darslari ({callerResult.trials.length})
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {callerResult.trials.map((tr) => (
                        <div
                          key={tr.id}
                          className="rounded-lg px-2.5 py-1.5 text-[11px] tabular-nums"
                          style={{ background: 'var(--bg-card)', border: '1px solid var(--border-primary)' }}
                        >
                          <strong style={{ color: 'var(--text-primary)' }}>{tr.studentName}</strong> · {tr.phone} · {tr.groupCode} · {tr.trialDate} {tr.trialTime}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {extraPhoneTarget && (
              <form
                onSubmit={handleSaveExtraPhone}
                className="pt-2.5 border-t flex flex-wrap items-center gap-2"
                style={{ borderColor: 'var(--border-primary)' }}
              >
                <span className="text-[11px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                  {extraPhoneTarget.fullName} uchun raqam:
                </span>
                <input
                  type="tel"
                  required
                  value={extraPhoneVal}
                  onChange={(e) => setExtraPhoneVal(formatUzPhoneInput(e.target.value))}
                  placeholder="+998 90 123 45 67"
                  className="h-8 px-2.5 rounded-lg text-xs tabular-nums outline-none w-40"
                  style={{ background: 'var(--bg-card)', border: '1px solid var(--border-primary)', color: 'var(--text-primary)' }}
                />
                <input
                  type="text"
                  value={extraPhoneLabel}
                  onChange={(e) => setExtraPhoneLabel(e.target.value)}
                  placeholder="Masalan: Onasi / Otasi"
                  className="h-8 px-2.5 rounded-lg text-xs outline-none w-36"
                  style={{ background: 'var(--bg-card)', border: '1px solid var(--border-primary)', color: 'var(--text-primary)' }}
                />
                <button
                  type="submit"
                  disabled={savingExtraPhone}
                  className="h-8 px-3 rounded-lg text-xs font-semibold text-white cursor-pointer disabled:opacity-60"
                  style={{ background: 'var(--accent-primary)' }}
                >
                  {savingExtraPhone ? 'Saqlanmoqda...' : 'Saqlash'}
                </button>
                <button
                  type="button"
                  onClick={() => setExtraPhoneTarget(null)}
                  className="h-8 px-2.5 rounded-lg text-xs font-medium cursor-pointer"
                  style={{ border: '1px solid var(--border-primary)', color: 'var(--text-secondary)' }}
                >
                  Bekor
                </button>
              </form>
            )}
          </div>
        )}
      </div>

      {/* Single calm top toolbar row — no KPI clutter, no loud banners */}
      <div
        className="rounded-2xl p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
        style={{
          background: 'var(--bg-card)',
          border: '1px solid var(--border-primary)',
        }}
      >
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pb-0.5 lg:pb-0">
          {SOURCE_TABS.map((tab) => {
            const active = sourceTab === tab.id;
            const count = countsBySource?.[tab.id] ?? 0;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSourceTab(tab.id)}
                className="px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap transition-colors"
                style={{
                  background: active ? 'var(--accent-soft)' : 'transparent',
                  color: active ? 'var(--accent-primary)' : 'var(--text-secondary)',
                }}
              >
                <span>{tab.label}</span>
                <span className="tabular-nums opacity-75">{count}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
          <div className="flex-1 sm:flex-none sm:w-44 min-w-[140px]">
            <Select
              value={stageFilter}
              onChange={(val) => setStageFilter(val)}
              options={STAGE_OPTIONS}
              placeholder="Holat"
              size="sm"
            />
          </div>

          <div
            className="flex items-center gap-2 h-9 px-3 rounded-lg flex-1 sm:w-52 min-w-[160px]"
            style={{
              background: 'var(--bg-secondary)',
              border: '1px solid var(--border-primary)',
            }}
          >
            <Search size={14} strokeWidth={1.65} style={{ color: 'var(--text-tertiary)' }} />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Ism, telefon, kurs..."
              className="w-full bg-transparent text-xs outline-none"
              style={{ color: 'var(--text-primary)' }}
            />
          </div>

          {sourceTab !== 'instagram_dm' && (
            <div
              className="inline-flex items-center p-0.5 rounded-lg shrink-0"
              style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-primary)' }}
            >
              {[
                { id: 'kanban', label: 'Voronka' },
                { id: 'list', label: "Ro'yxat" },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setViewMode(m.id)}
                  className="h-8 px-2.5 rounded-md text-xs font-semibold cursor-pointer transition-colors"
                  style={{
                    background: viewMode === m.id ? 'var(--bg-card)' : 'transparent',
                    color: viewMode === m.id ? 'var(--text-primary)' : 'var(--text-secondary)',
                  }}
                >
                  {m.label}
                </button>
              ))}
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              setCreateError('');
              setCreateOpen(true);
            }}
            className="h-9 px-3.5 rounded-lg text-xs font-semibold text-white inline-flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer"
            style={{ background: 'var(--accent-primary)' }}
            data-testid="leads-add-btn"
          >
            <Plus size={14} strokeWidth={2} />
            <span>Yangi lid</span>
          </button>
        </div>
      </div>

      {/* Lost Reason Filter Pills for re-targeting campaigns */}
      {sourceTab !== 'instagram_dm' && Object.keys(lostReasonCounts || {}).length > 0 && (
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          <span className="text-[11px] font-semibold shrink-0" style={{ color: 'var(--text-secondary)' }}>
            Otkaz sabablari:
          </span>
          <button
            type="button"
            onClick={() => setLostReasonFilter('all')}
            className="h-7 px-2.5 rounded-lg text-[11px] font-medium shrink-0 cursor-pointer"
            style={{
              background: lostReasonFilter === 'all' ? 'var(--accent-soft)' : 'var(--bg-card)',
              color: lostReasonFilter === 'all' ? 'var(--accent-primary)' : 'var(--text-secondary)',
              border: '1px solid var(--border-primary)',
            }}
          >
            Barchasi
          </button>
          {Object.entries(lostReasonCounts).map(([reason, cnt]) => (
            <button
              key={reason}
              type="button"
              onClick={() => {
                setLostReasonFilter(reason);
                setStageFilter('lost');
              }}
              className="h-7 px-2.5 rounded-lg text-[11px] font-medium shrink-0 inline-flex items-center gap-1 cursor-pointer"
              style={{
                background: lostReasonFilter === reason ? 'rgba(220,38,38,0.12)' : 'var(--bg-card)',
                color: lostReasonFilter === reason ? '#DC2626' : 'var(--text-secondary)',
                border: `1px solid ${lostReasonFilter === reason ? 'rgba(220,38,38,0.35)' : 'var(--border-primary)'}`,
              }}
            >
              <span>{reason}</span>
              <span className="tabular-nums opacity-75">{cnt}</span>
            </button>
          ))}
        </div>
      )}

      {/* Instagram Direct Dedicated Real Inbox (or honest unconnected card!) */}
      {sourceTab === 'instagram_dm' ? (
        <div
          className="rounded-2xl overflow-hidden"
          style={{ background: 'var(--bg-card)', border: '1px solid var(--border-primary)' }}
          data-testid="instagram-direct-panel"
        >
          {!igState.loaded ? (
            <div className="p-10 flex items-center justify-center gap-2 text-sm" style={{ color: 'var(--text-secondary)' }}>
              <Loader2 size={16} className="animate-spin" />
              <span>Tekshirilmoqda...</span>
            </div>
          ) : !igState.connected ? (
            <div className="p-10 text-center max-w-lg mx-auto space-y-3">
              <Inbox size={30} style={{ color: 'var(--text-tertiary)' }} className="mx-auto" />
              <div className="text-base font-bold" style={{ color: 'var(--text-primary)' }}>
                Instagram API ulanmagan
              </div>
              <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                {igState.setupHint || "Haqiqiy Instagram Direct xabarlarini shu yerda ko'rish va javob yozish uchun Kanallar bo'limida Meta Page Access Token, IG Business Account ID va Webhook ulang."}
              </p>
              <button
                type="button"
                onClick={() => navigate('/reception/channels')}
                className="inline-flex items-center gap-2 h-9 px-4 rounded-lg text-xs font-semibold text-white cursor-pointer"
                style={{ background: 'var(--accent-primary)' }}
              >
                Kanallarni sozlash
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 min-h-[420px]">
              <div className="lg:col-span-4 border-r divide-y" style={{ borderColor: 'var(--border-primary)' }}>
                {igState.threads.length === 0 ? (
                  <div className="p-8 text-center text-xs" style={{ color: 'var(--text-secondary)' }}>
                    Instagram Direct ulangan, hozircha kiruvchi xabarlar yo&apos;q.
                  </div>
                ) : (
                  igState.threads.map((th) => (
                    <button
                      key={th.threadId}
                      type="button"
                      onClick={() => setIgThreadId(th.threadId)}
                      className="w-full text-left px-4 py-3 block cursor-pointer"
                      style={{
                        background: th.threadId === igThreadId ? 'var(--bg-secondary)' : 'transparent',
                        borderLeft: th.threadId === igThreadId ? '2px solid var(--accent-primary)' : '2px solid transparent',
                      }}
                    >
                      <div className="text-sm font-semibold truncate">{th.senderName}</div>
                      <div className="text-xs truncate mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                        {th.lastMessage || '—'}
                      </div>
                    </button>
                  ))
                )}
              </div>
              <div className="lg:col-span-8 flex flex-col">
                <div className="flex-1 p-4 space-y-2.5 overflow-y-auto max-h-[420px]">
                  {igMessages.map((m) => (
                    <div
                      key={m.id}
                      className={`max-w-[78%] rounded-xl px-3.5 py-2 text-xs ${m.direction === 'outbound' ? 'ml-auto text-white' : ''}`}
                      style={{
                        background: m.direction === 'outbound' ? 'var(--accent-primary)' : 'var(--bg-secondary)',
                        color: m.direction === 'outbound' ? '#fff' : 'var(--text-primary)',
                      }}
                    >
                      <div>{m.message_text}</div>
                    </div>
                  ))}
                </div>
                {igThreadId ? (
                  <form onSubmit={handleSendIgReply} className="p-3 border-t flex gap-2" style={{ borderColor: 'var(--border-primary)' }}>
                    <input
                      type="text"
                      value={igReplyText}
                      onChange={(e) => setIgReplyText(e.target.value)}
                      placeholder="Instagram Direct javob yozing..."
                      className="flex-1 h-9 px-3 rounded-lg text-xs outline-none"
                      style={{
                        background: 'var(--bg-secondary)',
                        border: '1px solid var(--border-primary)',
                        color: 'var(--text-primary)',
                      }}
                    />
                    <button
                      type="submit"
                      disabled={igSending || !igReplyText.trim()}
                      className="h-9 px-4 rounded-lg text-xs font-semibold text-white cursor-pointer disabled:opacity-60"
                      style={{ background: 'var(--accent-primary)' }}
                    >
                      {igSending ? 'Yuborilmoqda...' : 'Yuborish'}
                    </button>
                  </form>
                ) : null}
              </div>
            </div>
          )}
        </div>
      ) : viewMode === 'kanban' ? (
        /* 7-Stage World-Class CRM Kanban Board (drag-and-drop + mobile stage dropdown) */
        <div className="space-y-4">
          <div className="overflow-x-auto pb-2" data-testid="leads-kanban-board">
            <div className="flex gap-3 min-w-[1480px] items-start">
              {KANBAN_STAGES.map((col) => {
                const colLeads = leads.filter((l) => {
                  const st = l.stage === 'callback' ? 'contacted' : l.stage === 'trial' ? 'trial_booked' : l.stage || 'new';
                  return st === col.value;
                });
                const isOver = dragOverStage === col.value;
                const draggedLead = dragLeadId ? leads.find((l) => l.id === dragLeadId) : null;
                const draggedFrom = draggedLead
                  ? draggedLead.stage === 'callback'
                    ? 'contacted'
                    : draggedLead.stage === 'trial'
                      ? 'trial_booked'
                      : draggedLead.stage || 'new'
                  : '';
                const isDropAllowed =
                  !draggedLead || draggedFrom === col.value || (ALLOWED_TRANSITIONS_UI[draggedFrom] || []).includes(col.value);
                return (
                  <div
                    key={col.value}
                    onDragOver={(e) => {
                      if (!isDropAllowed) return;
                      e.preventDefault();
                      if (dragOverStage !== col.value) setDragOverStage(col.value);
                    }}
                    onDragLeave={() => {
                      if (dragOverStage === col.value) setDragOverStage('');
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragOverStage('');
                      const droppedId = e.dataTransfer.getData('text/plain') || dragLeadId;
                      setDragLeadId('');
                      const leadObj = leads.find((l) => l.id === droppedId);
                      if (leadObj) moveLeadToStage(leadObj, col.value);
                    }}
                    className={`w-[238px] shrink-0 rounded-xl p-2.5 space-y-2.5 transition-all min-h-[380px] ${
                      draggedLead && !isDropAllowed ? 'opacity-40' : ''
                    }`}
                    style={{
                      background: isOver ? 'var(--accent-soft)' : 'var(--bg-secondary)',
                      border: `1px solid ${isOver ? 'var(--accent-primary)' : 'var(--border-primary)'}`,
                    }}
                  >
                    <div className="flex items-center justify-between gap-2 px-1 py-0.5">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="w-2 h-2 rounded-full shrink-0" style={{ background: col.dot }} />
                        <span className="text-xs font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                          {col.label}
                        </span>
                      </div>
                      <span
                        className="text-[11px] font-semibold tabular-nums px-1.5 py-0.5 rounded"
                        style={{ background: 'var(--bg-card)', border: '1px solid var(--border-primary)', color: 'var(--text-secondary)' }}
                      >
                        {colLeads.length}
                      </span>
                    </div>

                    <div className="space-y-2">
                      {colLeads.length === 0 ? (
                        <div className="rounded-lg border border-dashed p-4 text-center text-[11px]" style={{ borderColor: 'var(--border-primary)', color: 'var(--text-tertiary)' }}>
                          Bo&apos;sh
                        </div>
                      ) : (
                        colLeads.map((lead) => (
                          <div
                            key={lead.id}
                            draggable
                            onDragStart={(e) => {
                              setDragLeadId(lead.id);
                              e.dataTransfer.setData('text/plain', lead.id);
                            }}
                            onDragEnd={() => {
                              setDragLeadId('');
                              setDragOverStage('');
                            }}
                            onClick={() => {
                              setSelectedId(lead.id);
                              setViewMode('list');
                              setMobileDetailOpen(true);
                            }}
                            className="rounded-xl p-3 space-y-2 cursor-pointer transition-colors"
                            style={{
                              background: 'var(--bg-card)',
                              border: `1px solid ${lead.id === selectedId ? 'var(--accent-primary)' : 'var(--border-primary)'}`,
                              borderLeft:
                                lead.nextCallAt && col.value !== 'enrolled' && col.value !== 'lost' && Date.parse(lead.nextCallAt) <= Date.now()
                                  ? '3px solid #DC2626'
                                  : `1px solid ${lead.id === selectedId ? 'var(--accent-primary)' : 'var(--border-primary)'}`,
                            }}
                          >
                            <div className="flex items-start justify-between gap-1.5">
                              <div className="text-[12.5px] font-semibold leading-snug line-clamp-2" style={{ color: 'var(--text-primary)' }}>
                                {lead.fullName}
                              </div>
                              <span
                                className="text-[10px] px-1.5 py-0.5 rounded shrink-0"
                                style={{ background: 'var(--bg-secondary)', color: 'var(--text-secondary)' }}
                              >
                                {SOURCE_LABELS[lead.source] || lead.source}
                              </span>
                            </div>
                            <div className="text-[11px] tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                              {lead.phone || (lead.username ? `@${lead.username}` : 'Raqam yo\'q')}
                            </div>
                            {lead.interestedCourse && (
                              <div className="text-[11px] truncate" style={{ color: 'var(--text-tertiary)' }}>
                                {lead.interestedCourse}
                              </div>
                            )}
                            {lead.lostReason && col.value === 'lost' && (
                              <div className="text-[10.5px] font-medium px-2 py-0.5 rounded bg-rose-500/10 text-rose-600 dark:text-rose-400">
                                {lead.lostReason}
                              </div>
                            )}
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className="pt-1 border-t"
                              style={{ borderColor: 'var(--border-primary)' }}
                            >
                              <Select
                                value={col.value}
                                onChange={(val) => moveLeadToStage(lead, val)}
                                options={getAllowedStageOptions(col.value)}
                                disabled={col.value === 'enrolled'}
                                size="sm"
                              />
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      ) : (
      /* 2-Column Calm Master-Detail Inbox */
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left column — Lead list */}
        <section
          className={`lg:col-span-5 xl:col-span-4 rounded-2xl overflow-hidden ${
            mobileDetailOpen ? 'hidden lg:block' : 'block'
          }`}
          style={{
            background: 'var(--bg-card)',
            border: '1px solid var(--border-primary)',
          }}
        >
          <div className="max-h-[calc(100vh-220px)] overflow-y-auto divide-y" style={{ borderColor: 'var(--border-primary)' }}>
            {loadingList && leads.length === 0 ? (
              <div className="p-8 flex items-center justify-center gap-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
                <Loader2 size={15} className="animate-spin" />
                <span>Yuklanmoqda...</span>
              </div>
            ) : leads.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <Inbox size={26} strokeWidth={1.5} className="mx-auto" style={{ color: 'var(--text-tertiary)' }} />
                <div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                  Hozircha lidlar yo&apos;q
                </div>
                <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                  Kanallar bo&apos;limida Instagram, Telegram yoki Sayt ulanganda murojaatlar shu yerga tushadi.
                </p>
              </div>
            ) : (
              leads.map((lead) => {
                const isSelected = lead.id === selectedId;
                const stageInfo = STAGE_META[lead.stage] || STAGE_META.new;
                const nextDue =
                  lead.nextCallAt &&
                  lead.stage !== 'enrolled' &&
                  lead.stage !== 'lost' &&
                  Date.parse(lead.nextCallAt) <= Date.now();
                return (
                  <button
                    key={lead.id}
                    type="button"
                    onClick={() => handleSelectLead(lead)}
                    className="w-full text-left px-4 py-3.5 transition-colors block"
                    style={{
                      background: isSelected ? 'var(--bg-secondary)' : 'transparent',
                      borderLeft: isSelected ? '2px solid var(--accent-primary)' : '2px solid transparent',
                    }}
                    data-testid={`lead-row-${lead.id}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex items-center gap-2">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ background: stageInfo.dot }}
                          title={stageInfo.label}
                        />
                        <span
                          className="text-[13.5px] font-semibold truncate"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          {lead.fullName}
                        </span>
                        {lead.leadCode && (
                          <span
                            className="text-[10px] font-mono px-1.5 py-0.5 rounded shrink-0"
                            style={{
                              background: 'var(--bg-secondary)',
                              border: '1px solid var(--border-primary)',
                              color: 'var(--text-secondary)',
                            }}
                          >
                            {lead.leadCode}
                          </span>
                        )}
                      </div>
                      <span
                        className="text-[11px] tabular-nums shrink-0"
                        style={{ color: nextDue ? 'var(--warning)' : 'var(--text-tertiary)' }}
                      >
                        {formatShortDateTime(lead.nextCallAt || lead.updatedAt || lead.createdAt)}
                      </span>
                    </div>

                    <div className="mt-1 flex items-center justify-between gap-2">
                      <span className="text-xs tabular-nums truncate" style={{ color: 'var(--text-secondary)' }}>
                        {lead.phone || (lead.username ? `@${lead.username}` : 'Raqam kiritilmagan')}
                      </span>
                      <span
                        className="text-[11px] px-1.5 py-0.5 rounded shrink-0"
                        style={{
                          background: 'var(--bg-secondary)',
                          border: '1px solid var(--border-primary)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        {SOURCE_LABELS[lead.source] || lead.source}
                      </span>
                    </div>

                    {(lead.interestedCourse || lead.lastAnswer) && (
                      <div
                        className="mt-1.5 text-xs truncate"
                        style={{ color: 'var(--text-tertiary)' }}
                      >
                        {lead.lastAnswer
                          ? lead.lastAnswer
                          : lead.interestedCourse}
                      </div>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* Right column — Lead Detail & Call Answer Logger */}
        <section
          className={`lg:col-span-7 xl:col-span-8 rounded-2xl overflow-hidden ${
            mobileDetailOpen ? 'block' : 'hidden lg:block'
          }`}
          style={{
            background: 'var(--bg-card)',
            border: '1px solid var(--border-primary)',
          }}
        >
          {!activeLead ? (
            <div className="p-14 text-center space-y-2">
              <MessageSquare size={26} strokeWidth={1.5} className="mx-auto" style={{ color: 'var(--text-tertiary)' }} />
              <div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                Lidni tanlang
              </div>
              <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                Qo&apos;ng&apos;iroq javobini yozish, tarixni ko&apos;rish yoki sinov darsiga yozish uchun chap ro&apos;yxatdan mijozni tanlang.
              </p>
            </div>
          ) : (
            <div className="divide-y" style={{ borderColor: 'var(--border-primary)' }}>
              {/* Lead header */}
              <div className="p-4 sm:p-5 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <button
                      type="button"
                      onClick={() => setMobileDetailOpen(false)}
                      className="lg:hidden mt-0.5 w-8 h-8 rounded-lg inline-flex items-center justify-center shrink-0"
                      style={{
                        background: 'var(--bg-secondary)',
                        border: '1px solid var(--border-primary)',
                        color: 'var(--text-primary)',
                      }}
                      aria-label="Orqaga"
                    >
                      <ArrowLeft size={15} strokeWidth={1.75} />
                    </button>
                    <div className="min-w-0">
                      <h2
                        className="text-base font-semibold truncate"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        {activeLead.fullName}
                      </h2>
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
                        {activeLead.phone && (
                          <span className="inline-flex items-center gap-1.5">
                            <a
                              href={`tel:${activeLead.phone}`}
                              className="inline-flex items-center gap-1 font-medium tabular-nums hover:underline"
                              style={{ color: 'var(--accent-primary)' }}
                            >
                              <Phone size={12.5} strokeWidth={1.75} />
                              <span>{activeLead.phone}</span>
                            </a>
                            <button
                              type="button"
                              onClick={() => handleCopyPhone(activeLead.phone)}
                              className="p-1 rounded hover:opacity-80"
                              title="Nusxalash"
                              style={{ color: 'var(--text-tertiary)' }}
                            >
                              {copiedPhone ? <Check size={12} style={{ color: 'var(--success)' }} /> : <Copy size={12} />}
                            </button>
                          </span>
                        )}
                        <span>
                          {SOURCE_LABELS[activeLead.source] || activeLead.source}
                          {activeLead.sourceDetail ? ` · ${activeLead.sourceDetail}` : ''}
                        </span>
                        {activeLead.interestedCourse && <span>Kurs: {activeLead.interestedCourse}</span>}
                        {activeLead.preferredTime && <span>Vaqt: {activeLead.preferredTime}</span>}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="w-36">
                      <Select
                        value={activeLead.stage || 'new'}
                        onChange={handleStageChange}
                        options={getAllowedStageOptions(activeLead.stage || 'new')}
                        disabled={(activeLead.stage || 'new') === 'enrolled'}
                        size="sm"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setTrialForm({
                          groupId: '',
                          trialDate: todayIsoLocal(),
                          trialTime: '15:00',
                          note: activeLead.lastAnswer || '',
                          sendSms: Boolean(activeLead.phone),
                        });
                        setTrialModalOpen(true);
                      }}
                      className="h-9 px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5"
                      style={{
                        background: 'var(--bg-secondary)',
                        border: '1px solid var(--border-primary)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      <CalendarPlus size={14} strokeWidth={1.65} />
                      <span>Sinovga yozish</span>
                    </button>
                    {activeLead.stage !== 'enrolled' && (
                      <button
                        type="button"
                        onClick={() => {
                          setCreatedCredentials(null);
                          setConvertForm({ groupId: '', sendSms: Boolean(activeLead.phone) });
                          setConvertModalOpen(true);
                        }}
                        className="h-9 px-3 rounded-lg text-xs font-semibold text-white inline-flex items-center gap-1.5"
                        style={{ background: 'var(--accent-primary)' }}
                      >
                        <UserPlus size={14} strokeWidth={1.75} />
                        <span>O&apos;quvchi qilish</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Call outcome & answer form */}
              <form onSubmit={handleSaveCallAnswer} className="p-4 sm:p-5 space-y-3">
                <div className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Qo&apos;ng&apos;iroq natijasi va mijoz javobi
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {OUTCOME_CHIPS.map((chip) => {
                    const active = outcome === chip.id;
                    return (
                      <button
                        key={chip.id}
                        type="button"
                        onClick={() => setOutcome(chip.id)}
                        className="px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors"
                        style={{
                          background: active ? 'var(--accent-soft)' : 'var(--bg-secondary)',
                          color: active ? 'var(--accent-primary)' : 'var(--text-secondary)',
                          border: active
                            ? '1px solid var(--accent-primary)'
                            : '1px solid var(--border-primary)',
                        }}
                      >
                        {chip.label}
                      </button>
                    );
                  })}
                </div>

                <textarea
                  rows={3}
                  value={answerText}
                  onChange={(e) => setAnswerText(e.target.value)}
                  placeholder="Mijoz nima dedi? Qaysi kurs yoki vaqt qiziqtiryapti, qachon qayta bog'lanish kerak..."
                  className="w-full rounded-xl px-3.5 py-2.5 text-sm outline-none resize-none"
                  style={{
                    background: 'var(--bg-secondary)',
                    border: '1px solid var(--border-primary)',
                    color: 'var(--text-primary)',
                  }}
                  data-testid="lead-answer-input"
                />

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <label className="flex items-center gap-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
                    <Clock size={14} strokeWidth={1.65} />
                    <span>Qayta qo&apos;ng&apos;iroq:</span>
                    <input
                      type="datetime-local"
                      value={nextCallAt}
                      onChange={(e) => setNextCallAt(e.target.value)}
                      className="h-8 px-2.5 rounded-lg text-xs outline-none"
                      style={{
                        background: 'var(--bg-secondary)',
                        border: '1px solid var(--border-primary)',
                        color: 'var(--text-primary)',
                      }}
                    />
                  </label>

                  <button
                    type="submit"
                    disabled={savingCall}
                    className="h-9 px-4 rounded-lg text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
                    style={{ background: 'var(--accent-primary)' }}
                    data-testid="lead-save-answer-btn"
                  >
                    {savingCall ? <Loader2 size={14} className="animate-spin" /> : <Send size={13.5} strokeWidth={1.8} />}
                    <span>Javobni saqlash</span>
                  </button>
                </div>
              </form>

              {/* Chronological history */}
              <div className="p-4 sm:p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Aloqa tarixi ({detailLogs.length})
                  </span>
                  {activeLead.callCount > 0 && (
                    <span className="text-xs tabular-nums" style={{ color: 'var(--text-tertiary)' }}>
                      Jami qo&apos;ng&apos;iroqlar: {activeLead.callCount}
                    </span>
                  )}
                </div>

                {loadingDetail ? (
                  <div className="py-6 flex items-center justify-center gap-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
                    <Loader2 size={14} className="animate-spin" />
                    <span>Tarix yuklanmoqda...</span>
                  </div>
                ) : detailLogs.length === 0 ? (
                  <div className="py-6 text-xs" style={{ color: 'var(--text-tertiary)' }}>
                    Hali qo&apos;ng&apos;iroq yoki yozishma qayd etilmagan.
                  </div>
                ) : (
                  <div className="space-y-2.5 max-h-[320px] overflow-y-auto pr-1">
                    {detailLogs.map((log) => (
                      <div
                        key={log.id}
                        className="rounded-xl p-3 space-y-1"
                        style={{
                          background: 'var(--bg-secondary)',
                          border: '1px solid var(--border-primary)',
                        }}
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-2 min-w-0">
                            <PhoneCall size={12.5} strokeWidth={1.7} style={{ color: 'var(--text-tertiary)' }} />
                            <span className="font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                              {log.actorName}
                            </span>
                            {log.outcome && (
                              <span
                                className="px-1.5 py-0.5 rounded text-[11px]"
                                style={{
                                  background: 'var(--bg-card)',
                                  border: '1px solid var(--border-primary)',
                                  color: 'var(--text-secondary)',
                                }}
                              >
                                {OUTCOME_LABELS[log.outcome] || log.outcome}
                              </span>
                            )}
                          </div>
                          <span className="text-[11px] tabular-nums shrink-0" style={{ color: 'var(--text-tertiary)' }}>
                            {formatShortDateTime(log.createdAt)}
                          </span>
                        </div>
                        {log.answerText && (
                          <p className="text-xs leading-relaxed" style={{ color: 'var(--text-primary)' }}>
                            {log.answerText}
                          </p>
                        )}
                        {log.recordingUrl && (
                          <audio controls preload="none" src={log.recordingUrl} className="w-full h-8 mt-1" />
                        )}
                        {log.nextCallAt && (
                          <div className="text-[11px]" style={{ color: 'var(--warning)' }}>
                            Qayta qo&apos;ng&apos;iroq: {formatShortDateTime(log.nextCallAt)}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </section>
      </div>
      )}

      {/* Mandatory Lost Reason Modal */}
      {lostModalTarget && (
        <div
          className="fixed inset-0 z-[340] bg-black/55 flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setLostModalTarget(null);
          }}
        >
          <div
            className="w-full max-w-md rounded-2xl overflow-hidden"
            style={{
              background: 'var(--bg-card)',
              border: '1px solid var(--border-primary)',
              color: 'var(--text-primary)',
            }}
          >
            <div
              className="px-5 py-4 flex items-center justify-between"
              style={{ borderBottom: '1px solid var(--border-primary)' }}
            >
              <h3 className="text-sm font-semibold">Otkaz sababini kiriting · {lostModalTarget.fullName}</h3>
              <button type="button" onClick={() => setLostModalTarget(null)} aria-label="Yopish" className="cursor-pointer">
                <X size={16} style={{ color: 'var(--text-secondary)' }} />
              </button>
            </div>
            <form onSubmit={handleConfirmLost} className="p-5 space-y-3.5">
              <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                Keyinchalik shu sabab bo&apos;yicha lidlarni filtrlab qayta qo&apos;ng&apos;iroq qilish uchun otkaz sababini tanlash majburiy.
              </p>
              <div className="flex flex-wrap gap-1.5">
                {LOST_REASONS.map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setLostReasonInput(r)}
                    className="h-8 px-3 rounded-lg text-xs font-medium cursor-pointer"
                    style={{
                      background: lostReasonInput === r ? 'rgba(220,38,38,0.14)' : 'var(--bg-secondary)',
                      color: lostReasonInput === r ? '#DC2626' : 'var(--text-secondary)',
                      border: `1px solid ${lostReasonInput === r ? 'rgba(220,38,38,0.4)' : 'var(--border-primary)'}`,
                    }}
                  >
                    {r}
                  </button>
                ))}
              </div>
              <div>
                <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                  Qo&apos;shimcha izoh (ixtiyoriy)
                </label>
                <textarea
                  rows={2}
                  value={lostNoteInput}
                  onChange={(e) => setLostNoteInput(e.target.value)}
                  placeholder="Masalan: Faqat onlayn dars so'radi, bahorda ochilsa qo'ng'iroq qilamiz..."
                  className="w-full px-3 py-2 rounded-lg text-sm outline-none resize-none"
                  style={{
                    background: 'var(--bg-secondary)',
                    border: '1px solid var(--border-primary)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setLostModalTarget(null)}
                  className="h-9 px-3.5 rounded-lg text-xs font-medium cursor-pointer"
                  style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-primary)', color: 'var(--text-secondary)' }}
                >
                  Bekor qilish
                </button>
                <button
                  type="submit"
                  disabled={savingLost || !lostReasonInput.trim()}
                  className="h-9 px-4 rounded-lg text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 disabled:opacity-60 cursor-pointer"
                >
                  {savingLost ? 'Saqlanmoqda...' : 'Otkazni tasdiqlash'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: + Yangi lid */}
      {createOpen && (
        <div
          className="fixed inset-0 z-[320] bg-black/55 flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setCreateOpen(false);
          }}
        >
          <div
            className="w-full max-w-md rounded-2xl overflow-hidden"
            style={{
              background: 'var(--bg-card)',
              border: '1px solid var(--border-primary)',
              color: 'var(--text-primary)',
            }}
          >
            <div
              className="px-5 py-4 flex items-center justify-between"
              style={{ borderBottom: '1px solid var(--border-primary)' }}
            >
              <h3 className="text-sm font-semibold">Yangi lid qo&apos;shish</h3>
              <button type="button" onClick={() => setCreateOpen(false)} aria-label="Yopish">
                <X size={16} style={{ color: 'var(--text-secondary)' }} />
              </button>
            </div>
            <form onSubmit={handleCreateLead} className="p-5 space-y-3.5">
              <div>
                <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                  Ism-familiya
                </label>
                <input
                  type="text"
                  required
                  value={createForm.fullName}
                  onChange={(e) => setCreateForm((p) => ({ ...p, fullName: e.target.value }))}
                  placeholder="Masalan: Jasur Karimov"
                  className="w-full h-10 px-3 rounded-lg text-sm outline-none"
                  style={{
                    background: 'var(--bg-secondary)',
                    border: '1px solid var(--border-primary)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                    Telefon (+998)
                  </label>
                  <input
                    type="tel"
                    value={createForm.phone}
                    onChange={(e) => setCreateForm((p) => ({ ...p, phone: formatUzPhoneInput(e.target.value) }))}
                    placeholder="+998 90 123 45 67"
                    className="w-full h-10 px-3 rounded-lg text-sm outline-none tabular-nums"
                    style={{
                      background: 'var(--bg-secondary)',
                      border: '1px solid var(--border-primary)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                    Manba
                  </label>
                  <Select
                    value={createForm.source}
                    onChange={(val) => setCreateForm((p) => ({ ...p, source: val }))}
                    options={SOURCE_CREATE_OPTIONS}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                    Qiziqqan kursi
                  </label>
                  <input
                    type="text"
                    value={createForm.interestedCourse}
                    onChange={(e) => setCreateForm((p) => ({ ...p, interestedCourse: e.target.value }))}
                    placeholder="IELTS / General English"
                    className="w-full h-10 px-3 rounded-lg text-sm outline-none"
                    style={{
                      background: 'var(--bg-secondary)',
                      border: '1px solid var(--border-primary)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                    Qulay vaqt
                  </label>
                  <input
                    type="text"
                    value={createForm.preferredTime}
                    onChange={(e) => setCreateForm((p) => ({ ...p, preferredTime: e.target.value }))}
                    placeholder="Kechki 18:30"
                    className="w-full h-10 px-3 rounded-lg text-sm outline-none"
                    style={{
                      background: 'var(--bg-secondary)',
                      border: '1px solid var(--border-primary)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                  Izoh
                </label>
                <textarea
                  rows={2}
                  value={createForm.note}
                  onChange={(e) => setCreateForm((p) => ({ ...p, note: e.target.value }))}
                  placeholder="Qo'shimcha ma'lumot..."
                  className="w-full px-3 py-2 rounded-lg text-sm outline-none resize-none"
                  style={{
                    background: 'var(--bg-secondary)',
                    border: '1px solid var(--border-primary)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>

              {createError && (
                <p className="text-xs font-medium" style={{ color: 'var(--danger)' }}>
                  {createError}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="h-9 px-3.5 rounded-lg text-xs font-medium"
                  style={{
                    background: 'var(--bg-secondary)',
                    border: '1px solid var(--border-primary)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  Bekor qilish
                </button>
                <button
                  type="submit"
                  disabled={creatingLead}
                  className="h-9 px-4 rounded-lg text-xs font-semibold text-white inline-flex items-center gap-1.5 disabled:opacity-60"
                  style={{ background: 'var(--accent-primary)' }}
                >
                  {creatingLead && <Loader2 size={13} className="animate-spin" />}
                  <span>Saqlash</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Sinovga yozish */}
      {trialModalOpen && activeLead && (
        <div
          className="fixed inset-0 z-[320] bg-black/55 flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setTrialModalOpen(false);
          }}
        >
          <div
            className="w-full max-w-md rounded-2xl overflow-hidden"
            style={{
              background: 'var(--bg-card)',
              border: '1px solid var(--border-primary)',
              color: 'var(--text-primary)',
            }}
          >
            <div
              className="px-5 py-4 flex items-center justify-between"
              style={{ borderBottom: '1px solid var(--border-primary)' }}
            >
              <h3 className="text-sm font-semibold">Sinov darsiga yozish · {activeLead.fullName}</h3>
              <button type="button" onClick={() => setTrialModalOpen(false)} aria-label="Yopish">
                <X size={16} style={{ color: 'var(--text-secondary)' }} />
              </button>
            </div>
            <form onSubmit={handleBookTrial} className="p-5 space-y-3.5">
              <div>
                <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                  Guruh
                </label>
                <Select
                  value={trialForm.groupId}
                  onChange={(val) => setTrialForm((p) => ({ ...p, groupId: val }))}
                  options={groupSelectOptions}
                  placeholder="Guruh tanlang"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                    Sana
                  </label>
                  <input
                    type="date"
                    required
                    value={trialForm.trialDate}
                    onChange={(e) => setTrialForm((p) => ({ ...p, trialDate: e.target.value }))}
                    className="w-full h-10 px-3 rounded-lg text-sm outline-none"
                    style={{
                      background: 'var(--bg-secondary)',
                      border: '1px solid var(--border-primary)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                    Vaqt
                  </label>
                  <input
                    type="time"
                    required
                    value={trialForm.trialTime}
                    onChange={(e) => setTrialForm((p) => ({ ...p, trialTime: e.target.value }))}
                    className="w-full h-10 px-3 rounded-lg text-sm outline-none"
                    style={{
                      background: 'var(--bg-secondary)',
                      border: '1px solid var(--border-primary)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs cursor-pointer" style={{ color: 'var(--text-secondary)' }}>
                <input
                  type="checkbox"
                  checked={trialForm.sendSms}
                  onChange={(e) => setTrialForm((p) => ({ ...p, sendSms: e.target.checked }))}
                />
                <span>Taklif SMS xabarini yuborish</span>
              </label>
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setTrialModalOpen(false)}
                  className="h-9 px-3.5 rounded-lg text-xs font-medium"
                  style={{
                    background: 'var(--bg-secondary)',
                    border: '1px solid var(--border-primary)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  Bekor qilish
                </button>
                <button
                  type="submit"
                  disabled={bookingTrial}
                  className="h-9 px-4 rounded-lg text-xs font-semibold text-white inline-flex items-center gap-1.5 disabled:opacity-60"
                  style={{ background: 'var(--accent-primary)' }}
                >
                  {bookingTrial && <Loader2 size={13} className="animate-spin" />}
                  <span>Sinovga yozish</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: O'quvchi qilish */}
      {convertModalOpen && activeLead && (
        <div
          className="fixed inset-0 z-[320] bg-black/55 flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setConvertModalOpen(false);
          }}
        >
          <div
            className="w-full max-w-md rounded-2xl overflow-hidden"
            style={{
              background: 'var(--bg-card)',
              border: '1px solid var(--border-primary)',
              color: 'var(--text-primary)',
            }}
          >
            <div
              className="px-5 py-4 flex items-center justify-between"
              style={{ borderBottom: '1px solid var(--border-primary)' }}
            >
              <h3 className="text-sm font-semibold">Doimiy o&apos;quvchi qilish · {activeLead.fullName}</h3>
              <button type="button" onClick={() => setConvertModalOpen(false)} aria-label="Yopish">
                <X size={16} style={{ color: 'var(--text-secondary)' }} />
              </button>
            </div>
            {createdCredentials ? (
              <div className="p-5 space-y-3">
                <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                  O&apos;quvchi profili yaratildi. Quyidagi kirish ma&apos;lumotlarini saqlab oling:
                </p>
                <div
                  className="rounded-xl p-3.5 space-y-1.5 text-xs tabular-nums"
                  style={{
                    background: 'var(--bg-secondary)',
                    border: '1px solid var(--border-primary)',
                  }}
                >
                  <div>ID: <strong>{createdCredentials.displayCode}</strong></div>
                  <div>Vaqtinchalik parol: <strong>{createdCredentials.tempPassword}</strong></div>
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => setConvertModalOpen(false)}
                    className="h-9 px-4 rounded-lg text-xs font-semibold text-white"
                    style={{ background: 'var(--accent-primary)' }}
                  >
                    Yopish
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleConvertStudent} className="p-5 space-y-3.5">
                <div>
                  <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                    Guruhga biriktirish
                  </label>
                  <Select
                    value={convertForm.groupId}
                    onChange={(val) => setConvertForm((p) => ({ ...p, groupId: val }))}
                    options={groupSelectOptions}
                    placeholder="Guruh tanlang"
                  />
                </div>
                <label className="flex items-center gap-2 text-xs cursor-pointer" style={{ color: 'var(--text-secondary)' }}>
                  <input
                    type="checkbox"
                    checked={convertForm.sendSms}
                    onChange={(e) => setConvertForm((p) => ({ ...p, sendSms: e.target.checked }))}
                  />
                  <span>Login va parolni SMS orqali yuborish</span>
                </label>
                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setConvertModalOpen(false)}
                    className="h-9 px-3.5 rounded-lg text-xs font-medium"
                    style={{
                      background: 'var(--bg-secondary)',
                      border: '1px solid var(--border-primary)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    Bekor qilish
                  </button>
                  <button
                    type="submit"
                    disabled={convertingStudent}
                    className="h-9 px-4 rounded-lg text-xs font-semibold text-white inline-flex items-center gap-1.5 disabled:opacity-60"
                    style={{ background: 'var(--accent-primary)' }}
                  >
                    {convertingStudent && <Loader2 size={13} className="animate-spin" />}
                    <span>O&apos;quvchi yaratish</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
