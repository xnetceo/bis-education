import React, { useState } from 'react';
import { usePlatform } from '../platform/PlatformContext';
import { LIBRARY_BOOKS_CATALOG } from '../platform/mockData';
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
} from 'lucide-react';

const LEVELS_ORDER = ['Beginner', 'Elementary', 'Pre-Intermediate', 'Intermediate', 'IELTS'];
const LEVEL_TITLES = {
  Beginner: 'Beginner (A1)',
  Elementary: 'Elementary (A2)',
  'Pre-Intermediate': 'Pre-Intermediate (B1)',
  Intermediate: 'Intermediate (B2)',
  IELTS: 'IELTS Academic',
};

export default function LessonsScreen() {
  const {
    teacher,
    libraryMaterials,
    createLibraryMaterial,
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
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
  const [isSubmittingUpload, setIsSubmittingUpload] = useState(false);
  const [uploadForm, setUploadForm] = useState({
    kind: 'book',
    title: '',
    level: 'Pre-Intermediate',
    desc: '',
    pagesOrDuration: '24 sahifa',
  });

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

  const handleUploadSubmit = async (e) => {
    e.preventDefault();
    const cleanTitle = uploadForm.title.trim();
    const cleanDesc = uploadForm.desc.trim();
    if (!cleanTitle) {
      showToast("Material nomini kiriting", 'error');
      return;
    }

    const coverByKind = {
      book: 'https://images.unsplash.com/photo-1544716278-ca5e3f4abd8c?auto=format&fit=crop&w=600&q=80',
      test: 'https://images.unsplash.com/photo-1606326608606-aa0b62935f2b?auto=format&fit=crop&w=600&q=80',
      video: 'https://images.unsplash.com/photo-1516321318423-f06f85e504b3?auto=format&fit=crop&w=600&q=80',
    };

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
        duration: uploadForm.pagesOrDuration.trim() || 'PDF / Media',
        pagesCount: 24,
        cover: coverByKind[uploadForm.kind] || coverByKind.book,
        desc:
          cleanDesc ||
          "Ustoz tomonidan dars samaradorligini oshirish uchun yuklangan maxsus o'quv materiali.",
        isRecommended: true,
      });

      if (created) {
        setIsUploadModalOpen(false);
        setUploadForm({
          kind: 'book',
          title: '',
          level: 'Pre-Intermediate',
          desc: '',
          pagesOrDuration: '24 sahifa',
        });
      }
    } finally {
      setIsSubmittingUpload(false);
    }
  };

  // Detailed view for Center Book (from LIBRARY_BOOKS_CATALOG)
  if (selectedBookId) {
    const book =
      LIBRARY_BOOKS_CATALOG.find((b) => b.id === selectedBookId) || LIBRARY_BOOKS_CATALOG[0];
    const activeTrack = book.tracks[activeAudioTrackIdx] || book.tracks[0];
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

            <span className="fin-capsule fin-shield">
              Markaz tasdiqlagan darslik • {book.levelBadge}
            </span>
          </div>

          <div className="lib-details-hero-grid">
            <div className="lib-details-cover-large">
              <img src={book.cover} alt={book.title} />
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
                  <span className="fin-capsule fin-paid">{book.levelBadge}</span>
                  <span className="fin-capsule fin-shield">
                    {book.pagesCount} sahifa • PDF &amp; Audio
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
                  <span>O&apos;qish / TV Ekranga Chiqarish (PDF)</span>
                </button>
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() =>
                    showToast(
                      `«${book.title}» (${book.pagesCount} sahifa + audio) oflayn xotiraga saqlandi`
                    )
                  }
                >
                  <Download size={16} />
                  <span>Yuklab olish</span>
                </button>
              </div>
            </div>
          </div>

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
                    Teacher&apos;s Book (Metodik Qo&apos;llanma va Dars Rejasi)
                  </div>
                  <div className="page-subtitle">
                    Dars bosqichlari va mashq javoblarini tez ko&apos;rib olish uchun
                  </div>
                </div>
                <span className="fin-capsule fin-shield">{book.teachersGuide.duration}</span>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 12 }}>
                {book.teachersGuide.steps.map((st, idx) => (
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
                Mashq javoblari (Answer Key): {book.teachersGuide.answers}
              </div>
            </div>

            <div
              className="card-box"
              style={{
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: 14,
              }}
            >
              <div>
                <div className="chart-card-title" style={{ marginBottom: 4 }}>
                  Qo&apos;shimcha Test va Tarqatma Materiallar
                </div>
                <div className="page-subtitle" style={{ marginBottom: 12 }}>
                  Darsda tarqatish (chop etish) uchun tayyor mashqlar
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
                        onClick={() =>
                          showToast(`«${ws.title}» printer orqali chop etishga tayyorlandi`)
                        }
                      >
                        Chop etish
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Sticky Audio Dock */}
          <div className="lib-sticky-audio-dock">
            <div style={{ display: 'flex', alignItems: 'center', gap: 14, minWidth: 240 }}>
              <button
                type="button"
                className="btn btn-indigo"
                style={{ width: 44, height: 44, borderRadius: '50%', padding: 0 }}
                onClick={() => {
                  const next = !isAudioPlaying;
                  setIsAudioPlaying(next);
                }}
              >
                {isAudioPlaying ? '❚❚' : '▶'}
              </button>
              <div>
                <div style={{ fontSize: 13.5, fontWeight: 800, color: 'var(--text-main)' }}>
                  {activeTrack.code} — {activeTrack.title}
                </div>
                <div className="page-subtitle">
                  {isAudioPlaying
                    ? `Ijro etilmoqda • 01:14 / ${activeTrack.dur}`
                    : `Audio pleer • Davomiyligi: ${activeTrack.dur}`}
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              {book.tracks.map((t, idx) => (
                <button
                  key={t.code}
                  type="button"
                  onClick={() => {
                    setActiveAudioTrackIdx(idx);
                    setIsAudioPlaying(true);
                  }}
                  className={`day-pill-btn ${idx === activeAudioTrackIdx ? 'active' : ''}`}
                >
                  {t.code}
                </button>
              ))}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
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
          </div>
        </div>
      </section>
    );
  }

  // Filter logic for unified library
  const q = searchQuery.trim().toLowerCase();
  const matchesLevel = (lvl) => libraryLevelFilter === 'all' || lvl === libraryLevelFilter;
  const matchesQuery = (item) =>
    !q ||
    item.title.toLowerCase().includes(q) ||
    (item.author || '').toLowerCase().includes(q) ||
    (item.desc || '').toLowerCase().includes(q);

  const filteredCenterBooks = LIBRARY_BOOKS_CATALOG.filter(
    (b) => matchesLevel(b.level) && matchesQuery(b)
  );
  const filteredVideos = communityMaterials.filter(
    (m) => m.kind === 'video' && matchesLevel(m.level) && matchesQuery(m)
  );
  const filteredTests = communityMaterials.filter(
    (m) => m.kind === 'test' && matchesLevel(m.level) && matchesQuery(m)
  );
  const filteredTeacherRecs = communityMaterials.filter(
    (m) => (m.source === 'teacher' || m.isRecommended) && matchesLevel(m.level) && matchesQuery(m)
  );

  const showCenterBooks =
    libraryTopCategory === 'all' || libraryTopCategory === 'center_books';
  const showVideos = libraryTopCategory === 'all' || libraryTopCategory === 'videos';
  const showTests = libraryTopCategory === 'all' || libraryTopCategory === 'tests';
  const showTeacherRecs =
    libraryTopCategory === 'all' || libraryTopCategory === 'teacher_recs';

  return (
    <section className="screen-view active" id="screen-lessons">
      {/* Top Action & Filter Bar (No duplicate H1 title) */}
      <div
        className="card-box"
        style={{
          marginBottom: 16,
          padding: '14px 16px',
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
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
              { id: 'center_books', label: 'Markaz darsliklari' },
              { id: 'videos', label: 'Video darslar' },
              { id: 'tests', label: 'Testlar va Mock' },
              { id: 'teacher_recs', label: 'Ustozlar tavsiyasi' },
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
                placeholder="Kitob, test yoki ustoz..."
              />
            </div>

            <button
              type="button"
              id="btnOpenUploadMaterialModal"
              className="btn btn-indigo btn-sm"
              onClick={() => setIsUploadModalOpen(true)}
            >
              <Plus size={16} />
              <span>Material yuklash</span>
            </button>
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 10,
            paddingTop: 10,
            borderTop: '1px solid var(--border)',
          }}
        >
          <div className="day-filter-pills">
            {[
              { id: 'all', label: 'Barcha darajalar' },
              { id: 'Beginner', label: 'Beginner (A1)' },
              { id: 'Elementary', label: 'Elementary (A2)' },
              { id: 'Pre-Intermediate', label: 'Pre-Intermediate (B1)' },
              { id: 'Intermediate', label: 'Intermediate (B2)' },
              { id: 'IELTS', label: 'IELTS' },
            ].map((lvl) => (
              <button
                key={lvl.id}
                type="button"
                onClick={() => setLibraryLevelFilter(lvl.id)}
                className={`day-pill-btn ${libraryLevelFilter === lvl.id ? 'active' : ''}`}
              >
                {lvl.label}
              </button>
            ))}
          </div>
          <span className="page-subtitle">
            O&apos;quv markaz va ustozlar tomonidan tavsiya etilgan o&apos;quv bazasi
          </span>
        </div>
      </div>

      {/* 1. USTOZLAR TAVSIYASI & YUKLANGAN MATERIALLAR */}
      {showTeacherRecs && (filteredTeacherRecs.length > 0 || libraryTopCategory === 'teacher_recs') && (
        <div className="lib-level-shelf-block" style={{ marginBottom: 22 }}>
          <div className="lib-shelf-header">
            <div className="lib-shelf-title">
              <Sparkles size={17} style={{ color: '#4F46E5' }} />
              <span>Ustozlar va Markaz Tavsiyalari (Kitob, Video, Test)</span>
            </div>
            <span className="page-subtitle">{filteredTeacherRecs.length} ta tavsiya</span>
          </div>

          {filteredTeacherRecs.length === 0 ? (
            <div className="card-box" style={{ padding: '24px 18px', textAlign: 'center', color: 'var(--text-muted)' }}>
              Hozircha yuklangan ustoz tavsiyalari yo&apos;q. «Material yuklash» tugmasi orqali bazaga qo&apos;shing.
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
                  }}
                  onClick={() => setSelectedCustomMaterial(item)}
                >
                  <div>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        marginBottom: 10,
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
                            Qo&apos;llanma
                          </>
                        )}
                      </span>
                      <span className="fin-capsule fin-paid" style={{ fontSize: 11.5 }}>
                        {item.levelBadge}
                      </span>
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
                          {item.authorRole} • {item.duration}
                        </div>
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        onClick={(e) => handleLikeMaterial(e, item.id)}
                        title="Tavsiyani qo'llab-quvvatlash"
                      >
                        <ThumbsUp size={13} />
                        <span>{item.likes}</span>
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
      {libraryTopCategory === 'videos' && (
        <div className="lib-level-shelf-block" style={{ marginBottom: 22 }}>
          <div className="lib-shelf-header">
            <div className="lib-shelf-title">
              <Video size={17} style={{ color: '#4F46E5' }} />
              <span>Video darslar va Master-klasslar</span>
            </div>
            <span className="page-subtitle">{filteredVideos.length} ta video dars</span>
          </div>

          {filteredVideos.length === 0 ? (
            <div className="card-box" style={{ padding: '24px 18px', textAlign: 'center', color: 'var(--text-muted)' }}>
              Hozircha video darslar yuklanmagan. «Material yuklash» tugmasi orqali bazaga qo&apos;shing.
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
                  onClick={() => setSelectedCustomMaterial(vid)}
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
                    <img
                      src={vid.cover}
                      alt={vid.title}
                      style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                    />
                    <span
                      className="fin-capsule fin-shield"
                      style={{ position: 'absolute', bottom: 8, right: 8 }}
                    >
                      <Clock size={12} style={{ marginRight: 4 }} />
                      {vid.duration}
                    </span>
                  </div>
                  <div style={{ fontWeight: 800, fontSize: 15, color: 'var(--text-main)' }}>
                    {vid.title}
                  </div>
                  <div className="page-subtitle" style={{ marginTop: 4 }}>
                    {vid.author} • {vid.levelBadge}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 3. TESTLAR VA MOCK */}
      {libraryTopCategory === 'tests' && (
        <div className="lib-level-shelf-block" style={{ marginBottom: 22 }}>
          <div className="lib-shelf-header">
            <div className="lib-shelf-title">
              <FileCheck2 size={17} style={{ color: '#4F46E5' }} />
              <span>Testlar, Placement va IELTS Mock materiallari</span>
            </div>
            <span className="page-subtitle">{filteredTests.length} ta test to&apos;plami</span>
          </div>

          {filteredTests.length === 0 ? (
            <div className="card-box" style={{ padding: '24px 18px', textAlign: 'center', color: 'var(--text-muted)' }}>
              Hozircha testlar yuklanmagan. «Material yuklash» tugmasi orqali bazaga qo&apos;shing.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {filteredTests.map((tst) => (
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
                  onClick={() => setSelectedCustomMaterial(tst)}
                >
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                      <span className="fin-capsule fin-paid">{tst.levelBadge}</span>
                      <span className="fin-capsule fin-shield">{tst.duration}</span>
                    </div>
                    <div style={{ fontWeight: 800, fontSize: 15, color: 'var(--text-main)' }}>
                      {tst.title}
                    </div>
                    <div className="page-subtitle" style={{ marginTop: 2 }}>
                      Muallif: {tst.author} ({tst.authorRole})
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={(e) => {
                        e.stopPropagation();
                        showToast(`«${tst.title}» yuklab olindi`);
                      }}
                    >
                      <Download size={14} />
                      <span>Yuklab olish</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-indigo btn-sm"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedCustomMaterial(tst);
                      }}
                    >
                      <span>Ochish</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 4. MARKAZ DARSLIKLARI (KITOBLAR JAVONI) */}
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
                  <span>{LEVEL_TITLES[lvl]} — Markaz Darsliklari</span>
                </div>
                <span className="page-subtitle">
                  {booksInLvl.length} ta kitob va Teacher&apos;s Guide
                </span>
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
                    <div className="lib-book-cover-frame">
                      <span className="lib-group-tag-badge">Markaz darsligi</span>
                      <img src={bk.cover} alt={bk.title} loading="lazy" />
                    </div>
                    <div className="lib-book-title">{bk.title}</div>
                    <div className="lib-book-stats-row">
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <ThumbsUp size={12} /> {bk.likes}
                      </span>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <Eye size={12} /> {bk.views}
                      </span>
                      <span>{bk.pagesCount} bet</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          );
        })}

      {/* MODAL: VIEW COMMUNITY MATERIAL (VIDEO / TEST / TEACHER BOOK) */}
      {selectedCustomMaterial && (
        <div
          className="overlay-backdrop open"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedCustomMaterial(null);
          }}
        >
          <div className="modal-window" style={{ maxWidth: 560 }}>
            <div className="modal-header">
              <div>
                <div style={{ fontWeight: 800, fontSize: 16, color: 'var(--text-main)' }}>
                  {selectedCustomMaterial.title}
                </div>
                <div className="page-subtitle">
                  {selectedCustomMaterial.author} • {selectedCustomMaterial.authorRole}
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
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span className="fin-capsule fin-paid">{selectedCustomMaterial.levelBadge}</span>
                <span className="fin-capsule fin-shield">{selectedCustomMaterial.duration}</span>
              </div>

              <p style={{ fontSize: 14, lineHeight: 1.6, color: 'var(--text-main)' }}>
                {selectedCustomMaterial.desc}
              </p>

              <div
                style={{
                  padding: 14,
                  borderRadius: 12,
                  background: 'var(--bg-subtle)',
                  border: '1px solid var(--border)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                }}
              >
                <div>
                  <div style={{ fontWeight: 800, fontSize: 13.5, color: 'var(--text-main)' }}>
                    Tavsiya etgan ustoz: {selectedCustomMaterial.author}
                  </div>
                  <div className="page-subtitle">
                    {selectedCustomMaterial.likes} nafar ustoz foydali deb belgilagan
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={(e) => handleLikeMaterial(e, selectedCustomMaterial.id)}
                >
                  <ThumbsUp size={14} />
                  <span>Foydali ({selectedCustomMaterial.likes})</span>
                </button>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginTop: 4, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  style={{ color: '#E11D48', borderColor: 'rgba(225,29,72,0.35)' }}
                  onClick={() => handleDeleteMaterial(selectedCustomMaterial.id)}
                >
                  O&apos;chirish
                </button>
                <div style={{ display: 'flex', gap: 10 }}>
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => {
                      showToast(`«${selectedCustomMaterial.title}» qurilmangizga yuklab olindi`);
                    }}
                  >
                    <Download size={16} />
                    <span>Yuklab olish</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-indigo"
                    onClick={() => {
                      setSelectedCustomMaterial(null);
                      openPresentationMode(LIBRARY_BOOKS_CATALOG[0].id);
                    }}
                  >
                    <MonitorPlay size={16} />
                    <span>TV Ekranda ochish</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: UPLOAD NEW TEACHER MATERIAL (BOOK / TEST / VIDEO) */}
      {isUploadModalOpen && (
        <div
          className="overlay-backdrop open"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsUploadModalOpen(false);
          }}
        >
          <div className="modal-window" style={{ maxWidth: 520 }}>
            <div className="modal-header">
              <div>
                <div style={{ fontWeight: 800, fontSize: 16, color: 'var(--text-main)' }}>
                  Kutubxonaga material yuklash
                </div>
                <div className="page-subtitle">
                  O&apos;z kitobingiz, tuzgan testingiz yoki video darsingizni ustozlar bilan ulashing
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
              style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
            >
              <div>
                <label className="form-label">Material turi</label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
                  {[
                    { id: 'book', label: "Kitob / Qo'llanma" },
                    { id: 'test', label: 'Test / Mock' },
                    { id: 'video', label: 'Video dars' },
                  ].map((k) => (
                    <button
                      key={k.id}
                      type="button"
                      onClick={() => setUploadForm((p) => ({ ...p, kind: k.id }))}
                      className={`btn btn-sm ${
                        uploadForm.kind === k.id ? 'btn-indigo' : 'btn-outline'
                      }`}
                      style={{ justifyContent: 'center' }}
                    >
                      {k.label}
                    </button>
                  ))}
                </div>
              </div>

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
                  placeholder="Masalan: Grammar Unit 1-5 Progress Test yoki Speaking Guide"
                  required
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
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

                <div>
                  <label className="form-label" htmlFor="inputMaterialMeta">
                    Hajmi yoki vaqti
                  </label>
                  <input
                    id="inputMaterialMeta"
                    type="text"
                    className="form-input"
                    value={uploadForm.pagesOrDuration}
                    onChange={(e) =>
                      setUploadForm((p) => ({ ...p, pagesOrDuration: e.target.value }))
                    }
                    placeholder="30 ta savol / 24 sahifa"
                  />
                </div>
              </div>

              <div>
                <label className="form-label" htmlFor="inputMaterialDesc">
                  Ustozlar uchun tavsiya va izoh
                </label>
                <textarea
                  id="inputMaterialDesc"
                  rows={3}
                  className="form-input"
                  value={uploadForm.desc}
                  onChange={(e) => setUploadForm((p) => ({ ...p, desc: e.target.value }))}
                  placeholder="Ushbu test yoki qo'llanmani qaysi mavzuda va qanday ishlatish haqida qisqacha tavsiya..."
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 6 }}>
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
                  disabled={isSubmittingUpload}
                >
                  {isSubmittingUpload ? 'Saqlanmoqda...' : 'Kutubxonaga joylash'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
