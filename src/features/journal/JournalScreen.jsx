import React, { useState } from 'react';
import { usePlatform } from '../platform/PlatformContext';
import { UNITS_LIST } from '../platform/mockData';
import { getNowTimeStr } from '../../shared/utils/format';
import {
  evaluateLessonStartEligibility,
  evaluateAttendanceEligibility,
} from '../finance/financeUtils';
import { Play, Square, Lock, Check } from 'lucide-react';

export default function JournalScreen() {
  const {
    groups,
    students,
    activeGroupId,
    setActiveGroupId,
    unitIndex,
    prevUnit,
    nextUnit,
    mergedUnitsText,
    setMergedUnitsText,
    journalOnlyNotDone,
    setJournalOnlyNotDone,
    toggleGroupLiveMode,
    setStudentAttendance,
    markAllPresentInGroup,
    setStudentActivity,
    openStatusListModal,
    openStudentProfileDrawer,
    openMiniChatDrawer,
    openCoinRewardModal,
    openSupportBookingModal,
    openScoreXrayModal,
    openChatInMessenger,
    showToast,
  } = usePlatform();

  const [schedFilter, setSchedFilter] = useState('all');
  const [showAllStudentsInJournal, setShowAllStudentsInJournal] = useState(false);

  const sortedGroups = [...groups].sort(
    (a, b) => (b.isPinned ? 1 : 0) - (a.isPinned ? 1 : 0) || (a.sortMin || 0) - (b.sortMin || 0)
  );
  const visibleGroups = sortedGroups.filter(
    (g) => schedFilter === 'all' || g.sched === schedFilter || g.id === activeGroupId
  );

  const currGroup = groups.find((g) => g.id === activeGroupId) || groups[2] || groups[0] || null;
  const currUnit = UNITS_LIST[unitIndex] || UNITS_LIST[2];
  const isLessonLive = Boolean(currGroup?.isLive);
  const lessonEligibility = evaluateLessonStartEligibility(currGroup);
  const attendanceEligibility = evaluateAttendanceEligibility(currGroup);

  if (!currGroup) {
    return (
      <section className="screen-view active" id="screen-marks">
        <div className="card-box" style={{ padding: '32px 24px', textAlign: 'center' }}>
          <div style={{ fontWeight: 800, fontSize: 16, color: 'var(--text-main)' }}>
            Jurnal uchun guruhlar yuklanmoqda...
          </div>
        </div>
      </section>
    );
  }

  const currGroupStudents = students.filter((s) => s.group === currGroup.id);

  let rows = showAllStudentsInJournal ? students : currGroupStudents;
  if (journalOnlyNotDone) rows = rows.filter((s) => !s.hwDone);

  const totalGrp = currGroupStudents.length;
  const hwDoneCount = currGroupStudents.filter((s) => s.hwDone).length;
  const hwNotDoneCount = Math.max(0, totalGrp - hwDoneCount);

  return (
    <section className="screen-view active" id="screen-marks">
      <div className="section-header-bar">
        <div>
          <h1 className="page-h1">Jurnal</h1>
          <div className="page-subtitle">
            {groups.length} ta guruh • {students.length} nafar o&apos;quvchi
          </div>
        </div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <div className="day-filter-pills" id="marksScheduleDayFilter">
            {[
              { id: 'all', label: `Barcha guruhlar • ${groups.length}` },
              { id: 'odd', label: 'Dush – Chor – Jum' },
              { id: 'even', label: 'Sesh – Pay – Shan' },
              { id: 'daily', label: 'Har kuni' },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setSchedFilter(f.id)}
                className={`day-pill-btn ${schedFilter === f.id ? 'active' : ''}`}
              >
                {f.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="btn btn-indigo"
            onClick={() => showToast(`${currGroup.id} guruhi uchun keyingi dars vazifasi yuborildi`)}
          >
            Vazifani yuborish
          </button>
        </div>
      </div>

      {/* Group Tabs */}
      <div className="group-tabs-strip" id="marksGroupTabsStrip">
        {visibleGroups.map((g) => (
          <button
            key={g.id}
            type="button"
            onClick={() => {
              setActiveGroupId(g.id);
              setShowAllStudentsInJournal(false);
            }}
            className={`group-tab-btn ${g.id === activeGroupId && !showAllStudentsInJournal ? 'active' : ''}`}
          >
            <span style={{ opacity: 0.85, fontWeight: 800 }}>{g.time.split('–')[0].trim()}</span>
            <span>• {g.name}</span>
          </button>
        ))}
        <button
          type="button"
          onClick={() => setShowAllStudentsInJournal(true)}
          className={`group-tab-btn ${showAllStudentsInJournal ? 'active' : ''}`}
        >
          <span>Barcha {students.length} o'quvchi</span>
        </button>
      </div>

      {/* 4 Summary Widgets */}
      <div className="xray-widgets-grid">
        <div className="xray-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="page-subtitle">Bugungi mavzu</span>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => {
                setMergedUnitsText('Pre-Intermediate • Unit 12.3 + Unit 12.4');
                showToast(`Unit 12.3 va Unit 12.4 birlashtirildi`);
              }}
            >
              Mavzularni qo'shish
            </button>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 }}>
            <button type="button" className="act-svg-btn" onClick={prevUnit} title="Oldingi mavzu">
              &lt;
            </button>
            <div style={{ fontWeight: 800, fontSize: 14.5, color: 'var(--text-main)', textAlign: 'center' }}>
              {mergedUnitsText || currUnit.title}
            </div>
            <button type="button" className="act-svg-btn" onClick={nextUnit} title="Keyingi mavzu">
              &gt;
            </button>
          </div>
          <div className="page-subtitle" style={{ textAlign: 'center' }}>
            {currUnit.topic}
          </div>
        </div>

        <div
          className="xray-card clickable-xray"
          onClick={() => openStatusListModal('green_list')}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontWeight: 800, color: 'var(--text-main)' }}>Vazifa bajarganlar</span>
            <span className="fin-capsule fin-shield">{currGroup.hwPct}%</span>
          </div>
          <div style={{ fontSize: 24, fontWeight: 800 }}>
            {hwDoneCount} / {totalGrp} o'quvchi
          </div>
          <div className="page-subtitle">Ro'yxatni ko'rish</div>
        </div>

        <div
          className="xray-card clickable-xray"
          onClick={() => setJournalOnlyNotDone((p) => !p)}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontWeight: 800, color: 'var(--text-main)' }}>Vazifa bajarmaganlar</span>
            <span className="fin-capsule fin-shield">{hwNotDoneCount} nafar</span>
          </div>
          <div style={{ fontSize: 14, fontWeight: 800, color: 'var(--text-main)' }}>
            4-mashq: Past Continuous so'roq shakli
          </div>
          <div style={{ fontSize: 12, color: 'var(--accent-primary)', fontWeight: 700 }}>
            {journalOnlyNotDone ? "Barchasini ko'rsatish ➔" : 'Bajarmaganlarni ajratish ➔'}
          </div>
        </div>

        <div className="xray-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontWeight: 800, color: 'var(--text-main)' }}>Guruh o&apos;zlashtirishi</span>
            <span className="fin-capsule fin-shield">Davomat: {currGroup.attPct}%</span>
          </div>
          <div style={{ fontSize: 22, fontWeight: 800, color: 'var(--text-main)' }}>
            O&apos;rtacha: {currGroup.rating}%
          </div>
          <div className="page-subtitle">
            {currGroup.level} • {totalGrp} nafar o&apos;quvchi
          </div>
        </div>
      </div>

      {/* Gradebook Table */}
      <div className="gradebook-card">
        <div className="gradebook-toolbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <strong style={{ fontSize: 15 }}>
              {showAllStudentsInJournal
                ? `Barcha guruhlar (${students.length} nafar o'quvchi)`
                : `${currGroup.name} • ${currGroup.time}`}
            </strong>
            {journalOnlyNotDone && (
              <span className="fin-capsule fin-shield">
                Faqat vazifa bajarmaganlar{' '}
                <button
                  type="button"
                  onClick={() => setJournalOnlyNotDone(false)}
                  style={{ marginLeft: 6, color: 'inherit', fontWeight: 800 }}
                >
                  ✕
                </button>
              </span>
            )}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              id="btnToggleLessonJournal"
              className={`btn btn-sm ${
                isLessonLive
                  ? 'btn-red'
                  : lessonEligibility.allowed
                  ? 'btn-indigo'
                  : 'btn-outline'
              }`}
              onClick={() => toggleGroupLiveMode(currGroup.id)}
              title={lessonEligibility.message}
            >
              {isLessonLive ? (
                <Square size={13} fill="currentColor" />
              ) : lessonEligibility.allowed ? (
                <Play size={13} fill="currentColor" />
              ) : (
                <Lock size={13} />
              )}
              <span>
                {isLessonLive
                  ? 'Darsni yakunlash'
                  : lessonEligibility.allowed
                  ? 'Darsni boshlash'
                  : lessonEligibility.shortHint}
              </span>
            </button>
            <button
              type="button"
              id="btnMarkAllPresentJournal"
              className={`btn btn-sm ${isLessonLive ? 'btn-green' : 'btn-outline'}`}
              onClick={() => markAllPresentInGroup(showAllStudentsInJournal ? 'all' : currGroup.id)}
              title={attendanceEligibility.message}
            >
              <Check size={14} />
              <span>Barchasi keldi</span>
            </button>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => openChatInMessenger(currGroup.id, 'channels')}
            >
              Guruh kanaliga yozish
            </button>
          </div>
        </div>

        <div className="journal-desktop-table">
        <div className="gradebook-scroll-wrap">
          <table className="gradebook-table">
            <thead>
              <tr>
                <th># • O&apos;quvchi</th>
                <th>Bugungi davomat</th>
                <th>Faollik 1–5</th>
                <th>Uy vazifasi</th>
                <th>O&apos;zlashtirish</th>
                <th>Amallar</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((s, idx) => {
                const isBlack = s.finance === 'black';
                return (
                  <tr key={s.id}>
                    <td>
                      <div
                        onClick={() => openStudentProfileDrawer(s.id)}
                        style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer' }}
                      >
                        <span style={{ fontWeight: 800, width: 20, color: 'var(--text-muted)' }}>
                          {idx + 1}
                        </span>
                        <img
                          src={s.avatar}
                          alt={s.name}
                          style={{
                            width: 40,
                            height: 40,
                            borderRadius: 10,
                            objectFit: 'cover',
                            border: '1.5px solid var(--border)',
                          }}
                        />
                        <div>
                          <div style={{ fontWeight: 800, fontSize: 13.5, color: 'var(--text-main)' }}>
                            {s.name}{' '}
                            <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                              ({s.group})
                            </span>
                          </div>
                          <div
                            style={{
                              fontSize: 11.5,
                              color: 'var(--text-secondary)',
                              fontWeight: 600,
                            }}
                          >
                            {s.phone || '—'}
                          </div>
                        </div>
                      </div>
                    </td>

                    <td>
                      <div className={`att-segment-group ${!isLessonLive ? 'is-locked' : ''}`}>
                        {[
                          { key: 'present', label: 'Keldi', cls: 'seg-present' },
                          { key: 'late', label: 'Kechikdi', cls: 'seg-late' },
                          { key: 'absent', label: 'Kelmadi', cls: 'seg-absent' },
                        ].map((seg) => (
                          <button
                            key={seg.key}
                            type="button"
                            onClick={() => {
                              if (setStudentAttendance(s.id, seg.key)) {
                                showToast(
                                  `${s.name}: bugungi davomat «${seg.label}» deb saqlandi (${getNowTimeStr()})`
                                );
                              }
                            }}
                            className={`att-seg-btn ${seg.cls} ${s.att === seg.key ? 'active' : ''}`}
                          >
                            {seg.label}
                          </button>
                        ))}
                      </div>
                    </td>

                    <td>
                      {isBlack ? (
                        '—'
                      ) : (
                        <div className="act-pills-wrap">
                          {[1, 2, 3, 4, 5].map((n) => (
                            <button
                              key={n}
                              type="button"
                              onClick={() => setStudentActivity(s.id, n)}
                              className={`act-pill ${s.act === n ? 'active' : ''}`}
                            >
                              {n}
                            </button>
                          ))}
                        </div>
                      )}
                    </td>

                    <td>
                      <button
                        type="button"
                        onClick={() => openScoreXrayModal(s.id, s.rating)}
                        className="fin-capsule fin-shield"
                      >
                        {s.hwDone ? 'Bajarilgan' : 'Topshirmagan'}
                      </button>
                    </td>

                    <td>
                      <span
                        className={`score-bubble ${
                          s.rating >= 80 ? 'sb-green' : s.rating >= 60 ? 'sb-yellow' : 'sb-red'
                        }`}
                        onClick={() => openScoreXrayModal(s.id, s.rating)}
                        title="Batafsil ko'rsatkichlar"
                      >
                        {s.rating}%
                      </span>
                    </td>

                    <td>
                      <div className="action-svg-group">
                        <button
                          type="button"
                          className="act-svg-btn"
                          onClick={() => openMiniChatDrawer(s.id)}
                          title="O'quvchiga xabar yozish"
                        >
                          <span>Xabar</span>
                        </button>
                        <button
                          type="button"
                          className="act-svg-btn"
                          onClick={() => openCoinRewardModal(s.id)}
                          title="Rag'batlantirish tangasi berish"
                        >
                          <span>+{s.coins}</span>
                        </button>
                        <button
                          type="button"
                          className="act-svg-btn"
                          onClick={() => openSupportBookingModal(s.id)}
                          title="Yordamchi ustozga biriktirish"
                        >
                          <span>Ko'mak</span>
                        </button>
                        <button
                          type="button"
                          className="act-svg-btn"
                          onClick={() => openStudentProfileDrawer(s.id)}
                          title="O'quvchi profili"
                        >
                          <span>Profil</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        </div>

        <div className="journal-mobile-roster">
          {!isLessonLive && (
            <div className="mob-home-sched-banner">
              <Lock size={14} style={{ flexShrink: 0 }} />
              <span>
                {lessonEligibility.allowed
                  ? `Yo'qlama uchun darsni boshlang (${currGroup.time})`
                  : lessonEligibility.message}
              </span>
            </div>
          )}

          <div className="mob-home-cards-list">
            {rows.map((s) => {
              const isBlack = s.finance === 'black';
              return (
                <div key={`mob-journal-${s.id}`} className="mob-home-student-card">
                  <div className="mob-home-card-top">
                    <button
                      type="button"
                      className="mob-home-student-trigger"
                      onClick={() => openStudentProfileDrawer(s.id)}
                    >
                      <img src={s.avatar} alt={s.name} className="mob-home-avatar" />
                      <div className="mob-home-student-info">
                        <div className="mob-home-student-name">
                          {s.name}{' '}
                          <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)' }}>
                            ({s.group})
                          </span>
                        </div>
                        <div className="mob-home-student-sub">
                          {s.hwDone ? 'Vazifa bajarilgan' : 'Topshirmagan'} • +{s.coins || 0} tanga
                        </div>
                      </div>
                    </button>

                    <div className="mob-home-card-actions">
                      <button
                        type="button"
                        className="fin-capsule fin-shield"
                        style={{ padding: '4px 8px', fontSize: 11.5 }}
                        onClick={() => openScoreXrayModal(s.id, s.rating)}
                        title="Vazifa va reyting"
                      >
                        {s.rating}%
                      </button>
                    </div>
                  </div>

                  <div className={`mob-home-att-bar ${!isLessonLive ? 'is-locked' : ''}`}>
                    {[
                      { key: 'present', label: 'Keldi', cls: 'seg-present' },
                      { key: 'late', label: 'Kechikdi', cls: 'seg-late' },
                      { key: 'absent', label: 'Kelmadi', cls: 'seg-absent' },
                    ].map((seg) => (
                      <button
                        key={seg.key}
                        type="button"
                        onClick={() => {
                          if (setStudentAttendance(s.id, seg.key)) {
                            showToast(
                              `${s.name}: bugungi davomat «${seg.label}» deb saqlandi (${getNowTimeStr()})`
                            );
                          }
                        }}
                        className={`mob-home-att-btn ${seg.cls} ${s.att === seg.key ? 'active' : ''}`}
                      >
                        {seg.label}
                      </button>
                    ))}
                    <button
                      type="button"
                      className="mob-home-coin-btn"
                      onClick={() => openCoinRewardModal(s.id)}
                      aria-label={`${s.name} ga tanga berish`}
                    >
                      <span>+{s.coins || 0}</span>
                    </button>
                  </div>

                  <div className="mob-journal-act-row">
                    {!isBlack ? (
                      <div className="act-pills-wrap">
                        {[1, 2, 3, 4, 5].map((n) => (
                          <button
                            key={n}
                            type="button"
                            onClick={() => setStudentActivity(s.id, n)}
                            className={`act-pill ${s.act === n ? 'active' : ''}`}
                          >
                            {n}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <span className="page-subtitle">Faollik yopilgan</span>
                    )}
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="act-svg-btn"
                        onClick={() => openMiniChatDrawer(s.id)}
                      >
                        <span>Xabar</span>
                      </button>
                      <button
                        type="button"
                        className="act-svg-btn"
                        onClick={() => openSupportBookingModal(s.id)}
                      >
                        <span>Ko&apos;mak</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
