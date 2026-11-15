import React, { useState } from 'react';
import { usePlatform } from '../platform/PlatformContext';
import { GROUP_SYLLABUS_MAP, LIBRARY_BOOKS_CATALOG } from '../platform/mockData';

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
    groups,
    activeGroupId,
    setActiveGroupId,
    selectedBookId,
    setSelectedBookId,
    openPresentationMode,
    sendResourceToGroupChat,
    showToast,
  } = usePlatform();

  const [libraryTopCategory, setLibraryTopCategory] = useState('books');
  const [libraryLevelFilter, setLibraryLevelFilter] = useState('all');
  const [activeAudioTrackIdx, setActiveAudioTrackIdx] = useState(0);
  const [isAudioPlaying, setIsAudioPlaying] = useState(false);
  const [audioSpeed, setAudioSpeed] = useState('1.0x');

  const currGroup = groups.find((g) => g.id === activeGroupId) || groups[2] || groups[0] || null;
  if (!currGroup) {
    return (
      <section className="screen-view active" id="screen-lessons">
        <div className="card-box" style={{ padding: '32px 24px', textAlign: 'center' }}>
          <div style={{ fontWeight: 800, fontSize: 16, color: 'var(--text-main)' }}>
            Darsliklar yuklanmoqda...
          </div>
        </div>
      </section>
    );
  }
  const cleanGroupName = currGroup.id;
  const syl = GROUP_SYLLABUS_MAP[currGroup.id] || GROUP_SYLLABUS_MAP['ENG-512'];
  const assignedBook = LIBRARY_BOOKS_CATALOG.find((b) => b.id === syl.bookId) || LIBRARY_BOOKS_CATALOG[4];

  if (selectedBookId) {
    const book = LIBRARY_BOOKS_CATALOG.find((b) => b.id === selectedBookId) || LIBRARY_BOOKS_CATALOG[4];
    const activeTrack = book.tracks[activeAudioTrackIdx] || book.tracks[0];
    const speeds = ['0.75x', '1.0x', '1.25x', '1.5x'];

    return (
      <section className="screen-view active" id="screen-lessons">
        <div className="lib-book-details-shell">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, marginBottom: 16 }}>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => setSelectedBookId(null)}
            >
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2">
                <line x1="19" y1="12" x2="5" y2="12" />
                <polyline points="12 19 5 12 12 5" />
              </svg>
              <span>Kitoblar javoniga qaytish</span>
            </button>

            <div className="lib-group-pills-row">
              <span className="page-subtitle" style={{ marginRight: 4 }}>
                Yuboriladigan guruh:
              </span>
              {groups.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => setActiveGroupId(g.id)}
                  className={`lib-clean-group-btn ${g.id === currGroup.id ? 'active' : ''}`}
                  style={{ padding: '5px 12px', fontSize: 12 }}
                >
                  <span>{g.id}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="lib-details-hero-grid">
            <div className="lib-details-cover-large">
              <img src={book.cover} alt={book.title} />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 16 }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
                  <span className="fin-capsule fin-paid">{book.levelBadge}</span>
                  <span className="fin-capsule fin-shield">{book.pagesCount} sahifa • PDF &amp; Audio</span>
                  {book.isNew && (
                    <span className="fin-capsule" style={{ background: '#FEF3C7', color: '#B45309', border: '1px solid #FDE68A' }}>
                      ★ New (Yangi)
                    </span>
                  )}
                </div>
                <h2 style={{ fontSize: 22, fontWeight: 800, lineHeight: 1.28, color: 'var(--text-main)' }}>{book.title}</h2>
                <div style={{ fontSize: 13.5, fontWeight: 700, color: '#4F46E5', marginTop: 4 }}>Muallif: {book.author}</div>
                <p className="page-subtitle" style={{ marginTop: 10, fontSize: 13.5, lineHeight: 1.55 }}>
                  {book.desc}
                </p>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, paddingTop: 12, borderTop: '1px solid var(--border)' }}>
                <button
                  type="button"
                  className="btn btn-indigo"
                  onClick={() => openPresentationMode(book.id)}
                >
                  <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2.2">
                    <rect x="2" y="3" width="20" height="14" rx="2" />
                    <line x1="8" y1="21" x2="16" y2="21" />
                    <line x1="12" y1="17" x2="12" y2="21" />
                  </svg>
                  <span>O'qish / TV Ekranga Chiqarish (PDF)</span>
                </button>
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() =>
                    sendResourceToGroupChat(cleanGroupName, `Kitob va Uyga vazifa: ${book.title} (${syl.unitCode} • ${syl.pages})`)
                  }
                >
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2">
                    <line x1="22" y1="2" x2="11" y2="13" />
                    <polygon points="22 2 15 22 11 13 2 9 22 2" />
                  </svg>
                  <span>{cleanGroupName} guruhiga vazifa qilib jo'natish</span>
                </button>
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => showToast(`«${book.title}» (${book.pagesCount} sahifa + audio) oflayn xotiraga saqlandi`)}
                >
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2">
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                    <polyline points="7 10 12 15 17 10" />
                    <line x1="12" y1="15" x2="12" y2="3" />
                  </svg>
                  <span>Oflayn yuklab olish</span>
                </button>
              </div>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 18, marginBottom: 18 }}>
            <div className="card-box">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
                <div>
                  <div className="chart-card-title">Teacher's Book (Metodik Qo'llanma va Dars Rejasi)</div>
                  <div className="page-subtitle">Ustoz dars o'tayotganda dars bosqichlari va mashq javoblarini tez ko'rib oladi</div>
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

            <div className="card-box" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 14 }}>
              <div>
                <div className="chart-card-title" style={{ marginBottom: 4 }}>
                  Tarqatma Materiallar (Worksheets &amp; Handouts)
                </div>
                <div className="page-subtitle" style={{ marginBottom: 12 }}>
                  Darsda tarqatish (chop etish) yoki uyga vazifa berish uchun tayyor qo'shimcha mashqlar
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
                      <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          onClick={() => showToast(`«${ws.title}» printer orqali chop etishga tayyorlandi`)}
                        >
                          Chop etish
                        </button>
                        <button
                          type="button"
                          className="btn btn-indigo btn-sm"
                          onClick={() => sendResourceToGroupChat(cleanGroupName, `Tarqatma mashq (Worksheet): ${ws.title}`)}
                        >
                          Yuborish
                        </button>
                      </div>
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
                  if (next) showToast(`${activeTrack.code} (${activeTrack.title}) ijro etilmoqda`);
                }}
              >
                {isAudioPlaying ? (
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor">
                    <rect x="6" y="4" width="4" height="16" />
                    <rect x="14" y="4" width="4" height="16" />
                  </svg>
                ) : (
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor">
                    <polygon points="5 3 19 12 5 21 5 3" />
                  </svg>
                )}
              </button>
              <div>
                <div style={{ fontSize: 13.5, fontWeight: 800, color: 'var(--text-main)' }}>
                  {activeTrack.code} — {activeTrack.title}
                </div>
                <div className="page-subtitle">
                  {isAudioPlaying
                    ? `Ijro etilmoqda • 01:14 / ${activeTrack.dur}`
                    : `Tayyor audio pleer • Davomiyligi: ${activeTrack.dur}`}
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
                onClick={() => setAudioSpeed(speeds[(speeds.indexOf(audioSpeed) + 1) % speeds.length])}
              >
                {audioSpeed}
              </button>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() =>
                  sendResourceToGroupChat(cleanGroupName, `Audio yozuv: ${activeTrack.code} — ${activeTrack.title} (${activeTrack.dur})`)
                }
              >
                {cleanGroupName} ga audio yuborish
              </button>
            </div>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="screen-view active" id="screen-lessons">
      <div className="section-header-bar">
        <div>
          <h1 className="page-h1">Darsliklar</h1>
          <div className="page-subtitle">
            Guruh darsligini TV doskada oching yoki o'quvchilarga uy vazifasi sifatida yuboring
          </div>
        </div>
      </div>

      {/* Group Selector Strip */}
      <div className="lib-top-group-strip">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 12.5, fontWeight: 800, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
            Guruh darsligi:
          </span>
          <div className="lib-group-pills-row">
            {groups.map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => {
                  setActiveGroupId(g.id);
                  showToast(`${g.id} guruhining darslik va vazifalari ochildi`);
                }}
                className={`lib-clean-group-btn ${g.id === currGroup.id ? 'active' : ''}`}
              >
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.2">
                  <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" />
                  <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
                </svg>
                <span>{g.id}</span>
              </button>
            ))}
          </div>
        </div>
        <span className="fin-capsule fin-shield">
          {currGroup.level} • {currGroup.room}
        </span>
      </div>

      {/* Assigned Book Desk */}
      <div className="lib-group-assigned-desk">
        <div className="lib-assigned-book-card">
          <div
            className="lib-assigned-cover-thumb"
            onClick={() => {
              setSelectedBookId(assignedBook.id);
              setActiveAudioTrackIdx(0);
            }}
            title="Kitob tafsilotlarini ochish"
          >
            <img src={assignedBook.cover} alt={assignedBook.title} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
              <span className="fin-capsule fin-paid">{cleanGroupName} • Admin Dars Rejasi</span>
              <span className="page-subtitle">
                {syl.unitCode} • {syl.pages}
              </span>
            </div>
            <div style={{ fontSize: 17.5, fontWeight: 800, color: 'var(--text-main)', lineHeight: 1.3 }}>
              {assignedBook.title}
            </div>
            <div style={{ fontSize: 13, fontWeight: 700, color: '#4F46E5', marginTop: 4 }}>
              Bugungi mavzu: {syl.topic}
            </div>
            <div className="page-subtitle" style={{ marginTop: 4 }}>
              {syl.grammarNote}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 14 }}>
              <button
                type="button"
                className="btn btn-indigo btn-sm"
                onClick={() => openPresentationMode(assignedBook.id)}
              >
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2.2">
                  <rect x="2" y="3" width="20" height="14" rx="2" />
                  <line x1="8" y1="21" x2="16" y2="21" />
                  <line x1="12" y1="17" x2="12" y2="21" />
                </svg>
                <span>Ekranda (TV) Ochish</span>
              </button>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => {
                  setSelectedBookId(assignedBook.id);
                  setActiveAudioTrackIdx(0);
                }}
              >
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                  <polyline points="14 2 14 8 20 8" />
                </svg>
                <span>Kitob &amp; Teacher's Guide</span>
              </button>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() =>
                  sendResourceToGroupChat(cleanGroupName, `Kitob: ${assignedBook.title} (${syl.unitCode} • ${syl.pages})`)
                }
              >
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2">
                  <line x1="22" y1="2" x2="11" y2="13" />
                  <polygon points="22 2 15 22 11 13 2 9 22 2" />
                </svg>
                <span>{cleanGroupName} guruhiga yuborish</span>
              </button>
            </div>
          </div>
        </div>

        <div className="card-box" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 12 }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 8 }}>
              <span style={{ fontSize: 12, fontWeight: 800, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                Avto Uyga Vazifa ({cleanGroupName})
              </span>
              <span className="fin-capsule fin-shield">{syl.unitCode}</span>
            </div>
            <div style={{ fontSize: 15, fontWeight: 800, color: 'var(--text-main)' }}>{syl.hwText}</div>
            <div className="page-subtitle" style={{ marginTop: 6 }}>
              Dars yakunlanganda ushbu kitob sahifalari va listening audio yozuvi avtomatik ravishda {cleanGroupName}{' '}
              o'quvchilariga vazifa bo'lib tushadi.
            </div>
          </div>
          <button
            type="button"
            className="btn btn-indigo btn-sm"
            style={{ width: '100%' }}
            onClick={() => sendResourceToGroupChat(cleanGroupName, `Uyga vazifa (${syl.unitCode}): ${syl.hwText}`)}
          >
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2.2">
              <path d="M9 11l3 3L22 4" />
              <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
            </svg>
            <span>Tayyor uyga vazifani {cleanGroupName} ga yuborish</span>
          </button>
        </div>
      </div>

      {/* Category & Level Filter Tabs */}
      <div className="lib-tabs-bar-container">
        <div className="lib-sliding-tabs">
          {[
            { id: 'books', label: "Books (Kitoblar & Teacher's Guide)" },
            { id: 'podcasts', label: 'Podcasts & Audio' },
            { id: 'worksheets', label: 'Worksheets (Tarqatma materiallar)' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setLibraryTopCategory(t.id)}
              className={`lib-tab-btn ${libraryTopCategory === t.id ? 'active' : ''}`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="day-filter-pills">
          {[
            { id: 'all', label: 'Barcha darajalar' },
            { id: 'Beginner', label: 'A1' },
            { id: 'Elementary', label: 'A2' },
            { id: 'Pre-Intermediate', label: 'B1' },
            { id: 'Intermediate', label: 'B2' },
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
      </div>

      {/* Content */}
      {libraryTopCategory === 'books' &&
        LEVELS_ORDER.filter((lvl) => libraryLevelFilter === 'all' || libraryLevelFilter === lvl).map((lvl) => {
          const booksInLvl = LIBRARY_BOOKS_CATALOG.filter((b) => b.level === lvl);
          if (!booksInLvl.length) return null;
          return (
            <div key={lvl} className="lib-level-shelf-block">
              <div className="lib-shelf-header">
                <div className="lib-shelf-title">
                  <span>{LEVEL_TITLES[lvl]}</span>
                  <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="9 18 15 12 9 6" />
                  </svg>
                </div>
                <span className="page-subtitle">{booksInLvl.length} ta kitob va media to'plam</span>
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
                      {bk.isNew && (
                        <span className="lib-new-ribbon-badge">
                          <svg viewBox="0 0 24 24" width="11" height="11" fill="currentColor">
                            <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                          </svg>
                          <span>New</span>
                        </span>
                      )}
                      {bk.assignedGroups.includes(currGroup.id) && (
                        <span className="lib-group-tag-badge">{cleanGroupName} darsligi</span>
                      )}
                      <img src={bk.cover} alt={bk.title} loading="lazy" />
                    </div>
                    <div className="lib-book-title">{bk.title}</div>
                    <div className="lib-book-stats-row">
                      <span>👍 {bk.likes}</span>
                      <span>👁 {bk.views}</span>
                      <span>{bk.pagesCount} bet</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          );
        })}

      {libraryTopCategory === 'podcasts' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {LIBRARY_BOOKS_CATALOG.flatMap((bk) =>
            bk.tracks.map((tr) => ({ ...tr, bookTitle: bk.title, levelBadge: bk.levelBadge, bookId: bk.id, cover: bk.cover }))
          ).map((tr, idx) => (
            <div
              key={`${tr.bookId}-${idx}`}
              className="card-box"
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 14, padding: '14px 16px' }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 14, minWidth: 0 }}>
                <img src={tr.cover} alt={tr.title} style={{ width: 48, height: 62, borderRadius: 8, objectFit: 'cover', flexShrink: 0 }} />
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                    <span className="fin-capsule fin-shield">
                      {tr.code} • {tr.dur}
                    </span>
                    <span className="page-subtitle">{tr.levelBadge}</span>
                  </div>
                  <div style={{ fontWeight: 800, fontSize: 14 }}>{tr.title}</div>
                  <div className="page-subtitle">{tr.bookTitle}</div>
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => {
                    setSelectedBookId(tr.bookId);
                    setActiveAudioTrackIdx(0);
                    setIsAudioPlaying(true);
                  }}
                >
                  ▶ Pleerda eshitish
                </button>
                <button
                  type="button"
                  className="btn btn-indigo btn-sm"
                  onClick={() => sendResourceToGroupChat(cleanGroupName, `${tr.code}: ${tr.title}`)}
                >
                  {cleanGroupName} ga yuborish
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {libraryTopCategory === 'worksheets' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {LIBRARY_BOOKS_CATALOG.flatMap((bk) =>
            bk.worksheets.map((ws) => ({ ...ws, bookTitle: bk.title, levelBadge: bk.levelBadge, bookId: bk.id }))
          ).map((ws, idx) => (
            <div
              key={`${ws.bookId}-${idx}`}
              className="card-box"
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 14, padding: '14px 16px' }}
            >
              <div>
                <span className="fin-capsule fin-paid">{ws.levelBadge}</span>
                <div style={{ fontWeight: 800, fontSize: 14.5, marginTop: 6 }}>{ws.title}</div>
                <div className="page-subtitle">
                  {ws.bookTitle} • {ws.pages}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => showToast(`«${ws.title}» chop etish (Print PDF) oynasiga yuborildi`)}
                >
                  Chop etish
                </button>
                <button
                  type="button"
                  className="btn btn-indigo btn-sm"
                  onClick={() => sendResourceToGroupChat(cleanGroupName, ws.title)}
                >
                  Vazifa qilib yuborish
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
