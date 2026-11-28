import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  ClipboardList,
  Plus,
  Clock,
  CheckCircle2,
  XCircle,
  Sparkles,
  Loader2,
  X,
  Mic,
  FileText,
  Image as ImageIcon,
  AlertCircle,
  ChevronRight,
  Users,
  RefreshCw,
} from 'lucide-react';
import { usePlatform } from '../platform/PlatformContext';
import {
  fetchHomeworkAssignments,
  createHomeworkAssignment,
  requestHomeworkSubmissionAiReview,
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
} from './homeworkUtils';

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
    if (fresh) {
      setSrc(fresh);
    } else {
      setBroken(true);
    }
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
    <div className="rounded-xl border border-blue-700/20 bg-blue-700/[0.05] p-3 space-y-1.5">
      <div className="flex items-center gap-2 text-[13px] font-semibold text-blue-700 dark:text-blue-400">
        <Mic size={14} />
        <span>O&apos;quvchining ovozli javobi</span>
      </div>
      <audio controls src={src} onError={handleError} className="w-full h-9" />
    </div>
  );
}

export default function HomeworkScreen() {
  const { groups, students, activeGroupId, showToast } = usePlatform();

  const [assignments, setAssignments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [selectedAssignmentId, setSelectedAssignmentId] = useState(null);
  const [selectedSubmissionId, setSelectedSubmissionId] = useState(null);
  const [aiReviewLoadingId, setAiReviewLoadingId] = useState('');

  // Create Homework Modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState({
    title: '',
    unitLabel: 'Unit 1',
    type: 'mixed',
    dueAt: '',
    description: '',
  });

  const activeGroup = useMemo(
    () =>
      (Array.isArray(groups) ? groups.find((g) => g.id === activeGroupId) || groups[0] || null : null),
    [groups, activeGroupId]
  );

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
      const rows = await fetchHomeworkAssignments(activeGroup.id);
      setAssignments(rows.map(normalizeAssignment));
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

  const handleCreateHomework = async (e) => {
    e.preventDefault();
    if (!draft.title.trim()) {
      showToast('Vazifa nomini kiriting', 'error');
      return;
    }
    setCreating(true);
    try {
      const res = await createHomeworkAssignment({
        groupId: activeGroup?.id || '',
        title: draft.title.trim(),
        unitLabel: draft.unitLabel.trim() || 'Unit 1',
        type: draft.type,
        dueAt: draft.dueAt ? new Date(draft.dueAt).toISOString() : '',
        description: draft.description.trim(),
      });
      const createdRow = normalizeAssignment(res?.assignment || res?.data || res || {
        ...draft,
        groupId: activeGroup?.id || '',
      });
      setAssignments((prev) => [createdRow, ...prev]);
      setCreateOpen(false);
      setDraft({ title: '', unitLabel: 'Unit 1', type: 'mixed', dueAt: '', description: '' });
      showToast('Uyga vazifa yaratildi', 'success');
    } catch (err) {
      showToast(err?.message || "Vazifa yaratib bo'lmadi", 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleRunAiReview = async (submission) => {
    if (!submission?.id || aiReviewLoadingId) return;
    setAiReviewLoadingId(submission.id);
    try {
      const res = await requestHomeworkSubmissionAiReview(submission.id, {
        assignmentId: selectedAssignment?.id || '',
        groupId: activeGroup?.id || '',
        studentId: submission.studentId,
      });
      const parsedReview = normalizeAiReview(res);
      if (!parsedReview) {
        throw new Error("AI tahlil natijasi bo'sh qaytdi");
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
      showToast('AI tahlil tayyor', 'success');
    } catch (err) {
      showToast(err?.message || "AI tahlilini olib bo'lmadi", 'error');
    } finally {
      setAiReviewLoadingId('');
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
            <span className="font-semibold text-blue-700 dark:text-blue-400">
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

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadAssignments}
            disabled={loading}
            className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-lg border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-white/[0.04] text-[13px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/[0.08] transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            <span>Yangilash</span>
          </button>

          <button
            type="button"
            id="btnCreateHomework"
            onClick={() => setCreateOpen(true)}
            disabled={!activeGroup}
            className="inline-flex items-center gap-1.5 h-10 px-4 rounded-lg bg-blue-700 text-white text-[13px] font-semibold hover:bg-blue-800 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus size={15} />
            <span>Yangi vazifa</span>
          </button>
        </div>
      </div>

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
          <Loader2 size={17} className="animate-spin" />
          <span>Vazifalar yuklanmoqda...</span>
        </div>
      ) : assignments.length === 0 ? (
        <div className="card-box p-10 text-center space-y-3">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-blue-700/10 text-blue-700 dark:text-blue-400">
            <ClipboardList size={22} />
          </div>
          <h3 className="text-[18px] font-bold text-slate-900 dark:text-white">
            Hozircha uyga vazifalar yaratilmagan
          </h3>
          <p className="mx-auto max-w-md text-[15px] text-slate-500 dark:text-slate-400">
            Guruh uchun yangi uyga vazifa qo&apos;shing yoki Kutubxonadagi AI Studiya orqali bir
            bosishda test va mashq biriktiring.
          </p>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            disabled={!activeGroup}
            className="inline-flex items-center gap-1.5 h-10 px-4 rounded-lg bg-blue-700 text-white text-[13px] font-semibold hover:bg-blue-800 transition-colors cursor-pointer"
          >
            <Plus size={14} />
            <span>Birinchi vazifani yaratish</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {assignments.map((hw) => {
            const stats = computeAssignmentStats(hw, groupStudents.length);
            const dueLabel = formatHomeworkDueLabel(hw.dueAt);
            return (
              <div
                key={hw.id}
                onClick={() => {
                  setSelectedAssignmentId(hw.id);
                  setSelectedSubmissionId(hw.submissions[0]?.id || null);
                }}
                className="card-box p-5 flex flex-col justify-between gap-4 cursor-pointer hover:border-blue-700/45 transition-colors"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2 text-[13px] text-slate-500 dark:text-slate-400">
                    <span className="font-semibold text-blue-700 dark:text-blue-400">
                      {[hw.unitLabel, homeworkTypeLabel(hw.type)].filter(Boolean).join(' · ')}
                    </span>
                    <span className="inline-flex items-center gap-1 shrink-0">
                      <Clock size={12} />
                      {dueLabel}
                    </span>
                  </div>

                  <h3 className="text-[16px] font-bold text-slate-900 dark:text-white leading-snug">
                    {hw.title}
                  </h3>

                  {hw.description && (
                    <p className="text-[13px] text-slate-500 dark:text-slate-400 line-clamp-2 leading-relaxed">
                      {hw.description}
                    </p>
                  )}
                </div>

                <div className="space-y-2.5 pt-3 border-t border-slate-200/80 dark:border-white/[0.08]">
                  <div className="flex items-center justify-between text-[13px]">
                    <span className="font-semibold text-slate-700 dark:text-slate-200 tabular-nums">
                      {stats.submittedCount} / {stats.totalStudents} o&apos;quvchi topshirdi
                    </span>
                    <span className="font-bold text-blue-700 dark:text-blue-400 tabular-nums">
                      {stats.completionPct}%
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80 dark:bg-white/[0.08]">
                    <div
                      className="h-full rounded-full bg-blue-700 transition-[width] duration-200"
                      style={{ width: `${stats.completionPct}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[13px] text-slate-500 dark:text-slate-400">
                    <span>{stats.reviewedCount} ta tekshirilgan</span>
                    <span className="inline-flex items-center gap-1 font-semibold text-slate-800 dark:text-slate-200">
                      <span>Tekshirish</span>
                      <ChevronRight size={14} />
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Teacher Review Drawer */}
      {selectedAssignment && (
        <div
          className="fixed inset-0 z-[1460] flex justify-end bg-slate-950/55 backdrop-blur-[2px]"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedAssignmentId(null);
          }}
        >
          <div
            className="w-full max-w-4xl h-full bg-white dark:bg-[#101624] border-l border-slate-200 dark:border-white/[0.08] flex flex-col shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Drawer Header */}
            <div className="px-6 py-4 border-b border-slate-200 dark:border-white/[0.08] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[12px] font-semibold text-indigo-600 dark:text-indigo-400">
                  {[selectedAssignment.unitLabel, homeworkTypeLabel(selectedAssignment.type)]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
                <h3 className="text-[17px] font-bold text-slate-900 dark:text-white truncate">
                  {selectedAssignment.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedAssignmentId(null)}
                aria-label="Yopish"
                className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-white/[0.08] cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {/* Drawer Split View */}
            <div className="flex-1 flex flex-col md:flex-row min-h-0 overflow-hidden">
              {/* Left Column: Submitted & Pending Students */}
              <div className="w-full md:w-72 shrink-0 border-b md:border-b-0 md:border-r border-slate-200 dark:border-white/[0.08] overflow-y-auto p-4 space-y-4">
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
                            className={`w-full text-left rounded-xl px-3 py-2.5 border transition-colors cursor-pointer ${
                              active
                                ? 'border-blue-700 bg-blue-50/80 dark:bg-blue-500/15'
                                : 'border-slate-200/80 dark:border-white/[0.07] hover:bg-slate-50 dark:hover:bg-white/[0.04]'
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
                                ? `AI bahosi: ${sub.aiReview.scorePct}%`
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
                          className="flex items-center justify-between rounded-lg px-2.5 py-2 text-[12.5px] text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-white/[0.02]"
                        >
                          <span className="truncate">{st.name}</span>
                          <span className="text-[11px] text-rose-500 font-semibold">Kutilmoqda</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Right Column: Selected Submission + AI Review Block */}
              <div className="flex-1 overflow-y-auto p-5 space-y-5">
                {!selectedSubmission ? (
                  <div className="h-full flex flex-col items-center justify-center text-center py-12 text-slate-500">
                    <FileText size={28} className="mb-2 opacity-50" />
                    <div className="text-[14px] font-semibold text-slate-700 dark:text-slate-200">
                      O&apos;quvchi ishini ko&apos;rish uchun chapdan tanlang
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="flex items-center justify-between gap-3 flex-wrap border-b border-slate-200/80 dark:border-white/[0.08] pb-4">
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
                        disabled={aiReviewLoadingId === selectedSubmission.id}
                        onClick={() => handleRunAiReview(selectedSubmission)}
                        className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-blue-700 text-[13px] font-semibold text-white hover:bg-blue-800 disabled:opacity-50 transition-colors cursor-pointer"
                      >
                        {aiReviewLoadingId === selectedSubmission.id ? (
                          <Loader2 size={14} className="animate-spin" />
                        ) : (
                          <Sparkles size={14} />
                        )}
                        <span>
                          {selectedSubmission.aiReview
                            ? 'AI tahlilni yangilash'
                            : 'AI bilan tahlil qilish'}
                        </span>
                      </button>
                    </div>

                    {/* Student Work Content */}
                    <div className="space-y-4">
                      {selectedSubmission.textAnswer && (
                        <div className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-slate-50/70 dark:bg-white/[0.02] p-4">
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
                                  className="inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-white/[0.1] px-3 py-2.5 text-[13px] font-semibold text-indigo-600 dark:text-indigo-400 hover:bg-slate-50 dark:hover:bg-white/[0.04]"
                                >
                                  <FileText size={15} />
                                  <span className="truncate">{att.fileName}</span>
                                </a>
                              )
                            )}
                          </div>
                        </div>
                      )}

                      {selectedSubmission.testAnswers.length > 0 && (
                        <div className="space-y-2">
                          <div className="text-[12px] font-semibold text-slate-500 dark:text-slate-400">
                            Test javoblari
                          </div>
                          <div className="space-y-1.5">
                            {selectedSubmission.testAnswers.map((ans, idx) => (
                              <div
                                key={idx}
                                className="flex items-start justify-between gap-3 rounded-xl border border-slate-200/80 dark:border-white/[0.07] bg-white dark:bg-white/[0.02] px-3.5 py-2.5 text-[13px]"
                              >
                                <div className="min-w-0">
                                  <div className="font-semibold text-slate-800 dark:text-slate-100">
                                    {ans.question}
                                  </div>
                                  <div className="mt-0.5 text-[12px] text-slate-500 dark:text-slate-400">
                                    Javob: <strong className="text-slate-800 dark:text-slate-200">{ans.studentAnswer}</strong>
                                    {ans.correctAnswer && ans.isCorrect === false && (
                                      <span className="ml-2 text-emerald-600 dark:text-emerald-400">
                                        To&apos;g&apos;risi: {ans.correctAnswer}
                                      </span>
                                    )}
                                  </div>
                                </div>
                                {ans.isCorrect === true && (
                                  <CheckCircle2 size={16} className="text-emerald-500 shrink-0 mt-0.5" />
                                )}
                                {ans.isCorrect === false && (
                                  <XCircle size={16} className="text-rose-500 shrink-0 mt-0.5" />
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* AI Review Result Block */}
                    {selectedSubmission.aiReview && (
                      <div
                        data-testid="homework-ai-review-card"
                        className="rounded-2xl border border-indigo-500/30 bg-indigo-500/[0.05] p-5 space-y-4"
                      >
                        <div className="flex items-center gap-2 text-[14px] font-bold text-indigo-700 dark:text-indigo-300">
                          <Sparkles size={16} />
                          <span>AI tekshiruv xulosasi</span>
                        </div>

                        {selectedSubmission.aiReview.summary && (
                          <p className="text-[13.5px] leading-relaxed text-slate-800 dark:text-slate-100">
                            {selectedSubmission.aiReview.summary}
                          </p>
                        )}

                        {/* Progress Bars: Vocabulary & Accuracy */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {selectedSubmission.aiReview.vocabPct !== null && (
                            <div className="rounded-xl bg-white dark:bg-[#131B2E] border border-slate-200/80 dark:border-white/[0.08] p-3.5 space-y-2">
                              <div className="flex items-center justify-between text-[12.5px]">
                                <span className="font-semibold text-slate-600 dark:text-slate-300">
                                  So&apos;z yodlash darajasi
                                </span>
                                <span className="font-bold text-indigo-600 dark:text-indigo-400 tabular-nums">
                                  {selectedSubmission.aiReview.vocabPct}%
                                </span>
                              </div>
                              <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-white/[0.08] overflow-hidden">
                                <div
                                  className="h-full rounded-full bg-indigo-600"
                                  style={{ width: `${selectedSubmission.aiReview.vocabPct}%` }}
                                />
                              </div>
                            </div>
                          )}

                          {selectedSubmission.aiReview.accuracyPct !== null && (
                            <div className="rounded-xl bg-white dark:bg-[#131B2E] border border-slate-200/80 dark:border-white/[0.08] p-3.5 space-y-2">
                              <div className="flex items-center justify-between text-[12.5px]">
                                <span className="font-semibold text-slate-600 dark:text-slate-300">
                                  Umumiy aniqlik
                                </span>
                                <span className="font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                                  {selectedSubmission.aiReview.accuracyPct}%
                                </span>
                              </div>
                              <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-white/[0.08] overflow-hidden">
                                <div
                                  className="h-full rounded-full bg-emerald-500"
                                  style={{ width: `${selectedSubmission.aiReview.accuracyPct}%` }}
                                />
                              </div>
                            </div>
                          )}
                        </div>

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
          </div>
        </div>
      )}

      {/* Create Homework Modal */}
      {createOpen && (
        <div
          className="fixed inset-0 z-[1470] flex items-center justify-center bg-slate-950/55 backdrop-blur-[2px] p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setCreateOpen(false);
          }}
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-[#111722] shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-slate-200/80 dark:border-white/[0.08] flex items-center justify-between">
              <h3 className="text-[16px] font-bold text-slate-900 dark:text-white">
                Yangi uyga vazifa yaratish
              </h3>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                aria-label="Yopish"
                className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-white/[0.08] cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleCreateHomework} className="p-6 space-y-4">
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
                  className="w-full h-10 rounded-xl border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-white/[0.03] px-3 text-[14px] text-slate-900 dark:text-white outline-none focus:border-blue-700"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[12px] font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                    Unit
                  </label>
                  <input
                    type="text"
                    value={draft.unitLabel}
                    onChange={(e) => setDraft((p) => ({ ...p, unitLabel: e.target.value }))}
                    placeholder="Unit 4"
                    className="w-full h-10 rounded-xl border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-white/[0.03] px-3 text-[13.5px] text-slate-900 dark:text-white outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-[12px] font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                    Topshiriq turi
                  </label>
                  <select
                    value={draft.type}
                    onChange={(e) => setDraft((p) => ({ ...p, type: e.target.value }))}
                    className="w-full h-10 rounded-xl border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-white/[0.03] px-3 text-[13.5px] text-slate-900 dark:text-white outline-none focus:border-indigo-500"
                  >
                    <option value="mixed">Kompleks vazifa</option>
                    <option value="text">Yozma vazifa</option>
                    <option value="test">Test topshirig&apos;i</option>
                    <option value="voice">Ovozli topshiriq</option>
                    <option value="vocab">So&apos;z yodlash</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[12px] font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                  Topshirish muddati
                </label>
                <input
                  type="datetime-local"
                  value={draft.dueAt}
                  onChange={(e) => setDraft((p) => ({ ...p, dueAt: e.target.value }))}
                  className="w-full h-10 rounded-xl border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-white/[0.03] px-3 text-[13.5px] text-slate-900 dark:text-white outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="block text-[12px] font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                  Topshiriq sharti
                </label>
                <textarea
                  rows={4}
                  value={draft.description}
                  onChange={(e) => setDraft((p) => ({ ...p, description: e.target.value }))}
                  placeholder="O'quvchilar nima bajarishi kerakligini batafsil yozing..."
                  className="w-full rounded-xl border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-white/[0.03] p-3 text-[13.5px] text-slate-900 dark:text-white outline-none focus:border-indigo-500"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="h-9 px-4 rounded-xl border border-slate-200 dark:border-white/[0.12] text-[13px] font-semibold text-slate-700 dark:text-slate-300 cursor-pointer"
                >
                  Bekor qilish
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="inline-flex items-center gap-1.5 h-10 px-5 rounded-xl bg-blue-700 text-[13px] font-semibold text-white hover:bg-blue-800 disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {creating && <Loader2 size={14} className="animate-spin" />}
                  <span>Yaratish</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
