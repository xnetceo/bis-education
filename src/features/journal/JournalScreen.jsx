import React, { useState } from 'react';
import { usePlatform } from '../platform/PlatformContext';
import {
  evaluateLessonStartEligibility,
  evaluateAttendanceEligibility,
  getUnmarkedAttendanceReminder,
} from '../finance/financeUtils';
import { Play, Square, Lock, Check, Pencil, Bell } from 'lucide-react';

export default function JournalScreen() {
  const {
    groups,
    students,
    curriculumUnits,
    activeGroupId,
    setActiveGroupId,
    unitIndex,
    prevUnit,
    nextUnit,
    mergedUnitsText,
    journalOnlyNotDone,
    setJournalOnlyNotDone,
    toggleGroupLiveMode,
    setStudentAttendance,
    markAllPresentInGroup,
    setStudentActivity,
    openCurriculumEditorModal,
    openMergeUnitsModal,
    openStatusListModal,
    openStudentProfileDrawer,
    openMiniChatDrawer,
    openCoinRewardModal,
    openSupportBookingModal,
    openScoreXrayModal,
    openChatInMessenger,
  } = usePlatform();

  const [schedFilter] = useState('all');
  const [showAllStudentsInJournal, setShowAllStudentsInJournal] = useState(false);

  const sortedGroups = [...groups].sort(
    (a, b) => (b.isPinned ? 1 : 0) - (a.isPinned ? 1 : 0) || (a.sortMin || 0) - (b.sortMin || 0)
  );
  const visibleGroups = sortedGroups.filter(
    (g) => schedFilter === 'all' || g.sched === schedFilter || g.id === activeGroupId
  );

  const currGroup = groups.find((g) => g.id === activeGroupId) || groups[0] || null;
  const fallbackDbUnit =
    Array.isArray(curriculumUnits) && curriculumUnits.length > 0
      ? curriculumUnits[unitIndex % curriculumUnits.length]
      : null;
  const displayUnitTitle =
    mergedUnitsText ||
    currGroup?.unit ||
    (currGroup?.unitCode ? `${currGroup.level} • ${currGroup.unitCode}` : '') ||
    fallbackDbUnit?.title ||
    `${currGroup?.level || 'Dars'} • Mavzu kiritilmagan`;
  const displayUnitTopic =
    currGroup?.unitTopic ||
    fallbackDbUnit?.topic ||
    `${currGroup?.daysUz || ''} • ${currGroup?.time || ''}`;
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
  const unmarkedReminder = getUnmarkedAttendanceReminder(currGroupStudents, currGroup.id);

  let rows = showAllStudentsInJournal ? students : currGroupStudents;
  if (journalOnlyNotDone) rows = rows.filter((s) => !s.hwDone);

  const totalGrp = currGroupStudents.length;
  const hwDoneCount = currGroupStudents.filter((s) => s.hwDone).length;
  const hwNotDoneCount = Math.max(0, totalGrp - hwDoneCount);

  return (
    <section className="screen-view active" id="screen-marks">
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
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
            <span className="page-subtitle">
              {currGroup.level} • {currGroup.daysUz}
            </span>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                id="btnEditCurriculumJournal"
                className="btn btn-outline btn-sm"
                onClick={() => openCurriculumEditorModal(currGroup.id)}
                title="Dars jadvali va mavzuni tahrirlash"
              >
                <Pencil size={12} />
                <span>Tahrirlash</span>
              </button>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={openMergeUnitsModal}
              >
                Biriktirish
              </button>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 }}>
            <button type="button" className="act-svg-btn" onClick={prevUnit} title="Oldingi mavzu">
              &lt;
            </button>
            <div style={{ fontWeight: 800, fontSize: 14.5, color: 'var(--text-main)', textAlign: 'center' }}>
              {displayUnitTitle}
            </div>
            <button type="button" className="act-svg-btn" onClick={nextUnit} title="Keyingi mavzu">
              &gt;
            </button>
          </div>
          <div className="page-subtitle" style={{ textAlign: 'center' }}>
            {displayUnitTopic}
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
            {hwDoneCount} / {totalGrp} o&apos;quvchi
          </div>
          <div className="page-subtitle">Ro&apos;yxatni ko&apos;rish</div>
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
            {currGroup.unitTopic || displayUnitTitle}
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
              className={`btn btn-sm ${isLessonLive ? 'btn-red' : 'btn-indigo'}`}
              onClick={() => toggleGroupLiveMode(currGroup.id)}
              title={lessonEligibility.message}
            >
              {isLessonLive ? (
                <Square size={13} fill="currentColor" />
              ) : (
                <Play size={13} fill="currentColor" />
              )}
              <span>{isLessonLive ? 'Darsni yakunlash' : 'Darsni boshlash'}</span>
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

        {isLessonLive && unmarkedReminder.unmarkedCount > 0 && (
          <div
            role="status"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              flexWrap: 'wrap',
              padding: '10px 14px',
              margin: '0 16px 12px',
              borderRadius: 12,
              border: '1px solid var(--border)',
              background: 'var(--bg-secondary)',
              color: 'var(--text-primary)',
              fontSize: 13,
              fontWeight: 700,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Bell size={16} style={{ color: 'var(--accent-primary)', flexShrink: 0 }} />
              <span>{unmarkedReminder.reminderText}</span>
            </div>
            <button
              type="button"
              className="btn btn-sm btn-green"
              onClick={() => markAllPresentInGroup(currGroup.id)}
            >
              Barchasini belgilash
            </button>
          </div>
        )}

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
              {rows.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    style={{
                      textAlign: 'center',
                      padding: '32px 16px',
                      color: 'var(--text-secondary)',
                      fontWeight: 700,
                      fontSize: 13.5,
                    }}
                  >
                    Hozircha o&apos;quvchilar qo&apos;shilmagan — 0 ta o&apos;quvchi
                  </td>
                </tr>
              ) : null}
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
                            onClick={() => setStudentAttendance(s.id, seg.key)}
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
            {rows.length === 0 && (
              <div
                className="mob-home-student-card"
                style={{
                  textAlign: 'center',
                  padding: '24px 16px',
                  color: 'var(--text-secondary)',
                  fontWeight: 700,
                  fontSize: 13,
                }}
              >
                Hozircha o&apos;quvchilar qo&apos;shilmagan — 0 ta o&apos;quvchi
              </div>
            )}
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
                        onClick={() => setStudentAttendance(s.id, seg.key)}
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
