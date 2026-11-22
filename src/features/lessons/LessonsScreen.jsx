import React, { useState, useRef } from 'react';
import { usePlatform } from '../platform/PlatformContext';
import { uploadPlatformFile } from '../../services/nvidiaAiService';
import {
  BookOpen,
  Video,
  FileCheck2,
  Sparkles,
  Plus,
  Search,
  ThumbsUp,
  Eye,
  Download,
  MonitorPlay,
  ArrowLeft,
  X,
  UserCheck,
  Clock,
  Star,
  Upload,
  Loader2,
  FolderOpen,
  Link as LinkIcon,
  Trash2,
  CheckCircle2,
  FileText,
} from 'lucide-react';

const LEVELS_ORDER = [
  'Beginner',
  'Elementary',
  'Pre-Intermediate',
  'Intermediate',
  'Upper-Intermediate',
  'IELTS',
];

const LEVEL_TITLES = {
  Beginner: 'Beginner (A1)',
  Elementary: 'Elementary (A2)',
  'Pre-Intermediate': 'Pre-Intermediate (B1)',
  Intermediate: 'Intermediate (B2)',
  'Upper-Intermediate': 'Upper-Intermediate (C1)',
  IELTS: 'IELTS Academic',
};

const LEVEL_COLORS = {
  Beginner: { bg: 'linear-gradient(135deg, #0EA5E9 0%, #2563EB 100%)', tag: 'A1' },
  Elementary: { bg: 'linear-gradient(135deg, #10B981 0%, #059669 100%)', tag: 'A2' },
  'Pre-Intermediate': { bg: 'linear-gradient(135deg, #6366F1 0%, #4338CA 100%)', tag: 'B1' },
  Intermediate: { bg: 'linear-gradient(135deg, #8B5CF6 0%, #6D28D9 100%)', tag: 'B2' },
  'Upper-Intermediate': { bg: 'linear-gradient(135deg, #EC4899 0%, #BE185D 100%)', tag: 'C1' },
  IELTS: { bg: 'linear-gradient(135deg, #F59E0B 0%, #B45309 100%)', tag: 'IELTS' },
};

function isUsableCoverUrl(url) {
  const s = String(url || '').trim();
  if (!s) return false;
  if (s.includes('images.unsplash.com')) return false;
  return s.startsWith('/uploads/') || s.startsWith('data:image/') || s.startsWith('http');
}

function getYouTubeEmbedUrl(url) {
  const raw = String(url || '').trim();
  if (!raw) return '';
  const m = raw.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/)([a-zA-Z0-9_-]{11})/);
  return m ? `https://www.youtube.com/embed/${m[1]}` : '';
}

function MaterialCover({ item, height = 160 }) {
  const palette = LEVEL_COLORS[item?.level] || LEVEL_COLORS['Pre-Intermediate'];
  if (isUsableCoverUrl(item?.cover)) {
    return (
      <img
        src={item.cover}
        alt={item.title || 'Material'}
        style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
        loading="lazy"
      />
    );
  }
  const KindIcon =
    item?.kind === 'video' ? Video : item?.kind === 'test' ? FileCheck2 : BookOpen;
  return (
    <div
      style={{
        width: '100%',
        height: height === '100%' ? '100%' : height,
        background: palette.bg,
        color: '#FFFFFF',
        padding: 16,
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        position: 'relative',
        overflow: 'hidden',
      }}
    >
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          right: -18,
          bottom: -18,
          opacity: 0.14,
          transform: 'rotate(-12deg)',
        }}
      >
        <KindIcon size={96} strokeWidth={1.6} />
      </div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, position: 'relative', zIndex: 1 }}>
        <span
          style={{
            fontSize: 10.5,
            fontWeight: 800,
            letterSpacing: '0.06em',
            padding: '3px 8px',
            borderRadius: 6,
            background: 'rgba(255,255,255,0.2)',
            backdropFilter: 'blur(4px)',
          }}
        >
          {palette.tag}
        </span>
        {item?.isPrimary && (
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 3,
              fontSize: 10.5,
              fontWeight: 800,
              padding: '3px 7px',
              borderRadius: 6,
              background: '#FBBF24',
              color: '#1E1B4B',
            }}
          >
            <Star size={10} fill="currentColor" />
            Asosiy
          </span>
        )}
      </div>
      <div style={{ position: 'relative', zIndex: 1 }}>
        <div style={{ fontSize: 14, fontWeight: 800, lineHeight: 1.3, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
          {item?.title || "O'quv materiali"}
        </div>
        <div style={{ fontSize: 11, opacity: 0.85, marginTop: 4, fontWeight: 600 }}>
          {item?.fileName || item?.duration || LEVEL_TITLES[item?.level] || item?.level}
        </div>
      </div>
    </div>
  );
}

function emptyQuestion() {
  return {
    question: '',
    options: ['', '', '', ''],
    correctIndex: 0,
  };
}

export default function LessonsScreen() {
  const {
    teacher,
    libraryMaterials,
    createLibraryMaterial,
    setLibraryMaterialPrimary,
    likeLibraryMaterial,
    deleteLibraryMaterial,
    selectedBookId,
    setSelectedBookId,
    openPresentationMode,
    showToast,
  } = usePlatform();

  const [libraryTopCategory, setLibraryTopCategory] = useState('all');
  const [libraryLevelFilter, setLibraryLevelFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeAudioTrackIdx, setActiveAudioTrackIdx] = useState(0);
  const [isAudioPlaying, setIsAudioPlaying] = useState(false);
  const [audioSpeed, setAudioSpeed] = useState('1.0x');

  const communityMaterials = Array.isArray(libraryMaterials) ? libraryMaterials : [];
  const [selectedCustomMaterial, setSelectedCustomMaterial] = useState(null);
  const [primaryTogglingId, setPrimaryTogglingId] = useState('');

  // Interactive test preview state in modal
  const [quizAnswers, setQuizAnswers] = useState({});
  const [quizChecked, setQuizChecked] = useState(false);

  // Upload modal state
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
  const [isSubmittingUpload, setIsSubmittingUpload] = useState(false);
  const [isUploadingFile, setIsUploadingFile] = useState(false);
  const [isUploadingCover, setIsUploadingCover] = useState(false);
  const [videoInputMode, setVideoInputMode] = useState('upload'); // 'upload' | 'url'
  const [uploadForm, setUploadForm] = useState({
    kind: 'book',
    title: '',
    level: 'Pre-Intermediate',
    desc: '',
    pagesOrDuration: '',
    fileUrl: '',
    fileName: '',
    fileSize: '',
    videoUrl: '',
    cover: '',
    isPrimary: false,
    quizQuestions: [emptyQuestion()],
  });

  const mainFileInputRef = useRef(null);
  const coverFileInputRef = useRef(null);

  const resetUploadForm = () => {
    setVideoInputMode('upload');
    setUploadForm({
      kind: 'book',
      title: '',
      level: libraryLevelFilter !== 'all' ? libraryLevelFilter : 'Pre-Intermediate',
      desc: '',
      pagesOrDuration: '',
      fileUrl: '',
      fileName: '',
      fileSize: '',
      videoUrl: '',
      cover: '',
      isPrimary: false,
      quizQuestions: [emptyQuestion()],
    });
  };

  const openMaterialDetail = (item) => {
    setQuizAnswers({});
    setQuizChecked(false);
    setSelectedCustomMaterial(item);
  };

  const handleTogglePrimary = async (e, item) => {
    if (e) e.stopPropagation();
    if (!item?.id || primaryTogglingId) return;
    const nextVal = !item.isPrimary;
    setPrimaryTogglingId(item.id);
    try {
      const ok = await setLibraryMaterialPrimary(item.id, nextVal);
      if (ok && selectedCustomMaterial && selectedCustomMaterial.id === item.id) {
        setSelectedCustomMaterial((prev) => (prev ? { ...prev, isPrimary: nextVal } : null));
      }
    } finally {
      setPrimaryTogglingId('');
    }
  };

  const handleLikeMaterial = async (e, id) => {
    e.stopPropagation();
    const ok = await likeLibraryMaterial(id);
    if (ok && selectedCustomMaterial && selectedCustomMaterial.id === id) {
      setSelectedCustomMaterial((prev) => (prev ? { ...prev, likes: (prev.likes || 0) + 1 } : null));
    }
  };

  const handleDeleteMaterial = async (id) => {
    const ok = await deleteLibraryMaterial(id);
    if (ok) {
      setSelectedCustomMaterial(null);
    }
  };

  const handleMainFileSelect = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    const sizeLabel =
      file.size >= 1024 * 1024
        ? `${(file.size / (1024 * 1024)).toFixed(1)} MB`
        : `${Math.max(1, Math.round(file.size / 1024))} KB`;

    setIsUploadingFile(true);
    try {
      const uploaded = await uploadPlatformFile(file, {
        fileName: file.name,
        mimeType: file.type,
      });
      setUploadForm((prev) => ({
        ...prev,
        fileUrl: uploaded.url,
        videoUrl: prev.kind === 'video' ? uploaded.url : prev.videoUrl,
        fileName: file.name,
        fileSize: sizeLabel,
        title: prev.title || file.name.replace(/\.[^.]+$/, ''),
        pagesOrDuration: prev.pagesOrDuration || sizeLabel,
      }));
    } catch {
      showToast("Fayl yuklanmadi, qayta urinib ko'ring", 'error');
    } finally {
      setIsUploadingFile(false);
    }
  };

  const handleCoverSelect = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    setIsUploadingCover(true);
    try {
      const uploaded = await uploadPlatformFile(file, {
        fileName: file.name,
        mimeType: file.type,
      });
      setUploadForm((prev) => ({ ...prev, cover: uploaded.url }));
    } catch {
      showToast("Muqova yuklanmadi, qayta urinib ko'ring", 'error');
    } finally {
      setIsUploadingCover(false);
    }
  };

  const handleUploadSubmit = async (e) => {
    e.preventDefault();
    const cleanTitle = uploadForm.title.trim();
    const cleanDesc = uploadForm.desc.trim();
    if (!cleanTitle) {
      showToast('Material nomini kiriting', 'error');
      return;
    }

    const validQuizQuestions =
      uploadForm.kind === 'test'
        ? uploadForm.quizQuestions
            .filter((q) => q.question.trim() && q.options.some((o) => o.trim()))
            .map((q) => ({
              question: q.question.trim(),
              options: q.options.map((o) => o.trim()).filter(Boolean),
              correctIndex: Math.max(0, Number(q.correctIndex) || 0),
            }))
        : [];

    const resolvedDuration =
      uploadForm.pagesOrDuration.trim() ||
      (uploadForm.kind === 'test' && validQuizQuestions.length > 0
        ? `${validQuizQuestions.length} ta savol`
        : uploadForm.fileSize || (uploadForm.kind === 'video' ? 'Video dars' : 'Fayl'));

    setIsSubmittingUpload(true);
    try {
      const created = await createLibraryMaterial({
        kind: uploadForm.kind,
        source: 'teacher',
        title: cleanTitle,
        level: uploadForm.level,
        levelBadge: LEVEL_TITLES[uploadForm.level] || uploadForm.level,
        author: teacher?.name || "O'qituvchi",
        authorRole: 'Ustoz tavsiyasi',
        duration: resolvedDuration,
        pagesCount: uploadForm.kind === 'test' ? validQuizQuestions.length : 24,
        cover: uploadForm.cover || '',
        fileUrl: uploadForm.kind === 'video' ? uploadForm.videoUrl || uploadForm.fileUrl : uploadForm.fileUrl,
        fileName: uploadForm.fileName,
        fileSize: uploadForm.fileSize,
        videoUrl: uploadForm.kind === 'video' ? uploadForm.videoUrl || uploadForm.fileUrl : '',
        quizQuestions: validQuizQuestions,
        isPrimary: Boolean(uploadForm.isPrimary),
        desc:
          cleanDesc ||
          "Ustoz tomonidan dars samaradorligini oshirish uchun yuklangan maxsus o'quv materiali.",
        isRecommended: true,
      });

      if (created) {
        setIsUploadModalOpen(false);
        resetUploadForm();
      }
    } finally {
      setIsSubmittingUpload(false);
    }
  };

  // Detailed view for Center Book
  if (selectedBookId) {
    const book = communityMaterials.find((b) => b.id === selectedBookId);
    if (!book) {
      setSelectedBookId(null);
      return null;
    }
    const tracksList = Array.isArray(book.tracks) ? book.tracks : [];
    const activeTrack = tracksList[activeAudioTrackIdx] || tracksList[0] || {
      code: '01',
      title: book.title,
      dur: book.duration || 'PDF',
    };
    const speeds = ['0.75x', '1.0x', '1.25x', '1.5x'];

    return (
      <section className="screen-view active" id="screen-lessons">
        <div className="lib-book-details-shell">
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 12,
              marginBottom: 16,
            }}
          >
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => setSelectedBookId(null)}
            >
              <ArrowLeft size={16} />
              <span>Kutubxonaga qaytish</span>
            </button>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className={`btn btn-sm ${book.isPrimary ? 'btn-indigo' : 'btn-outline'}`}
                disabled={primaryTogglingId === book.id}
                onClick={(e) => handleTogglePrimary(e, book)}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
              >
                {primaryTogglingId === book.id ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <Star size={14} fill={book.isPrimary ? 'currentColor' : 'none'} />
                )}
                <span>{book.isPrimary ? 'Asosiy darslik' : 'Asosiy qilib belgilash'}</span>
              </button>
              <span className="fin-capsule fin-shield">
                {book.levelBadge || LEVEL_TITLES[book.level] || book.level}
              </span>
            </div>
          </div>

          <div className="lib-details-hero-grid">
            <div className="lib-details-cover-large" style={{ overflow: 'hidden', borderRadius: 16 }}>
              <MaterialCover item={book} height="100%" />
            </div>

            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: 16,
              }}
            >
              <div>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    flexWrap: 'wrap',
                    marginBottom: 8,
                  }}
                >
                  <span className="fin-capsule fin-paid">{book.levelBadge || book.level}</span>
                  <span className="fin-capsule fin-shield">
                    {book.fileName || book.duration || `${book.pagesCount || 24} sahifa`}
                  </span>
                </div>
                <h2
                  style={{
                    fontSize: 22,
                    fontWeight: 800,
                    lineHeight: 1.28,
                    color: 'var(--text-main)',
                  }}
                >
                  {book.title}
                </h2>
                <div style={{ fontSize: 13.5, fontWeight: 700, color: '#4F46E5', marginTop: 4 }}>
                  Muallif: {book.author}
                </div>
                <p
                  className="page-subtitle"
                  style={{ marginTop: 10, fontSize: 13.5, lineHeight: 1.55 }}
                >
                  {book.desc}
                </p>
              </div>

              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: 10,
                  paddingTop: 12,
                  borderTop: '1px solid var(--border)',
                }}
              >
                <button
                  type="button"
                  className="btn btn-indigo"
                  onClick={() => openPresentationMode(book.id)}
                >
                  <MonitorPlay size={17} />
                  <span>O&apos;qish / TV Ekranga Chiqarish</span>
                </button>
                {book.fileUrl ? (
                  <a
                    href={book.fileUrl}
                    download={book.fileName || book.title}
                    target="_blank"
                    rel="noreferrer"
                    className="btn btn-outline"
                    style={{ textDecoration: 'none' }}
                  >
                    <Download size={16} />
                    <span>Yuklab olish {book.fileSize ? `(${book.fileSize})` : ''}</span>
                  </a>
                ) : (
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => openPresentationMode(book.id)}
                  >
                    <BookOpen size={16} />
                    <span>Ko&apos;rish</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {book.teachersGuide && (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
                gap: 18,
                marginBottom: 18,
              }}
            >
              <div className="card-box">
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: 12,
                  }}
                >
                  <div>
                    <div className="chart-card-title">
                      Teacher&apos;s Book (Metodik Qo&apos;llanma)
                    </div>
                    <div className="page-subtitle">
                      Dars bosqichlari va mashq javoblari
                    </div>
                  </div>
                  <span className="fin-capsule fin-shield">{book.teachersGuide.duration}</span>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 12 }}>
                  {(book.teachersGuide.steps || []).map((st, idx) => (
                    <div
                      key={idx}
                      style={{
                        padding: '10px 12px',
                        borderRadius: 10,
                        background: 'var(--bg-subtle)',
                        border: '1px solid var(--border)',
                        fontSize: 13,
                        fontWeight: 600,
                      }}
                    >
                      {st}
                    </div>
                  ))}
                </div>
                {book.teachersGuide.answers && (
                  <div
                    style={{
                      padding: '11px 14px',
                      borderRadius: 10,
                      background: 'rgba(16,185,129,0.1)',
                      border: '1px solid rgba(16,185,129,0.3)',
                      fontSize: 12.5,
                      fontWeight: 700,
                      color: '#059669',
                    }}
                  >
                    Mashq javoblari: {book.teachersGuide.answers}
                  </div>
                )}
              </div>

              {Array.isArray(book.worksheets) && book.worksheets.length > 0 && (
                <div className="card-box">
                  <div className="chart-card-title" style={{ marginBottom: 4 }}>
                    Qo&apos;shimcha Test va Tarqatma Materiallar
                  </div>
                  <div className="page-subtitle" style={{ marginBottom: 12 }}>
                    Darsda tarqatish uchun tayyor mashqlar
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    {book.worksheets.map((ws) => (
                      <div
                        key={ws.title}
                        style={{
                          padding: '12px 14px',
                          borderRadius: 12,
                          background: 'var(--bg-subtle)',
                          border: '1px solid var(--border)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 10,
                        }}
                      >
                        <div>
                          <div style={{ fontWeight: 800, fontSize: 13.5 }}>{ws.title}</div>
                          <div className="page-subtitle">{ws.pages}</div>
                        </div>
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          onClick={() => window.print()}
                        >
                          Chop etish
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {tracksList.length > 0 && (
            <div className="lib-sticky-audio-dock">
              <div style={{ display: 'flex', alignItems: 'center', gap: 14, minWidth: 240 }}>
                <button
                  type="button"
                  className="btn btn-indigo"
                  style={{ width: 44, height: 44, borderRadius: '50%', padding: 0 }}
                  onClick={() => setIsAudioPlaying((prev) => !prev)}
                >
                  {isAudioPlaying ? '❚❚' : '▶'}
                </button>
                <div>
                  <div style={{ fontSize: 13.5, fontWeight: 800, color: 'var(--text-main)' }}>
                    {activeTrack.code} — {activeTrack.title}
                  </div>
                  <div className="page-subtitle">
                    {isAudioPlaying
                      ? `Ijro etilmoqda • ${activeTrack.dur}`
                      : `Audio pleer • Davomiyligi: ${activeTrack.dur}`}
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                {tracksList.map((t, idx) => (
                  <button
                    key={t.code || idx}
                    type="button"
                    onClick={() => {
                      setActiveAudioTrackIdx(idx);
                      setIsAudioPlaying(true);
                    }}
                    className={`day-pill-btn ${idx === activeAudioTrackIdx ? 'active' : ''}`}
                  >
                    {t.code || idx + 1}
                  </button>
                ))}
              </div>

              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() =>
                  setAudioSpeed(speeds[(speeds.indexOf(audioSpeed) + 1) % speeds.length])
                }
              >
                {audioSpeed}
              </button>
            </div>
          )}
        </div>
      </section>
    );
  }

  // Filter logic for unified library
  const q = searchQuery.trim().toLowerCase();
  const matchesLevel = (lvl) => libraryLevelFilter === 'all' || lvl === libraryLevelFilter;
  const matchesQuery = (item) =>
    !q ||
    (item.title || '').toLowerCase().includes(q) ||
    (item.author || '').toLowerCase().includes(q) ||
    (item.desc || '').toLowerCase().includes(q);

  const sortPrimaryFirst = (list) =>
    [...list].sort((a, b) => Number(Boolean(b.isPrimary)) - Number(Boolean(a.isPrimary)));

  const filteredCenterBooks = sortPrimaryFirst(
    communityMaterials.filter((b) => b.kind === 'book' && matchesLevel(b.level) && matchesQuery(b))
  );
  const filteredVideos = sortPrimaryFirst(
    communityMaterials.filter((m) => m.kind === 'video' && matchesLevel(m.level) && matchesQuery(m))
  );
  const filteredTests = sortPrimaryFirst(
    communityMaterials.filter((m) => m.kind === 'test' && matchesLevel(m.level) && matchesQuery(m))
  );
  const filteredTeacherRecs = sortPrimaryFirst(
    communityMaterials.filter(
      (m) => (m.source === 'teacher' || m.isRecommended) && matchesLevel(m.level) && matchesQuery(m)
    )
  );

  const showCenterBooks = libraryTopCategory === 'all' || libraryTopCategory === 'center_books';
  const showTeacherRecs = libraryTopCategory === 'all' || libraryTopCategory === 'teacher_recs';

  return (
    <section className="screen-view active" id="screen-lessons">
      {/* Top Action & Filter Bar */}
      <div
        className="card-box"
        style={{
          marginBottom: 16,
          padding: '14px 16px',
          display: 'flex',
          flexDirection: 'column',
          gap: 14,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 12,
          }}
        >
          <div className="lib-sliding-tabs" style={{ flexWrap: 'wrap' }}>
            {[
              { id: 'all', label: 'Barchasi' },
              { id: 'center_books', label: 'Kitoblar' },
              { id: 'videos', label: 'Video darslar' },
              { id: 'tests', label: 'Testlar va Mock' },
              { id: 'teacher_recs', label: 'Asosiy va Tavsiyalar' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                id={`lib-cat-${t.id}`}
                onClick={() => setLibraryTopCategory(t.id)}
                className={`lib-tab-btn ${libraryTopCategory === t.id ? 'active' : ''}`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <div className="header-search-box" style={{ width: 240 }}>
              <Search size={15} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Kitob, test yoki video..."
              />
            </div>

            <button
              type="button"
              id="btnOpenUploadMaterialModal"
              className="btn btn-indigo btn-sm"
              onClick={() => {
                resetUploadForm();
                setIsUploadModalOpen(true);
              }}
            >
              <Plus size={16} />
              <span>Material yuklash</span>
            </button>
          </div>
        </div>

        {/* CEFR Level Folders Strip */}
        <div
          style={{
            paddingTop: 12,
            borderTop: '1px solid var(--border)',
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text-main)' }}>
              Darajalar bo&apos;yicha papkalar (o&apos;quvchilar o&apos;z darajasini asosiy ko&apos;radi, oldingi darajalar ham ochiq qoladi)
            </span>
            {libraryLevelFilter !== 'all' && (
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => setLibraryLevelFilter('all')}
              >
                Barcha darajalar
              </button>
            )}
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))',
              gap: 10,
            }}
          >
            {LEVELS_ORDER.map((lvl) => {
              const lvlItems = communityMaterials.filter((m) => m.level === lvl);
              const primaryCnt = lvlItems.filter((m) => m.isPrimary).length;
              const isActive = libraryLevelFilter === lvl;
              const palette = LEVEL_COLORS[lvl] || LEVEL_COLORS['Pre-Intermediate'];
              return (
                <button
                  key={lvl}
                  type="button"
                  id={`lib-level-folder-${lvl.toLowerCase().replace(/\s+/g, '-')}`}
                  onClick={() => setLibraryLevelFilter(isActive ? 'all' : lvl)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    padding: '10px 12px',
                    borderRadius: 12,
                    border: isActive ? '1.5px solid #4F46E5' : '1px solid var(--border)',
                    background: isActive ? 'rgba(79, 70, 229, 0.08)' : 'var(--bg-subtle)',
                    textAlign: 'left',
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                  }}
                >
                  <span
                    style={{
                      width: 34,
                      height: 34,
                      borderRadius: 10,
                      background: palette.bg,
                      color: '#FFFFFF',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <FolderOpen size={17} strokeWidth={2.2} />
                  </span>
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: 12.5,
                        fontWeight: 800,
                        color: 'var(--text-main)',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {lvl}
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
                      {lvlItems.length} ta {primaryCnt > 0 ? `• ${primaryCnt} asosiy` : ''}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* 1. ASOSIY VA TAVSIYALAR */}
      {showTeacherRecs && (filteredTeacherRecs.length > 0 || libraryTopCategory === 'teacher_recs') && (
        <div className="lib-level-shelf-block" style={{ marginBottom: 22 }}>
          <div className="lib-shelf-header">
            <div className="lib-shelf-title">
              <Sparkles size={17} style={{ color: '#4F46E5' }} />
              <span>Ustozlar materiallari va asosiy qo&apos;llanmalar</span>
            </div>
            <span className="page-subtitle">{filteredTeacherRecs.length} ta material</span>
          </div>

          {filteredTeacherRecs.length === 0 ? (
            <div className="card-box" style={{ padding: '24px 18px', textAlign: 'center', color: 'var(--text-muted)' }}>
              Hozircha yuklangan materiallar yo&apos;q. «Material yuklash» tugmasi orqali kitob, video yoki test qo&apos;shing.
            </div>
          ) : (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))',
                gap: 14,
              }}
            >
              {filteredTeacherRecs.map((item) => (
                <div
                  key={item.id}
                  className="card-box"
                  style={{
                    padding: 15,
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: 12,
                    cursor: 'pointer',
                    borderColor: item.isPrimary ? 'rgba(245, 158, 11, 0.55)' : undefined,
                  }}
                  onClick={() => openMaterialDetail(item)}
                >
                  <div>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 6,
                        marginBottom: 10,
                        flexWrap: 'wrap',
                      }}
                    >
                      <span className="fin-capsule fin-shield" style={{ fontSize: 11.5 }}>
                        {item.kind === 'video' ? (
                          <>
                            <Video size={12} style={{ marginRight: 4 }} />
                            Video dars
                          </>
                        ) : item.kind === 'test' ? (
                          <>
                            <FileCheck2 size={12} style={{ marginRight: 4 }} />
                            Test / Mock
                          </>
                        ) : (
                          <>
                            <BookOpen size={12} style={{ marginRight: 4 }} />
                            Kitob
                          </>
                        )}
                      </span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        {item.isPrimary && (
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 3,
                              fontSize: 11,
                              fontWeight: 800,
                              padding: '2px 8px',
                              borderRadius: 6,
                              background: 'rgba(245, 158, 11, 0.16)',
                              color: '#B45309',
                            }}
                          >
                            <Star size={11} fill="currentColor" />
                            Asosiy
                          </span>
                        )}
                        <span className="fin-capsule fin-paid" style={{ fontSize: 11.5 }}>
                          {item.levelBadge || item.level}
                        </span>
                      </div>
                    </div>

                    <div
                      style={{
                        fontSize: 15.5,
                        fontWeight: 800,
                        color: 'var(--text-main)',
                        lineHeight: 1.35,
                      }}
                    >
                      {item.title}
                    </div>
                    <p
                      className="page-subtitle"
                      style={{
                        marginTop: 6,
                        fontSize: 12.5,
                        lineHeight: 1.5,
                        display: '-webkit-box',
                        WebkitLineClamp: 2,
                        WebkitBoxOrient: 'vertical',
                        overflow: 'hidden',
                      }}
                    >
                      {item.desc}
                    </p>
                  </div>

                  <div
                    style={{
                      paddingTop: 10,
                      borderTop: '1px solid var(--border)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                      <UserCheck size={14} style={{ color: '#4F46E5', flexShrink: 0 }} />
                      <div style={{ minWidth: 0 }}>
                        <div
                          style={{
                            fontSize: 12.5,
                            fontWeight: 800,
                            color: 'var(--text-main)',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {item.author}
                        </div>
                        <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                          {item.fileName || item.duration}
                        </div>
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        disabled={primaryTogglingId === item.id}
                        onClick={(e) => handleTogglePrimary(e, item)}
                        title={item.isPrimary ? 'Asosiydan olib tashlash' : 'Asosiy qilib belgilash'}
                        style={{
                          color: item.isPrimary ? '#D97706' : undefined,
                          borderColor: item.isPrimary ? 'rgba(245, 158, 11, 0.5)' : undefined,
                        }}
                      >
                        {primaryTogglingId === item.id ? (
                          <Loader2 size={13} className="animate-spin" />
                        ) : (
                          <Star size={13} fill={item.isPrimary ? 'currentColor' : 'none'} />
                        )}
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        onClick={(e) => handleLikeMaterial(e, item.id)}
                        title="Foydali"
                      >
                        <ThumbsUp size={13} />
                        <span>{item.likes || 0}</span>
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 2. VIDEO DARSLAR */}
      {(libraryTopCategory === 'videos' || (libraryTopCategory === 'all' && filteredVideos.length > 0)) && (
        <div className="lib-level-shelf-block" style={{ marginBottom: 22 }}>
          <div className="lib-shelf-header">
            <div className="lib-shelf-title">
              <Video size={17} style={{ color: '#4F46E5' }} />
              <span>Video darslar</span>
            </div>
            <span className="page-subtitle">{filteredVideos.length} ta video</span>
          </div>

          {filteredVideos.length === 0 ? (
            <div className="card-box" style={{ padding: '24px 18px', textAlign: 'center', color: 'var(--text-muted)' }}>
              Hozircha video darslar yuklanmagan. «Material yuklash» orqali video fayl yoki havola qo&apos;shing.
            </div>
          ) : (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))',
                gap: 14,
              }}
            >
              {filteredVideos.map((vid) => (
                <div
                  key={vid.id}
                  className="card-box"
                  style={{ padding: 14, cursor: 'pointer' }}
                  onClick={() => openMaterialDetail(vid)}
                >
                  <div
                    style={{
                      position: 'relative',
                      height: 150,
                      borderRadius: 12,
                      overflow: 'hidden',
                      marginBottom: 12,
                    }}
                  >
                    <MaterialCover item={vid} height={150} />
                    <span
                      className="fin-capsule fin-shield"
                      style={{ position: 'absolute', bottom: 8, right: 8, background: 'rgba(15,23,42,0.75)', color: '#FFF', borderColor: 'transparent' }}
                    >
                      <Clock size={12} style={{ marginRight: 4 }} />
                      {vid.duration || 'Video'}
                    </span>
                  </div>
                  <div style={{ fontWeight: 800, fontSize: 15, color: 'var(--text-main)' }}>
                    {vid.title}
                  </div>
                  <div className="page-subtitle" style={{ marginTop: 4 }}>
                    {vid.author} • {vid.levelBadge || vid.level}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 3. TESTLAR VA MOCK */}
      {(libraryTopCategory === 'tests' || (libraryTopCategory === 'all' && filteredTests.length > 0)) && (
        <div className="lib-level-shelf-block" style={{ marginBottom: 22 }}>
          <div className="lib-shelf-header">
            <div className="lib-shelf-title">
              <FileCheck2 size={17} style={{ color: '#4F46E5' }} />
              <span>Testlar va Mock to&apos;plamlar</span>
            </div>
            <span className="page-subtitle">{filteredTests.length} ta test</span>
          </div>

          {filteredTests.length === 0 ? (
            <div className="card-box" style={{ padding: '24px 18px', textAlign: 'center', color: 'var(--text-muted)' }}>
              Hozircha testlar yuklanmagan. «Material yuklash» orqali test savollari tuzing yoki fayl yuklang.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {filteredTests.map((tst) => {
                const qCount = Array.isArray(tst.quizQuestions) ? tst.quizQuestions.length : 0;
                return (
                  <div
                    key={tst.id}
                    className="card-box"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      gap: 14,
                      padding: '14px 16px',
                      cursor: 'pointer',
                    }}
                    onClick={() => openMaterialDetail(tst)}
                  >
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4, flexWrap: 'wrap' }}>
                        <span className="fin-capsule fin-paid">{tst.levelBadge || tst.level}</span>
                        <span className="fin-capsule fin-shield">
                          {qCount > 0 ? `${qCount} ta interaktiv savol` : tst.duration || 'Test'}
                        </span>
                        {tst.isPrimary && (
                          <span style={{ fontSize: 11, fontWeight: 800, color: '#D97706', display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                            <Star size={12} fill="currentColor" /> Asosiy
                          </span>
                        )}
                      </div>
                      <div style={{ fontWeight: 800, fontSize: 15, color: 'var(--text-main)' }}>
                        {tst.title}
                      </div>
                      <div className="page-subtitle" style={{ marginTop: 2 }}>
                        Muallif: {tst.author}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 8 }}>
                      {tst.fileUrl && (
                        <a
                          href={tst.fileUrl}
                          download={tst.fileName || tst.title}
                          onClick={(e) => e.stopPropagation()}
                          className="btn btn-outline btn-sm"
                          style={{ textDecoration: 'none' }}
                        >
                          <Download size={14} />
                          <span>Fayl</span>
                        </a>
                      )}
                      <button
                        type="button"
                        className="btn btn-indigo btn-sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          openMaterialDetail(tst);
                        }}
                      >
                        <span>Ochish</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 4. KITOBLAR JAVONI (DARAJALAR KESIMIDA) */}
      {showCenterBooks && filteredCenterBooks.length === 0 && (
        <div className="lib-level-shelf-block">
          <div className="lib-shelf-header">
            <div className="lib-shelf-title">
              <BookOpen size={17} style={{ color: '#4F46E5' }} />
              <span>Darsliklar va Kitoblar</span>
            </div>
            <span className="page-subtitle">0 ta kitob</span>
          </div>
          <div
            className="card-box"
            style={{ padding: '26px 18px', textAlign: 'center', color: 'var(--text-muted)' }}
          >
            Bu darajada hozircha kitoblar yo&apos;q. «Material yuklash» tugmasi orqali PDF/DOCX darslik yuklang.
          </div>
        </div>
      )}
      {showCenterBooks &&
        LEVELS_ORDER.filter(
          (lvl) => libraryLevelFilter === 'all' || libraryLevelFilter === lvl
        ).map((lvl) => {
          const booksInLvl = filteredCenterBooks.filter((b) => b.level === lvl);
          if (!booksInLvl.length) return null;
          return (
            <div key={lvl} className="lib-level-shelf-block">
              <div className="lib-shelf-header">
                <div className="lib-shelf-title">
                  <span>{LEVEL_TITLES[lvl]} — Kitoblar</span>
                </div>
                <span className="page-subtitle">{booksInLvl.length} ta kitob</span>
              </div>
              <div className="lib-books-grid">
                {booksInLvl.map((bk) => (
                  <div
                    key={bk.id}
                    className="lib-book-item-card"
                    onClick={() => {
                      setSelectedBookId(bk.id);
                      setActiveAudioTrackIdx(0);
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                  >
                    <div className="lib-book-cover-frame" style={{ overflow: 'hidden' }}>
                      <MaterialCover item={bk} height="100%" />
                    </div>
                    <div className="lib-book-title">{bk.title}</div>
                    <div className="lib-book-stats-row">
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <ThumbsUp size={12} /> {bk.likes || 0}
                      </span>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <Eye size={12} /> {bk.views || 0}
                      </span>
                      <span>{bk.fileSize || bk.duration || `${bk.pagesCount || 24} bet`}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          );
        })}

      {/* MODAL: VIEW MATERIAL DETAIL (VIDEO PLAYER / INTERACTIVE QUIZ / BOOK DOWNLOAD) */}
      {selectedCustomMaterial && (
        <div
          className="overlay-backdrop open"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedCustomMaterial(null);
          }}
        >
          <div className="modal-window" style={{ maxWidth: 640, maxHeight: '88vh', overflowY: 'auto' }}>
            <div className="modal-header">
              <div>
                <div style={{ fontWeight: 800, fontSize: 16, color: 'var(--text-main)' }}>
                  {selectedCustomMaterial.title}
                </div>
                <div className="page-subtitle">
                  {selectedCustomMaterial.author} • {selectedCustomMaterial.levelBadge || selectedCustomMaterial.level}
                </div>
              </div>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => setSelectedCustomMaterial(null)}
                aria-label="Yopish"
              >
                <X size={16} />
              </button>
            </div>

            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span className="fin-capsule fin-paid">
                    {selectedCustomMaterial.levelBadge || selectedCustomMaterial.level}
                  </span>
                  <span className="fin-capsule fin-shield">
                    {selectedCustomMaterial.fileName || selectedCustomMaterial.duration}
                  </span>
                </div>
                <button
                  type="button"
                  id="btnTogglePrimaryMaterial"
                  className={`btn btn-sm ${selectedCustomMaterial.isPrimary ? 'btn-indigo' : 'btn-outline'}`}
                  disabled={primaryTogglingId === selectedCustomMaterial.id}
                  onClick={(e) => handleTogglePrimary(e, selectedCustomMaterial)}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
                >
                  {primaryTogglingId === selectedCustomMaterial.id ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : (
                    <Star size={14} fill={selectedCustomMaterial.isPrimary ? 'currentColor' : 'none'} />
                  )}
                  <span>
                    {selectedCustomMaterial.isPrimary ? 'Asosiy material' : 'Asosiy qilib belgilash'}
                  </span>
                </button>
              </div>

              {/* Video Player */}
              {selectedCustomMaterial.kind === 'video' &&
                (selectedCustomMaterial.videoUrl || selectedCustomMaterial.fileUrl) && (
                  <div style={{ borderRadius: 14, overflow: 'hidden', background: '#000' }}>
                    {getYouTubeEmbedUrl(selectedCustomMaterial.videoUrl || selectedCustomMaterial.fileUrl) ? (
                      <iframe
                        src={getYouTubeEmbedUrl(selectedCustomMaterial.videoUrl || selectedCustomMaterial.fileUrl)}
                        title={selectedCustomMaterial.title}
                        style={{ width: '100%', height: 320, border: 0 }}
                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                        allowFullScreen
                      />
                    ) : (
                      <video
                        src={selectedCustomMaterial.videoUrl || selectedCustomMaterial.fileUrl}
                        controls
                        style={{ width: '100%', maxHeight: 340, display: 'block' }}
                      />
                    )}
                  </div>
                )}

              <p style={{ fontSize: 14, lineHeight: 1.6, color: 'var(--text-main)' }}>
                {selectedCustomMaterial.desc}
              </p>

              {/* Interactive Quiz Preview for Test Materials */}
              {selectedCustomMaterial.kind === 'test' &&
                Array.isArray(selectedCustomMaterial.quizQuestions) &&
                selectedCustomMaterial.quizQuestions.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    <div style={{ fontWeight: 800, fontSize: 13.5, color: 'var(--text-main)' }}>
                      Interaktiv test savollari ({selectedCustomMaterial.quizQuestions.length} ta)
                    </div>
                    {selectedCustomMaterial.quizQuestions.map((qItem, qIdx) => {
                      const picked = quizAnswers[qIdx];
                      return (
                        <div
                          key={qIdx}
                          style={{
                            padding: 12,
                            borderRadius: 12,
                            background: 'var(--bg-subtle)',
                            border: '1px solid var(--border)',
                          }}
                        >
                          <div style={{ fontWeight: 700, fontSize: 13.5, marginBottom: 8 }}>
                            {qIdx + 1}. {qItem.question}
                          </div>
                          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                            {(qItem.options || []).map((opt, oIdx) => {
                              const isPicked = picked === oIdx;
                              const isRight = quizChecked && oIdx === qItem.correctIndex;
                              const isWrong = quizChecked && isPicked && oIdx !== qItem.correctIndex;
                              return (
                                <button
                                  key={oIdx}
                                  type="button"
                                  onClick={() => {
                                    if (!quizChecked) {
                                      setQuizAnswers((prev) => ({ ...prev, [qIdx]: oIdx }));
                                    }
                                  }}
                                  style={{
                                    textAlign: 'left',
                                    padding: '8px 10px',
                                    borderRadius: 9,
                                    fontSize: 12.5,
                                    fontWeight: 600,
                                    border: isRight
                                      ? '1.5px solid #16A34A'
                                      : isWrong
                                      ? '1.5px solid #DC2626'
                                      : isPicked
                                      ? '1.5px solid #4F46E5'
                                      : '1px solid var(--border)',
                                    background: isRight
                                      ? 'rgba(22, 163, 74, 0.12)'
                                      : isWrong
                                      ? 'rgba(220, 38, 38, 0.12)'
                                      : isPicked
                                      ? 'rgba(79, 70, 229, 0.12)'
                                      : 'var(--bg-card)',
                                    color: 'var(--text-main)',
                                  }}
                                >
                                  {String.fromCharCode(65 + oIdx)}) {opt}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                      {quizChecked ? (
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13.5, fontWeight: 800, color: '#16A34A' }}>
                          <CheckCircle2 size={16} />
                          <span>
                            Natija:{' '}
                            {
                              selectedCustomMaterial.quizQuestions.filter(
                                (qItem, idx) => quizAnswers[idx] === qItem.correctIndex
                              ).length
                            }{' '}
                            / {selectedCustomMaterial.quizQuestions.length}
                          </span>
                        </div>
                      ) : (
                        <span className="page-subtitle">Javoblarni tanlab tekshiring</span>
                      )}
                      <button
                        type="button"
                        className="btn btn-indigo btn-sm"
                        onClick={() => {
                          if (quizChecked) {
                            setQuizAnswers({});
                            setQuizChecked(false);
                          } else {
                            setQuizChecked(true);
                          }
                        }}
                      >
                        {quizChecked ? 'Qayta yechish' : 'Javoblarni tekshirish'}
                      </button>
                    </div>
                  </div>
                )}

              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 10,
                  marginTop: 6,
                  paddingTop: 12,
                  borderTop: '1px solid var(--border)',
                  flexWrap: 'wrap',
                }}
              >
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  style={{ color: '#E11D48', borderColor: 'rgba(225,29,72,0.35)' }}
                  onClick={() => handleDeleteMaterial(selectedCustomMaterial.id)}
                >
                  <Trash2 size={14} />
                  <span>O&apos;chirish</span>
                </button>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={(e) => handleLikeMaterial(e, selectedCustomMaterial.id)}
                  >
                    <ThumbsUp size={14} />
                    <span>{selectedCustomMaterial.likes || 0}</span>
                  </button>
                  {selectedCustomMaterial.fileUrl && (
                    <a
                      href={selectedCustomMaterial.fileUrl}
                      download={selectedCustomMaterial.fileName || selectedCustomMaterial.title}
                      target="_blank"
                      rel="noreferrer"
                      className="btn btn-outline btn-sm"
                      style={{ textDecoration: 'none' }}
                    >
                      <Download size={14} />
                      <span>Yuklab olish</span>
                    </a>
                  )}
                  <button
                    type="button"
                    className="btn btn-indigo btn-sm"
                    onClick={() => {
                      const targetId = selectedCustomMaterial.id;
                      setSelectedCustomMaterial(null);
                      openPresentationMode(targetId);
                    }}
                  >
                    <MonitorPlay size={15} />
                    <span>TV Ekranda ochish</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: UPLOAD NEW TEACHER MATERIAL (BOOK / VIDEO / INTERACTIVE TEST) */}
      {isUploadModalOpen && (
        <div
          className="overlay-backdrop open"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsUploadModalOpen(false);
          }}
        >
          <div className="modal-window" style={{ maxWidth: 600, maxHeight: '90vh', overflowY: 'auto' }}>
            <div className="modal-header">
              <div>
                <div style={{ fontWeight: 800, fontSize: 16, color: 'var(--text-main)' }}>
                  Kutubxonaga material yuklash
                </div>
                <div className="page-subtitle">
                  Daraja bo&apos;yicha kitob fayli, video dars yoki interaktiv test yuklang
                </div>
              </div>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => setIsUploadModalOpen(false)}
                aria-label="Yopish"
              >
                <X size={16} />
              </button>
            </div>

            <form
              onSubmit={handleUploadSubmit}
              className="modal-body"
              style={{ display: 'flex', flexDirection: 'column', gap: 13 }}
            >
              <input
                ref={mainFileInputRef}
                type="file"
                accept={
                  uploadForm.kind === 'video'
                    ? 'video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov'
                    : '.pdf,.doc,.docx,.epub,.ppt,.pptx,.txt,.zip'
                }
                onChange={handleMainFileSelect}
                style={{ display: 'none' }}
              />
              <input
                ref={coverFileInputRef}
                type="file"
                accept="image/*"
                onChange={handleCoverSelect}
                style={{ display: 'none' }}
              />

              {/* Material Kind Switch */}
              <div>
                <label className="form-label">Material turi</label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
                  {[
                    { id: 'book', label: "Kitob / Qo'llanma", icon: BookOpen },
                    { id: 'video', label: 'Video dars', icon: Video },
                    { id: 'test', label: 'Test / Mock', icon: FileCheck2 },
                  ].map((k) => {
                    const KIcon = k.icon;
                    return (
                      <button
                        key={k.id}
                        type="button"
                        id={`upload-kind-${k.id}`}
                        onClick={() =>
                          setUploadForm((p) => ({
                            ...p,
                            kind: k.id,
                            fileUrl: '',
                            fileName: '',
                            fileSize: '',
                          }))
                        }
                        className={`btn btn-sm ${uploadForm.kind === k.id ? 'btn-indigo' : 'btn-outline'}`}
                        style={{ justifyContent: 'center', gap: 6 }}
                      >
                        <KIcon size={14} />
                        <span>{k.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1.3fr 1fr', gap: 10 }}>
                <div>
                  <label className="form-label" htmlFor="inputMaterialTitle">
                    Material nomi
                  </label>
                  <input
                    id="inputMaterialTitle"
                    type="text"
                    className="form-input"
                    value={uploadForm.title}
                    onChange={(e) => setUploadForm((p) => ({ ...p, title: e.target.value }))}
                    placeholder={
                      uploadForm.kind === 'video'
                        ? 'Masalan: Present Perfect 15 daqiqada'
                        : uploadForm.kind === 'test'
                        ? 'Masalan: Unit 1-4 Grammar Progress Test'
                        : 'Masalan: English File Pre-Intermediate'
                    }
                    required
                  />
                </div>

                <div>
                  <label className="form-label" htmlFor="selectMaterialLevel">
                    Daraja (Level)
                  </label>
                  <select
                    id="selectMaterialLevel"
                    className="form-input"
                    value={uploadForm.level}
                    onChange={(e) => setUploadForm((p) => ({ ...p, level: e.target.value }))}
                  >
                    {LEVELS_ORDER.map((lvl) => (
                      <option key={lvl} value={lvl}>
                        {LEVEL_TITLES[lvl]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* TYPE-SPECIFIC UPLOAD PANEL */}
              {uploadForm.kind === 'book' && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 10, alignItems: 'center' }}>
                  <button
                    type="button"
                    id="btnPickBookFile"
                    disabled={isUploadingFile}
                    onClick={() => mainFileInputRef.current?.click()}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      padding: '12px 14px',
                      borderRadius: 12,
                      border: '1.5px dashed var(--border-strong)',
                      background: 'var(--bg-subtle)',
                      color: 'var(--text-main)',
                      textAlign: 'left',
                      cursor: 'pointer',
                    }}
                  >
                    {isUploadingFile ? (
                      <Loader2 size={18} className="animate-spin" style={{ color: '#4F46E5', flexShrink: 0 }} />
                    ) : (
                      <Upload size={18} style={{ color: '#4F46E5', flexShrink: 0 }} />
                    )}
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 700, fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {uploadForm.fileName || 'Kitob faylini yuklash (PDF, DOCX, PPTX)'}
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                        {uploadForm.fileSize ? `Yuklandi • ${uploadForm.fileSize}` : 'Qurilmadan fayl tanlang (25 MB gacha)'}
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    disabled={isUploadingCover}
                    onClick={() => coverFileInputRef.current?.click()}
                    style={{ height: 48 }}
                  >
                    {isUploadingCover ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
                    <span>{uploadForm.cover ? 'Muqova ✓' : 'Muqova'}</span>
                  </button>
                </div>
              )}

              {uploadForm.kind === 'video' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      type="button"
                      className={`btn btn-sm ${videoInputMode === 'upload' ? 'btn-indigo' : 'btn-outline'}`}
                      onClick={() => setVideoInputMode('upload')}
                    >
                      <Upload size={13} />
                      <span>Video fayl yuklash</span>
                    </button>
                    <button
                      type="button"
                      className={`btn btn-sm ${videoInputMode === 'url' ? 'btn-indigo' : 'btn-outline'}`}
                      onClick={() => setVideoInputMode('url')}
                    >
                      <LinkIcon size={13} />
                      <span>YouTube / Video havola</span>
                    </button>
                  </div>

                  {videoInputMode === 'upload' ? (
                    <button
                      type="button"
                      id="btnPickVideoFile"
                      disabled={isUploadingFile}
                      onClick={() => mainFileInputRef.current?.click()}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 10,
                        padding: '12px 14px',
                        borderRadius: 12,
                        border: '1.5px dashed var(--border-strong)',
                        background: 'var(--bg-subtle)',
                        color: 'var(--text-main)',
                        textAlign: 'left',
                      }}
                    >
                      {isUploadingFile ? (
                        <Loader2 size={18} className="animate-spin" style={{ color: '#4F46E5' }} />
                      ) : (
                        <Video size={18} style={{ color: '#4F46E5' }} />
                      )}
                      <div>
                        <div style={{ fontWeight: 700, fontSize: 13 }}>
                          {uploadForm.fileName || 'MP4 / WebM video fayl tanlang'}
                        </div>
                        <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                          {uploadForm.fileSize ? `Yuklandi • ${uploadForm.fileSize}` : '25 MB gacha video darslik'}
                        </div>
                      </div>
                    </button>
                  ) : (
                    <input
                      type="url"
                      className="form-input"
                      value={uploadForm.videoUrl}
                      onChange={(e) => setUploadForm((p) => ({ ...p, videoUrl: e.target.value }))}
                      placeholder="https://youtube.com/watch?v=... yoki to'g'ridan-to'g'ri MP4 havola"
                    />
                  )}
                </div>
              )}

              {uploadForm.kind === 'test' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                    <span className="form-label" style={{ margin: 0 }}>
                      Test savollari ({uploadForm.quizQuestions.length} ta)
                    </span>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        disabled={isUploadingFile}
                        onClick={() => mainFileInputRef.current?.click()}
                      >
                        {isUploadingFile ? <Loader2 size={13} className="animate-spin" /> : <FileText size={13} />}
                        <span>{uploadForm.fileName ? `Fayl: ${uploadForm.fileName}` : 'Yoki test fayli'}</span>
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        onClick={() =>
                          setUploadForm((p) => ({
                            ...p,
                            quizQuestions: [...p.quizQuestions, emptyQuestion()],
                          }))
                        }
                      >
                        <Plus size={13} />
                        <span>Savol qo&apos;shish</span>
                      </button>
                    </div>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10, maxHeight: 240, overflowY: 'auto', paddingRight: 2 }}>
                    {uploadForm.quizQuestions.map((qItem, qIdx) => (
                      <div
                        key={qIdx}
                        style={{
                          padding: 11,
                          borderRadius: 12,
                          background: 'var(--bg-subtle)',
                          border: '1px solid var(--border)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 8,
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <input
                            type="text"
                            className="form-input"
                            value={qItem.question}
                            onChange={(e) => {
                              const val = e.target.value;
                              setUploadForm((p) => {
                                const next = [...p.quizQuestions];
                                next[qIdx] = { ...next[qIdx], question: val };
                                return { ...p, quizQuestions: next };
                              });
                            }}
                            placeholder={`${qIdx + 1}-savol matni...`}
                          />
                          {uploadForm.quizQuestions.length > 1 && (
                            <button
                              type="button"
                              className="act-svg-btn"
                              onClick={() =>
                                setUploadForm((p) => ({
                                  ...p,
                                  quizQuestions: p.quizQuestions.filter((_, idx) => idx !== qIdx),
                                }))
                              }
                              aria-label="Savolni o'chirish"
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
                        </div>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                          {qItem.options.map((opt, oIdx) => (
                            <div key={oIdx} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                              <input
                                type="radio"
                                name={`quiz-correct-${qIdx}`}
                                checked={qItem.correctIndex === oIdx}
                                onChange={() =>
                                  setUploadForm((p) => {
                                    const next = [...p.quizQuestions];
                                    next[qIdx] = { ...next[qIdx], correctIndex: oIdx };
                                    return { ...p, quizQuestions: next };
                                  })
                                }
                                title="To'g'ri javob sifatida belgilash"
                              />
                              <input
                                type="text"
                                className="form-input"
                                style={{ padding: '6px 9px', fontSize: 12.5 }}
                                value={opt}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setUploadForm((p) => {
                                    const next = [...p.quizQuestions];
                                    const nextOpts = [...next[qIdx].options];
                                    nextOpts[oIdx] = val;
                                    next[qIdx] = { ...next[qIdx], options: nextOpts };
                                    return { ...p, quizQuestions: next };
                                  });
                                }}
                                placeholder={`Variant ${String.fromCharCode(65 + oIdx)}`}
                              />
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <label className="form-label" htmlFor="inputMaterialDesc">
                  Qisqacha izoh
                </label>
                <textarea
                  id="inputMaterialDesc"
                  rows={2}
                  className="form-input"
                  value={uploadForm.desc}
                  onChange={(e) => setUploadForm((p) => ({ ...p, desc: e.target.value }))}
                  placeholder="Qaysi mavzuda va qanday ishlatish haqida qisqacha izoh..."
                />
              </div>

              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 9,
                  padding: '10px 12px',
                  borderRadius: 10,
                  background: 'var(--bg-subtle)',
                  border: '1px solid var(--border)',
                  cursor: 'pointer',
                  fontSize: 13,
                  fontWeight: 700,
                }}
              >
                <input
                  type="checkbox"
                  checked={uploadForm.isPrimary}
                  onChange={(e) => setUploadForm((p) => ({ ...p, isPrimary: e.target.checked }))}
                />
                <Star size={15} style={{ color: '#D97706' }} />
                <span>Ushbu daraja uchun asosiy material qilib belgilash</span>
              </label>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 4 }}>
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => setIsUploadModalOpen(false)}
                >
                  Bekor qilish
                </button>
                <button
                  type="submit"
                  id="btnSubmitMaterialUpload"
                  className="btn btn-indigo"
                  disabled={isSubmittingUpload || isUploadingFile || isUploadingCover}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
                >
                  {isSubmittingUpload && <Loader2 size={14} className="animate-spin" />}
                  <span>Saqlash</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
