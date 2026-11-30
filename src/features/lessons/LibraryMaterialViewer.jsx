import React, { useEffect, useState } from 'react';
import {
  X,
  Download,
  Maximize2,
  Heart,
  Trash2,
  Clock,
  CheckCircle2,
  XCircle,
  SlidersHorizontal,
  ClipboardCheck,
  Loader2,
  BookOpen,
  PlayCircle,
  MessageSquare,
  Send,
  AlertTriangle,
  Layers,
  UserCheck,
  FileText,
} from 'lucide-react';
import { getYouTubeEmbedUrl } from './libraryUtils';
import {
  gradeTestWithNemotron,
  getMaterialAccessUrl,
  analyzeLibraryBook,
  fetchMaterialComments,
  postMaterialComment,
} from '../../services/nvidiaAiService';

const LEVEL_GRADIENTS = {
  Beginner: 'linear-gradient(145deg, #0369A1 0%, #0C4A6E 100%)',
  Elementary: 'linear-gradient(145deg, #0F766E 0%, #115E59 100%)',
  'Pre-Intermediate': 'linear-gradient(145deg, #1D4ED8 0%, #1E3A8A 100%)',
  Intermediate: 'linear-gradient(145deg, #312E81 0%, #1E1B4B 100%)',
  'Upper-Intermediate': 'linear-gradient(145deg, #334155 0%, #0F172A 100%)',
  IELTS: 'linear-gradient(145deg, #B45309 0%, #78350F 100%)',
};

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

export default function LibraryMaterialViewer({
  item,
  currentTeacher,
  onClose,
  onLike,
  onDelete,
  onOpenClassroomReader,
  onOpenAiStudio,
}) {
  const [answers, setAnswers] = useState({});
  const [checked, setChecked] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [aiFeedback, setAiFeedback] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [signedReadUrl, setSignedReadUrl] = useState('');
  const [downloading, setDownloading] = useState(false);

  // Frozen Book Intelligence state (cached once in DB)
  const [bookAnalysis, setBookAnalysis] = useState(null);
  const [analysisLoading, setAnalysisLoading] = useState(false);

  // Persisted Teacher Comments state
  const [comments, setComments] = useState([]);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentText, setCommentText] = useState('');
  const [postingComment, setPostingComment] = useState(false);

  const isBook = item?.kind === 'book';
  const isTest = item?.kind === 'test';
  const isPdfMock = isTest && item?.testMode === 'pdf_mock';
  const quizQuestions = Array.isArray(item?.quizQuestions) ? item.quizQuestions : [];
  const totalQ = isPdfMock
    ? Math.max(1, Number(item?.totalQuestions) || Object.keys(item?.answerKey || {}).length || 20)
    : quizQuestions.length;

  useEffect(() => {
    setAnswers({});
    setChecked(false);
    setAiFeedback('');
    setAiLoading(false);
    setSignedReadUrl('');
    setBookAnalysis(null);
    setComments([]);
    setCommentText('');

    if (item?.kind === 'test') {
      setSecondsLeft(Math.max(60, (Number(item?.timeLimitMin) || 45) * 60));
    } else {
      setSecondsLeft(0);
    }

    let cancelled = false;
    if (item?.id && item?.fileUrl && String(item.fileUrl).includes('/storage/v1/object/')) {
      getMaterialAccessUrl(item.id, 'read').then((url) => {
        if (!cancelled && url) setSignedReadUrl(url);
      });
    }

    if (item?.id && item?.kind === 'book') {
      setAnalysisLoading(true);
      analyzeLibraryBook(item.id, {
        title: item.title,
        level: item.level,
        subject: item.subject,
        description: item.desc,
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

      setCommentsLoading(true);
      fetchMaterialComments(item.id)
        .then((rows) => {
          if (!cancelled && Array.isArray(rows)) setComments(rows);
        })
        .catch(() => {})
        .finally(() => {
          if (!cancelled) setCommentsLoading(false);
        });
    }

    return () => {
      cancelled = true;
    };
  }, [item?.id, item?.kind, item?.timeLimitMin, item?.fileUrl, item?.title, item?.level, item?.subject, item?.desc]);

  useEffect(() => {
    if (!item || item.kind !== 'test' || checked || secondsLeft <= 0) return;
    const t = setInterval(() => {
      setSecondsLeft((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(t);
  }, [item, checked, secondsLeft]);

  if (!item || item.kind === 'book') return null;

  const effectiveFileUrl = signedReadUrl || item.fileUrl || '';
  const callerRole = String(currentTeacher?.dbRole || currentTeacher?.role || '').toLowerCase();
  const isAdmin = ['admin', 'director', 'super_admin', 'owner'].includes(callerRole);
  const canDeleteMaterial =
    typeof item.canDelete === 'boolean'
      ? item.canDelete
      : isAdmin ||
        Boolean(item.isOwner) ||
        (Boolean(item.authorUserId) &&
          Boolean(currentTeacher?.uuid) &&
          item.authorUserId === currentTeacher.uuid) ||
        (!item.authorUserId && Boolean(currentTeacher?.name) && item.author === currentTeacher.name);

  const handleSignedDownload = async () => {
    if (!item?.fileUrl || downloading) return;
    setDownloading(true);
    try {
      const url = (await getMaterialAccessUrl(item.id, 'download')) || effectiveFileUrl;
      const a = document.createElement('a');
      a.href = url;
      a.download = item.fileName || item.title || 'material';
      a.rel = 'noreferrer';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } finally {
      setDownloading(false);
    }
  };

  const handlePostComment = async (e) => {
    e.preventDefault();
    const clean = commentText.trim();
    if (!clean || !item?.id || postingComment) return;
    setPostingComment(true);
    try {
      const created = await postMaterialComment(item.id, clean);
      if (created) {
        setComments((prev) => [created, ...prev]);
        setCommentText('');
      }
    } catch {
      // ignore error toast handled silently
    } finally {
      setPostingComment(false);
    }
  };

  const ytEmbed = getYouTubeEmbedUrl(item.videoUrl || effectiveFileUrl);
  const isPdfFile = /\.pdf($|\?)/i.test(String(item.fileUrl || item.fileName || ''));
  const hasUsableCover =
    item.cover &&
    !String(item.cover).includes('images.unsplash.com') &&
    (String(item.cover).startsWith('/uploads/') ||
      String(item.cover).startsWith('data:image/') ||
      String(item.cover).startsWith('http'));

  const computeScore = () => {
    if (totalQ === 0) return { correct: 0, pct: 0, wrongs: [] };
    let correct = 0;
    const wrongs = [];
    if (isPdfMock) {
      const key = item.answerKey || {};
      for (let i = 0; i < totalQ; i++) {
        const expected = String(key[i] || 'A').toUpperCase();
        const chosen = String(answers[i] || '').toUpperCase();
        if (chosen === expected) correct++;
        else
          wrongs.push({
            index: i,
            question: `Savol #${i + 1}`,
            chosen: chosen || '—',
            correct: expected,
          });
      }
    } else {
      quizQuestions.forEach((q, idx) => {
        const chosenIdx = answers[idx];
        const expectedIdx = Number(q.correctIndex) || 0;
        if (chosenIdx === expectedIdx) correct++;
        else {
          wrongs.push({
            index: idx,
            question: q.question,
            chosen: chosenIdx !== undefined ? q.options?.[chosenIdx] || '—' : 'Belgilanmagan',
            correct: q.options?.[expectedIdx] || String.fromCharCode(65 + expectedIdx),
          });
        }
      });
    }
    return {
      correct,
      pct: Math.round((correct / totalQ) * 100),
      wrongs,
    };
  };

  const scoreInfo = checked ? computeScore() : null;
  const passScore = Number(item.passScorePct) || 70;

  const handleRequestAiAnalysis = async () => {
    if (!scoreInfo || aiLoading) return;
    setAiLoading(true);
    try {
      const res = await gradeTestWithNemotron({
        testTitle: item.title,
        subject: item.subject || 'Ingliz tili',
        level: item.level,
        scorePct: scoreInfo.pct,
        passScorePct: passScore,
        wrongQuestions: scoreInfo.wrongs,
      });
      setAiFeedback(res.feedback || 'Tahlil tayyor.');
    } catch {
      setAiFeedback("Tahlil olishda xatolik bo'ldi. Qaytadan urining.");
    } finally {
      setAiLoading(false);
    }
  };

  const formatTimer = (sec) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  return (
    <div
      className="overlay-backdrop open"
      style={{ zIndex: 1420 }}
      data-testid="library-material-viewer"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="modal-card"
        style={{
          maxWidth: isBook || isPdfMock ? 1040 : 860,
          width: '96%',
          maxHeight: '92vh',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Bar */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 10,
            padding: '14px 20px',
            borderBottom: '1px solid var(--border)',
          }}
        >
          <div style={{ minWidth: 0, flex: 1 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                flexWrap: 'wrap',
                marginBottom: 4,
              }}
            >
              <span className="fin-capsule fin-paid">{item.levelBadge || item.level}</span>
              {item.subject && <span className="fin-capsule fin-shield">{item.subject}</span>}
              {isTest && (
                <span
                  className="fin-capsule fin-shield"
                  style={{ fontVariantNumeric: 'tabular-nums' }}
                >
                  <Clock size={12} style={{ marginRight: 4 }} />
                  {formatTimer(secondsLeft)}
                </span>
              )}
            </div>
            <h3 style={{ fontSize: 18, fontWeight: 800, color: 'var(--text-main)' }}>
              {item.title}
            </h3>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => onLike(item.id)}
              aria-label="Layk bosish"
              style={{
                color: item.likedByMe ? '#EF4444' : undefined,
                borderColor: item.likedByMe ? 'rgba(239,68,68,0.4)' : undefined,
              }}
            >
              <Heart size={15} fill={item.likedByMe ? '#EF4444' : 'none'} />
              <span style={{ fontVariantNumeric: 'tabular-nums' }}>{item.likes || 0}</span>
            </button>

            {onOpenClassroomReader && (
              <button
                type="button"
                id="btnViewerOpenFullscreenReader"
                className="btn btn-indigo btn-sm"
                onClick={() => onOpenClassroomReader(item)}
              >
                <Maximize2 size={14} />
                <span>To&apos;liq ekranda o&apos;qish</span>
              </button>
            )}

            {isBook && onOpenAiStudio && (
              <button
                type="button"
                id="btnViewerCreateBookTest"
                className="btn btn-outline btn-sm"
                onClick={() =>
                  onOpenAiStudio({
                    ...item,
                    compatibleTestTypes: bookAnalysis?.compatible_test_types || null,
                  })
                }
              >
                <SlidersHorizontal size={14} />
                <span>Kitobdan test tuzish</span>
              </button>
            )}

            {item.fileUrl && (
              <button
                type="button"
                onClick={handleSignedDownload}
                disabled={downloading}
                className="btn btn-outline btn-sm"
                title="Yuklab olish"
                aria-label="Yuklab olish"
              >
                {downloading ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
              </button>
            )}

            {canDeleteMaterial && (
              <button
                type="button"
                className="icon-action-btn"
                onClick={() => onDelete(item.id)}
                title="O'chirish"
                aria-label="Materialni o'chirish"
              >
                <Trash2 size={16} />
              </button>
            )}

            <button
              type="button"
              className="icon-action-btn"
              onClick={onClose}
              aria-label="Yopish"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Viewer Body */}
        <div
          style={{
            padding: 20,
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: 18,
          }}
        >
          {/* VIDEO PLAYER */}
          {item.kind === 'video' && (
            <div style={{ borderRadius: 14, overflow: 'hidden', background: '#000' }}>
              {ytEmbed ? (
                <iframe
                  src={ytEmbed}
                  title={item.title}
                  style={{ width: '100%', height: 420, border: 'none', display: 'block' }}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                />
              ) : item.videoUrl || item.fileUrl ? (
                <video
                  src={item.videoUrl || item.fileUrl}
                  controls
                  style={{ width: '100%', maxHeight: 440, display: 'block' }}
                />
              ) : (
                <div style={{ padding: 40, textAlign: 'center', color: '#94A3B8' }}>
                  <PlayCircle size={36} style={{ margin: '0 auto 10px' }} />
                  Video manzili topilmadi
                </div>
              )}
            </div>
          )}

          {/* BOOK DETAIL VIEW (ZERO Chrome-blocked PDF iframes!) */}
          {isBook && (
            <div className="space-y-6" data-testid="book-detail-view">
              {/* Hero Overview Card */}
              <div className="grid grid-cols-1 md:grid-cols-[240px_1fr] gap-5 items-start">
                {/* Book Cover */}
                <div
                  className="rounded-2xl overflow-hidden shadow-md border border-slate-200/80 dark:border-slate-800"
                  style={{
                    height: 300,
                    background:
                      LEVEL_GRADIENTS[item.level] || LEVEL_GRADIENTS['Pre-Intermediate'],
                  }}
                >
                  {hasUsableCover ? (
                    <img
                      src={item.cover}
                      alt={item.title}
                      className="w-full h-full object-cover block"
                    />
                  ) : (
                    <div className="h-full p-5 flex flex-col justify-between text-white">
                      <div className="flex items-center justify-between text-[12px] font-bold opacity-90">
                        <span>{item.levelBadge || item.level}</span>
                        <BookOpen size={18} />
                      </div>
                      <div>
                        <div className="text-[19px] font-extrabold leading-snug line-clamp-4">
                          {item.title}
                        </div>
                        <div className="mt-2 text-[12.5px] opacity-85">
                          {item.subject || 'Ingliz tili'}
                        </div>
                      </div>
                      <div className="text-[11.5px] font-semibold opacity-80">
                        {item.fileSize || item.duration || "O'quv qo'llanma"}
                      </div>
                    </div>
                  )}
                </div>

                {/* Metadata + Description + Primary CTAs */}
                <div className="space-y-4">
                  <div className="space-y-2">
                    <div className="flex items-center flex-wrap gap-2 text-[12.5px] text-slate-500 dark:text-slate-400">
                      {item.author && (
                        <span>
                          Yukladi:{' '}
                          <strong className="text-slate-800 dark:text-slate-200">
                            {item.author}
                          </strong>
                        </span>
                      )}
                      {item.fileSize && (
                        <>
                          <span>·</span>
                          <span>Hajmi: {item.fileSize}</span>
                        </>
                      )}
                      {item.fileName && (
                        <>
                          <span>·</span>
                          <span className="truncate max-w-[260px]">{item.fileName}</span>
                        </>
                      )}
                    </div>

                    <p className="text-[14.5px] leading-relaxed text-slate-700 dark:text-slate-300 m-0">
                      {bookAnalysis?.summary_uz ||
                        item.desc ||
                        "Ushbu o'quv qo'llanmani to'liq ekranda ochib o'qish, chizish va asosida test hamda mashqlar yaratish mumkin."}
                    </p>
                  </div>

                  {/* Quick Stats */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3">
                      <div className="text-[11.5px] font-semibold text-slate-500 dark:text-slate-400">
                        Daraja
                      </div>
                      <div className="mt-0.5 text-[14px] font-bold text-slate-900 dark:text-white">
                        {bookAnalysis?.cefr_level || item.levelBadge || item.level}
                      </div>
                    </div>

                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3">
                      <div className="text-[11.5px] font-semibold text-slate-500 dark:text-slate-400">
                        Bo&apos;limlar
                      </div>
                      <div className="mt-0.5 text-[14px] font-bold text-slate-900 dark:text-white tabular-nums">
                        {bookAnalysis?.total_units || item.totalUnits || 12} ta Unit
                      </div>
                    </div>

                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3 col-span-2 sm:col-span-1">
                      <div className="text-[11.5px] font-semibold text-slate-500 dark:text-slate-400">
                        Kimlar uchun
                      </div>
                      <div className="mt-0.5 text-[13px] font-bold text-slate-900 dark:text-white line-clamp-1">
                        {bookAnalysis?.target_audience || "O'quvchilar va ustozlar"}
                      </div>
                    </div>
                  </div>

                  {/* Primary Action Row */}
                  <div className="flex items-center flex-wrap gap-2.5 pt-1">
                    {onOpenClassroomReader && (
                      <button
                        type="button"
                        onClick={() => onOpenClassroomReader(item)}
                        className="inline-flex items-center gap-2 h-11 px-5 rounded-xl bg-[#3730A3] hover:bg-[#312E81] text-white text-[14px] font-semibold shadow-sm transition cursor-pointer"
                      >
                        <Maximize2 size={16} />
                        <span>Kitobni to&apos;liq ekranda o&apos;qish</span>
                      </button>
                    )}

                    {onOpenAiStudio && (
                      <button
                        type="button"
                        onClick={() =>
                          onOpenAiStudio({
                            ...item,
                            compatibleTestTypes: bookAnalysis?.compatible_test_types || null,
                          })
                        }
                        className="inline-flex items-center gap-2 h-11 px-4 rounded-xl border border-indigo-200 dark:border-indigo-500/35 bg-indigo-50/70 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-200 text-[13.5px] font-semibold hover:bg-indigo-100 dark:hover:bg-indigo-500/25 transition cursor-pointer"
                      >
                        <SlidersHorizontal size={15} />
                        <span>Kitobdan test tuzish</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Frozen Book Intelligence Panel (Cached Once in DB) */}
              <div
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 p-5 space-y-4"
                data-testid="book-frozen-analysis"
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    <Layers size={16} className="text-indigo-600 dark:text-indigo-400" />
                    <h4 className="text-[15px] font-bold text-slate-900 dark:text-white">
                      Kitob tahlili va tuzilmasi
                    </h4>
                  </div>
                  {analysisLoading && (
                    <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-indigo-600 dark:text-indigo-300">
                      <Loader2 size={13} className="animate-spin" />
                      Tahlil yuklanmoqda...
                    </span>
                  )}
                </div>

                {bookAnalysis ? (
                  <div className="space-y-4">
                    {/* Compatible vs Incompatible Test Types */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                      <div className="rounded-xl border border-emerald-500/25 bg-emerald-50/60 dark:bg-emerald-500/10 p-3.5 space-y-2">
                        <div className="flex items-center gap-1.5 text-[12.5px] font-bold text-emerald-800 dark:text-emerald-300">
                          <CheckCircle2 size={14} />
                          <span>Mos test va mashq turlari</span>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {(bookAnalysis.compatible_test_types || []).map((fmt, idx) => (
                            <span
                              key={idx}
                              className="rounded-full bg-white/90 dark:bg-emerald-950/60 border border-emerald-500/25 px-2.5 py-0.5 text-[12px] font-semibold text-emerald-800 dark:text-emerald-200"
                            >
                              {fmt}
                            </span>
                          ))}
                        </div>
                      </div>

                      <div className="rounded-xl border border-amber-500/25 bg-amber-50/60 dark:bg-amber-500/10 p-3.5 space-y-2">
                        <div className="flex items-center gap-1.5 text-[12.5px] font-bold text-amber-800 dark:text-amber-300">
                          <AlertTriangle size={14} />
                          <span>Tavsiya etilmaydigan formatlar</span>
                        </div>
                        <div className="space-y-1.5">
                          {(bookAnalysis.incompatible_test_types || []).map((inc, idx) => (
                            <div
                              key={idx}
                              className="text-[12px] text-amber-900 dark:text-amber-200 leading-snug"
                            >
                              <strong>{inc.type}:</strong> {inc.reason}
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* Unit Outline */}
                    {Array.isArray(bookAnalysis.units) && bookAnalysis.units.length > 0 && (
                      <div className="space-y-2">
                        <div className="text-[12.5px] font-bold text-slate-700 dark:text-slate-300">
                          Kitob bo&apos;limlari ({bookAnalysis.units.length} ta)
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                          {bookAnalysis.units.slice(0, 12).map((u, idx) => (
                            <div
                              key={idx}
                              className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#0D1117] px-3 py-2 text-[12.5px]"
                            >
                              <div className="font-bold text-slate-900 dark:text-white truncate">
                                Unit {u.unit_number || idx + 1}: {u.title || `Mavzu ${idx + 1}`}
                              </div>
                              {u.focus && (
                                <div className="text-[11.5px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                  {u.focus}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  !analysisLoading && (
                    <div className="text-[13px] text-slate-500 dark:text-slate-400">
                      Ushbu qo&apos;llanma to&apos;liq ekranda o&apos;qish va test tuzish uchun
                      tayyor.
                    </div>
                  )
                )}
              </div>

              {/* Persisted Teacher Comments Section */}
              <div
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1117] p-5 space-y-4"
                data-testid="book-comments-section"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <MessageSquare size={16} className="text-indigo-600 dark:text-indigo-400" />
                    <h4 className="text-[15px] font-bold text-slate-900 dark:text-white">
                      Ustozlar izohlari ({comments.length})
                    </h4>
                  </div>
                  {commentsLoading && <Loader2 size={14} className="animate-spin text-slate-400" />}
                </div>

                <form onSubmit={handlePostComment} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={commentText}
                    onChange={(e) => setCommentText(e.target.value)}
                    placeholder="Kitob haqida foydali fikr yoki metodik eslatma yozing..."
                    aria-label="Kitobga izoh yozish"
                    className="flex-1 h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161B22] px-3.5 text-[13.5px] text-slate-900 dark:text-white outline-none focus:border-indigo-500"
                  />
                  <button
                    type="submit"
                    disabled={!commentText.trim() || postingComment}
                    className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-[#3730A3] hover:bg-[#312E81] text-white text-[13px] font-semibold disabled:opacity-50 transition cursor-pointer shrink-0"
                  >
                    {postingComment ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <Send size={14} />
                    )}
                    <span>Yuborish</span>
                  </button>
                </form>

                {comments.length === 0 ? (
                  <div className="text-[13px] text-slate-500 dark:text-slate-400 py-2">
                    Hozircha izoh qoldirilmagan. Birinchi bo&apos;lib ushbu darslik haqida fikringizni
                    yozing.
                  </div>
                ) : (
                  <div className="space-y-2.5 max-h-60 overflow-y-auto">
                    {comments.map((c) => (
                      <div
                        key={c.id}
                        className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161B22] px-3.5 py-2.5 space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2 text-[12px]">
                          <span className="inline-flex items-center gap-1.5 font-bold text-slate-900 dark:text-white">
                            <UserCheck size={12} className="text-indigo-600 dark:text-indigo-400" />
                            {c.authorName || "O'qituvchi"}
                          </span>
                          <span className="text-slate-400">{formatCommentDate(c.createdAt)}</span>
                        </div>
                        <p className="text-[13px] text-slate-700 dark:text-slate-300 m-0 leading-relaxed">
                          {c.commentText}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ELECTRONIC TEST (PDF MOCK BUBBLE SHEET OR INTERACTIVE QUIZ) */}
          {isTest && (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: isPdfMock ? 'minmax(0, 1.3fr) minmax(280px, 1fr)' : '1fr',
                gap: 16,
              }}
            >
              {isPdfMock && item.fileUrl && (
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 p-5 flex flex-col items-center justify-center text-center gap-3 min-h-[320px]">
                  {isPdfFile ? (
                    <>
                      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300">
                        <FileText size={26} />
                      </div>
                      <div className="text-[15px] font-bold text-slate-900 dark:text-white">
                        {item.fileName || item.title}
                      </div>
                      <p className="text-[13px] text-slate-500 dark:text-slate-400 max-w-sm m-0">
                        Test PDF faylini yuqori aniqlikdagi o&apos;quvchi oynasida ochib ko&apos;ring
                        va o&apos;ng tomondagi javoblar varaqasini belgilang.
                      </p>
                      {onOpenClassroomReader && (
                        <button
                          type="button"
                          onClick={() => onOpenClassroomReader(item)}
                          className="inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-[#3730A3] hover:bg-[#312E81] text-white text-[13px] font-semibold transition cursor-pointer"
                        >
                          <Maximize2 size={14} />
                          <span>Test faylini to&apos;liq ekranda ochish</span>
                        </button>
                      )}
                    </>
                  ) : (
                    <img
                      src={effectiveFileUrl}
                      alt={item.title}
                      style={{ width: '100%', maxHeight: 520, objectFit: 'contain', borderRadius: 12 }}
                    />
                  )}
                </div>
              )}

              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {isPdfMock ? (
                  <div
                    style={{
                      padding: 14,
                      borderRadius: 12,
                      border: '1px solid var(--border)',
                      background: 'var(--bg-subtle)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                      maxHeight: 460,
                      overflowY: 'auto',
                    }}
                  >
                    <strong style={{ fontSize: 13.5 }}>Javoblar varaqasi</strong>
                    {Array.from({ length: totalQ }).map((_, idx) => {
                      const expected = String(item.answerKey?.[idx] || 'A').toUpperCase();
                      return (
                        <div
                          key={idx}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 8,
                          }}
                        >
                          <span style={{ fontSize: 12.5, fontWeight: 800, width: 28 }}>
                            {idx + 1}.
                          </span>
                          <div style={{ display: 'flex', gap: 6, flex: 1 }}>
                            {['A', 'B', 'C', 'D'].map((letter) => {
                              const picked = answers[idx] === letter;
                              let bg = picked ? '#4F46E5' : 'var(--bg-card)';
                              let color = picked ? '#FFFFFF' : 'var(--text-main)';
                              if (checked) {
                                if (letter === expected) {
                                  bg = '#10B981';
                                  color = '#FFFFFF';
                                } else if (picked && letter !== expected) {
                                  bg = '#EF4444';
                                  color = '#FFFFFF';
                                }
                              }
                              return (
                                <button
                                  key={letter}
                                  type="button"
                                  disabled={checked}
                                  onClick={() => setAnswers((p) => ({ ...p, [idx]: letter }))}
                                  style={{
                                    flex: 1,
                                    height: 30,
                                    borderRadius: 8,
                                    border: '1px solid var(--border)',
                                    background: bg,
                                    color,
                                    fontWeight: 800,
                                    fontSize: 12,
                                    cursor: checked ? 'default' : 'pointer',
                                  }}
                                >
                                  {letter}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : quizQuestions.length > 0 ? (
                  quizQuestions.map((q, qIdx) => (
                    <div
                      key={qIdx}
                      style={{
                        padding: 14,
                        borderRadius: 12,
                        border: '1px solid var(--border)',
                        background: 'var(--bg-subtle)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 8,
                      }}
                    >
                      <div style={{ fontWeight: 800, fontSize: 14, color: 'var(--text-main)' }}>
                        {qIdx + 1}. {q.question}
                      </div>
                      {q.formula && (
                        <div
                          style={{
                            padding: '6px 10px',
                            borderRadius: 8,
                            background: 'rgba(79,70,229,0.1)',
                            color: '#4F46E5',
                            fontFamily: 'monospace',
                            fontSize: 13,
                            fontWeight: 700,
                            alignSelf: 'flex-start',
                          }}
                        >
                          {q.formula}
                        </div>
                      )}
                      {q.imageUrl && (
                        <img
                          src={q.imageUrl}
                          alt={`Savol ${qIdx + 1}`}
                          style={{
                            maxHeight: 180,
                            borderRadius: 10,
                            objectFit: 'contain',
                            alignSelf: 'flex-start',
                          }}
                        />
                      )}
                      <div
                        style={{
                          display: 'grid',
                          gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
                          gap: 8,
                        }}
                      >
                        {(q.options || []).map((opt, oIdx) => {
                          const picked = answers[qIdx] === oIdx;
                          const isCorrect = Number(q.correctIndex) === oIdx;
                          let borderColor = picked ? '#4F46E5' : 'var(--border)';
                          let bg = picked ? 'rgba(79,70,229,0.12)' : 'var(--bg-card)';
                          if (checked) {
                            if (isCorrect) {
                              borderColor = '#10B981';
                              bg = 'rgba(16,185,129,0.15)';
                            } else if (picked && !isCorrect) {
                              borderColor = '#EF4444';
                              bg = 'rgba(239,68,68,0.14)';
                            }
                          }
                          return (
                            <button
                              key={oIdx}
                              type="button"
                              disabled={checked}
                              onClick={() => setAnswers((p) => ({ ...p, [qIdx]: oIdx }))}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: 8,
                                padding: '9px 12px',
                                borderRadius: 10,
                                border: `1.5px solid ${borderColor}`,
                                background: bg,
                                color: 'var(--text-main)',
                                textAlign: 'left',
                                fontSize: 13,
                                fontWeight: 700,
                                cursor: checked ? 'default' : 'pointer',
                              }}
                            >
                              <span>
                                {String.fromCharCode(65 + oIdx)}) {opt}
                              </span>
                              {checked && isCorrect && <CheckCircle2 size={15} color="#10B981" />}
                              {checked && picked && !isCorrect && (
                                <XCircle size={15} color="#EF4444" />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="page-subtitle">Ushbu testda savollar mavjud emas.</div>
                )}

                {totalQ > 0 && (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      gap: 10,
                    }}
                  >
                    {!checked ? (
                      <button
                        type="button"
                        className="btn btn-indigo"
                        onClick={() => setChecked(true)}
                      >
                        <CheckCircle2 size={16} />
                        <span>Javoblarni tekshirish</span>
                      </button>
                    ) : (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                        <span
                          className={`fin-capsule ${
                            scoreInfo.pct >= passScore ? 'fin-paid' : 'fin-unpaid'
                          }`}
                          style={{ fontSize: 13.5 }}
                        >
                          Natija: {scoreInfo.correct} / {totalQ} · {scoreInfo.pct}%
                        </span>
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          onClick={() => {
                            setAnswers({});
                            setChecked(false);
                            setAiFeedback('');
                          }}
                        >
                          Qayta ishlash
                        </button>
                        <button
                          type="button"
                          className="btn btn-indigo btn-sm"
                          disabled={aiLoading}
                          onClick={handleRequestAiAnalysis}
                        >
                          {aiLoading ? (
                            <Loader2 size={14} className="animate-spin" />
                          ) : (
                            <ClipboardCheck size={14} />
                          )}
                          <span>Xatolarni tahlil qilish</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {aiFeedback && (
                  <div
                    style={{
                      padding: 14,
                      borderRadius: 12,
                      border: '1px solid rgba(99,102,241,0.35)',
                      background: 'rgba(99,102,241,0.08)',
                      fontSize: 13.5,
                      lineHeight: 1.6,
                      whiteSpace: 'pre-line',
                      color: 'var(--text-main)',
                    }}
                  >
                    {aiFeedback}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Description Footer for Video / Test */}
          {item.desc && !isBook && (
            <p className="page-subtitle" style={{ margin: 0, lineHeight: 1.55 }}>
              {item.desc}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
