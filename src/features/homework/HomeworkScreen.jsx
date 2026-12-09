import React, { useState, useEffect, useCallback, useMemo } from 'react';
import Select from '../../shared/components/ui/Select';
import {
  ClipboardList,
  ClipboardCheck,
  Plus,
  Clock,
  CheckCircle2,
  XCircle,
  Loader2,
  X,
  Mic,
  FileText,
  Image as ImageIcon,
  AlertCircle,
  ChevronRight,
  RefreshCw,
  BookOpen,
  Video,
  Upload,
  SlidersHorizontal,
  Volume2,
} from 'lucide-react';
import { usePlatform } from '../platform/PlatformContext';
import {
  fetchHomeworkAssignments,
  createHomeworkAssignment,
  requestHomeworkSubmissionAiReview,
  fetchGroupLibraryBooks,
  fetchGroupUnitProgress,
  uploadMediaToStorage,
  requestTtsAudio,
} from '../../services/nvidiaAiService';
import {
  extractStoragePath,
  refreshSignedMediaUrl,
} from '../../services/chatMediaCache';
import {
  normalizeAssignment,
  normalizeAiReview,
  computeAssignmentStats,
  formatHomeworkDueLabel,
  homeworkTypeLabel,
  splitAssignmentsByCategory,
  exerciseTypeUzLabel,
  buildQuestionComparisonRows,
} from './homeworkUtils';
import { normalizeGroupBook } from '../lessons/curriculumPlanner';
import AiStudioModal from '../lessons/AiStudioModal';
import FrozenUnitBankPanel from './FrozenUnitBankPanel';
import HomeworkDecisionPanel from './HomeworkDecisionPanel';

function ResilientSubmissionImage({ url, storagePath, alt }) {
  const [src, setSrc] = useState(url || '');
  const [retried, setRetried] = useState(false);
  const [broken, setBroken] = useState(false);

  useEffect(() => {
    setSrc(url || '');
    setRetried(false);
    setBroken(false);
    if (!url && storagePath) {
      refreshSignedMediaUrl(storagePath)
        .then((fresh) => {
          if (fresh) setSrc(fresh);
          else setBroken(true);
        })
        .catch(() => setBroken(true));
    }
  }, [url, storagePath]);

  const handleError = async () => {
    if (retried) {
      setBroken(true);
      return;
    }
    setRetried(true);
    const path = storagePath || extractStoragePath(src);
    if (!path) {
      setBroken(true);
      return;
    }
    const fresh = await refreshSignedMediaUrl(path, { force: true });
    if (fresh) setSrc(fresh);
    else setBroken(true);
  };

  if (broken || !src) {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-white/[0.03] px-3 py-4 text-[12.5px] text-slate-500">
        <ImageIcon size={15} />
        <span>Rasmni yuklab bo&apos;lmadi</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt || 'Vazifa rasmi'}
      onError={handleError}
      className="max-h-64 rounded-xl border border-slate-200 dark:border-white/[0.1] object-contain bg-slate-100 dark:bg-black/30"
    />
  );
}

function ResilientSubmissionAudio({ url, storagePath }) {
  const [src, setSrc] = useState(url || '');
  const [retried, setRetried] = useState(false);

  useEffect(() => {
    setSrc(url || '');
    setRetried(false);
    if (!url && storagePath) {
      refreshSignedMediaUrl(storagePath)
        .then((fresh) => {
          if (fresh) setSrc(fresh);
        })
        .catch(() => {});
    }
  }, [url, storagePath]);

  const handleError = async () => {
    if (retried) return;
    setRetried(true);
    const path = storagePath || extractStoragePath(src);
    if (!path) return;
    const fresh = await refreshSignedMediaUrl(path, { force: true });
    if (fresh) setSrc(fresh);
  };

  if (!src) return null;

  return (
    <div className="rounded-xl border border-indigo-500/25 bg-indigo-500/[0.05] p-3 space-y-1.5">
      <div className="flex items-center gap-2 text-[13px] font-semibold text-indigo-700 dark:text-indigo-300">
        <Mic size={14} />
        <span>O&apos;quvchining ovozli javobi</span>
      </div>
      <audio controls src={src} onError={handleError} className="w-full h-9" />
    </div>
  );
}

export default function HomeworkScreen() {
  const { groups, students, activeGroupId, libraryMaterials, showToast, syncGroupUnitProgressToContext } = usePlatform();

  const [assignments, setAssignments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [selectedAssignmentId, setSelectedAssignmentId] = useState(null);
  const [selectedSubmissionId, setSelectedSubmissionId] = useState(null);
  const [drawerTab, setDrawerTab] = useState('questions'); // 'questions' | 'submissions'
  const [categoryFilter, setCategoryFilter] = useState('all'); // 'all' | 'course_lesson' | 'extra_library'
  const [reviewLoadingId, setReviewLoadingId] = useState('');
  const [groupBooksApi, setGroupBooksApi] = useState([]);
  const [studioOpen, setStudioOpen] = useState(false);
  const [decisionPanelOpen, setDecisionPanelOpen] = useState(false);
  const [playingWord, setPlayingWord] = useState('');

  // Create Homework Modal state (mandatory Group + Book + Unit/PageRange binding)
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const [draft, setDraft] = useState({
    groupId: '',
    bookId: '',
    scopeMode: 'unit', // 'unit' | 'pages'
    unitLabel: 'Unit 1',
    pageStart: 1,
    pageEnd: 10,
    title: '',
    type: 'test',
    dueAt: '',
    videoUrl: '',
    videoStoragePath: '',
    description: '',
  });

  const activeGroup = useMemo(
    () =>
      Array.isArray(groups)
        ? groups.find((g) => g.id === activeGroupId) || groups[0] || null
        : null,
    [groups, activeGroupId]
  );

  const allBooks = useMemo(() => {
    const map = new Map();
    (Array.isArray(libraryMaterials) ? libraryMaterials : [])
      .filter((m) => m?.kind === 'book')
      .forEach((b) => {
        if (b?.id) map.set(b.id, normalizeGroupBook(b));
      });
    groupBooksApi.forEach((b) => {
      if (b?.id) map.set(b.id, { ...(map.get(b.id) || {}), ...b });
    });
    return Array.from(map.values());
  }, [libraryMaterials, groupBooksApi]);

  const groupStudents = useMemo(
    () =>
      (Array.isArray(students) ? students : []).filter(
        (s) => !activeGroup?.id || s.group === activeGroup.id
      ),
    [students, activeGroup?.id]
  );

  const loadAssignments = useCallback(async () => {
    if (!activeGroup?.id) {
      setAssignments([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setErrorMsg('');
    try {
      const [rows, booksRes] = await Promise.all([
        fetchHomeworkAssignments(activeGroup.id),
        fetchGroupLibraryBooks(activeGroup.id).catch(() => []),
      ]);
      setAssignments(rows.map(normalizeAssignment));
      if (Array.isArray(booksRes)) {
        setGroupBooksApi(booksRes.map(normalizeGroupBook));
      }
    } catch (err) {
      setErrorMsg(err?.message || "Vazifalarni yuklab bo'lmadi");
    } finally {
      setLoading(false);
    }
  }, [activeGroup?.id]);

  useEffect(() => {
    setSelectedAssignmentId(null);
    setSelectedSubmissionId(null);
    loadAssignments();
  }, [loadAssignments]);

  // Auto-sync group's current Unit & course book whenever modal opens or target group changes
  const syncDraftGroupProgress = useCallback(
    async (targetGroupId) => {
      if (!targetGroupId) return;
      const targetGrp = (Array.isArray(groups) ? groups : []).find((g) => g.id === targetGroupId);
      const canonicalLabel = targetGrp?.unitCode || 'Unit 1';
      setDraft((prev) => ({
        ...prev,
        groupId: targetGroupId,
        unitLabel: canonicalLabel,
      }));
      const prog = await fetchGroupUnitProgress(targetGroupId).catch(() => null);
      if (prog && typeof syncGroupUnitProgressToContext === 'function') {
        syncGroupUnitProgressToContext(targetGroupId, prog);
      }
      setDraft((prev) => ({
        ...prev,
        groupId: targetGroupId,
        unitLabel: prog?.current_unit
          ? Array.isArray(prog.merged_units) && prog.merged_units.length > 1
            ? `Unit ${prog.merged_units[0]}–${prog.merged_units[prog.merged_units.length - 1]}`
            : `Unit ${prog.current_unit}`
          : canonicalLabel,
        bookId: prog?.book_id || prev.bookId || allBooks[0]?.id || '',
      }));
    },
    [allBooks, groups, syncGroupUnitProgressToContext]
  );

  const openCreateModal = () => {
    const gid = activeGroup?.id || groups[0]?.id || '';
    setDraft((prev) => ({
      ...prev,
      groupId: gid,
      unitLabel: activeGroup?.unitCode || prev.unitLabel || 'Unit 1',
      bookId: prev.bookId || allBooks[0]?.id || '',
    }));
    setCreateOpen(true);
    syncDraftGroupProgress(gid);
  };

  const selectedAssignment = useMemo(
    () => assignments.find((a) => a.id === selectedAssignmentId) || null,
    [assignments, selectedAssignmentId]
  );

  const selectedSubmission = useMemo(() => {
    if (!selectedAssignment) return null;
    if (selectedSubmissionId) {
      return (
        selectedAssignment.submissions.find((s) => s.id === selectedSubmissionId) ||
        selectedAssignment.submissions[0] ||
        null
      );
    }
    return selectedAssignment.submissions[0] || null;
  }, [selectedAssignment, selectedSubmissionId]);

  const submittedStudentIds = useMemo(() => {
    if (!selectedAssignment) return new Set();
    return new Set(selectedAssignment.submissions.map((s) => s.studentId).filter(Boolean));
  }, [selectedAssignment]);

  const pendingStudents = useMemo(() => {
    if (!selectedAssignment) return [];
    return groupStudents.filter((st) => !submittedStudentIds.has(st.id));
  }, [selectedAssignment, groupStudents, submittedStudentIds]);

  const summary = useMemo(() => {
    let totalSubmitted = 0;
    let totalReviewed = 0;
    assignments.forEach((a) => {
      const st = computeAssignmentStats(a, groupStudents.length);
      totalSubmitted += st.submittedCount;
      totalReviewed += st.reviewedCount;
    });
    return {
      totalAssignments: assignments.length,
      totalSubmitted,
      totalReviewed,
    };
  }, [assignments, groupStudents.length]);

  const handleUploadVideoFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingVideo(true);
    try {
      const uploaded = await uploadMediaToStorage(file, {
        bucket: 'bis-library-media',
        fileName: file.name,
        mimeType: file.type || 'video/mp4',
      });
      setDraft((prev) => ({
        ...prev,
        videoUrl: uploaded.signedUrl || uploaded.url || '',
        videoStoragePath: uploaded.storagePath || '',
      }));
      showToast('Video fayl yuklandi', 'success');
    } catch (err) {
      showToast(err?.message || "Video faylni yuklab bo'lmadi", 'error');
    } finally {
      setUploadingVideo(false);
    }
  };

  const handleCreateHomework = async (e) => {
    e.preventDefault();
    const targetGroupId = draft.groupId || activeGroup?.id || '';
    if (!targetGroupId) {
      showToast('Qaysi guruhga berilishini tanlang', 'error');
      return;
    }
    if (!draft.title.trim()) {
      showToast('Vazifa nomini kiriting', 'error');
      return;
    }
    const chosenBook = allBooks.find((b) => b.id === draft.bookId) || null;
    if (allBooks.length > 0 && !chosenBook) {
      showToast('Qaysi kitob asosida berilishini tanlang', 'error');
      return;
    }

    const safeStart = Math.max(1, Number(draft.pageStart) || 1);
    const safeEnd = Math.max(safeStart, Number(draft.pageEnd) || safeStart);
    const computedScopeLabel =
      draft.scopeMode === 'pages'
        ? `${safeStart}–${safeEnd}-betlar`
        : draft.unitLabel.trim() || 'Unit 1';

    setCreating(true);
    try {
      const res = await createHomeworkAssignment({
        groupId: targetGroupId,
        bookId: chosenBook?.id || '',
        bookTitle: chosenBook?.title || '',
        unitLabel: computedScopeLabel,
        pageRange: draft.scopeMode === 'pages' ? `${safeStart}-${safeEnd}` : '',
        title: draft.title.trim(),
        type: draft.type,
        dueAt: draft.dueAt ? new Date(draft.dueAt).toISOString() : '',
        description: draft.description.trim(),
        contentJson: {
          source_book: chosenBook?.title || '',
          unit_or_pages: computedScopeLabel,
          pageRange: draft.scopeMode === 'pages' ? `${safeStart}-${safeEnd}` : '',
          videoUrl: draft.videoUrl.trim(),
          videoStoragePath: draft.videoStoragePath,
        },
      });
      const createdRow = normalizeAssignment(
        res?.assignment ||
          res?.data ||
          res || {
            ...draft,
            groupId: targetGroupId,
            bookId: chosenBook?.id || '',
            bookTitle: chosenBook?.title || '',
            unitLabel: computedScopeLabel,
          }
      );
      if (targetGroupId === activeGroup?.id) {
        setAssignments((prev) => [createdRow, ...prev]);
      }
      setCreateOpen(false);
      setDraft({
        groupId: activeGroup?.id || '',
        bookId: allBooks[0]?.id || '',
        scopeMode: 'unit',
        unitLabel: 'Unit 1',
        pageStart: 1,
        pageEnd: 10,
        title: '',
        type: 'test',
        dueAt: '',
        videoUrl: '',
        videoStoragePath: '',
        description: '',
      });
      showToast('Uyga vazifa yaratildi va guruhga biriktirildi', 'success');
    } catch (err) {
      showToast(err?.message || "Vazifa yaratib bo'lmadi", 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleRunReview = async (submission) => {
    if (!submission?.id || reviewLoadingId) return;
    setReviewLoadingId(submission.id);
    try {
      const res = await requestHomeworkSubmissionAiReview(submission.id, {
        assignmentId: selectedAssignment?.id || '',
        groupId: activeGroup?.id || '',
        studentId: submission.studentId,
      });
      const parsedReview = normalizeAiReview(res);
      if (!parsedReview) {
        throw new Error("Tekshiruv natijasi bo'sh qaytdi");
      }
      setAssignments((prev) =>
        prev.map((hw) =>
          hw.id !== selectedAssignment?.id
            ? hw
            : {
                ...hw,
                submissions: hw.submissions.map((sub) =>
                  sub.id === submission.id
                    ? { ...sub, status: 'reviewed', aiReview: parsedReview }
                    : sub
                ),
              }
        )
      );
      showToast('Tekshiruv xulosasi tayyor', 'success');
    } catch (err) {
      showToast(err?.message || "Tekshiruv natijasini olib bo'lmadi", 'error');
    } finally {
      setReviewLoadingId('');
    }
  };

  const handleSpeakVocab = async (word) => {
    if (!word || playingWord) return;
    setPlayingWord(word);
    try {
      const tts = await requestTtsAudio(word);
      if (tts.ok && tts.audioDataUrl) {
        const audio = new Audio(tts.audioDataUrl);
        await new Promise((resolve) => {
          audio.onended = resolve;
          audio.onerror = resolve;
          audio.play().catch(resolve);
        });
      } else if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(word);
        u.lang = 'en-US';
        window.speechSynthesis.speak(u);
      }
    } finally {
      setPlayingWord('');
    }
  };

  return (
    <section className="screen-view active" id="screen-homework">
      {/* Top Header Bar */}
      <div
        className="card-box"
        style={{
          marginBottom: 16,
          padding: '18px 20px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 14,
        }}
      >
        <div className="min-w-0">
          <h2 className="text-[18px] font-bold text-slate-900 dark:text-white">
            Uyga vazifalar va tekshiruv
          </h2>
          <p className="mt-1 flex items-center flex-wrap gap-1.5 text-[13px] text-slate-500 dark:text-slate-400">
            <span className="font-semibold text-indigo-700 dark:text-indigo-300">
              {activeGroup?.name || 'Guruh tanlanmagan'}
            </span>
            <span aria-hidden="true">·</span>
            <span>{groupStudents.length} nafar o&apos;quvchi</span>
            <span aria-hidden="true">·</span>
            <span>Jami {summary.totalAssignments} ta vazifa</span>
            <span aria-hidden="true">·</span>
            <span>{summary.totalSubmitted} ta topshirilgan</span>
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={loadAssignments}
            disabled={loading}
            className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/60 text-[13px] font-semibold text-slate-700 dark:text-slate-200 hover:border-indigo-400 transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            <span>Yangilash</span>
          </button>

          <button
            type="button"
            id="btnOpenHomeworkStudio"
            onClick={() => setStudioOpen(true)}
            disabled={!activeGroup || allBooks.length === 0}
            className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-xl border border-indigo-200 dark:border-indigo-500/30 bg-indigo-50 dark:bg-indigo-500/15 text-[13px] font-semibold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-500/25 disabled:opacity-50 transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <SlidersHorizontal size={14} />
            <span>AI test / IELTS / Dictation</span>
          </button>

          <button
            type="button"
            id="btnOpenDecisionEvaluator"
            data-testid="btn-open-decision-evaluator"
            aria-expanded={decisionPanelOpen}
            onClick={() => setDecisionPanelOpen((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 h-10 px-3.5 rounded-xl border text-[13px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              decisionPanelOpen
                ? 'border-[#5e6ad2] bg-[#5e6ad2] text-white'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/60 text-slate-700 dark:text-slate-200 hover:border-[#5e6ad2]'
            }`}
          >
            <ClipboardCheck size={14} />
            <span>Tezkor baholash</span>
          </button>

          <button
            type="button"
            id="btnCreateHomework"
            onClick={openCreateModal}
            disabled={!activeGroup}
            className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-[#3730A3] hover:bg-[#312E81] text-white text-[13px] font-semibold disabled:opacity-50 transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus size={15} />
            <span>Qo&apos;lda vazifa yaratish</span>
          </button>
        </div>
      </div>

      {/* Calibrated Rubric Scoring & Submission Triage Panel (Gemini Decision 1) */}
      {decisionPanelOpen && (
        <HomeworkDecisionPanel
          activeGroup={activeGroup}
          onClose={() => setDecisionPanelOpen(false)}
        />
      )}

      {/* Error State */}
      {errorMsg && (
        <div className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-[13px] font-medium text-rose-600 dark:text-rose-400">
          <span className="inline-flex items-center gap-2">
            <AlertCircle size={15} />
            {errorMsg}
          </span>
          <button
            type="button"
            onClick={loadAssignments}
            className="underline font-semibold cursor-pointer"
          >
            Qayta urinish
          </button>
        </div>
      )}

      {/* Assignments List */}
      {loading ? (
        <div className="card-box p-10 flex items-center justify-center gap-2 text-[13.5px] text-slate-500">
          <Loader2 size={17} className="animate-spin text-indigo-600" />
          <span>Vazifalar yuklanmoqda...</span>
        </div>
      ) : assignments.length === 0 ? (
        <div className="card-box p-10 text-center space-y-3">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300">
            <ClipboardList size={22} />
          </div>
          <h3 className="text-[18px] font-bold text-slate-900 dark:text-white">
            Hozircha uyga vazifalar yaratilmagan
          </h3>
          <p className="mx-auto max-w-md text-[14.5px] text-slate-500 dark:text-slate-400">
            Video darslik, individual test, yozma mashq, Dictation yoki Speaking topshirig&apos;ini
            guruh va kitob betlariga bog&apos;lab yarating.
          </p>
          <div className="flex items-center justify-center gap-2.5 flex-wrap pt-1">
            <button
              type="button"
              onClick={openCreateModal}
              disabled={!activeGroup}
              className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-[#3730A3] hover:bg-[#312E81] text-white text-[13px] font-semibold transition cursor-pointer"
            >
              <Plus size={14} />
              <span>Birinchi vazifani yaratish</span>
            </button>
            {allBooks.length > 0 && (
              <button
                type="button"
                onClick={() => setStudioOpen(true)}
                className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-[13px] font-semibold text-slate-700 dark:text-slate-200 hover:border-indigo-400 transition cursor-pointer"
              >
                <SlidersHorizontal size={14} />
                <span>Studiyada test tuzish</span>
              </button>
            )}
          </div>
        </div>
      ) : (
        (() => {
          const { courseLessons, extraLibrary } = splitAssignmentsByCategory(assignments);
          const showCourseSection =
            categoryFilter === 'all' || categoryFilter === 'course_lesson';
          const showExtraSection =
            categoryFilter === 'all' || categoryFilter === 'extra_library';

          const openInspectionDrawer = (hw) => {
            setSelectedAssignmentId(hw.id);
            setSelectedSubmissionId(hw.submissions[0]?.id || null);
            setDrawerTab('questions');
          };

          const renderCard = (hw) => {
            const stats = computeAssignmentStats(hw, groupStudents.length);
            const dueLabel = formatHomeworkDueLabel(hw.dueAt);
            const isExtra = hw.category === 'extra_library';
            const qCount = Array.isArray(hw.questions) ? hw.questions.length : 0;
            return (
              <div
                key={hw.id}
                role="button"
                tabIndex={0}
                onClick={() => openInspectionDrawer(hw)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    openInspectionDrawer(hw);
                  }
                }}
                data-testid={isExtra ? 'homework-card-extra' : 'homework-card-course'}
                className="card-box p-5 flex flex-col justify-between gap-4 cursor-pointer hover:border-indigo-500/50 transition text-left"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2 text-[12.5px] text-slate-500 dark:text-slate-400">
                    <span
                      className={`font-semibold truncate ${
                        isExtra
                          ? 'text-emerald-700 dark:text-emerald-300'
                          : 'text-indigo-700 dark:text-indigo-300'
                      }`}
                    >
                      {[
                        isExtra ? "Qo'shimcha kitob" : hw.unitLabel,
                        isExtra && hw.pageRange ? hw.pageRange : homeworkTypeLabel(hw.type),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                    <span className="inline-flex items-center gap-1 shrink-0">
                      <Clock size={12} />
                      {dueLabel}
                    </span>
                  </div>

                  <h3 className="text-[16px] font-bold text-slate-900 dark:text-white leading-snug">
                    {hw.title}
                  </h3>

                  {(hw.bookTitle || qCount > 0) && (
                    <div className="flex items-center flex-wrap gap-2 text-[12px] font-semibold text-slate-600 dark:text-slate-300">
                      {hw.bookTitle && (
                        <span className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 dark:bg-slate-800/80 px-2.5 py-1 max-w-full">
                          <BookOpen size={12} className="shrink-0 text-indigo-600 dark:text-indigo-400" />
                          <span className="truncate">{hw.bookTitle}</span>
                        </span>
                      )}
                      {qCount > 0 && (
                        <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                          {qCount} ta savol
                        </span>
                      )}
                    </div>
                  )}

                  {hw.description && (
                    <p className="text-[13px] text-slate-500 dark:text-slate-400 line-clamp-2 leading-relaxed">
                      {hw.description}
                    </p>
                  )}
                </div>

                <div className="space-y-2.5 pt-3 border-t border-slate-200/80 dark:border-slate-800">
                  <div className="flex items-center justify-between text-[13px]">
                    <span className="font-semibold text-slate-700 dark:text-slate-200 tabular-nums">
                      {stats.submittedCount} / {stats.totalStudents} o&apos;quvchi topshirdi
                    </span>
                    <span className="font-bold text-indigo-700 dark:text-indigo-300 tabular-nums">
                      {stats.completionPct}%
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80 dark:bg-slate-800">
                    <div
                      className={`h-full rounded-full transition-[width] duration-200 ${
                        isExtra ? 'bg-emerald-600' : 'bg-[#4F46E5]'
                      }`}
                      style={{ width: `${stats.completionPct}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[13px] text-slate-500 dark:text-slate-400">
                    <span>{stats.reviewedCount} ta tekshirilgan</span>
                    <span className="inline-flex items-center gap-1 font-semibold text-slate-800 dark:text-slate-200">
                      <span>Savollar va tekshiruv</span>
                      <ChevronRight size={14} />
                    </span>
                  </div>
                </div>
              </div>
            );
          };

          return (
            <div className="space-y-6">
              {/* Category Filter Bar */}
              <div
                className="flex items-center gap-2 flex-wrap"
                role="tablist"
                aria-label="Vazifa bo'limlari"
              >
                {[
                  { id: 'all', label: `Barchasi (${assignments.length})` },
                  { id: 'course_lesson', label: `Asosiy dars vazifalari (${courseLessons.length})` },
                  { id: 'extra_library', label: `Qo'shimcha berilgan darslar (${extraLibrary.length})` },
                ].map((tab) => {
                  const active = categoryFilter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setCategoryFilter(tab.id)}
                      className={`h-9 px-3.5 rounded-xl border text-[13px] font-semibold transition cursor-pointer ${
                        active
                          ? 'border-indigo-600 bg-indigo-600 text-white'
                          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:border-indigo-400'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              {/* Section 1: Asosiy dars vazifalari */}
              {showCourseSection && (
                <div className="space-y-3" data-testid="homework-section-course">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-[15.5px] font-bold text-slate-900 dark:text-white">
                      Asosiy dars vazifalari ({courseLessons.length})
                    </h3>
                    <span className="text-[12.5px] text-slate-500 dark:text-slate-400">
                      Guruhning asosiy kurs darsliklari bo&apos;yicha topshiriqlar
                    </span>
                  </div>
                  {courseLessons.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 p-6 text-center text-[13.5px] text-slate-500 dark:text-slate-400">
                      Hozircha asosiy dars vazifalari qo&apos;shilmagan.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                      {courseLessons.map(renderCard)}
                    </div>
                  )}
                </div>
              )}

              {/* Section 2: Qo'shimcha berilgan darslar (Kutubxona betlaridan) */}
              {showExtraSection && (
                <div className="space-y-3" data-testid="homework-section-extra">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-[15.5px] font-bold text-slate-900 dark:text-white">
                      Qo&apos;shimcha berilgan darslar ({extraLibrary.length})
                    </h3>
                    <span className="text-[12.5px] text-slate-500 dark:text-slate-400">
                      Kutubxona kitoblari bet oralig&apos;idan yaratilgan qo&apos;shimcha test va mashqlar
                    </span>
                  </div>
                  {extraLibrary.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 p-6 text-center text-[13.5px] text-slate-500 dark:text-slate-400">
                      Hozircha kutubxona kitoblaridan qo&apos;shimcha vazifa yuborilmagan.
                      Kutubxonadan istalgan kitobni ochib bet oralig&apos;i bo&apos;yicha test
                      tuzishingiz mumkin.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                      {extraLibrary.map(renderCard)}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })()
      )}

      {/* Instant Frozen 3-Tier Unit Bank (placed below categorized homework sections) */}
      <div className="mt-6">
        <FrozenUnitBankPanel
          activeGroup={activeGroup}
          books={allBooks}
          groupStudents={groupStudents}
          showToast={showToast}
          onAssigned={(created) => {
            if (created?.id) {
              setAssignments((prev) => [created, ...prev]);
            } else {
              loadAssignments();
            }
          }}
        />
      </div>

      {/* Teacher Review Drawer */}
      {selectedAssignment && (
        <div
          className="fixed inset-0 z-[1460] flex justify-end bg-slate-950/55 backdrop-blur-[2px]"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedAssignmentId(null);
          }}
        >
          <div
            className="w-full max-w-4xl h-full bg-white dark:bg-[#161B22] border-l border-slate-200 dark:border-slate-800 flex flex-col shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Drawer Header + Inspection Tabs */}
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap text-[12px] font-semibold text-indigo-700 dark:text-indigo-300">
                    <span>
                      {selectedAssignment.category === 'extra_library'
                        ? "Qo'shimcha berilgan dars"
                        : 'Asosiy dars vazifasi'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {[
                        selectedAssignment.pageRange || selectedAssignment.unitLabel,
                        homeworkTypeLabel(selectedAssignment.type),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                    {selectedAssignment.bookTitle && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-slate-500 dark:text-slate-400">
                          {selectedAssignment.bookTitle}
                        </span>
                      </>
                    )}
                  </div>
                  <h3 className="text-[17px] font-bold text-slate-900 dark:text-white truncate">
                    {selectedAssignment.title}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedAssignmentId(null)}
                  aria-label="Yopish"
                  className="h-8 w-8 inline-flex items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="flex items-center gap-2" role="tablist" aria-label="Tekshiruv bo'limlari">
                <button
                  type="button"
                  role="tab"
                  aria-selected={drawerTab === 'questions'}
                  onClick={() => setDrawerTab('questions')}
                  className={`h-9 px-3.5 rounded-xl border text-[13px] font-semibold transition cursor-pointer ${
                    drawerTab === 'questions'
                      ? 'border-indigo-600 bg-indigo-600 text-white'
                      : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:border-indigo-400'
                  }`}
                >
                  Vazifa savollari va javob kaliti ({selectedAssignment.questions?.length || 0})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={drawerTab === 'submissions'}
                  onClick={() => setDrawerTab('submissions')}
                  className={`h-9 px-3.5 rounded-xl border text-[13px] font-semibold transition cursor-pointer ${
                    drawerTab === 'submissions'
                      ? 'border-indigo-600 bg-indigo-600 text-white'
                      : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:border-indigo-400'
                  }`}
                >
                  O&apos;quvchilar topshiriqlari ({selectedAssignment.submissions.length})
                </button>
              </div>
            </div>

            {/* Tab 1: Full Assignment Questions & Answer Key View */}
            {drawerTab === 'questions' ? (
              <div
                className="flex-1 overflow-y-auto p-6 space-y-4"
                data-testid="homework-drawer-questions-tab"
              >
                {selectedAssignment.description && (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 p-4 text-[13.5px] text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                    {selectedAssignment.description}
                  </div>
                )}

                {Array.isArray(selectedAssignment.questions) &&
                selectedAssignment.questions.length > 0 ? (
                  <div className="space-y-3">
                    {selectedAssignment.questions.map((q, idx) => (
                      <div
                        key={q.id || idx}
                        className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#0D1117] p-4 space-y-2.5"
                      >
                        <div className="flex items-center justify-between gap-2 text-[11.5px] font-semibold text-slate-500 dark:text-slate-400">
                          <span className="text-indigo-700 dark:text-indigo-300">
                            {exerciseTypeUzLabel(q.type)}
                          </span>
                          {q.source_page && <span className="tabular-nums">{q.source_page}-bet</span>}
                        </div>

                        <div className="text-[14px] font-bold text-slate-900 dark:text-white leading-snug">
                          {idx + 1}. {q.prompt}
                        </div>

                        {Array.isArray(q.options) && q.options.length > 0 && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                            {q.options.map((opt, oi) => {
                              const isRight =
                                String(opt).toLowerCase() ===
                                String(q.correct_answer || '').toLowerCase();
                              return (
                                <div
                                  key={oi}
                                  className={`rounded-lg border px-3 py-1.5 text-[13px] ${
                                    isRight
                                      ? 'border-emerald-500/45 bg-emerald-50/70 dark:bg-emerald-500/10 text-emerald-900 dark:text-emerald-200 font-semibold'
                                      : 'border-slate-200/80 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 text-slate-700 dark:text-slate-300'
                                  }`}
                                >
                                  <span className="font-bold mr-1.5">
                                    {String.fromCharCode(65 + oi)})
                                  </span>
                                  <span>{opt}</span>
                                </div>
                              );
                            })}
                          </div>
                        )}

                        {Array.isArray(q.word_bank) && q.word_bank.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 text-[12px]">
                            <span className="font-semibold text-slate-500 mr-1">So&apos;z banki:</span>
                            {q.word_bank.map((w, wi) => (
                              <span
                                key={wi}
                                className="rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2 py-0.5 font-semibold text-slate-800 dark:text-slate-200"
                              >
                                {w}
                              </span>
                            ))}
                          </div>
                        )}

                        {Array.isArray(q.pairs) && q.pairs.length > 0 && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[12.5px]">
                            {q.pairs.map((p, pi) => (
                              <div
                                key={pi}
                                className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 px-3 py-1.5 text-slate-700 dark:text-slate-300"
                              >
                                <strong className="text-slate-900 dark:text-white">{p.left}</strong>
                                <span className="mx-1.5 text-slate-400">→</span>
                                <span>{p.right}</span>
                              </div>
                            ))}
                          </div>
                        )}

                        {Array.isArray(q.tokens) && q.tokens.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 text-[12px]">
                            {q.tokens.map((tok, ti) => (
                              <span
                                key={ti}
                                className="rounded-md border border-indigo-200 dark:border-indigo-500/30 bg-indigo-50/60 dark:bg-indigo-500/10 px-2 py-0.5 font-medium text-indigo-800 dark:text-indigo-200"
                              >
                                {tok}
                              </span>
                            ))}
                          </div>
                        )}

                        {q.erroneous_sentence && (
                          <div className="rounded-lg border border-amber-500/30 bg-amber-50/60 dark:bg-amber-500/10 px-3 py-1.5 text-[12.5px] text-amber-900 dark:text-amber-200">
                            <span className="font-semibold">Xatoli gap: </span>
                            {q.erroneous_sentence}
                          </div>
                        )}

                        {(q.audio_text || q.target_word) && (
                          <button
                            type="button"
                            onClick={() => handleSpeakVocab(q.audio_text || q.target_word)}
                            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-indigo-200 dark:border-indigo-500/30 bg-indigo-50/60 dark:bg-indigo-500/10 text-[12px] font-semibold text-indigo-700 dark:text-indigo-200 cursor-pointer"
                          >
                            <Volume2 size={13} />
                            <span>Audio tinglash</span>
                          </button>
                        )}

                        <div className="rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 px-3 py-2 space-y-1 text-[12.5px]">
                          <div>
                            <span className="font-bold text-emerald-700 dark:text-emerald-400">
                              To&apos;g&apos;ri javob:{' '}
                            </span>
                            <span className="font-semibold text-slate-900 dark:text-white">
                              {q.correct_answer || '—'}
                            </span>
                          </div>
                          {q.explanation_uz && (
                            <div className="text-slate-600 dark:text-slate-400">
                              <span className="font-semibold text-slate-700 dark:text-slate-300">
                                Izoh:{' '}
                              </span>
                              {q.explanation_uz}
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-800 p-8 text-center text-[13.5px] text-slate-500 dark:text-slate-400">
                    Ushbu vazifada strukturaviy savollar ro&apos;yxati mavjud emas. Yuqoridagi
                    ko&apos;rsatma asosida bajariladi.
                  </div>
                )}
              </div>
            ) : (
              /* Tab 2: Student Submissions & Question-by-Question Comparison */
              <div className="flex-1 flex flex-col md:flex-row min-h-0 overflow-hidden">
              {/* Left Column: Submitted & Pending Students */}
              <div className="w-full md:w-72 shrink-0 border-b md:border-b-0 md:border-r border-slate-200 dark:border-slate-800 overflow-y-auto p-4 space-y-4">
                <div>
                  <div className="text-[13px] font-semibold text-slate-500 dark:text-slate-400 mb-2">
                    Topshirganlar · {selectedAssignment.submissions.length}
                  </div>
                  {selectedAssignment.submissions.length === 0 ? (
                    <div className="text-[13px] text-slate-500 py-3">
                      Hali hech kim topshirmagan
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {selectedAssignment.submissions.map((sub) => {
                        const active = selectedSubmission?.id === sub.id;
                        return (
                          <button
                            key={sub.id}
                            type="button"
                            onClick={() => setSelectedSubmissionId(sub.id)}
                            className={`w-full text-left rounded-xl px-3 py-2.5 border transition cursor-pointer ${
                              active
                                ? 'border-indigo-600 bg-indigo-50/80 dark:bg-indigo-500/15'
                                : 'border-slate-200/80 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[13.5px] font-semibold text-slate-900 dark:text-white truncate">
                                {sub.studentName}
                              </span>
                              {sub.aiReview ? (
                                <CheckCircle2 size={14} className="text-emerald-500 shrink-0" />
                              ) : (
                                <Clock size={13} className="text-amber-500 shrink-0" />
                              )}
                            </div>
                            <div className="mt-0.5 text-[12px] text-slate-500 dark:text-slate-400">
                              {sub.aiReview?.scorePct != null
                                ? `Baho: ${sub.aiReview.scorePct}%`
                                : sub.status === 'late'
                                  ? 'Kechikib topshirdi'
                                  : 'Darsdan oldin topshirdi'}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {pendingStudents.length > 0 && (
                  <div>
                    <div className="text-[13px] font-semibold text-slate-500 dark:text-slate-400 mb-2">
                      Topshirmaganlar · {pendingStudents.length}
                    </div>
                    <div className="space-y-1">
                      {pendingStudents.map((st) => (
                        <div
                          key={st.id}
                          className="flex items-center justify-between rounded-xl px-2.5 py-2 text-[12.5px] text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-900/50"
                        >
                          <span className="truncate">{st.name}</span>
                          <span className="text-[11px] text-rose-500 font-semibold">Kutilmoqda</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Right Column: Selected Submission + Review Block */}
              <div className="flex-1 overflow-y-auto p-5 space-y-5">
                {selectedAssignment.videoUrl && (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 p-3.5 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2 text-[13px] font-semibold text-slate-800 dark:text-slate-200">
                      <Video size={16} className="text-indigo-600 dark:text-indigo-400" />
                      <span>Biriktirilgan video darslik</span>
                    </div>
                    <a
                      href={selectedAssignment.videoUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[12.5px] font-semibold text-indigo-700 dark:text-indigo-300 hover:underline"
                    >
                      Ochish
                    </a>
                  </div>
                )}

                {Array.isArray(selectedAssignment.contentJson?.vocab_items) &&
                  selectedAssignment.contentJson.vocab_items.length > 0 && (
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 p-3.5 space-y-2">
                      <div className="text-[12.5px] font-bold text-slate-700 dark:text-slate-200">
                        Dictation so&apos;zlari (tinglash)
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {selectedAssignment.contentJson.vocab_items.map((v, i) => (
                          <button
                            key={i}
                            type="button"
                            onClick={() => handleSpeakVocab(v.word || String(v))}
                            className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200 dark:border-indigo-500/30 bg-white dark:bg-[#161B22] px-3 py-1 text-[12px] font-semibold text-slate-800 dark:text-slate-100 hover:border-indigo-500 cursor-pointer"
                          >
                            <Volume2 size={12} className="text-indigo-600 dark:text-indigo-400" />
                            <span>{v.word || String(v)}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                {!selectedSubmission ? (
                  <div className="h-full flex flex-col items-center justify-center text-center py-12 text-slate-500">
                    <FileText size={28} className="mb-2 opacity-50" />
                    <div className="text-[14px] font-semibold text-slate-700 dark:text-slate-200">
                      O&apos;quvchi ishini ko&apos;rish uchun chapdan tanlang
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="flex items-center justify-between gap-3 flex-wrap border-b border-slate-200/80 dark:border-slate-800 pb-4">
                      <div>
                        <h4 className="text-[16px] font-bold text-slate-900 dark:text-white">
                          {selectedSubmission.studentName}
                        </h4>
                        <div className="text-[12px] text-slate-500 dark:text-slate-400">
                          {selectedSubmission.submittedAt
                            ? `Topshirildi: ${new Date(selectedSubmission.submittedAt).toLocaleString('uz-UZ')}`
                            : 'Topshirilgan ish'}
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={reviewLoadingId === selectedSubmission.id}
                        onClick={() => handleRunReview(selectedSubmission)}
                        className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-[#3730A3] hover:bg-[#312E81] text-[13px] font-semibold text-white disabled:opacity-50 transition cursor-pointer"
                      >
                        {reviewLoadingId === selectedSubmission.id ? (
                          <Loader2 size={14} className="animate-spin" />
                        ) : (
                          <ClipboardCheck size={14} />
                        )}
                        <span>
                          {selectedSubmission.aiReview
                            ? 'Tekshiruvni yangilash'
                            : 'Topshiriqni tekshirish'}
                        </span>
                      </button>
                    </div>

                    {/* Student Work Content */}
                    <div className="space-y-4">
                      {selectedSubmission.textAnswer && (
                        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 p-4">
                          <div className="text-[12px] font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                            Yozma javob
                          </div>
                          <div className="text-[13.5px] leading-relaxed text-slate-800 dark:text-slate-100 whitespace-pre-line">
                            {selectedSubmission.textAnswer}
                          </div>
                        </div>
                      )}

                      {selectedSubmission.audioUrl || selectedSubmission.audioStoragePath ? (
                        <ResilientSubmissionAudio
                          url={selectedSubmission.audioUrl}
                          storagePath={selectedSubmission.audioStoragePath}
                        />
                      ) : null}

                      {selectedSubmission.attachments.length > 0 && (
                        <div className="space-y-2.5">
                          <div className="text-[12px] font-semibold text-slate-500 dark:text-slate-400">
                            Yuklangan fayl va rasmlar
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            {selectedSubmission.attachments.map((att, idx) =>
                              att.kind === 'audio' ? (
                                <ResilientSubmissionAudio
                                  key={idx}
                                  url={att.url}
                                  storagePath={att.storagePath}
                                />
                              ) : att.kind === 'image' ? (
                                <ResilientSubmissionImage
                                  key={idx}
                                  url={att.url}
                                  storagePath={att.storagePath}
                                  alt={att.fileName}
                                />
                              ) : (
                                <a
                                  key={idx}
                                  href={att.url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-2.5 text-[13px] font-semibold text-indigo-700 dark:text-indigo-300 hover:bg-slate-50 dark:hover:bg-slate-800/40"
                                >
                                  <FileText size={15} />
                                  <span className="truncate">{att.fileName}</span>
                                </a>
                              )
                            )}
                          </div>
                        </div>
                      )}

                      {(() => {
                        const comparisonRows = buildQuestionComparisonRows(
                          selectedAssignment,
                          selectedSubmission
                        );
                        if (comparisonRows.length === 0) return null;
                        const correctCount = comparisonRows.filter((r) => r.status === 'correct').length;
                        return (
                          <div className="space-y-2.5" data-testid="student-question-comparison">
                            <div className="flex items-center justify-between gap-2 text-[12.5px]">
                              <span className="font-bold text-slate-700 dark:text-slate-200">
                                Savolma-savol tekshiruv ({comparisonRows.length} ta savol)
                              </span>
                              <span className="font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                                To&apos;g&apos;ri: {correctCount} / {comparisonRows.length}
                              </span>
                            </div>
                            <div className="space-y-2">
                              {comparisonRows.map((row) => (
                                <div
                                  key={row.id}
                                  className={`rounded-xl border px-3.5 py-3 text-[13px] space-y-1.5 ${
                                    row.status === 'correct'
                                      ? 'border-emerald-500/35 bg-emerald-50/50 dark:bg-emerald-500/10'
                                      : row.status === 'incorrect'
                                        ? 'border-rose-500/35 bg-rose-50/50 dark:bg-rose-500/10'
                                        : 'border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900/40'
                                  }`}
                                >
                                  <div className="flex items-start justify-between gap-3">
                                    <div className="font-semibold text-slate-900 dark:text-white leading-snug">
                                      {row.index}. {row.prompt}
                                    </div>
                                    <span
                                      className={`inline-flex items-center gap-1 text-[11.5px] font-bold shrink-0 ${
                                        row.status === 'correct'
                                          ? 'text-emerald-700 dark:text-emerald-300'
                                          : row.status === 'incorrect'
                                            ? 'text-rose-700 dark:text-rose-300'
                                            : 'text-slate-500'
                                      }`}
                                    >
                                      {row.status === 'correct' ? (
                                        <>
                                          <CheckCircle2 size={14} />
                                          <span>To&apos;g&apos;ri</span>
                                        </>
                                      ) : row.status === 'incorrect' ? (
                                        <>
                                          <XCircle size={14} />
                                          <span>Xato</span>
                                        </>
                                      ) : (
                                        <span>Javob yo&apos;q</span>
                                      )}
                                    </span>
                                  </div>
                                  <div className="text-[12.5px] space-y-0.5">
                                    <div className="text-slate-700 dark:text-slate-300">
                                      O&apos;quvchi javobi:{' '}
                                      <strong className="text-slate-900 dark:text-white">
                                        {row.studentAnswer}
                                      </strong>
                                    </div>
                                    {row.correctAnswer && (
                                      <div className="text-emerald-700 dark:text-emerald-400">
                                        To&apos;g&apos;ri javob:{' '}
                                        <strong>{row.correctAnswer}</strong>
                                      </div>
                                    )}
                                    {row.explanationUz && row.status === 'incorrect' && (
                                      <div className="text-slate-500 dark:text-slate-400">
                                        Izoh: {row.explanationUz}
                                      </div>
                                    )}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        );
                      })()}
                    </div>

                    {/* Review Result Block */}
                    {selectedSubmission.aiReview && (
                      <div
                        data-testid="homework-ai-review-card"
                        className="rounded-2xl border border-indigo-500/30 bg-indigo-500/[0.05] p-5 space-y-4"
                      >
                        <div className="flex items-center gap-2 text-[14px] font-bold text-indigo-700 dark:text-indigo-300">
                          <ClipboardCheck size={16} />
                          <span>Tekshiruv xulosasi</span>
                        </div>

                        {selectedSubmission.aiReview.summary && (
                          <p className="text-[13.5px] leading-relaxed text-slate-800 dark:text-slate-100">
                            {selectedSubmission.aiReview.summary}
                          </p>
                        )}

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {selectedSubmission.aiReview.vocabPct !== null && (
                            <div className="rounded-xl bg-white dark:bg-[#0D1117] border border-slate-200/80 dark:border-slate-800 p-3.5 space-y-2">
                              <div className="flex items-center justify-between text-[12.5px]">
                                <span className="font-semibold text-slate-600 dark:text-slate-300">
                                  So&apos;z yodlash darajasi
                                </span>
                                <span className="font-bold text-indigo-700 dark:text-indigo-300 tabular-nums">
                                  {selectedSubmission.aiReview.vocabPct}%
                                </span>
                              </div>
                              <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                                <div
                                  className="h-full rounded-full bg-indigo-600"
                                  style={{ width: `${selectedSubmission.aiReview.vocabPct}%` }}
                                />
                              </div>
                            </div>
                          )}

                          {selectedSubmission.aiReview.accuracyPct !== null && (
                            <div className="rounded-xl bg-white dark:bg-[#0D1117] border border-slate-200/80 dark:border-slate-800 p-3.5 space-y-2">
                              <div className="flex items-center justify-between text-[12.5px]">
                                <span className="font-semibold text-slate-600 dark:text-slate-300">
                                  Umumiy aniqlik
                                </span>
                                <span className="font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                                  {selectedSubmission.aiReview.accuracyPct}%
                                </span>
                              </div>
                              <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                                <div
                                  className="h-full rounded-full bg-emerald-500"
                                  style={{ width: `${selectedSubmission.aiReview.accuracyPct}%` }}
                                />
                              </div>
                            </div>
                          )}
                        </div>

                        {(selectedSubmission.aiReview.matchedWords?.length > 0 ||
                          selectedSubmission.aiReview.missedWords?.length > 0) && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            {selectedSubmission.aiReview.matchedWords?.length > 0 && (
                              <div className="space-y-1.5">
                                <div className="text-[12px] font-bold text-emerald-700 dark:text-emerald-400">
                                  Yodlangan so&apos;zlar
                                </div>
                                <div className="flex flex-wrap gap-1.5">
                                  {selectedSubmission.aiReview.matchedWords.map((w, i) => (
                                    <span
                                      key={i}
                                      className="rounded-full bg-emerald-50 dark:bg-emerald-500/15 px-2.5 py-0.5 text-[12px] font-semibold text-emerald-700 dark:text-emerald-300"
                                    >
                                      {w}
                                    </span>
                                  ))}
                                </div>
                              </div>
                            )}

                            {selectedSubmission.aiReview.missedWords?.length > 0 && (
                              <div className="space-y-1.5">
                                <div className="text-[12px] font-bold text-rose-600 dark:text-rose-400">
                                  Takrorlash kerak so&apos;zlar
                                </div>
                                <div className="flex flex-wrap gap-1.5">
                                  {selectedSubmission.aiReview.missedWords.map((w, i) => (
                                    <span
                                      key={i}
                                      className="rounded-full bg-rose-50 dark:bg-rose-500/15 px-2.5 py-0.5 text-[12px] font-semibold text-rose-700 dark:text-rose-300"
                                    >
                                      {w}
                                    </span>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        )}

                        {selectedSubmission.aiReview.weakAreas.length > 0 && (
                          <div className="space-y-1.5">
                            <div className="text-[12.5px] font-bold text-slate-800 dark:text-slate-200">
                              Zaif nuqtalar
                            </div>
                            <ul className="list-disc pl-5 space-y-1 text-[13px] text-slate-700 dark:text-slate-300">
                              {selectedSubmission.aiReview.weakAreas.map((w, i) => (
                                <li key={i}>{w}</li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {selectedSubmission.aiReview.mistakes.length > 0 && (
                          <div className="space-y-1.5">
                            <div className="text-[12.5px] font-bold text-rose-600 dark:text-rose-400">
                              Qayd etilgan aniq xatolar
                            </div>
                            <ul className="list-disc pl-5 space-y-1 text-[13px] text-slate-700 dark:text-slate-300">
                              {selectedSubmission.aiReview.mistakes.map((m, i) => (
                                <li key={i}>{m}</li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {selectedSubmission.aiReview.recommendations.length > 0 && (
                          <div className="space-y-1.5">
                            <div className="text-[12.5px] font-bold text-emerald-700 dark:text-emerald-400">
                              Ustoz uchun qisqa tavsiyalar
                            </div>
                            <ul className="list-disc pl-5 space-y-1 text-[13px] text-slate-700 dark:text-slate-300">
                              {selectedSubmission.aiReview.recommendations.map((rec, i) => (
                                <li key={i}>{rec}</li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
            )}
          </div>
        </div>
      )}

      {/* Create Homework Modal (Mandatory 2-Way Binding: Group + Book + Unit/Pages) */}
      {createOpen && (
        <div
          className="fixed inset-0 z-[1470] flex items-center justify-center bg-slate-950/55 backdrop-blur-[2px] p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setCreateOpen(false);
          }}
        >
          <div
            className="w-full max-w-xl max-h-[90vh] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#161B22] shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-[16px] font-bold text-slate-900 dark:text-white">
                Yangi uyga vazifa yaratish
              </h3>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                aria-label="Yopish"
                className="h-8 w-8 inline-flex items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleCreateHomework} className="p-6 space-y-4 overflow-y-auto">
              {/* Mandatory 1: Target Group & Mandatory 2: Source Book */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[12px] font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                    1. Qaysi guruhga *
                  </label>
                  <Select
                    ariaLabel="Qaysi guruhga"
                    fullWidth
                    value={draft.groupId}
                    onChange={(val) => syncDraftGroupProgress(val)}
                    options={groups.map((g) => ({
                      value: g.id,
                      label: `${g.name}${g.time ? ` · ${g.time}` : ''}`,
                    }))}
                  />
                </div>

                <div>
                  <label className="block text-[12px] font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                    2. Qaysi kitobdan *
                  </label>
                  <Select
                    ariaLabel="Qaysi kitobdan"
                    fullWidth
                    value={draft.bookId}
                    onChange={(val) => setDraft((p) => ({ ...p, bookId: val }))}
                    placeholder="Avval kitob yuklang"
                    disabled={allBooks.length === 0}
                    options={allBooks.map((b) => ({ value: b.id, label: b.title }))}
                  />
                </div>
              </div>

              {/* Scope toggle: Unit OR Page Range */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-semibold text-slate-600 dark:text-slate-300">
                    Kitob bo&apos;limi (Unit yoki aniq betlar)
                  </span>
                  <div className="inline-flex rounded-lg bg-slate-200/80 dark:bg-slate-800 p-0.5 text-[11.5px] font-semibold">
                    <button
                      type="button"
                      onClick={() => setDraft((p) => ({ ...p, scopeMode: 'unit' }))}
                      className={`px-2.5 py-0.5 rounded-md cursor-pointer ${
                        draft.scopeMode === 'unit'
                          ? 'bg-white dark:bg-slate-700 text-indigo-700 dark:text-white'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      Unit
                    </button>
                    <button
                      type="button"
                      onClick={() => setDraft((p) => ({ ...p, scopeMode: 'pages' }))}
                      className={`px-2.5 py-0.5 rounded-md cursor-pointer ${
                        draft.scopeMode === 'pages'
                          ? 'bg-white dark:bg-slate-700 text-indigo-700 dark:text-white'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      Betlar oralig&apos;i
                    </button>
                  </div>
                </div>

                {draft.scopeMode === 'unit' ? (
                  <input
                    type="text"
                    value={draft.unitLabel}
                    onChange={(e) => setDraft((p) => ({ ...p, unitLabel: e.target.value }))}
                    placeholder="Unit 4"
                    className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1117] px-3 text-[13.5px] text-slate-900 dark:text-white outline-none focus:border-indigo-500"
                  />
                ) : (
                  <div className="grid grid-cols-2 gap-2.5">
                    <input
                      type="number"
                      min={1}
                      value={draft.pageStart}
                      onChange={(e) =>
                        setDraft((p) => ({ ...p, pageStart: Math.max(1, Number(e.target.value) || 1) }))
                      }
                      placeholder="Dan-bet"
                      className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1117] px-3 text-[13.5px] text-slate-900 dark:text-white outline-none focus:border-indigo-500"
                    />
                    <input
                      type="number"
                      min={draft.pageStart}
                      value={draft.pageEnd}
                      onChange={(e) =>
                        setDraft((p) => ({
                          ...p,
                          pageEnd: Math.max(p.pageStart, Number(e.target.value) || p.pageStart),
                        }))
                      }
                      placeholder="Gacha-bet"
                      className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1117] px-3 text-[13.5px] text-slate-900 dark:text-white outline-none focus:border-indigo-500"
                    />
                  </div>
                )}
              </div>

              <div>
                <label className="block text-[12px] font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                  Vazifa nomi *
                </label>
                <input
                  type="text"
                  required
                  value={draft.title}
                  onChange={(e) => setDraft((p) => ({ ...p, title: e.target.value }))}
                  placeholder="Unit 4: Yangi so'zlar va audio topshiriq"
                  className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D1117] px-3 text-[14px] text-slate-900 dark:text-white outline-none focus:border-indigo-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[12px] font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                    Topshiriq turi
                  </label>
                  <Select
                    ariaLabel="Topshiriq turi"
                    fullWidth
                    value={draft.type}
                    onChange={(val) => setDraft((p) => ({ ...p, type: val }))}
                    options={[
                      { value: 'test', label: 'Individual test' },
                      { value: 'text', label: 'Yozma mashq' },
                      { value: 'dictation', label: "Dictation va lug'at" },
                      { value: 'voice', label: "Speaking topshirig'i" },
                      { value: 'video', label: 'Video darslik' },
                      { value: 'mixed', label: 'Kompleks vazifa' },
                    ]}
                  />
                </div>

                <div>
                  <label className="block text-[12px] font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                    Topshirish muddati
                  </label>
                  <input
                    type="datetime-local"
                    value={draft.dueAt}
                    onChange={(e) => setDraft((p) => ({ ...p, dueAt: e.target.value }))}
                    className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D1117] px-3 text-[13.5px] text-slate-900 dark:text-white outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              {/* Video upload / link when type === 'video' */}
              {draft.type === 'video' && (
                <div className="rounded-xl border border-indigo-200 dark:border-indigo-500/30 bg-indigo-50/50 dark:bg-indigo-500/10 p-3.5 space-y-2.5">
                  <label className="block text-[12px] font-semibold text-indigo-800 dark:text-indigo-200">
                    Video havola yoki fayl yuklash
                  </label>
                  <input
                    type="url"
                    value={draft.videoUrl}
                    onChange={(e) => setDraft((p) => ({ ...p, videoUrl: e.target.value }))}
                    placeholder="https://youtube.com/watch?v=... yoki yuklangan video"
                    className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1117] px-3 text-[13px] text-slate-900 dark:text-white outline-none"
                  />
                  <label className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[12px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer hover:border-indigo-400">
                    {uploadingVideo ? (
                      <Loader2 size={13} className="animate-spin" />
                    ) : (
                      <Upload size={13} />
                    )}
                    <span>{uploadingVideo ? 'Yuklanmoqda...' : 'Video fayl yuklash'}</span>
                    <input
                      type="file"
                      accept="video/*"
                      className="hidden"
                      onChange={handleUploadVideoFile}
                    />
                  </label>
                </div>
              )}

              <div>
                <label className="block text-[12px] font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                  Topshiriq sharti
                </label>
                <textarea
                  rows={3}
                  value={draft.description}
                  onChange={(e) => setDraft((p) => ({ ...p, description: e.target.value }))}
                  placeholder="O'quvchilar nima bajarishi kerakligini yozing..."
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D1117] p-3 text-[13.5px] text-slate-900 dark:text-white outline-none focus:border-indigo-500"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="h-9 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-[13px] font-semibold text-slate-700 dark:text-slate-300 cursor-pointer"
                >
                  Bekor qilish
                </button>
                <button
                  type="submit"
                  disabled={creating || uploadingVideo}
                  className="inline-flex items-center gap-1.5 h-10 px-5 rounded-xl bg-[#3730A3] hover:bg-[#312E81] text-[13px] font-semibold text-white disabled:opacity-50 transition cursor-pointer"
                >
                  {creating && <Loader2 size={14} className="animate-spin" />}
                  <span>Yaratish</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Material Studio Modal launched directly from Uyga vazifalar (Homework / IELTS / Dictation only) */}
      <AiStudioModal
        open={studioOpen}
        book={allBooks[0] || null}
        books={allBooks}
        activeGroup={activeGroup}
        initialMode="homework"
        allowedModes={['homework', 'ielts_test', 'voice_dictation']}
        onClose={() => setStudioOpen(false)}
        onHomeworkAssigned={() => {
          loadAssignments();
          showToast('Topshiriq guruhga uyga vazifa sifatida biriktirildi', 'success');
        }}
      />
    </section>
  );
}
