import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  Download,
  Heart,
  Layers,
  Loader2,
  Maximize2,
  MessageSquare,
  Send,
  SlidersHorizontal,
  Star,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { usePlatform } from '../platform/PlatformContext';
import {
  analyzeLibraryBook,
  fetchBookDetail,
  fetchBookUnitKits,
  fetchMaterialComments,
  getMaterialAccessUrl,
  postMaterialComment,
} from '../../services/nvidiaAiService';
import { normalizeGroupBook } from './curriculumPlanner';
import AiStudioModal from './AiStudioModal';

const LEVEL_GRADIENTS = {
  Beginner: 'linear-gradient(145deg, #0369A1 0%, #0C4A6E 100%)',
  Elementary: 'linear-gradient(145deg, #0F766E 0%, #115E59 100%)',
  'Pre-Intermediate': 'linear-gradient(145deg, #1D4ED8 0%, #1E3A8A 100%)',
  Intermediate: 'linear-gradient(145deg, #312E81 0%, #1E1B4B 100%)',
  'Upper-Intermediate': 'linear-gradient(145deg, #334155 0%, #0F172A 100%)',
  IELTS: 'linear-gradient(145deg, #B45309 0%, #78350F 100%)',
};

function isUsableCoverUrl(url) {
  const s = String(url || '').trim();
  if (!s || s.includes('images.unsplash.com')) return false;
  return s.startsWith('/uploads/') || s.startsWith('data:image/') || s.startsWith('http');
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
  const [kits, setKits] = useState([]);
  const [bookAnalysis, setBookAnalysis] = useState(initialBookFromState?.analysis || null);
  const [loading, setLoading] = useState(!initialBookFromState);
  const [analysisLoading, setAnalysisLoading] = useState(false);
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
  const [studioOpen, setStudioOpen] = useState(false);
  const [studioUnitNumber, setStudioUnitNumber] = useState(1);

  const activeGroup = useMemo(
    () =>
      Array.isArray(groups)
        ? groups.find((g) => g.id === activeGroupId) || groups[0] || null
        : null,
    [groups, activeGroupId]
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
    const base = book || normalizeGroupBook(contextMaterial);
    return {
      ...base,
      likes: contextMaterial?.likes ?? base.likes ?? 0,
      likedByMe: Boolean(contextMaterial?.likedByMe ?? base.likedByMe),
      isPrimary: Boolean(contextMaterial?.isPrimary ?? base.isPrimary),
      cover: base.cover || contextMaterial?.cover || '',
      fileUrl: base.fileUrl || contextMaterial?.fileUrl || '',
      author: base.author || contextMaterial?.author || '',
      desc: base.desc || contextMaterial?.desc || '',
    };
  }, [book, contextMaterial]);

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
        setBook(normalized);
        if (detailRes.analysis) {
          setBookAnalysis(detailRes.analysis);
        }
        if (Array.isArray(detailRes.kits) && detailRes.kits.length > 0) {
          setKits(detailRes.kits);
        } else {
          fetchBookUnitKits(bookId)
            .then((kRes) => {
              if (Array.isArray(kRes?.kits)) setKits(kRes.kits);
            })
            .catch(() => {});
        }
      } else if (initialBookFromState) {
        setBook(initialBookFromState);
        // Fetch frozen kits + analysis for legacy library_materials book
        fetchBookUnitKits(bookId)
          .then((kRes) => {
            if (Array.isArray(kRes?.kits)) setKits(kRes.kits);
          })
          .catch(() => {});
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

  // Run one-time cached book intelligence if analysis is still missing
  useEffect(() => {
    if (!mergedBook?.id || bookAnalysis) return;
    let cancelled = false;
    setAnalysisLoading(true);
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
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setAnalysisLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [mergedBook?.id, mergedBook?.title, mergedBook?.level, mergedBook?.subject, mergedBook?.desc, bookAnalysis]);

  // Unified real unit list (priority: book_unit_kits -> analysis.units -> unitTitles)
  const unitRows = useMemo(() => {
    if (Array.isArray(kits) && kits.length > 0) {
      return kits.map((k, idx) => ({
        unitNumber: Number(k.unit_number) || idx + 1,
        title: String(k.unit_title || `Unit ${idx + 1}`).trim(),
        pageRange: String(k.page_range || '').trim(),
        summary: String(k.summary_uz || '').trim(),
        vocabCount: Array.isArray(k.frozen_vocab_json) ? k.frozen_vocab_json.length : 0,
      }));
    }
    if (Array.isArray(bookAnalysis?.units) && bookAnalysis.units.length > 0) {
      return bookAnalysis.units.map((u, idx) => ({
        unitNumber: Number(u.unit_number) || idx + 1,
        title: String(u.title || `Unit ${idx + 1}`).trim(),
        pageRange: String(u.page_range || '').trim(),
        summary: String(u.focus || '').trim(),
        vocabCount: 0,
      }));
    }
    if (Array.isArray(mergedBook?.unitTitles) && mergedBook.unitTitles.length > 0) {
      return mergedBook.unitTitles.map((t, idx) => ({
        unitNumber: idx + 1,
        title: String(t || `Unit ${idx + 1}`).trim(),
        pageRange: '',
        summary: '',
        vocabCount: 0,
      }));
    }
    return [];
  }, [kits, bookAnalysis, mergedBook?.unitTitles]);

  const totalUnitsCount =
    unitRows.length || Number(bookAnalysis?.total_units) || Number(mergedBook?.totalUnits) || 12;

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

  return (
    <section
      className="screen-view active space-y-6"
      id="screen-book-detail"
      data-testid="book-detail-page"
    >
      {/* Top Breadcrumb Navigation */}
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

          {mergedBook.fileUrl && (
            <button
              type="button"
              onClick={handleDownload}
              disabled={downloading}
              aria-label="Yuklab olish"
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[12.5px] font-semibold text-slate-700 dark:text-slate-200 hover:border-indigo-400 transition cursor-pointer"
            >
              {downloading ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
              <span>Yuklab olish</span>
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

      {/* Hero Book Showcase Card */}
      <div className="card-box p-6 sm:p-8">
        <div className="grid grid-cols-1 lg:grid-cols-[240px_1fr] gap-7 items-start">
          {/* Editorial 3:4 Cover */}
          <div
            className="w-full max-w-[240px] mx-auto lg:mx-0 aspect-[3/4] rounded-2xl overflow-hidden shadow-lg border border-slate-200/80 dark:border-slate-800"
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
                  <span>{bookAnalysis?.cefr_level || mergedBook.levelBadge || mergedBook.level}</span>
                  <BookOpen size={18} />
                </div>
                <div>
                  <div className="text-[20px] font-extrabold leading-snug line-clamp-4">
                    {mergedBook.title}
                  </div>
                  <div className="mt-2 text-[12.5px] opacity-85">
                    {mergedBook.subject || 'Ingliz tili'}
                  </div>
                </div>
                <div className="text-[12px] font-semibold opacity-80 tabular-nums">
                  {totalUnitsCount} ta Unit
                </div>
              </div>
            )}
          </div>

          {/* Book Info & Primary Actions */}
          <div className="space-y-5 min-w-0">
            <div className="space-y-2">
              {/* Unboxed Metadata Row */}
              <div className="flex items-center flex-wrap gap-2 text-[13px] font-semibold text-slate-500 dark:text-slate-400">
                <span className="text-indigo-700 dark:text-indigo-300">
                  {bookAnalysis?.cefr_level || mergedBook.levelBadge || mergedBook.level}
                </span>
                <span aria-hidden="true">·</span>
                <span>{mergedBook.subject || 'Ingliz tili'}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{totalUnitsCount} ta Unit</span>
                {mergedBook.fileSize && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{mergedBook.fileSize}</span>
                  </>
                )}
                {mergedBook.author && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>Yukladi: {mergedBook.author}</span>
                  </>
                )}
              </div>

              <h1 className="text-[24px] sm:text-[30px] font-extrabold tracking-tight text-slate-900 dark:text-white leading-tight">
                {mergedBook.title}
              </h1>

              <p className="text-[14.5px] leading-relaxed text-slate-600 dark:text-slate-300 max-w-3xl">
                {bookAnalysis?.summary_uz ||
                  mergedBook.desc ||
                  "Ushbu qo'llanmani to'liq ekranda ochib o'qish, doskada chizish va har bir Unit asosida tayyor test hamda mashqlar yaratish mumkin."}
              </p>
            </div>

            {/* Target Audience & Key Specs */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3.5">
                <div className="text-[12px] font-semibold text-slate-500 dark:text-slate-400">
                  Daraja (CEFR)
                </div>
                <div className="mt-1 text-[15px] font-bold text-slate-900 dark:text-white">
                  {bookAnalysis?.cefr_level || mergedBook.levelBadge || mergedBook.level}
                </div>
              </div>

              <div className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3.5">
                <div className="text-[12px] font-semibold text-slate-500 dark:text-slate-400">
                  Unitlar soni
                </div>
                <div className="mt-1 text-[15px] font-bold text-slate-900 dark:text-white tabular-nums">
                  {totalUnitsCount} ta bo&apos;lim
                </div>
              </div>

              <div className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3.5">
                <div className="text-[12px] font-semibold text-slate-500 dark:text-slate-400">
                  Kimlar uchun
                </div>
                <div className="mt-1 text-[14px] font-bold text-slate-900 dark:text-white line-clamp-2">
                  {bookAnalysis?.target_audience || "O'quvchilar va ustozlar uchun"}
                </div>
              </div>
            </div>

            {/* Primary CTA Row */}
            <div className="flex items-center flex-wrap gap-3 pt-1">
              <button
                type="button"
                id="btnBookDetailFullscreenRead"
                onClick={() => openClassroomReader(mergedBook)}
                className="inline-flex items-center gap-2 h-11 px-6 rounded-xl bg-[#3730A3] hover:bg-[#312E81] text-white text-[14.5px] font-semibold shadow-sm transition cursor-pointer"
              >
                <Maximize2 size={16} />
                <span>To&apos;liq ekranda o&apos;qish / Dars o&apos;tish</span>
              </button>

              <button
                type="button"
                id="btnBookDetailCreateTest"
                onClick={() => {
                  setStudioUnitNumber(1);
                  setStudioOpen(true);
                }}
                className="inline-flex items-center gap-2 h-11 px-5 rounded-xl border border-indigo-200 dark:border-indigo-500/35 bg-indigo-50/70 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-200 text-[14px] font-semibold hover:bg-indigo-100 dark:hover:bg-indigo-500/25 transition cursor-pointer"
              >
                <SlidersHorizontal size={15} />
                <span>Kitobdan test tuzish</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Automatic Unitlar Mundarijasi (Table of Contents) */}
      <div className="card-box p-6 space-y-4" data-testid="book-units-toc">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2.5">
            <Layers size={18} className="text-indigo-600 dark:text-indigo-400" />
            <div>
              <h2 className="text-[17px] font-bold text-slate-900 dark:text-white">
                Unitlar mundarijasi ({totalUnitsCount} ta bo&apos;lim)
              </h2>
              <p className="text-[13px] text-slate-500 dark:text-slate-400">
                Kitob yuklanganda avtomatik ajratilgan bo&apos;limlar va mavzu sarlavhalari
              </p>
            </div>
          </div>
          {analysisLoading && (
            <span className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-indigo-600 dark:text-indigo-300">
              <Loader2 size={14} className="animate-spin" />
              Mundarija tahlil qilinmoqda...
            </span>
          )}
        </div>

        {unitRows.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {unitRows.map((u) => (
              <div
                key={u.unitNumber}
                className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 p-4 flex flex-col justify-between gap-3 hover:border-indigo-400/70 transition"
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-[12px] font-semibold text-indigo-700 dark:text-indigo-300">
                    <span className="tabular-nums">Unit {u.unitNumber}</span>
                    {u.pageRange && (
                      <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                        {u.pageRange}-bet
                      </span>
                    )}
                  </div>
                  <div className="text-[14.5px] font-bold text-slate-900 dark:text-white leading-snug">
                    {String(u.title || '')
                      .replace(new RegExp(`^unit\\s*${u.unitNumber}\\s*[:—–-]?\\s*`, 'i'), '')
                      .trim() || `Unit ${u.unitNumber}`}
                  </div>
                  {u.summary && (
                    <p className="text-[12.5px] text-slate-500 dark:text-slate-400 line-clamp-2 leading-relaxed">
                      {u.summary}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => openClassroomReader(mergedBook)}
                    className="inline-flex items-center gap-1 text-[12px] font-semibold text-indigo-700 dark:text-indigo-300 hover:underline cursor-pointer"
                  >
                    <BookOpen size={12} />
                    <span>O&apos;qish</span>
                  </button>
                  <span className="text-slate-300 dark:text-slate-700">·</span>
                  <button
                    type="button"
                    onClick={() => {
                      setStudioUnitNumber(u.unitNumber);
                      setStudioOpen(true);
                    }}
                    className="inline-flex items-center gap-1 text-[12px] font-semibold text-slate-700 dark:text-slate-300 hover:text-indigo-700 dark:hover:text-indigo-300 cursor-pointer"
                  >
                    <SlidersHorizontal size={12} />
                    <span>Test tuzish</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 p-6 text-center text-[13.5px] text-slate-500 dark:text-slate-400">
            Kitob bo&apos;limlari tayyorlanmoqda. Kitobni hoziroq to&apos;liq ekranda ochib
            o&apos;qishingiz mumkin.
          </div>
        )}
      </div>

      {/* Compatible vs Incompatible Test Types */}
      {bookAnalysis &&
        ((bookAnalysis.compatible_test_types || []).length > 0 ||
          (bookAnalysis.incompatible_test_types || []).length > 0) && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="card-box p-5 space-y-3 border-emerald-500/25">
              <div className="flex items-center gap-2 text-[14px] font-bold text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 size={16} />
                <span>Shu kitobga mos test va mashq turlari</span>
              </div>
              <ul className="space-y-1.5 text-[13.5px] text-slate-700 dark:text-slate-300 list-disc pl-5">
                {(bookAnalysis.compatible_test_types || []).map((fmt, idx) => (
                  <li key={idx} className="font-medium">
                    {fmt}
                  </li>
                ))}
              </ul>
            </div>

            <div className="card-box p-5 space-y-3 border-amber-500/25">
              <div className="flex items-center gap-2 text-[14px] font-bold text-amber-700 dark:text-amber-300">
                <AlertTriangle size={16} />
                <span>Tavsiya etilmaydigan formatlar</span>
              </div>
              <div className="space-y-2 text-[13px] text-slate-700 dark:text-slate-300">
                {(bookAnalysis.incompatible_test_types || []).map((inc, idx) => (
                  <div key={idx}>
                    <strong className="text-slate-900 dark:text-white">{inc.type}:</strong>{' '}
                    {inc.reason}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

      {/* Persisted Teacher Notes & Comments */}
      <div className="card-box p-6 space-y-4" data-testid="book-detail-comments">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <MessageSquare size={17} className="text-indigo-600 dark:text-indigo-400" />
            <h2 className="text-[16px] font-bold text-slate-900 dark:text-white">
              Ustozlar izohlari va metodik qaydlari ({comments.length})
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
            {comments.map((c) => (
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
                  {c.commentText}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Book Test & Homework Studio */}
      <AiStudioModal
        open={studioOpen}
        book={{
          ...mergedBook,
          totalUnits: totalUnitsCount,
          unitTitles: unitRows.map((u) => u.title),
        }}
        books={[mergedBook]}
        activeGroup={activeGroup}
        defaultUnitNumber={studioUnitNumber}
        initialMode="homework"
        allowedModes={['homework', 'ielts_test', 'voice_dictation']}
        compatibleTestTypes={bookAnalysis?.compatible_test_types || null}
        onClose={() => setStudioOpen(false)}
        onHomeworkAssigned={() => {
          showToast('Topshiriq guruhga uyga vazifa sifatida biriktirildi', 'success');
        }}
      />
    </section>
  );
}
