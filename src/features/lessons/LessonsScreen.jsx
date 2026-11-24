import React, { useMemo, useState } from 'react';
import { usePlatform } from '../platform/PlatformContext';
import LibraryUploadModal from './LibraryUploadModal';
import LibraryMaterialViewer, { TvPairingModal, getPairedTv } from './LibraryMaterialViewer';
import {
  BookOpen,
  Video,
  FileCheck2,
  Plus,
  Search,
  Heart,
  MonitorPlay,
  Play,
  Star,
  Loader2,
  Clock,
  Tv,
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
  Beginner: { bg: 'linear-gradient(145deg, #0EA5E9 0%, #1D4ED8 100%)', tag: 'A1' },
  Elementary: { bg: 'linear-gradient(145deg, #10B981 0%, #047857 100%)', tag: 'A2' },
  'Pre-Intermediate': { bg: 'linear-gradient(145deg, #6366F1 0%, #3730A3 100%)', tag: 'B1' },
  Intermediate: { bg: 'linear-gradient(145deg, #8B5CF6 0%, #5B21B6 100%)', tag: 'B2' },
  'Upper-Intermediate': { bg: 'linear-gradient(145deg, #EC4899 0%, #9D174D 100%)', tag: 'C1' },
  IELTS: { bg: 'linear-gradient(145deg, #F59E0B 0%, #B45309 100%)', tag: 'IELTS' },
};

function isUsableCoverUrl(url) {
  const s = String(url || '').trim();
  if (!s || s.includes('images.unsplash.com')) return false;
  return s.startsWith('/uploads/') || s.startsWith('data:image/') || s.startsWith('http');
}

function LibraryCardCover({ item, height = 164 }) {
  const palette = LEVEL_COLORS[item?.level] || LEVEL_COLORS['Pre-Intermediate'];
  const isBook = item?.kind === 'book';
  const KindIcon =
    item?.kind === 'video' ? Video : item?.kind === 'test' ? FileCheck2 : BookOpen;

  if (isUsableCoverUrl(item?.cover)) {
    return (
      <div style={{ position: 'relative', width: '100%', height, overflow: 'hidden', borderRadius: 12 }}>
        <img
          src={item.cover}
          alt={item.title || 'Material'}
          style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
          loading="lazy"
        />
        {item?.kind === 'video' && (
          <span
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: 'rgba(15,23,42,0.28)',
            }}
          >
            <span
              style={{
                width: 44,
                height: 44,
                borderRadius: '50%',
                background: 'rgba(255,255,255,0.92)',
                color: '#0F172A',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                boxShadow: '0 8px 20px rgba(0,0,0,0.35)',
              }}
            >
              <Play size={18} fill="currentColor" style={{ marginLeft: 2 }} />
            </span>
          </span>
        )}
      </div>
    );
  }

  return (
    <div
      style={{
        width: '100%',
        height,
        borderRadius: 12,
        background: palette.bg,
        color: '#FFFFFF',
        padding: 16,
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        position: 'relative',
        overflow: 'hidden',
        boxShadow: isBook ? 'inset 10px 0 0 rgba(0,0,0,0.16)' : undefined,
      }}
    >
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          right: -14,
          bottom: -14,
          opacity: 0.16,
          transform: 'rotate(-10deg)',
        }}
      >
        <KindIcon size={92} strokeWidth={1.5} />
      </div>

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 6,
          position: 'relative',
          zIndex: 1,
        }}
      >
        <span
          style={{
            fontSize: 10.5,
            fontWeight: 800,
            letterSpacing: '0.06em',
            padding: '3px 8px',
            borderRadius: 6,
            background: 'rgba(255,255,255,0.22)',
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

      {item?.kind === 'video' && (
        <div
          style={{
            position: 'relative',
            zIndex: 1,
            alignSelf: 'center',
            width: 42,
            height: 42,
            borderRadius: '50%',
            background: 'rgba(255,255,255,0.24)',
            backdropFilter: 'blur(6px)',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Play size={18} fill="#FFFFFF" style={{ marginLeft: 2 }} />
        </div>
      )}

      <div style={{ position: 'relative', zIndex: 1 }}>
        <div
          style={{
            fontSize: 14.5,
            fontWeight: 800,
            lineHeight: 1.3,
            display: '-webkit-box',
            WebkitLineClamp: 2,
            WebkitBoxOrient: 'vertical',
            overflow: 'hidden',
          }}
        >
          {item?.title || "O'quv materiali"}
        </div>
        <div style={{ fontSize: 11, opacity: 0.88, marginTop: 4, fontWeight: 600 }}>
          {item?.subject || LEVEL_TITLES[item?.level] || item?.level}
        </div>
      </div>
    </div>
  );
}

export default function LessonsScreen() {
  const {
    teacher,
    groups,
    libraryMaterials,
    createLibraryMaterial,
    setLibraryMaterialPrimary,
    likeLibraryMaterial,
    deleteLibraryMaterial,
    openPresentationMode,
  } = usePlatform();

  const [activeTab, setActiveTab] = useState('books'); // 'books' | 'videos' | 'tests' | 'primary'
  const [selectedLevel, setSelectedLevel] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [isUploadOpen, setIsUploadOpen] = useState(false);
  const [viewerMaterialId, setViewerMaterialId] = useState(null);
  const [primaryTogglingId, setPrimaryTogglingId] = useState('');
  const [pairedTv, setPairedTv] = useState(() => getPairedTv());
  const [tvPairTargetId, setTvPairTargetId] = useState(null); // materialId waiting to cast after pairing
  const [tvPairModalOpen, setTvPairModalOpen] = useState(false);

  const materials = useMemo(
    () => (Array.isArray(libraryMaterials) ? libraryMaterials : []),
    [libraryMaterials]
  );

  const defaultRoom = useMemo(() => {
    const found = (Array.isArray(groups) ? groups : []).find((g) => String(g.room || '').trim());
    return found?.room || '1-xona';
  }, [groups]);

  const viewerItem = useMemo(
    () => materials.find((m) => m.id === viewerMaterialId) || null,
    [materials, viewerMaterialId]
  );

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = materials.filter((item) => {
      if (activeTab === 'books' && item.kind !== 'book') return false;
      if (activeTab === 'videos' && item.kind !== 'video') return false;
      if (activeTab === 'tests' && item.kind !== 'test') return false;
      if (activeTab === 'primary' && !item.isPrimary) return false;
      if (selectedLevel !== 'all' && item.level !== selectedLevel) return false;
      if (!q) return true;
      return (
        String(item.title || '').toLowerCase().includes(q) ||
        String(item.author || '').toLowerCase().includes(q) ||
        String(item.subject || '').toLowerCase().includes(q) ||
        String(item.desc || '').toLowerCase().includes(q)
      );
    });
    return [...list].sort(
      (a, b) => Number(Boolean(b.isPrimary)) - Number(Boolean(a.isPrimary))
    );
  }, [materials, activeTab, selectedLevel, searchQuery]);

  const counts = useMemo(
    () => ({
      books: materials.filter((m) => m.kind === 'book').length,
      videos: materials.filter((m) => m.kind === 'video').length,
      tests: materials.filter((m) => m.kind === 'test').length,
      primary: materials.filter((m) => m.isPrimary).length,
    }),
    [materials]
  );

  const handleTogglePrimary = async (e, item) => {
    e.stopPropagation();
    if (!item?.id || primaryTogglingId) return;
    setPrimaryTogglingId(item.id);
    try {
      await setLibraryMaterialPrimary(item.id, !item.isPrimary);
    } finally {
      setPrimaryTogglingId('');
    }
  };

  const handleCastToTv = (item, e) => {
    if (e) e.stopPropagation();
    if (!item?.id) return;
    if (!pairedTv) {
      setTvPairTargetId(item.id);
      setTvPairModalOpen(true);
      return;
    }
    setViewerMaterialId(null);
    openPresentationMode(item.id);
  };

  const handleDelete = async (id) => {
    const ok = await deleteLibraryMaterial(id);
    if (ok) {
      setViewerMaterialId(null);
    }
  };

  return (
    <section className="screen-view active" id="screen-lessons">
      {/* Library Top Shelf Header */}
      <div
        className="card-box"
        style={{
          marginBottom: 16,
          padding: '16px 18px',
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
          {/* Clean Library Category Tabs (No redundant "Barchasi") */}
          <div className="lib-sliding-tabs" style={{ flexWrap: 'wrap' }}>
            {[
              { id: 'books', label: 'Kitoblar', count: counts.books, icon: BookOpen },
              { id: 'videos', label: 'Video darslar', count: counts.videos, icon: Video },
              { id: 'tests', label: 'Testlar va Mock', count: counts.tests, icon: FileCheck2 },
              { id: 'primary', label: 'Asosiy', count: counts.primary, icon: Star },
            ].map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  id={`lib-cat-${tab.id}`}
                  onClick={() => setActiveTab(tab.id)}
                  className={`lib-tab-btn ${active ? 'active' : ''}`}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
                >
                  <Icon size={15} />
                  <span>{tab.label}</span>
                  <span
                    style={{
                      fontSize: 11,
                      opacity: active ? 0.9 : 0.65,
                      fontVariantNumeric: 'tabular-nums',
                    }}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <div className="header-search-box" style={{ width: 220 }}>
              <Search size={15} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
              <input
                type="text"
                autoComplete="off"
                data-transparent-input="true"
                className="bg-transparent"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Kitob, video, test..."
              />
            </div>

            <button
              type="button"
              id="btnLibraryPairTv"
              onClick={() => {
                setTvPairTargetId(null);
                setTvPairModalOpen(true);
              }}
              title="Sinf TV ekranini ulash"
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-white/[0.04] text-[13px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/[0.08] transition cursor-pointer"
            >
              <Tv size={15} />
              <span>{pairedTv ? pairedTv.name : 'TV ulash'}</span>
            </button>

            <button
              type="button"
              id="btnOpenUploadMaterialModal"
              onClick={() => setIsUploadOpen(true)}
              className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-slate-900 text-white dark:bg-white dark:text-slate-950 text-[13px] font-semibold hover:bg-slate-800 dark:hover:bg-slate-200 transition cursor-pointer"
            >
              <Plus size={15} />
              <span>Material qo&apos;shish</span>
            </button>
          </div>
        </div>

        {/* Clean CEFR Level Filter Bar (Library shelf style, NOT file-manager folders) */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            flexWrap: 'wrap',
            paddingTop: 12,
            borderTop: '1px solid var(--border)',
          }}
        >
          <button
            type="button"
            onClick={() => setSelectedLevel('all')}
            className={`day-pill-btn ${selectedLevel === 'all' ? 'active' : ''}`}
          >
            Barcha darajalar
          </button>
          {LEVELS_ORDER.map((lvl) => (
            <button
              key={lvl}
              type="button"
              id={`lib-level-${lvl.toLowerCase().replace(/\s+/g, '-')}`}
              onClick={() => setSelectedLevel(selectedLevel === lvl ? 'all' : lvl)}
              className={`day-pill-btn ${selectedLevel === lvl ? 'active' : ''}`}
            >
              {lvl}
            </button>
          ))}
        </div>
      </div>

      {/* Bookshelf / Media Grid */}
      {filteredItems.length === 0 ? (
        <div
          className="card-box"
          style={{
            padding: '44px 20px',
            textAlign: 'center',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 10,
          }}
        >
          <BookOpen size={30} style={{ color: 'var(--text-muted)', opacity: 0.55 }} />
          <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-main)' }}>
            Bu bo&apos;limda hozircha materiallar yo&apos;q
          </div>
          <div className="page-subtitle" style={{ maxWidth: 380 }}>
            Kitoblar, video darslar yoki elektron testlarni qo&apos;shib boshlang.
          </div>
          <button
            type="button"
            onClick={() => setIsUploadOpen(true)}
            className="mt-2 inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-slate-900 text-white dark:bg-white dark:text-slate-950 text-[13px] font-semibold hover:bg-slate-800 dark:hover:bg-slate-200 transition cursor-pointer"
          >
            <Plus size={15} />
            <span>Material qo&apos;shish</span>
          </button>
        </div>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))',
            gap: 16,
          }}
        >
          {filteredItems.map((item) => {
            const qCount =
              item.kind === 'test'
                ? item.testMode === 'pdf_mock'
                  ? Number(item.totalQuestions) || Object.keys(item.answerKey || {}).length || 20
                  : Array.isArray(item.quizQuestions)
                  ? item.quizQuestions.length
                  : Number(item.totalQuestions) || 0
                : 0;
            const openLabel =
              item.kind === 'video'
                ? "Ko'rish"
                : item.kind === 'test'
                ? 'Testni ochish'
                : "O'qish";

            return (
              <div
                key={item.id}
                className="card-box"
                onClick={() => setViewerMaterialId(item.id)}
                style={{
                  padding: 14,
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: 12,
                  cursor: 'pointer',
                  borderColor: item.isPrimary ? 'rgba(245, 158, 11, 0.5)' : undefined,
                  transition: 'transform 0.16s ease, box-shadow 0.16s ease',
                }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <LibraryCardCover item={item} height={158} />

                  <div className="flex items-center gap-1.5 text-[12px] text-slate-500 dark:text-slate-400">
                    <span className="font-semibold text-slate-700 dark:text-slate-300">
                      {item.levelBadge || item.level}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1">
                      {item.kind === 'test' && qCount > 0 ? (
                        <>
                          <Clock size={12} />
                          {qCount} savol · {item.timeLimitMin || 45} daq
                        </>
                      ) : (
                        item.duration || item.fileSize || item.author
                      )}
                    </span>
                  </div>

                  <div>
                    <div
                      style={{
                        fontSize: 15.5,
                        fontWeight: 800,
                        color: 'var(--text-main)',
                        lineHeight: 1.32,
                      }}
                    >
                      {item.title}
                    </div>
                    <p
                      className="page-subtitle"
                      style={{
                        marginTop: 4,
                        fontSize: 12.5,
                        lineHeight: 1.48,
                        display: '-webkit-box',
                        WebkitLineClamp: 2,
                        WebkitBoxOrient: 'vertical',
                        overflow: 'hidden',
                      }}
                    >
                      {item.desc}
                    </p>
                  </div>
                </div>

                {/* Card Action Bar: Separate "O'qish/Ko'rish", "TV", Star & Instagram Heart Like */}
                <div
                  style={{
                    paddingTop: 10,
                    borderTop: '1px solid var(--border)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 6,
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <button
                      type="button"
                      className="btn btn-indigo btn-sm"
                      onClick={(e) => {
                        e.stopPropagation();
                        setViewerMaterialId(item.id);
                      }}
                    >
                      {item.kind === 'video' ? <Play size={13} /> : <BookOpen size={13} />}
                      <span>{openLabel}</span>
                    </button>

                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={(e) => handleCastToTv(item, e)}
                      title="TV ekranga chiqarish"
                    >
                      <MonitorPlay size={13} />
                      <span>TV</span>
                    </button>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      disabled={primaryTogglingId === item.id}
                      onClick={(e) => handleTogglePrimary(e, item)}
                      title={item.isPrimary ? 'Asosiydan olish' : 'Asosiy qilish'}
                      style={{
                        padding: '6px 8px',
                        color: item.isPrimary ? '#D97706' : undefined,
                        borderColor: item.isPrimary ? 'rgba(245,158,11,0.5)' : undefined,
                      }}
                    >
                      {primaryTogglingId === item.id ? (
                        <Loader2 size={13} className="animate-spin" />
                      ) : (
                        <Star size={13} fill={item.isPrimary ? 'currentColor' : 'none'} />
                      )}
                    </button>

                    {/* Instagram-style 1-like-per-user heart button (count only) */}
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={(e) => {
                        e.stopPropagation();
                        likeLibraryMaterial(item.id);
                      }}
                      aria-label={`Layk (${item.likes || 0})`}
                      style={{
                        padding: '6px 10px',
                        color: item.likedByMe ? '#EF4444' : undefined,
                        borderColor: item.likedByMe ? 'rgba(239,68,68,0.45)' : undefined,
                      }}
                    >
                      <Heart size={14} fill={item.likedByMe ? '#EF4444' : 'none'} />
                      <span style={{ fontVariantNumeric: 'tabular-nums' }}>{item.likes || 0}</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Upload Material Modal (Isolated Drafts + 3-Mode Electronic Test Builder) */}
      <LibraryUploadModal
        open={isUploadOpen}
        defaultLevel={selectedLevel !== 'all' ? selectedLevel : 'Pre-Intermediate'}
        teacherName={teacher?.name || "O'qituvchi"}
        onClose={() => setIsUploadOpen(false)}
        onCreateMaterial={createLibraryMaterial}
      />

      {/* In-App Book Reader / Video Player / Interactive Electronic Test Viewer */}
      <LibraryMaterialViewer
        item={viewerItem}
        currentTeacher={teacher}
        onClose={() => setViewerMaterialId(null)}
        onLike={likeLibraryMaterial}
        onDelete={handleDelete}
        onCastToTv={(mat) => handleCastToTv(mat)}
      />

      {/* Smart TV Pairing Modal */}
      <TvPairingModal
        open={tvPairModalOpen}
        defaultRoom={defaultRoom}
        onClose={() => {
          setTvPairModalOpen(false);
          setTvPairTargetId(null);
        }}
        onPaired={(tvObj) => {
          setPairedTv(tvObj);
          setTvPairModalOpen(false);
          if (tvPairTargetId) {
            const target = tvPairTargetId;
            setTvPairTargetId(null);
            setViewerMaterialId(null);
            openPresentationMode(target);
          }
        }}
      />
    </section>
  );
}
