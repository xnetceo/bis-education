import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { usePlatform } from '../platform/PlatformContext';
import { UNITS_LIST } from '../platform/mockData';
import { getNowTimeStr } from '../../shared/utils/format';

export default function JournalScreen() {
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
    setMergedUnitsText,
    journalOnlyNotDone,
    setJournalOnlyNotDone,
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
    formatMoney,
    formatSharePct,
    showToast,
  } = usePlatform();

  const [schedFilter, setSchedFilter] = useState('all');

  const sortedGroups = [...groups].sort((a, b) => a.sortMin - b.sortMin);
  const visibleGroups = sortedGroups.filter(
    (g) => schedFilter === 'all' || g.sched === schedFilter || g.id === activeGroupId
  );

  const currGroup = groups.find((g) => g.id === activeGroupId) || groups[2] || groups[0];
  const currUnit = UNITS_LIST[unitIndex] || UNITS_LIST[2];

  const paidSum = currGroup.paidCount * currGroup.price;
  const shareSum = Math.round(paidSum * 0.52);

  let rows = students.filter((s) => s.group === activeGroupId || activeGroupId === 'ENG-512');
  if (journalOnlyNotDone) rows = rows.filter((s) => !s.hwDone);

  const totalGrp = currGroup.paidCount + currGroup.unpaidCount;
  const hwDoneCount = Math.round(totalGrp * (currGroup.hwPct / 100));
  const hwNotDoneCount = Math.max(1, totalGrp - hwDoneCount);

  return (
    <section className="screen-view active" id="screen-marks">
      <div className="section-header-bar">
        <div>
          <h1 className="page-h1">Bugungi Dars Jurnali va Davomat</h1>
          <div className="page-subtitle">Guruhlar dars boshlanish vaqti (09:00 dan 18:30 gacha) ketma-ketligida joylashgan</div>
        </div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <div className="day-filter-pills" id="marksScheduleDayFilter">
            {[
              { id: 'all', label: 'Barcha guruhlar (7)' },
              { id: 'odd', label: 'Dushanba – Chorshanba – Juma' },
              { id: 'even', label: 'Seshanba – Payshanba – Shanba' },
              { id: 'daily', label: 'Har kuni (Dush–Juma)' },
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
            onClick={() => showToast(`${currGroup.id} guruhi uchun keyingi dars vazifasi yuborildi (${getNowTimeStr()})`)}
          >
            Keyingi dars vazifasini yuborish
          </button>
        </div>
      </div>

      {/* Group Tabs */}
      <div className="group-tabs-strip" id="marksGroupTabsStrip">
        {visibleGroups.map((g) => (
          <button
            key={g.id}
            type="button"
            onClick={() => setActiveGroupId(g.id)}
            className={`group-tab-btn ${g.id === activeGroupId ? 'active' : ''}`}
          >
            <span style={{ opacity: 0.85, fontWeight: 800 }}>{g.time.split('–')[0].trim()}</span>
            <span>• {g.name}</span>
            {g.isLive && (
              <span className="fin-capsule fin-paid" style={{ padding: '2px 7px', fontSize: 10 }}>
                Hozir dars
              </span>
            )}
          </button>
        ))}
      </div>

      {/* 4 X-Ray Summary Widgets */}
      <div className="xray-widgets-grid">
        <div className="xray-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="page-subtitle">Bugungi o'tilayotgan mavzu</span>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => {
                setMergedUnitsText('Pre-Intermediate • Unit 12.3 + Unit 12.4 (Birlashtirilgan)');
                showToast(`Unit 12.3 va Unit 12.4 birlashtirildi (${getNowTimeStr()})`);
              }}
            >
              Mavzularni qo'shish
            </button>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 }}>
            <button type="button" className="act-svg-btn" onClick={prevUnit} title="Oldingi mavzu">
              &lt;
            </button>
            <div style={{ fontWeight: 800, fontSize: 14.5, color: 'var(--indigo-900)', textAlign: 'center' }}>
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
            <span style={{ fontWeight: 800, color: 'var(--emerald-600)' }}>Uy vazifasini bajarganlar</span>
            <span className="fin-capsule fin-paid">{currGroup.hwPct}%</span>
          </div>
          <div style={{ fontSize: 24, fontWeight: 800 }}>
            {hwDoneCount} / {totalGrp} o'quvchi
          </div>
          <div className="page-subtitle">Bosib bajarganlar ro'yxatini ko'ring</div>
        </div>

        <div
          className="xray-card clickable-xray"
          style={{ borderColor: '#FECDD3', background: 'var(--rose-50)' }}
          onClick={() => setJournalOnlyNotDone((p) => !p)}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontWeight: 800, color: 'var(--rose-600)' }}>Ko'p xato qilingan mashq</span>
            <span className="fin-capsule fin-unpaid">{hwNotDoneCount} nafar bajarmagan</span>
          </div>
          <div style={{ fontSize: 14, fontWeight: 800, color: 'var(--text-main)' }}>
            4-mashq: Past Continuous so'roq shakli
          </div>
          <div style={{ fontSize: 12, color: 'var(--indigo-700)', fontWeight: 700 }}>
            {journalOnlyNotDone ? 'Barcha o‘quvchilarni ko‘rsatish ➔' : "Vazifa bajarmaganlarni ajratish ➔"}
          </div>
        </div>

        <div
          className="xray-card clickable-xray"
          onClick={() => navigate('/app/finance')}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontWeight: 800 }}>Guruh to'lovlari va Ulush</span>
            <span className="fin-capsule fin-paid">
              {currGroup.paidCount} to'lagan / {currGroup.unpaidCount} qarzdor
            </span>
          </div>
          <div style={{ fontSize: 21, fontWeight: 800, color: 'var(--indigo-900)' }}>
            Ulush: {formatMoney(shareSum)}
          </div>
          <div className="page-subtitle">
            Guruh tushumi: {formatMoney(paidSum)} ({formatSharePct()} ulush)
          </div>
        </div>
      </div>

      {/* Gradebook Table */}
      <div className="gradebook-card">
        <div className="gradebook-toolbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <strong style={{ fontSize: 15 }}>
              {currGroup.time} • {currGroup.name} ({currGroup.level}) • {currGroup.daysUz} • {currGroup.room}
            </strong>
            {journalOnlyNotDone && (
              <span className="fin-capsule fin-unpaid">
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
              className="btn btn-green btn-sm"
              onClick={() => markAllPresentInGroup(currGroup.id)}
            >
              Barchasini «Keldi» deb belgilash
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

        <div className="gradebook-scroll-wrap">
          <table className="gradebook-table">
            <thead>
              <tr>
                <th># • O'quvchi F.I.Sh. va ID</th>
                <th>To'lov holati va Summa</th>
                <th>Bugungi Davomat (Keldi / Ketdi)</th>
                <th>Darsdagi Faollik (1–5)</th>
                <th>Bugungi Uy Vazifasi</th>
                <th>Tezkor amallar (Xabar • Tanga • Ko'mak • Tarix)</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((s, idx) => {
                const isBlack = s.finance === 'black';
                return (
                  <tr key={s.id} className={isBlack ? 'row-blacklist' : ''}>
                    <td>
                      <div
                        onClick={() => openStudentProfileDrawer(s.id)}
                        style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer' }}
                      >
                        <span style={{ fontWeight: 800, width: 20, color: 'var(--text-muted)' }}>{idx + 1}</span>
                        <img
                          src={s.avatar}
                          alt={s.name}
                          style={{
                            width: 40,
                            height: 40,
                            borderRadius: 10,
                            objectFit: 'cover',
                            border: `2px solid ${isBlack ? '#E11D48' : s.rating >= 80 ? '#10B981' : '#F59E0B'}`,
                          }}
                        />
                        <div>
                          <div style={{ fontWeight: 800, fontSize: 13.5, color: 'var(--text-main)' }}>
                            {s.name}
                            {s.isNew && (
                              <span className="fin-capsule fin-shield" style={{ padding: '1px 6px', fontSize: 10, marginLeft: 4 }}>
                                Sinov darsi
                              </span>
                            )}
                          </div>
                          <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                            {s.id} • {s.phone}
                          </div>
                        </div>
                      </div>
                    </td>

                    <td>
                      {s.finance === 'paid' ? (
                        <span className="fin-capsule fin-paid">To'langan • {formatMoney(s.price)}</span>
                      ) : s.finance === 'pending' ? (
                        <span className="fin-capsule fin-pending">Muddati yaqin • {formatMoney(s.price)}</span>
                      ) : s.finance === 'shield' ? (
                        <span className="fin-capsule fin-shield">Qabulxona tasdiqlagan</span>
                      ) : (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <span className="fin-capsule fin-unpaid">Qarzdor • {formatMoney(s.price)}</span>
                          <button
                            type="button"
                            className="btn btn-red btn-sm"
                            style={{ padding: '4px 8px', fontSize: 11 }}
                            onClick={() =>
                              showToast(`Qabulxonaga xabar yuborildi (${getNowTimeStr()}): ${s.name} to'lov muddati o'tgan.`)
                            }
                          >
                            Qabulxonaga aytish
                          </button>
                        </div>
                      )}
                    </td>

                    <td>
                      {isBlack ? (
                        <span className="fin-capsule fin-unpaid">To'lov qilinmagani sababli cheklangan</span>
                      ) : (
                        <div className="att-segment-group">
                          {[
                            { key: 'present', label: 'Keldi', cls: 'seg-present' },
                            { key: 'late', label: 'Kechikdi', cls: 'seg-late' },
                            { key: 'absent', label: 'Kelmadi', cls: 'seg-absent' },
                          ].map((seg) => (
                            <button
                              key={seg.key}
                              type="button"
                              onClick={() => {
                                setStudentAttendance(s.id, seg.key);
                                showToast(`${s.name}: bugungi davomat «${seg.label}» deb saqlandi (${getNowTimeStr()})`);
                              }}
                              className={`att-seg-btn ${seg.cls} ${s.att === seg.key ? 'active' : ''}`}
                            >
                              {seg.label}
                            </button>
                          ))}
                        </div>
                      )}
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
                        className={`fin-capsule ${s.hwDone ? 'fin-paid' : 'fin-unpaid'}`}
                      >
                        {s.hwDone ? `Bajarilgan • ${s.rating}% (Ko'rish)` : `Xatolik bor • ${s.rating}% (Ko'rish)`}
                      </button>
                    </td>

                    <td>
                      <div className="action-svg-group">
                        <button
                          type="button"
                          className="act-svg-btn"
                          onClick={() => openMiniChatDrawer(s.id)}
                          title="O'quvchiga xabar va tushuntirish yozish"
                        >
                          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.2">
                            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                          </svg>
                          <span>Xabar</span>
                        </button>
                        <button
                          type="button"
                          className="act-svg-btn"
                          onClick={() => openCoinRewardModal(s.id)}
                          title="Rag'batlantirish tangasi berish"
                        >
                          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.2">
                            <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                          </svg>
                          <span>+{s.coins}</span>
                        </button>
                        <button
                          type="button"
                          className="act-svg-btn"
                          onClick={() => openSupportBookingModal(s.id)}
                          title="Yordamchi ustozga biriktirish"
                        >
                          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.2">
                            <rect x="3" y="4" width="18" height="18" rx="2" />
                            <line x1="12" y1="10" x2="12" y2="16" />
                            <line x1="9" y1="13" x2="15" y2="13" />
                          </svg>
                          <span>Ko'mak</span>
                        </button>
                        <button
                          type="button"
                          className="act-svg-btn"
                          onClick={() => openStudentProfileDrawer(s.id)}
                          title="O'quvchi profili va o'tgan dars baholari"
                        >
                          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.2">
                            <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                            <circle cx="12" cy="7" r="4" />
                          </svg>
                          <span>Tarix</span>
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
    </section>
  );
}
