import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { usePlatform } from '../platform/PlatformContext';
import { STATUS_CARDS_META, UNITS_LIST } from '../platform/mockData';
import { WEEKDAYS_UZ } from '../../shared/utils/constants';
import { getNowTimeStr } from '../../shared/utils/format';

function StatusCardSvg({ statusKey }) {
  switch (statusKey) {
    case 'active':
      return (
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.2">
          <path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
          <circle cx="8.5" cy="7" r="4" />
          <polyline points="17 11 19 13 23 9" />
        </svg>
      );
    case 'new_trial':
      return (
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.2">
          <path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
          <circle cx="8.5" cy="7" r="4" />
          <line x1="20" y1="8" x2="20" y2="14" />
          <line x1="23" y1="11" x2="17" y2="11" />
        </svg>
      );
    case 'green_list':
      return (
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.2">
          <circle cx="12" cy="8" r="6" />
          <path d="M15.477 12.89L17 22l-5-3-5 3 1.523-9.11" />
        </svg>
      );
    case 'potential_fail':
      return (
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.2">
          <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
          <line x1="12" y1="9" x2="12" y2="13" />
          <line x1="12" y1="17" x2="12.01" y2="17" />
        </svg>
      );
    case 'red_list':
      return (
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.2">
          <circle cx="12" cy="12" r="10" />
          <line x1="12" y1="8" x2="12" y2="12" />
          <line x1="12" y1="16" x2="12.01" y2="16" />
        </svg>
      );
    case 'absent':
      return (
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.2">
          <path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
          <circle cx="8.5" cy="7" r="4" />
          <line x1="18" y1="8" x2="23" y2="13" />
          <line x1="23" y1="8" x2="18" y2="13" />
        </svg>
      );
    case 'black_list':
      return (
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.2">
          <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
          <path d="M7 11V7a5 5 0 0 1 10 0v4" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.2">
          <path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
          <circle cx="8.5" cy="7" r="4" />
          <line x1="23" y1="11" x2="17" y2="11" />
        </svg>
      );
  }
}

export default function HomeScreen() {
  const navigate = useNavigate();
  const {
    groups,
    students,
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
    openStatusListModal,
    openStudentProfileDrawer,
    openMiniChatDrawer,
    openCoinRewardModal,
    openAttendanceReasonModal,
    openScoreXrayModal,
    openMergeUnitsModal,
    openPresentationMode,
    showToast,
  } = usePlatform();

  const [homeBentoSched, setHomeBentoSched] = useState('today');

  const todayRaw = WEEKDAYS_UZ[new Date().getDay()];
  const todayName = todayRaw === 'Yakshanba' ? 'Juma' : todayRaw;

  const sortedGroups = [...groups].sort((a, b) => a.sortMin - b.sortMin);
  const filteredGroups = sortedGroups.filter((g) => {
    if (homeBentoSched === 'today') return g.daysList.includes(todayName) || g.isLive;
    if (homeBentoSched === 'odd') return g.sched === 'odd';
    if (homeBentoSched === 'even') return g.sched === 'even';
    if (homeBentoSched === 'daily') return g.sched === 'daily';
    return true;
  });

  const homeGroupId = filteredGroups.some((g) => g.id === activeGroupId)
    ? activeGroupId
    : filteredGroups[0]?.id || activeGroupId;

  const currGroup = groups.find((g) => g.id === homeGroupId) || groups[2] || groups[0];
  const currUnit = UNITS_LIST[unitIndex] || UNITS_LIST[2];
  const isLessonLive = Boolean(currGroup?.isLive);

  let groupStudents = students.filter((s) => s.group === currGroup.id);
  if (groupStudents.length < 5) groupStudents = students.slice(0, 7);
  if (journalOnlyNotDone) groupStudents = groupStudents.filter((s) => !s.hwDone);

  const totalGrpCount = currGroup.paidCount + currGroup.unpaidCount;
  const hwDoneCount = Math.round(totalGrpCount * (currGroup.hwPct / 100));
  const hwNotDoneCount = Math.max(1, totalGrpCount - hwDoneCount);
  const notDonePct = Math.max(1, 100 - currGroup.hwPct);

  const scoreCls = (v) => (v >= 80 ? 'sb-green' : v >= 60 ? 'sb-yellow' : 'sb-red');

  return (
    <section className="screen-view active" id="screen-home">
      <div className="section-header-bar">
        <div>
          <h1 className="page-h1">Bosh sahifa</h1>
          <div className="page-subtitle" id="homeDynamicSubtitle">
            Guruhni tanlang (ezganda shu joyda ochiladi): dars vaqti boshlanganda «Keldi / Kelmadi» ochiladi, ungacha o'quvchilar tahlili va baholar tarixi ko'rinadi
          </div>
        </div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            id="btnOpenBoardFromHome"
            onClick={() => navigate('/app/lessons')}
          >
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="2" y="3" width="20" height="14" rx="2" />
              <line x1="8" y1="21" x2="16" y2="21" />
              <line x1="12" y1="17" x2="12" y2="21" />
            </svg>
            <span>Darslik va Doska</span>
          </button>
          <button
            type="button"
            className="btn btn-indigo btn-sm"
            id="btnActivateNextHwHome"
            onClick={() => showToast(`Keyingi dars uy vazifasi barcha o'quvchilar ilovasiga yuborildi (${getNowTimeStr()})`)}
          >
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M9 11l3 3L22 4" />
              <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
            </svg>
            <span>Keyingi dars vazifasini yuborish</span>
          </button>
        </div>
      </div>

      {/* 8 KPI STATUS CARDS */}
      <div className="status-cards-grid" id="home8StatusCards">
        {STATUS_CARDS_META.map((c) => (
          <button
            key={c.key}
            type="button"
            className="status-card"
            onClick={() => openStatusListModal(c.key)}
          >
            <div className="sc-top">
              <div>
                <div className="sc-label">{c.label}</div>
                <div className="sc-sub">{c.sub}</div>
              </div>
              <div className="sc-icon" style={{ background: c.bg, color: c.color }}>
                <StatusCardSvg statusKey={c.key} />
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', marginTop: 6 }}>
              <div className="sc-num">
                {c.count} <span style={{ fontSize: 13, fontWeight: 600, color: '#64748B' }}>nafar</span>
              </div>
              <span className="sc-hover-link">Ro'yxat ↗</span>
            </div>
          </button>
        ))}
      </div>

      {/* INTER NATION WORKSPACE */}
      <div id="homeInterNationWorkspace">
        <div className="in-day-switcher-row">
          <div className="in-day-pills-box" style={{ flexWrap: 'wrap', justifyContent: 'center' }}>
            {[
              { id: 'today', label: `Bugungi darslarim (${todayName})` },
              { id: 'odd', label: 'Dush • Chor • Jum' },
              { id: 'even', label: 'Sesh • Pay • Shan' },
              { id: 'daily', label: 'Har kuni (Dush–Jum)' },
              { id: 'all', label: `Barcha Guruhlar (${groups.length})` },
            ].map((pill) => (
              <button
                key={pill.id}
                type="button"
                className={`in-day-pill ${homeBentoSched === pill.id ? 'active' : ''}`}
                onClick={() => setHomeBentoSched(pill.id)}
              >
                {pill.label}
              </button>
            ))}
          </div>
        </div>

        <div className="in-group-tabs-bar">
          {filteredGroups.map((g) => (
            <button
              key={g.id}
              type="button"
              className={`in-group-tab ${g.id === currGroup.id ? 'active' : ''}`}
              onClick={() => setActiveGroupId(g.id)}
            >
              <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                <circle cx="9" cy="7" r="4" />
                <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
                <path d="M16 3.13a4 4 0 0 1 0 7.75" />
              </svg>
              <div style={{ textAlign: 'left' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span>{g.name}</span>
                  {g.isLive && <span className="in-group-tab-live-dot" title="Hozir dars vaqti" />}
                </div>
                <div style={{ fontSize: 11, color: '#64748B', fontWeight: 600 }}>
                  {g.time} • {g.room}
                </div>
              </div>
            </button>
          ))}
        </div>

        <div className="in-bento-4-grid">
          <div className="in-bento-card" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <button type="button" className="in-unit-nav-btn" onClick={prevUnit} title="Oldingi mavzu">
                &lt;
              </button>
              <div style={{ textAlign: 'center', flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 11, color: '#64748B', fontWeight: 700 }}>
                  {currGroup.level} • {currGroup.daysUz}
                </div>
                <div style={{ fontSize: 14.5, fontWeight: 800, marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {mergedUnitsText || currUnit.title}
                </div>
              </div>
              <button type="button" className="in-unit-nav-btn" onClick={nextUnit} title="Keyingi mavzu">
                &gt;
              </button>
            </div>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => openPresentationMode(unitIndex)}
              style={{
                width: '100%',
                padding: '5px 10px',
                fontSize: 11.5,
                borderColor: '#C7D2FE',
                color: '#4338CA',
                background: '#EEF2FF',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
              }}
            >
              <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="2" y="7" width="20" height="15" rx="2" ry="2" />
                <polyline points="17 2 12 7 7 2" />
              </svg>
              <span>Kitobni TV Ekranda ochish ({currUnit.code})</span>
            </button>
          </div>

          <div
            className="in-bento-card"
            style={{ cursor: 'pointer' }}
            onClick={() => setJournalOnlyNotDone(false)}
          >
            <div style={{ flex: 1 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span style={{ fontSize: 12, color: '#64748B', fontWeight: 600 }}>Vazifa bajarganlar</span>
                <span className="fin-capsule fin-paid" style={{ padding: '2px 8px', fontSize: 11 }}>
                  {currGroup.hwPct}%
                </span>
              </div>
              <div style={{ fontSize: 23, fontWeight: 800, marginTop: 4 }}>
                {hwDoneCount} <span style={{ fontSize: 12.5, fontWeight: 600, color: '#64748B' }}>/ {totalGrpCount} nafar</span>
              </div>
              <div style={{ height: 5, background: '#F1F5F9', borderRadius: 99, marginTop: 6, overflow: 'hidden' }}>
                <div style={{ width: `${currGroup.hwPct}%`, height: '100%', background: '#10B981', borderRadius: 99 }} />
              </div>
            </div>
            <div className="in-house-badge" style={{ background: '#10B981' }}>
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.2">
                <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                <polyline points="9 22 9 12 15 12 15 22" />
              </svg>
            </div>
          </div>

          <div
            className="in-bento-card"
            style={{
              cursor: 'pointer',
              ...(journalOnlyNotDone ? { borderColor: '#F43F5E', background: '#FFF1F2' } : {}),
            }}
            onClick={() => setJournalOnlyNotDone((p) => !p)}
          >
            <div style={{ flex: 1 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span style={{ fontSize: 12, color: '#64748B', fontWeight: 600 }}>Bajarmaganlar</span>
                <span className="fin-capsule fin-unpaid" style={{ padding: '2px 8px', fontSize: 11 }}>
                  {notDonePct}%
                </span>
              </div>
              <div style={{ fontSize: 23, fontWeight: 800, marginTop: 4 }}>
                {hwNotDoneCount} <span style={{ fontSize: 12.5, fontWeight: 600, color: '#E11D48' }}>nafar (Ajratish)</span>
              </div>
              <div style={{ height: 5, background: '#F1F5F9', borderRadius: 99, marginTop: 6, overflow: 'hidden' }}>
                <div style={{ width: `${notDonePct}%`, height: '100%', background: '#F43F5E', borderRadius: 99 }} />
              </div>
            </div>
            <div className="in-house-badge" style={{ background: '#F43F5E' }}>
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.2">
                <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                <line x1="9" y1="14" x2="15" y2="14" />
              </svg>
            </div>
          </div>

          <div className="in-bento-card">
            <div>
              <div style={{ fontSize: 12, color: '#64748B', fontWeight: 600 }}>Guruh o'zlashtirishi (KPI)</div>
              <div style={{ fontSize: 23, fontWeight: 800, marginTop: 3 }}>
                {currGroup.rating}% <span style={{ fontSize: 12, color: '#059669', fontWeight: 800 }}>+4.2% ▲</span>
              </div>
              <div style={{ fontSize: 11, color: '#64748B', marginTop: 3, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <span>
                  Davomat: <strong>{currGroup.attPct}%</strong> • AI Tekshiruv
                </span>
                <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                  <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                </svg>
              </div>
            </div>
            <svg width="52" height="52" viewBox="0 0 42 42" style={{ flexShrink: 0 }}>
              <circle cx="21" cy="21" r="15.915" fill="transparent" stroke="#F1F5F9" strokeWidth="4" />
              <circle
                cx="21"
                cy="21"
                r="15.915"
                fill="transparent"
                stroke="#10B981"
                strokeWidth="4"
                strokeLinecap="round"
                strokeDasharray={`${currGroup.rating} ${100 - currGroup.rating}`}
                strokeDashoffset="25"
              />
              <text x="21" y="23.5" textAnchor="middle" fontSize="9.5" fontWeight="800" fill="currentColor">
                {currGroup.rating}%
              </text>
            </svg>
          </div>
        </div>

        {/* MATRIX TABLE */}
        <div className="card-box" style={{ padding: '16px 18px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, marginBottom: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, background: 'var(--bg-subtle)', border: '1px solid var(--border)', padding: '6px 12px', borderRadius: 10, fontWeight: 700, fontSize: 13 }}>
                <span>&lt;</span>
                <span>Oktyabr 2026</span>
                <span>&gt;</span>
              </div>
              {isLessonLive ? (
                <span className="fin-capsule fin-paid">
                  ● Hozir dars vaqti ({currGroup.time}) — «Keldi / Kelmadi» yo'qlamasi ochiq
                </span>
              ) : (
                <span
                  className="fin-capsule"
                  style={{ background: '#EEF2FF', color: '#4338CA', border: '1px solid #C7D2FE' }}
                >
                  🕒 Dars vaqti: {currGroup.time} ({currGroup.daysUz}) — Darsgacha o'quvchilar tahlili
                </span>
              )}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className={`btn ${isLessonLive ? 'btn-outline' : 'btn-indigo'} btn-sm`}
                onClick={() => toggleGroupLiveMode(currGroup.id)}
              >
                {isLessonLive ? "Darsgacha ko'rinishga o'tish" : "Dars vaqti boshlandi (Yo'qlamani ochish)"}
              </button>
              {isLessonLive && (
                <button
                  type="button"
                  className="btn btn-green btn-sm"
                  onClick={() => markAllPresentInGroup(currGroup.id)}
                >
                  Barchasini «Keldi» qilish
                </button>
              )}
              <button type="button" className="btn btn-outline btn-sm" onClick={openMergeUnitsModal}>
                Mavzularni qo'shish (Merge units)
              </button>
            </div>
          </div>

          <div className="gradebook-scroll-wrap">
            <table className="gradebook-table" style={{ minWidth: 940 }}>
              <thead>
                <tr>
                  <th style={{ width: 220 }}>👥 O'quvchilar ({groupStudents.length})</th>
                  {isLessonLive ? (
                    <>
                      <th style={{ width: 230 }}>Bugungi Davomat (Keldi / Ketdi)</th>
                      <th style={{ width: 120 }}>Faollik va Tanga</th>
                    </>
                  ) : (
                    <th style={{ width: 350 }}>O'quvchi haqida ma'lumot va Zaif nuqtasi (Darsgacha)</th>
                  )}
                  <th style={{ textAlign: 'center', background: '#1E293B', color: '#FFFFFF', borderRadius: '8px 0 0 0' }}>
                    03-Okt<div style={{ fontSize: 10, opacity: 0.8 }}>10.1</div>
                  </th>
                  <th style={{ textAlign: 'center', background: '#1E293B', color: '#FFFFFF' }}>
                    10-Okt<div style={{ fontSize: 10, opacity: 0.8 }}>11.1</div>
                  </th>
                  <th style={{ textAlign: 'center', background: '#1E293B', color: '#FFFFFF' }}>
                    14-Okt<div style={{ fontSize: 10, opacity: 0.8 }}>11.2</div>
                  </th>
                  <th style={{ textAlign: 'center', background: '#1E293B', color: '#FFFFFF' }}>
                    19-Okt<div style={{ fontSize: 10, opacity: 0.8 }}>12.1</div>
                  </th>
                  <th style={{ textAlign: 'center', background: '#EA580C', color: '#FFFFFF', borderRadius: '0 8px 0 0' }}>
                    22-Okt<div style={{ fontSize: 10 }}>12.3</div>
                  </th>
                </tr>
              </thead>
              <tbody>
                {groupStudents.map((s, idx) => {
                  const s1 = Math.min(100, Math.max(40, s.rating - 6));
                  const s2 = Math.min(100, Math.max(45, s.rating - 3));
                  const s3 = Math.min(100, Math.max(38, s.rating - 4));
                  const s4 = Math.min(100, Math.max(42, s.rating - 2));
                  const s5 = s.hwDone ? s.rating : 0;

                  return (
                    <tr key={s.id}>
                      <td>
                        <div
                          onClick={() => openStudentProfileDrawer(s.id)}
                          style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer' }}
                        >
                          <span style={{ fontWeight: 800, color: '#64748B', width: 18 }}>{idx + 1}</span>
                          <img
                            src={s.avatar}
                            alt={s.name}
                            style={{
                              width: 36,
                              height: 36,
                              borderRadius: '50%',
                              objectFit: 'cover',
                              border: `2px solid ${s.rating >= 80 ? '#10B981' : s.rating >= 60 ? '#F59E0B' : '#F43F5E'}`,
                            }}
                          />
                          <div>
                            <div style={{ fontWeight: 800, fontSize: 13 }}>{s.name}</div>
                            <div style={{ fontSize: 11, color: '#64748B' }}>
                              {s.id} • {s.phone}
                            </div>
                          </div>
                        </div>
                      </td>

                      {isLessonLive ? (
                        <>
                          <td>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                              <div className="att-segment-group">
                                <button
                                  type="button"
                                  className={`att-seg-btn seg-present ${s.att === 'present' ? 'active' : ''}`}
                                  onClick={() => {
                                    setStudentAttendance(s.id, 'present', '');
                                    showToast(`${s.name}: Keldi (${getNowTimeStr()})`);
                                  }}
                                >
                                  Keldi
                                </button>
                                <button
                                  type="button"
                                  className={`att-seg-btn seg-late ${s.att === 'late' ? 'active' : ''}`}
                                  onClick={() => openAttendanceReasonModal(s.id, 'late')}
                                >
                                  Kechikdi
                                </button>
                                <button
                                  type="button"
                                  className={`att-seg-btn ${s.att === 'excused' ? 'active' : ''}`}
                                  style={s.att === 'excused' ? { background: '#4338CA', color: '#FFF' } : {}}
                                  onClick={() => openAttendanceReasonModal(s.id, 'excused')}
                                >
                                  Sababli
                                </button>
                                <button
                                  type="button"
                                  className={`att-seg-btn seg-absent ${s.att === 'absent' ? 'active' : ''}`}
                                  onClick={() => {
                                    setStudentAttendance(s.id, 'absent', '🚨 Kelmadi — Qabulxona ogohlantirildi!');
                                    showToast(`🚨 ${s.name} kelmadi: Qabulxonaga tezkor xabar yuborildi!`);
                                  }}
                                >
                                  Kelmadi
                                </button>
                              </div>
                              {s.attReason && (
                                <div style={{ fontSize: 11, fontWeight: 700, color: s.att === 'absent' ? '#E11D48' : '#4338CA' }}>
                                  {s.attReason}
                                </div>
                              )}
                            </div>
                          </td>
                          <td>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                              <button
                                type="button"
                                className="act-svg-btn"
                                onClick={() => openCoinRewardModal(s.id)}
                                title="Tanga berish"
                              >
                                +{s.coins}
                              </button>
                              <button
                                type="button"
                                className="act-svg-btn"
                                onClick={() => openMiniChatDrawer(s.id)}
                                title="Xabar yozish"
                              >
                                Chat
                              </button>
                            </div>
                          </td>
                        </>
                      ) : (
                        <td>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                            <div>
                              <div style={{ fontSize: 12.5, fontWeight: 700, color: s.rating < 60 ? '#E11D48' : 'inherit' }}>
                                {s.weak}
                              </div>
                              <div style={{ fontSize: 11, color: '#64748B' }}>
                                O'rtacha: <strong>{s.rating}%</strong> • Vazifa: <strong>{s.hwDone ? 'Bajarilgan' : 'Topshirmagan'}</strong>
                                {s.attReason && (
                                  <>
                                    {' '}• <span style={{ color: '#4338CA' }}>{s.attReason}</span>
                                  </>
                                )}
                              </div>
                            </div>
                            <div style={{ display: 'flex', gap: 4 }}>
                              <button
                                type="button"
                                className="btn btn-outline btn-sm"
                                style={{ padding: '4px 8px', fontSize: 11 }}
                                onClick={() => openStudentProfileDrawer(s.id)}
                              >
                                Profil
                              </button>
                              <button
                                type="button"
                                className="btn btn-outline btn-sm"
                                style={{ padding: '4px 8px', fontSize: 11 }}
                                onClick={() => openMiniChatDrawer(s.id)}
                              >
                                Chat
                              </button>
                            </div>
                          </div>
                        </td>
                      )}

                      {[s1, s2, s3, s4, s5].map((sc, k) => (
                        <td key={k} style={{ textAlign: 'center' }}>
                          <span
                            className={`score-bubble ${scoreCls(sc)}`}
                            onClick={() => openScoreXrayModal(s.id, sc)}
                          >
                            {sc}
                          </span>
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  );
}
