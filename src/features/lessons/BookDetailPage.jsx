import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  BookOpen,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Download,
  ExternalLink,
  Heart,
  Loader2,
  Maximize2,
  MessageSquare,
  Pencil,
  Send,
  SlidersHorizontal,
  Star,
  Trash2,
  UserCheck,
  Volume2,
} from 'lucide-react';
import { usePlatform } from '../platform/PlatformContext';
import {
  analyzeLibraryBook,
  createHomeworkAssignment,
  fetchBookDetail,
  fetchMaterialComments,
  generateLibraryContent,
  getMaterialAccessUrl,
  postMaterialComment,
  requestTtsAudio,
} from '../../services/nvidiaAiService';
import { normalizeGroupBook } from './curriculumPlanner';
import DeviceBookStatusBadge from './DeviceBookStatusBadge';

const LEVEL_GRADIENTS = {
  Beginner: 'linear-gradient(145deg, #0369A1 0%, #0C4A6E 100%)',
  Elementary: 'linear-gradient(145deg, #0F766E 0%, #115E59 100%)',
  'Pre-Intermediate': 'linear-gradient(145deg, #1D4ED8 0%, #1E3A8A 100%)',
  Intermediate: 'linear-gradient(145deg, #312E81 0%, #1E1B4B 100%)',
  'Upper-Intermediate': 'linear-gradient(145deg, #334155 0%, #0F172A 100%)',
  IELTS: 'linear-gradient(145deg, #B45309 0%, #78350F 100%)',
};

const DIFFICULTY_OPTIONS = [
  { id: 'standard', label: 'Oson (Standart)', hint: 'A2–B1 asosiy daraja' },
  { id: 'intermediate', label: "O'rtacha", hint: 'B1+–B2 mustahkamlash' },
  { id: 'ielts_hard', label: 'Qiyin (IELTS)', hint: 'B2+–C1 akademik daraja' },
];

const EXERCISE_TYPE_OPTIONS = [
  { id: 'mcq', label: 'ABCD test' },
  { id: 'fill_blank', label: "Bo'sh joy to'ldirish" },
  { id: 'word_bank', label: "So'z banki" },
  { id: 'matching', label: 'Juftlashtirish' },
  { id: 'sentence_reorder', label: 'Gap tuzish' },
  { id: 'error_correction', label: 'Xato tuzatish' },
  { id: 'vocab_audio', label: "Lug'at / Audio" },
];

const EXERCISE_TYPE_LABELS = {
  mcq: 'ABCD test',
  multiple_choice: 'ABCD test',
  fill_blank: "Bo'sh joy to'ldirish",
  gap_fill: "Bo'sh joy to'ldirish",
  word_bank: "So'z banki",
  matching: 'Juftlashtirish',
  sentence_reorder: 'Gap tuzish',
  error_correction: 'Xato tuzatish',
  vocab_audio: "Lug'at / Audio",
};

function isUsableCoverUrl(url) {
  const s = String(url || '').trim();
  if (!s || s.includes('images.unsplash.com')) return false;
  return s.startsWith('/uploads/') || s.startsWith('data:image/') || s.startsWith('http');
}

function stripOptionLetterPrefix(raw) {
  let clean = String(raw ?? '').trim();
  for (let i = 0; i < 3; i++) {
    const next = clean.replace(/^(?:[A-Da-d]|[1-9])[\)\.\:]\s+/, '').trim();
    if (next === clean) break;
    clean = next;
  }
  return clean;
}

function formatCommentDate(iso) {
  if (!iso) return 'Hozirgina';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('uz-UZ', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function speakTextFallback(text) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(String(text || ''));
    u.lang = 'en-US';
    u.rate = 0.92;
    window.speechSynthesis.speak(u);
  } catch {
    // non-fatal
  }
}

export default function BookDetailPage() {
  const { bookId } = useParams();
  const location = useLocation();
  const navigate = useNavigate();

  const {
    teacher,
    groups,
    activeGroupId,
    libraryMaterials,
    likeLibraryMaterial,
    setLibraryMaterialPrimary,
    deleteLibraryMaterial,
    openClassroomReader,
    showToast,
  } = usePlatform();

  const initialBookFromState = useMemo(() => {
    const stateBook = location.state?.book;
    if (stateBook && String(stateBook.id) === String(bookId)) {
      return normalizeGroupBook(stateBook);
    }
    const found = (Array.isArray(libraryMaterials) ? libraryMaterials : []).find(
      (m) => String(m.id) === String(bookId)
    );
    return found ? normalizeGroupBook(found) : null;
  }, [location.state, libraryMaterials, bookId]);

  const [book, setBook] = useState(initialBookFromState);
  const [bookAnalysis, setBookAnalysis] = useState(initialBookFromState?.analysis || null);
  const [loading, setLoading] = useState(!initialBookFromState);
  const [errorMsg, setErrorMsg] = useState('');

  // Persisted teacher comments
  const [comments, setComments] = useState([]);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentText, setCommentText] = useState('');
  const [postingComment, setPostingComment] = useState(false);

  // Actions
  const [downloading, setDownloading] = useState(false);
  const [primaryToggling, setPrimaryToggling] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Inline Extra Test / Homework Generator state
  const groupList = useMemo(() => (Array.isArray(groups) ? groups : []), [groups]);
  const [targetGroupId, setTargetGroupId] = useState(activeGroupId || groupList[0]?.id || '');
  const [pageStart, setPageStart] = useState(1);
  const [pageEnd, setPageEnd] = useState(10);
  const [difficulty, setDifficulty] = useState('intermediate');
  const [selectedTypes, setSelectedTypes] = useState([
    'mcq',
    'fill_blank',
    'word_bank',
    'error_correction',
  ]);
  const [questionCount, setQuestionCount] = useState(8);
  const [extraPromptNote, setExtraPromptNote] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [genError, setGenError] = useState('');
  const [generatedResult, setGeneratedResult] = useState(null);
  const [previewQuestions, setPreviewQuestions] = useState([]);
  const [editingIdx, setEditingIdx] = useState(-1);
  const [sendingExtraHw, setSendingExtraHw] = useState(false);
  const [extraHwSent, setExtraHwSent] = useState(false);
  const [playingAudioId, setPlayingAudioId] = useState('');

  useEffect(() => {
    if (!targetGroupId && groupList.length > 0) {
      setTargetGroupId(activeGroupId || groupList[0].id);
    }
  }, [activeGroupId, groupList, targetGroupId]);

  const selectedGroupObj = useMemo(
    () => groupList.find((g) => String(g.id) === String(targetGroupId)) || groupList[0] || null,
    [groupList, targetGroupId]
  );

  // Keep live likes / isPrimary synced with PlatformContext
  const contextMaterial = useMemo(
    () =>
      (Array.isArray(libraryMaterials) ? libraryMaterials : []).find(
        (m) => String(m.id) === String(bookId)
      ) || null,
    [libraryMaterials, bookId]
  );

  const mergedBook = useMemo(() => {
    if (!book && !contextMaterial) return null;
    const rawDetail = book || {};
    const rawCtx = contextMaterial || {};
    const base = book || normalizeGroupBook(contextMaterial);
    const totalPages =
      Number(rawDetail.totalPages) ||
      Number(rawDetail.pageCount) ||
      Number(rawDetail.page_count) ||
      Number(rawCtx.totalPages) ||
      Number(rawCtx.pageCount) ||
      Number(rawCtx.page_count) ||
      Number(bookAnalysis?.total_pages) ||
      0;
    const rawBytes =
      Number(rawDetail.fileSizeBytes) ||
      Number(rawDetail.file_size_bytes) ||
      Number(rawCtx.fileSizeBytes) ||
      Number(rawCtx.file_size_bytes) ||
      0;
    const computedFileSize =
      base.fileSize ||
      rawCtx.fileSize ||
      (rawBytes > 0
        ? rawBytes >= 1024 * 1024
          ? `${(rawBytes / (1024 * 1024)).toFixed(1)} MB`
          : `${Math.max(1, Math.round(rawBytes / 1024))} KB`
        : '');
    const authorName = String(
      rawDetail.author_name ||
        rawDetail.uploaderName ||
        rawDetail.uploaded_by_name ||
        base.author ||
        rawCtx.author_name ||
        rawCtx.uploaderName ||
        rawCtx.author ||
        ''
    ).trim();
    const cleanDesc = String(
      base.desc || rawDetail.description || rawCtx.desc || rawCtx.description || ''
    ).trim();
    const cefrVal = String(
      rawDetail.cefr_level ||
        rawDetail.levelBadge ||
        base.levelBadge ||
        rawCtx.cefr_level ||
        base.level ||
        ''
    ).trim();

    return {
      ...base,
      likes: rawCtx.likes ?? base.likes ?? 0,
      likedByMe: Boolean(rawCtx.likedByMe ?? base.likedByMe),
      isPrimary: Boolean(rawCtx.isPrimary ?? base.isPrimary),
      cover: base.cover || rawCtx.cover || '',
      fileUrl: base.fileUrl || rawDetail.file_url || rawCtx.fileUrl || rawCtx.file_url || '',
      author: authorName,
      desc: cleanDesc,
      cefrLevel: cefrVal,
      fileSize: computedFileSize,
      totalPages,
    };
  }, [book, contextMaterial, bookAnalysis]);

  const loadBookPage = useCallback(async () => {
    if (!bookId) return;
    setErrorMsg('');
    if (!initialBookFromState) setLoading(true);
    setCommentsLoading(true);

    try {
      const [detailRes, commentsRes] = await Promise.all([
        fetchBookDetail(bookId).catch(() => null),
        fetchMaterialComments(bookId).catch(() => []),
      ]);

      if (Array.isArray(commentsRes)) {
        setComments(commentsRes);
      }

      if (detailRes?.book) {
        const normalized = normalizeGroupBook(detailRes.book);
        setBook({
          ...detailRes.book,
          ...normalized,
          author:
            detailRes.book.author_name ||
            detailRes.book.uploaderName ||
            detailRes.book.author ||
            normalized.author ||
            '',
          totalPages:
            Number(detailRes.book.page_count) ||
            Number(detailRes.book.totalPages) ||
            Number(normalized.totalPages) ||
            0,
          fileSizeBytes:
            Number(detailRes.book.file_size_bytes) ||
            Number(detailRes.book.fileSizeBytes) ||
            0,
          cefr_level: detailRes.book.cefr_level || normalized.levelBadge || normalized.level || '',
        });
        if (detailRes.analysis) {
          setBookAnalysis(detailRes.analysis);
        }
      } else if (initialBookFromState) {
        setBook(initialBookFromState);
      } else {
        setErrorMsg('Kitob topilmadi yoki unga kirish huquqi mavjud emas.');
      }
    } catch (err) {
      if (!initialBookFromState) {
        setErrorMsg(err?.message || "Kitob ma'lumotlarini yuklab bo'lmadi");
      }
    } finally {
      setLoading(false);
      setCommentsLoading(false);
    }
  }, [bookId, initialBookFromState]);

  useEffect(() => {
    loadBookPage();
  }, [loadBookPage]);

  // Fetch cached book summary / CEFR metadata (without displaying any fake unit outline)
  useEffect(() => {
    if (!mergedBook?.id || bookAnalysis) return;
    let cancelled = false;
    analyzeLibraryBook(mergedBook.id, {
      title: mergedBook.title,
      level: mergedBook.level,
      subject: mergedBook.subject,
      description: mergedBook.desc,
    })
      .then((res) => {
        if (!cancelled && res?.analysis) {
          setBookAnalysis(res.analysis);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [mergedBook?.id, mergedBook?.title, mergedBook?.level, mergedBook?.subject, mergedBook?.desc, bookAnalysis]);

  const callerRole = String(teacher?.dbRole || teacher?.role || '').toLowerCase();
  const isAdmin = ['admin', 'director', 'super_admin', 'owner'].includes(callerRole);
  const canDelete =
    mergedBook &&
    (typeof mergedBook.canDelete === 'boolean'
      ? mergedBook.canDelete
      : isAdmin ||
        Boolean(mergedBook.isOwner) ||
        (Boolean(mergedBook.authorUserId) &&
          Boolean(teacher?.uuid) &&
          mergedBook.authorUserId === teacher.uuid) ||
        (!mergedBook.authorUserId && Boolean(teacher?.name) && mergedBook.author === teacher.name));

  const handleDownload = async () => {
    if (!mergedBook?.id || downloading) return;
    setDownloading(true);
    try {
      const url = (await getMaterialAccessUrl(mergedBook.id, 'download')) || mergedBook.fileUrl;
      if (!url) {
        showToast('Yuklab olish havolasi topilmadi', 'error');
        return;
      }
      const a = document.createElement('a');
      a.href = url;
      a.download = mergedBook.fileName || mergedBook.title || 'kitob.pdf';
      a.rel = 'noreferrer';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } finally {
      setDownloading(false);
    }
  };

  const handleTogglePrimary = async () => {
    if (!mergedBook?.id || primaryToggling) return;
    setPrimaryToggling(true);
    try {
      await setLibraryMaterialPrimary(mergedBook.id, !mergedBook.isPrimary);
    } finally {
      setPrimaryToggling(false);
    }
  };

  const handleDelete = async () => {
    if (!mergedBook?.id || deleting) return;
    setDeleting(true);
    try {
      const ok = await deleteLibraryMaterial(mergedBook.id);
      if (ok) {
        navigate('/app/lessons', { replace: true });
      }
    } finally {
      setDeleting(false);
    }
  };

  const handlePostComment = async (e) => {
    e.preventDefault();
    const clean = commentText.trim();
    if (!clean || !mergedBook?.id || postingComment) return;
    setPostingComment(true);
    try {
      const created = await postMaterialComment(mergedBook.id, clean);
      if (created) {
        setComments((prev) => [created, ...prev]);
        setCommentText('');
        showToast('Izoh saqlandi', 'success');
      }
    } catch (err) {
      showToast(err?.message || "Izohni saqlab bo'lmadi", 'error');
    } finally {
      setPostingComment(false);
    }
  };

  const toggleExerciseType = (typeId) => {
    setSelectedTypes((prev) => {
      if (prev.includes(typeId)) {
        if (prev.length === 1) return prev; // Keep at least 1 selected
        return prev.filter((id) => id !== typeId);
      }
      return [...prev, typeId];
    });
  };

  const handleGenerateExtraTest = async (e) => {
    e.preventDefault();
    if (!mergedBook?.id || isGenerating) return;
    const pStart = Math.max(1, Math.floor(Number(pageStart) || 1));
    const pEnd = Math.max(pStart, Math.floor(Number(pageEnd) || pStart));
    setPageStart(pStart);
    setPageEnd(pEnd);
    setIsGenerating(true);
    setGenError('');
    setExtraHwSent(false);
    setEditingIdx(-1);

    try {
      const data = await generateLibraryContent({
        bookId: mergedBook.id,
        bookTitle: mergedBook.title,
        groupId: selectedGroupObj?.id || '',
        groupName: selectedGroupObj?.name || '',
        scopeMode: 'pages',
        pageStart: pStart,
        pageEnd: pEnd,
        difficulty,
        exerciseTypes: selectedTypes,
        type: difficulty === 'ielts_hard' ? 'ielts_test' : 'homework',
        questionCount,
        topic: extraPromptNote.trim(),
      });

      const questions = Array.isArray(data?.questions) ? data.questions : [];
      if (questions.length === 0) {
        setGenError(
          "Tanlangan betlardan yetarli savol ajratib bo'lmadi. Boshqa bet oralig'ini yoki mavzu ko'rsatmasini sinab ko'ring."
        );
        setGeneratedResult(null);
        setPreviewQuestions([]);
        return;
      }

      setGeneratedResult({
        ...data,
        pageStart: pStart,
        pageEnd: pEnd,
      });
      setPreviewQuestions(questions);
    } catch (err) {
      setGenError(err?.message || "Test yaratishda xatolik yuz berdi. Qayta urinib ko'ring.");
    } finally {
      setIsGenerating(false);
    }
  };

  const handleUpdateQuestion = (idx, patch) => {
    setPreviewQuestions((prev) => prev.map((q, i) => (i === idx ? { ...q, ...patch } : q)));
  };

  const handleDeleteQuestion = (idx) => {
    setPreviewQuestions((prev) => prev.filter((_, i) => i !== idx));
    if (editingIdx === idx) setEditingIdx(-1);
  };

  const handlePlayVocabAudio = async (key, text) => {
    const clean = String(text || '').trim();
    if (!clean || playingAudioId) return;
    setPlayingAudioId(key);
    try {
      const tts = await requestTtsAudio(clean);
      if (tts?.ok && tts?.audioDataUrl) {
        const audio = new Audio(tts.audioDataUrl);
        await new Promise((resolve) => {
          audio.onended = resolve;
          audio.onerror = resolve;
          audio.play().catch(() => {
            speakTextFallback(clean);
            resolve();
          });
        });
      } else {
        speakTextFallback(clean);
      }
    } finally {
      setPlayingAudioId('');
    }
  };

  const handleSendExtraHomework = async () => {
    if (!generatedResult || previewQuestions.length === 0 || sendingExtraHw) return;
    if (!selectedGroupObj?.id) {
      setGenError('Vazifani yuborish uchun avval guruh tanlang.');
      return;
    }
    setSendingExtraHw(true);
    setGenError('');

    try {
      const dueAt = new Date(Date.now() + 72 * 3600 * 1000).toISOString();
      const pStart = Number(generatedResult.pageStart) || Number(pageStart) || 1;
      const pEnd = Number(generatedResult.pageEnd) || Number(pageEnd) || pStart;
      const hwTitle =
        generatedResult.title ||
        `${mergedBook.title} (${pStart}–${pEnd}-bet) — Qo'shimcha mashqlar`;

      await createHomeworkAssignment({
        groupId: selectedGroupObj.id,
        bookId: mergedBook.id,
        sourceBookId: mergedBook.id,
        sourceBookTitle: mergedBook.title,
        pageStart: pStart,
        pageEnd: pEnd,
        category: 'extra_library',
        title: hwTitle,
        type: difficulty === 'ielts_hard' ? 'ielts_test' : 'exercise',
        dueAt,
        questionsJson: previewQuestions,
        contentJson: {
          category: 'extra_library',
          source_book_id: mergedBook.id,
          source_book: mergedBook.title,
          page_start: pStart,
          page_end: pEnd,
          unit_or_pages: `${pStart}–${pEnd}-betlar`,
          difficulty,
          exerciseTypes: selectedTypes,
          summary_uz: generatedResult.summary_uz || '',
          questions: previewQuestions,
          answer_key: previewQuestions.map((q, idx) => ({
            index: idx + 1,
            id: q.id || `q_${idx + 1}`,
            correct_answer: q.correct_answer,
            explanation_uz: q.explanation_uz,
            source_page: q.source_page,
          })),
          citations: generatedResult.citations || [],
        },
      });

      setExtraHwSent(true);
      showToast("Qo'shimcha vazifa guruhga muvaffaqiyatli yuborildi", 'success');
    } catch (err) {
      setGenError(err?.message || "Qo'shimcha vazifani saqlab bo'lmadi.");
    } finally {
      setSendingExtraHw(false);
    }
  };

  if (loading) {
    return (
      <section className="screen-view active" id="screen-book-detail" data-testid="book-detail-page">
        <div className="card-box p-12 flex items-center justify-center gap-2.5 text-[14px] text-slate-500">
          <Loader2 size={18} className="animate-spin text-indigo-600" />
          <span>Kitob sahifasi yuklanmoqda...</span>
        </div>
      </section>
    );
  }

  if (errorMsg || !mergedBook) {
    return (
      <section className="screen-view active" id="screen-book-detail" data-testid="book-detail-page">
        <div className="mb-4">
          <Link
            to="/app/lessons"
            className="inline-flex items-center gap-1.5 text-[13.5px] font-semibold text-slate-600 dark:text-slate-300 hover:text-indigo-700 dark:hover:text-indigo-300 transition"
          >
            <ArrowLeft size={16} />
            <span>Kutubxonaga qaytish</span>
          </Link>
        </div>
        <div className="card-box p-10 text-center space-y-3">
          <BookOpen size={30} className="mx-auto text-slate-400" />
          <h2 className="text-[18px] font-bold text-slate-900 dark:text-white">
            {errorMsg || 'Kitob topilmadi'}
          </h2>
          <div>
            <Link
              to="/app/lessons"
              className="inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-[#3730A3] hover:bg-[#312E81] text-white text-[13.5px] font-semibold transition"
            >
              <ArrowLeft size={15} />
              <span>Kutubxonaga qaytish</span>
            </Link>
          </div>
        </div>
      </section>
    );
  }

  const coverGradient =
    LEVEL_GRADIENTS[mergedBook.level] || LEVEL_GRADIENTS['Pre-Intermediate'];
  const cefrDisplay =
    bookAnalysis?.cefr_level || mergedBook.cefrLevel || mergedBook.levelBadge || mergedBook.level || 'B1';
  const pageCountLabel =
    mergedBook.totalPages > 0
      ? mergedBook.fileSize
        ? `${mergedBook.totalPages} bet · ${mergedBook.fileSize}`
        : `${mergedBook.totalPages} bet`
      : mergedBook.fileSize
        ? mergedBook.fileSize
        : 'PDF qo‘llanma';

  return (
    <section
      className="screen-view active space-y-6"
      id="screen-book-detail"
      data-testid="book-detail-page"
    >
      {/* Top Breadcrumb & Secondary Controls */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <Link
          to="/app/lessons"
          id="linkBackToLibrary"
          className="inline-flex items-center gap-2 text-[13.5px] font-semibold text-slate-600 dark:text-slate-300 hover:text-indigo-700 dark:hover:text-indigo-300 transition"
        >
          <ArrowLeft size={16} />
          <span>Kutubxonaga qaytish</span>
        </Link>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleTogglePrimary}
            disabled={primaryToggling}
            aria-label={mergedBook.isPrimary ? 'Asosiydan olish' : 'Asosiy qilish'}
            className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border text-[12.5px] font-semibold transition cursor-pointer ${
              mergedBook.isPrimary
                ? 'border-amber-500/50 bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:border-indigo-400'
            }`}
          >
            {primaryToggling ? (
              <Loader2 size={13} className="animate-spin" />
            ) : (
              <Star size={13} fill={mergedBook.isPrimary ? 'currentColor' : 'none'} />
            )}
            <span>{mergedBook.isPrimary ? 'Asosiy' : 'Asosiy qilish'}</span>
          </button>

          <button
            type="button"
            onClick={() => likeLibraryMaterial(mergedBook.id)}
            aria-label={`Layk ${mergedBook.likes || 0}`}
            className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border text-[12.5px] font-semibold transition cursor-pointer ${
              mergedBook.likedByMe
                ? 'border-rose-500/45 bg-rose-50 dark:bg-rose-500/15 text-rose-600 dark:text-rose-300'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:border-indigo-400'
            }`}
          >
            <Heart size={14} fill={mergedBook.likedByMe ? 'currentColor' : 'none'} />
            <span className="tabular-nums">{mergedBook.likes || 0}</span>
          </button>

          <DeviceBookStatusBadge
            slug={mergedBook.catalogSlug || mergedBook.catalog_slug || ''}
            r2Key={mergedBook.r2Key || ''}
            storagePath={mergedBook.filePath || mergedBook.file_path || mergedBook.storagePath || ''}
            bookId={mergedBook.id || ''}
            rawUrl={mergedBook.fileUrl || ''}
            title={mergedBook.title || 'Darslik'}
            interactive
          />

          {mergedBook.fileUrl && (
            <button
              type="button"
              onClick={handleDownload}
              disabled={downloading}
              aria-label="Faylni eksport qilish"
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[12.5px] font-semibold text-slate-700 dark:text-slate-200 hover:border-indigo-400 transition cursor-pointer"
            >
              {downloading ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
              <span>Fayl</span>
            </button>
          )}

          {canDelete && (
            <button
              type="button"
              onClick={handleDelete}
              disabled={deleting}
              aria-label="Kitobni o'chirish"
              className="inline-flex items-center justify-center h-9 w-9 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-500 hover:border-rose-400 hover:text-rose-600 transition cursor-pointer"
            >
              {deleting ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={15} />}
            </button>
          )}
        </div>
      </div>

      {/* 1. Clean Library Book Hero (Zero fake 12 ta Unit) */}
      <div className="card-box p-6 sm:p-8">
        <div className="grid grid-cols-1 lg:grid-cols-[220px_1fr] gap-7 items-start">
          {/* Editorial 3:4 Cover */}
          <div
            className="w-full max-w-[220px] mx-auto lg:mx-0 aspect-[3/4] rounded-2xl overflow-hidden shadow-md border border-slate-200/80 dark:border-slate-800"
            style={{ background: coverGradient }}
          >
            {isUsableCoverUrl(mergedBook.cover) ? (
              <img
                src={mergedBook.cover}
                alt={mergedBook.title}
                className="w-full h-full object-cover block"
              />
            ) : (
              <div className="h-full p-5 flex flex-col justify-between text-white">
                <div className="flex items-center justify-between text-[12px] font-bold opacity-90">
                  <span>{cefrDisplay}</span>
                  <BookOpen size={18} />
                </div>
                <div>
                  <div className="text-[19px] font-extrabold leading-snug line-clamp-4">
                    {mergedBook.title}
                  </div>
                  <div className="mt-2 text-[12.5px] opacity-85">
                    {mergedBook.subject || "Qo'shimcha kutubxona kitobi"}
                  </div>
                </div>
                <div className="text-[12px] font-semibold opacity-80 tabular-nums">
                  {pageCountLabel}
                </div>
              </div>
            )}
          </div>

          {/* Book Metadata, Short Description & Primary Fullscreen Reader CTA */}
          <div className="space-y-5 min-w-0">
            <div className="space-y-2.5">
              {/* Unboxed Metadata Row */}
              <div className="flex items-center flex-wrap gap-2 text-[13px] font-semibold text-slate-500 dark:text-slate-400">
                <span className="text-indigo-700 dark:text-indigo-300">{cefrDisplay}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{pageCountLabel}</span>
                {mergedBook.fileSize && mergedBook.totalPages > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{mergedBook.fileSize}</span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span>Yukladi: {mergedBook.author || "Markaz ustozi"}</span>
              </div>

              <h1 className="text-[24px] sm:text-[30px] font-extrabold tracking-tight text-slate-900 dark:text-white leading-tight">
                {mergedBook.title}
              </h1>

              {/* Short Description */}
              <div className="space-y-1 pt-0.5">
                <div className="text-[11.5px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  Qisqa tavsif
                </div>
                <p className="text-[14.5px] leading-relaxed text-slate-600 dark:text-slate-300 max-w-3xl">
                  {bookAnalysis?.summary_uz ||
                    mergedBook.desc ||
                    "Ushbu qo'shimcha kutubxona kitobini to'liq ekranda dars taxtasi bilan birga o'qish va tanlangan betlar oralig'idan guruhlar uchun qo'shimcha test hamda mashqlar yaratish mumkin."}
                </p>
              </div>
            </div>

            {/* Clean Specs Strip (Daraja, Betlar soni, Yuklagan ustoz) */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3.5">
                <div className="text-[12px] font-semibold text-slate-500 dark:text-slate-400">
                  Daraja (CEFR)
                </div>
                <div className="mt-1 text-[15px] font-bold text-slate-900 dark:text-white">
                  {cefrDisplay}
                </div>
              </div>

              <div className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3.5">
                <div className="text-[12px] font-semibold text-slate-500 dark:text-slate-400">
                  Hajmi / Betlar
                </div>
                <div className="mt-1 text-[15px] font-bold text-slate-900 dark:text-white tabular-nums">
                  {pageCountLabel}
                </div>
              </div>

              <div className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3.5">
                <div className="text-[12px] font-semibold text-slate-500 dark:text-slate-400">
                  Yuklagan ustoz
                </div>
                <div className="mt-1 text-[14.5px] font-bold text-slate-900 dark:text-white truncate">
                  {mergedBook.author || "Markaz ustozi"}
                </div>
              </div>
            </div>

            {/* Primary CTA Button */}
            <div className="flex items-center flex-wrap gap-3 pt-1">
              <button
                type="button"
                id="btnBookDetailFullscreenRead"
                onClick={() =>
                  openClassroomReader(
                    { ...mergedBook, isLibraryExtra: true },
                    {
                      catalogSlug: mergedBook.catalogSlug || mergedBook.catalog_slug || '',
                      pageOffset: Number(mergedBook.pageOffset ?? mergedBook.page_offset ?? 0) || 0,
                    }
                  )
                }
                className="inline-flex items-center gap-2 h-11 px-6 rounded-xl bg-[#3730A3] hover:bg-[#312E81] text-white text-[14.5px] font-semibold shadow-sm transition-colors cursor-pointer"
              >
                <Maximize2 size={16} />
                <span>To&apos;liq ekranda o&apos;qish / Dars o&apos;tish</span>
              </button>

              <a
                href="#extra-homework-builder"
                className="inline-flex items-center gap-2 h-11 px-5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 text-[14px] font-semibold hover:border-indigo-400 transition"
              >
                <SlidersHorizontal size={15} />
                <span>Test / qo&apos;shimcha vazifa tuzish</span>
              </a>
            </div>
          </div>
        </div>
      </div>

      {/* 2. Integrated Page-Range Test & Extra Homework Builder */}
      <div
        id="extra-homework-builder"
        className="card-box p-6 sm:p-7 space-y-5"
        data-testid="book-extra-test-builder"
      >
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="space-y-1">
            <h2 className="text-[18px] font-bold text-slate-900 dark:text-white">
              Shu kitobdan test / qo&apos;shimcha vazifa tuzish
            </h2>
            <p className="text-[13.5px] text-slate-500 dark:text-slate-400">
              Aniq bet oralig&apos;i, qiyinlik darajasi va mashq turlarini tanlang — tizim faqat
              o&apos;sha betlar matnidan haqiqiy savollar tuzib, yuborishdan oldin to&apos;liq
              ko&apos;rsatadi.
            </p>
          </div>
        </div>

        <form onSubmit={handleGenerateExtraTest} className="space-y-5">
          {/* Row 1: Group, Page Range, Question Count */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
            <div className="md:col-span-5 space-y-1.5">
              <label
                htmlFor="extraHwGroupSelect"
                className="block text-[12.5px] font-semibold text-slate-700 dark:text-slate-300"
              >
                Qaysi guruh uchun
              </label>
              <select
                id="extraHwGroupSelect"
                value={targetGroupId}
                onChange={(e) => setTargetGroupId(e.target.value)}
                className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D1117] px-3 text-[13.5px] font-medium text-slate-900 dark:text-white outline-none focus:border-indigo-500"
              >
                {groupList.length === 0 ? (
                  <option value="">Guruh topilmadi</option>
                ) : (
                  groupList.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name} ({g.level || 'Guruh'})
                    </option>
                  ))
                )}
              </select>
            </div>

            <div className="md:col-span-4 space-y-1.5">
              <label className="block text-[12.5px] font-semibold text-slate-700 dark:text-slate-300">
                Bet oralig&apos;i (dan — gacha)
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="extraHwPageStart"
                  type="number"
                  min={1}
                  max={2000}
                  value={pageStart}
                  onChange={(e) => setPageStart(Math.max(1, Number(e.target.value) || 1))}
                  aria-label="Boshlang'ich bet"
                  className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D1117] px-3 text-[13.5px] font-semibold text-slate-900 dark:text-white tabular-nums outline-none focus:border-indigo-500"
                />
                <span className="text-slate-400 font-semibold">—</span>
                <input
                  id="extraHwPageEnd"
                  type="number"
                  min={pageStart}
                  max={2000}
                  value={pageEnd}
                  onChange={(e) => setPageEnd(Math.max(pageStart, Number(e.target.value) || pageStart))}
                  aria-label="Oxirgi bet"
                  className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D1117] px-3 text-[13.5px] font-semibold text-slate-900 dark:text-white tabular-nums outline-none focus:border-indigo-500"
                />
                <span className="text-[12.5px] font-medium text-slate-500 shrink-0">bet</span>
              </div>
            </div>

            <div className="md:col-span-3 space-y-1.5">
              <label
                htmlFor="extraHwCountSelect"
                className="block text-[12.5px] font-semibold text-slate-700 dark:text-slate-300"
              >
                Savollar soni
              </label>
              <select
                id="extraHwCountSelect"
                value={questionCount}
                onChange={(e) => setQuestionCount(Number(e.target.value) || 8)}
                className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D1117] px-3 text-[13.5px] font-semibold text-slate-900 dark:text-white tabular-nums outline-none focus:border-indigo-500"
              >
                {[6, 8, 10, 12, 15].map((n) => (
                  <option key={n} value={n}>
                    {n} ta savol
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Row 2: 3 Difficulty Tiers */}
          <div className="space-y-1.5">
            <div className="text-[12.5px] font-semibold text-slate-700 dark:text-slate-300">
              Qiyinlik darajasi
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {DIFFICULTY_OPTIONS.map((tier) => {
                const active = difficulty === tier.id;
                return (
                  <button
                    key={tier.id}
                    type="button"
                    onClick={() => setDifficulty(tier.id)}
                    className={`rounded-xl border px-3.5 py-2.5 text-left transition cursor-pointer ${
                      active
                        ? 'border-indigo-600 bg-indigo-50 dark:bg-indigo-500/15 text-indigo-900 dark:text-indigo-100'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 text-slate-700 dark:text-slate-300 hover:border-indigo-400'
                    }`}
                  >
                    <div className="text-[13.5px] font-bold">{tier.label}</div>
                    <div className="text-[11.5px] opacity-75">{tier.hint}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Row 3: 7 Real Exercise Types Multi-Select */}
          <div className="space-y-2">
            <div className="text-[12.5px] font-semibold text-slate-700 dark:text-slate-300">
              Mashq turlari ({selectedTypes.length} ta tanlangan)
            </div>
            <div className="flex flex-wrap gap-2">
              {EXERCISE_TYPE_OPTIONS.map((ex) => {
                const checked = selectedTypes.includes(ex.id);
                return (
                  <button
                    key={ex.id}
                    type="button"
                    onClick={() => toggleExerciseType(ex.id)}
                    aria-pressed={checked}
                    className={`inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl border text-[13px] font-semibold transition cursor-pointer ${
                      checked
                        ? 'border-indigo-600 bg-indigo-600 text-white'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:border-indigo-400'
                    }`}
                  >
                    {checked && <Check size={13} />}
                    <span>{ex.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Row 4: Optional Teacher Focus Note + Generate CTA */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            <input
              type="text"
              value={extraPromptNote}
              onChange={(e) => setExtraPromptNote(e.target.value)}
              placeholder="Ixtiyoriy qo'shimcha talab (masalan: Past Simple fe'llariga e'tibor qaratilsin)..."
              aria-label="Qo'shimcha talab"
              className="flex-1 h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D1117] px-3.5 text-[13.5px] text-slate-900 dark:text-white outline-none focus:border-indigo-500"
            />
            <button
              type="submit"
              id="btnGenerateExtraBookTest"
              disabled={isGenerating}
              className="inline-flex items-center justify-center gap-2 h-11 px-6 rounded-xl bg-[#3730A3] hover:bg-[#312E81] text-white text-[14px] font-semibold disabled:opacity-60 transition cursor-pointer shrink-0"
            >
              {isGenerating ? (
                <>
                  <Loader2 size={16} className="animate-spin" />
                  <span>Betlar o&apos;qilmoqda...</span>
                </>
              ) : (
                <>
                  <SlidersHorizontal size={15} />
                  <span>Yaratish</span>
                </>
              )}
            </button>
          </div>
        </form>

        {genError && (
          <div className="flex items-start gap-2.5 rounded-xl border border-rose-500/35 bg-rose-50 dark:bg-rose-500/10 px-4 py-3 text-[13px] font-medium text-rose-700 dark:text-rose-200">
            <AlertCircle size={16} className="shrink-0 mt-0.5" />
            <span>{genError}</span>
          </div>
        )}

        {/* Full Teacher Preview before Sending */}
        {generatedResult && previewQuestions.length > 0 && (
          <div
            className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 p-5 space-y-4"
            data-testid="extra-test-preview"
          >
            <div className="flex items-start justify-between gap-3 flex-wrap pb-3 border-b border-slate-200/80 dark:border-slate-800">
              <div className="space-y-1">
                <div className="text-[12px] font-semibold text-indigo-700 dark:text-indigo-300 tabular-nums">
                  Ustoz ko&apos;rigi · {generatedResult.pageStart}–{generatedResult.pageEnd}-betlar ·{' '}
                  {previewQuestions.length} ta tekshirilgan savol
                </div>
                <h3 className="text-[16.5px] font-bold text-slate-900 dark:text-white">
                  {generatedResult.title || `${mergedBook.title} (${pageStart}–${pageEnd}-bet)`}
                </h3>
                {generatedResult.summary_uz && (
                  <p className="text-[13px] text-slate-600 dark:text-slate-300">
                    {generatedResult.summary_uz}
                  </p>
                )}
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                {extraHwSent ? (
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <span className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-500/30 px-3.5 py-2 text-[13px] font-semibold text-emerald-700 dark:text-emerald-300">
                      <CheckCircle2 size={15} />
                      <span>Qo&apos;shimcha vazifa yuborildi</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => navigate('/app/homework')}
                      className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[12.5px] font-semibold text-slate-800 dark:text-slate-200 hover:border-indigo-400 transition cursor-pointer"
                    >
                      <span>Vazifalar bo&apos;limiga o&apos;tish</span>
                      <ExternalLink size={13} />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    id="btnSendExtraLibraryHomework"
                    disabled={sendingExtraHw || previewQuestions.length === 0}
                    onClick={handleSendExtraHomework}
                    className="inline-flex items-center gap-2 h-10 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[13.5px] font-semibold disabled:opacity-50 transition cursor-pointer"
                  >
                    {sendingExtraHw ? (
                      <Loader2 size={15} className="animate-spin" />
                    ) : (
                      <ClipboardCheck size={15} />
                    )}
                    <span>Qo&apos;shimcha vazifa sifatida yuborish</span>
                  </button>
                )}
              </div>
            </div>

            {/* Question-by-Question Preview with Answer Key & Uzbek Explanations */}
            <div className="space-y-3">
              {previewQuestions.map((q, idx) => {
                const isEditing = editingIdx === idx;
                const typeLabel = EXERCISE_TYPE_LABELS[q.type] || 'Mashq';
                const cleanOpts = Array.isArray(q.options)
                  ? q.options.map(stripOptionLetterPrefix).filter(Boolean)
                  : [];
                return (
                  <div
                    key={q.id || idx}
                    className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#0D1117] p-4 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex-1 min-w-0 space-y-1">
                        <div className="flex items-center gap-2 text-[11.5px] font-semibold text-slate-500 dark:text-slate-400">
                          <span className="text-indigo-700 dark:text-indigo-300">{typeLabel}</span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">{q.source_page || pageStart}-bet</span>
                        </div>
                        {isEditing ? (
                          <input
                            type="text"
                            value={q.prompt || ''}
                            onChange={(e) => handleUpdateQuestion(idx, { prompt: e.target.value })}
                            aria-label={`Savol ${idx + 1} matni`}
                            className="w-full h-9 rounded-lg border border-indigo-400 bg-slate-50 dark:bg-slate-900 px-2.5 text-[13.5px] font-semibold text-slate-900 dark:text-white outline-none"
                          />
                        ) : (
                          <div className="text-[14px] font-bold text-slate-900 dark:text-white leading-snug">
                            {idx + 1}. {q.prompt}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => setEditingIdx(isEditing ? -1 : idx)}
                          aria-label={`Savol ${idx + 1} ni tahrirlash`}
                          className="inline-flex items-center justify-center h-8 w-8 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-indigo-600 transition cursor-pointer"
                        >
                          {isEditing ? <Check size={14} /> : <Pencil size={13} />}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteQuestion(idx)}
                          aria-label={`Savol ${idx + 1} ni o'chirish`}
                          className="inline-flex items-center justify-center h-8 w-8 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-rose-600 transition cursor-pointer"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>

                    {/* MCQ Options */}
                    {cleanOpts.length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-0.5">
                        {cleanOpts.map((opt, oi) => {
                          const isCorrect =
                            String(opt).toLowerCase() ===
                            stripOptionLetterPrefix(q.correct_answer).toLowerCase();
                          return (
                            <div
                              key={oi}
                              className={`rounded-lg border px-3 py-1.5 text-[13px] ${
                                isCorrect
                                  ? 'border-emerald-500/40 bg-emerald-50/70 dark:bg-emerald-500/10 text-emerald-900 dark:text-emerald-200 font-semibold'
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

                    {/* Word Bank */}
                    {Array.isArray(q.word_bank) && q.word_bank.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        <span className="text-[12px] font-semibold text-slate-500 mr-1">
                          So&apos;z banki:
                        </span>
                        {q.word_bank.map((w, wi) => (
                          <span
                            key={wi}
                            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-0.5 text-[12.5px] font-semibold text-slate-800 dark:text-slate-200"
                          >
                            {w}
                          </span>
                        ))}
                      </div>
                    )}

                    {/* Matching Pairs */}
                    {Array.isArray(q.pairs) && q.pairs.length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-0.5">
                        {q.pairs.map((p, pi) => (
                          <div
                            key={pi}
                            className="rounded-lg border border-slate-200/80 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 px-3 py-1.5 text-[12.5px] text-slate-700 dark:text-slate-300"
                          >
                            <strong className="text-slate-900 dark:text-white">{p.left}</strong>
                            <span className="mx-1.5 text-slate-400">→</span>
                            <span>{p.right}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Sentence Reorder Tokens */}
                    {Array.isArray(q.tokens) && q.tokens.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        <span className="text-[12px] font-semibold text-slate-500 mr-1">
                          Bo&apos;laklar:
                        </span>
                        {q.tokens.map((tok, ti) => (
                          <span
                            key={ti}
                            className="rounded-lg border border-indigo-200 dark:border-indigo-500/30 bg-indigo-50/60 dark:bg-indigo-500/10 px-2 py-0.5 text-[12.5px] font-medium text-indigo-800 dark:text-indigo-200"
                          >
                            {tok}
                          </span>
                        ))}
                      </div>
                    )}

                    {/* Error Correction Original Sentence */}
                    {q.erroneous_sentence && (
                      <div className="rounded-lg border border-amber-500/30 bg-amber-50/60 dark:bg-amber-500/10 px-3 py-2 text-[13px] text-amber-900 dark:text-amber-200">
                        <span className="font-semibold">Xatoli gap: </span>
                        <span>{q.erroneous_sentence}</span>
                      </div>
                    )}

                    {/* Vocab / Audio Playback */}
                    {(q.audio_text || q.target_word) && (
                      <div className="flex items-center gap-2.5 pt-0.5">
                        <button
                          type="button"
                          onClick={() =>
                            handlePlayVocabAudio(`q_${idx}`, q.audio_text || q.target_word)
                          }
                          disabled={playingAudioId === `q_${idx}`}
                          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-indigo-200 dark:border-indigo-500/35 bg-indigo-50/70 dark:bg-indigo-500/15 text-[12px] font-semibold text-indigo-700 dark:text-indigo-200 cursor-pointer"
                        >
                          {playingAudioId === `q_${idx}` ? (
                            <Loader2 size={13} className="animate-spin" />
                          ) : (
                            <Volume2 size={13} />
                          )}
                          <span>Tinglash</span>
                        </button>
                        {q.phonetic && (
                          <span className="text-[12.5px] font-mono text-slate-500">
                            {q.phonetic}
                          </span>
                        )}
                      </div>
                    )}

                    {/* Answer Key & Uzbek Explanation (Editable when editing) */}
                    <div className="rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 px-3 py-2 space-y-1 text-[12.5px]">
                      {isEditing ? (
                        <div className="space-y-1.5">
                          <input
                            type="text"
                            value={q.correct_answer || ''}
                            onChange={(e) =>
                              handleUpdateQuestion(idx, { correct_answer: e.target.value })
                            }
                            aria-label={`Savol ${idx + 1} to'g'ri javobi`}
                            className="w-full h-8 rounded-md border border-emerald-400 bg-white dark:bg-[#0D1117] px-2 text-[12.5px] font-semibold text-slate-900 dark:text-white outline-none"
                          />
                          <input
                            type="text"
                            value={q.explanation_uz || ''}
                            onChange={(e) =>
                              handleUpdateQuestion(idx, { explanation_uz: e.target.value })
                            }
                            aria-label={`Savol ${idx + 1} izohi`}
                            className="w-full h-8 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0D1117] px-2 text-[12.5px] text-slate-800 dark:text-slate-200 outline-none"
                          />
                        </div>
                      ) : (
                        <>
                          <div>
                            <span className="font-bold text-emerald-700 dark:text-emerald-400">
                              To&apos;g&apos;ri javob:{' '}
                            </span>
                            <span className="font-semibold text-slate-900 dark:text-white">
                              {q.correct_answer}
                            </span>
                          </div>
                          {q.explanation_uz && (
                            <div className="text-slate-600 dark:text-slate-400 leading-relaxed">
                              <span className="font-semibold text-slate-700 dark:text-slate-300">
                                Izoh:{' '}
                              </span>
                              {q.explanation_uz}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* 3. Persisted Teacher Comments (Supabase library_book_comments) */}
      <div className="card-box p-6 space-y-4" data-testid="book-detail-comments">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <MessageSquare size={17} className="text-indigo-600 dark:text-indigo-400" />
            <h2 className="text-[16px] font-bold text-slate-900 dark:text-white">
              Ustozlar izohlari va sharhlari ({comments.length})
            </h2>
          </div>
          {commentsLoading && <Loader2 size={14} className="animate-spin text-slate-400" />}
        </div>

        <form onSubmit={handlePostComment} className="flex items-center gap-2.5">
          <input
            type="text"
            value={commentText}
            onChange={(e) => setCommentText(e.target.value)}
            placeholder="Kitob bo'yicha tajribangiz, qaysi guruhlarga mosligi yoki metodik qayd yozing..."
            aria-label="Kitobga izoh yozish"
            className="flex-1 h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D1117] px-3.5 text-[13.5px] text-slate-900 dark:text-white outline-none focus:border-indigo-500"
          />
          <button
            type="submit"
            disabled={!commentText.trim() || postingComment}
            className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-[#3730A3] hover:bg-[#312E81] text-white text-[13px] font-semibold disabled:opacity-50 transition cursor-pointer shrink-0"
          >
            {postingComment ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
            <span>Yuborish</span>
          </button>
        </form>

        {comments.length === 0 ? (
          <p className="text-[13.5px] text-slate-500 dark:text-slate-400 py-1">
            Hozircha izoh qoldirilmagan. Birinchi bo&apos;lib ushbu qo&apos;llanma haqida metodik
            fikringizni yozing.
          </p>
        ) : (
          <div className="space-y-2.5">
            {comments.map((c) => {
              const displayBody = c.body || c.commentText || c.bodyText || '';
              return (
                <div
                  key={c.id}
                  className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 px-4 py-3 space-y-1"
                >
                  <div className="flex items-center justify-between gap-2 text-[12px]">
                    <span className="inline-flex items-center gap-1.5 font-bold text-slate-900 dark:text-white">
                      <UserCheck size={13} className="text-indigo-600 dark:text-indigo-400" />
                      {c.authorName || "O'qituvchi"}
                    </span>
                    <span className="text-slate-400">{formatCommentDate(c.createdAt)}</span>
                  </div>
                  <p className="text-[13.5px] text-slate-700 dark:text-slate-300 leading-relaxed">
                    {displayBody}
                  </p>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
