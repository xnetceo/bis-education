import React, { useState } from 'react';
import { usePlatform } from '../platform/PlatformContext';
import { WEEKDAYS_UZ } from '../../shared/utils/constants';
import { getNowTimeStr } from '../../shared/utils/format';

const DAYS = ['Dushanba', 'Seshanba', 'Chorshanba', 'Payshanba', 'Juma', 'Shanba'];

export default function TimetableScreen() {
  const {
    groups,
    supportSlots,
    jumpToJournalGroup,
    openSupportBookingModal,
    showToast,
  } = usePlatform();

  const todayReal = WEEKDAYS_UZ[new Date().getDay()];
  const [mode, setMode] = useState('calendar');
  const [selectedDay, setSelectedDay] = useState(
    todayReal === 'Yakshanba' ? 'Payshanba' : todayReal
  );
  const [supportRoleMode, setSupportRoleMode] = useState('main');

  const sortedGroups = [...groups].sort((a, b) => a.sortMin - b.sortMin);
  const selectedDayGroups = sortedGroups.filter((g) => g.daysList.includes(selectedDay));

  return (
    <section className="screen-view active" id="screen-timetable">
      <div className="section-header-bar">
        <div>
          <h1 className="page-h1">Haftalik Dars Jadvali va Yordamchi Ustoz Xonasi</h1>
          <div className="page-subtitle">Soat bo'yicha tartiblangan dars jadvali (09:00 dan 18:30 gacha) va qo'shimcha dars navbati</div>
        </div>
        <div className="day-filter-pills" id="timetableModeSwitch">
          <button
            type="button"
            onClick={() => setMode('calendar')}
            className={`day-pill-btn ${mode === 'calendar' ? 'active' : ''}`}
          >
            Mening Dars Jadvalim
          </button>
          <button
            type="button"
            onClick={() => setMode('support')}
            className={`day-pill-btn ${mode === 'support' ? 'active' : ''}`}
          >
            Yordamchi Ustoz Xonasi (3/5)
          </button>
        </div>
      </div>

      {mode === 'calendar' && (
        <div id="timetableViewCalendar" className="home-bottom-grid">
          <div className="card-box">
            <div className="chart-card-header">
              <div className="chart-card-title">Hafta Kunlari Bo'yicha Dars Jadvali (Dushanba — Shanba)</div>
              <span className="fin-capsule fin-paid" id="calendarTodayBadge">
                Bugungi kun avtomatik ajratilgan
              </span>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: 12 }}>
              {DAYS.map((dayName) => {
                const isSelected = selectedDay === dayName;
                const isRealToday = todayReal === dayName;
                const dayGroups = sortedGroups.filter((g) => g.daysList.includes(dayName));

                return (
                  <div
                    key={dayName}
                    onClick={() => setSelectedDay(dayName)}
                    className="card-box"
                    style={{
                      cursor: 'pointer',
                      ...(isSelected ? { border: '2px solid var(--indigo-800)', background: 'var(--indigo-50)' } : {}),
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                      <strong style={{ fontSize: 14, color: isSelected ? 'var(--indigo-900)' : 'var(--text-main)' }}>
                        {dayName}
                      </strong>
                      {isRealToday ? (
                        <span className="fin-capsule fin-paid" style={{ fontSize: 10, padding: '2px 7px' }}>
                          Bugun
                        </span>
                      ) : (
                        <span className="page-subtitle">{dayGroups.length} ta dars</span>
                      )}
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {dayGroups.map((g) => (
                        <div
                          key={g.id}
                          onClick={(e) => {
                            e.stopPropagation();
                            jumpToJournalGroup(g.id);
                          }}
                          style={{
                            padding: '8px 10px',
                            borderRadius: 8,
                            background: 'var(--bg-card)',
                            border: '1px solid var(--border)',
                            fontSize: 12,
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                          }}
                        >
                          <span>
                            <strong>{g.time.split('–')[0].trim()}</strong> • {g.name}
                          </span>
                          <span style={{ color: 'var(--text-muted)', fontSize: 11 }}>{g.room}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="card-box">
            <div className="chart-card-title" style={{ marginBottom: 12 }}>
              {selectedDay} Kundagi Darslar Tartibi (09:00 – 18:30)
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {selectedDayGroups.map((g) => (
                <div
                  key={g.id}
                  onClick={() => jumpToJournalGroup(g.id)}
                  className="card-box"
                  style={{
                    padding: '12px 14px',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    cursor: 'pointer',
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 800, color: 'var(--indigo-900)' }}>
                      {g.time} — {g.name} ({g.room})
                    </div>
                    <div className="page-subtitle">
                      {g.level} • {g.paidCount + g.unpaidCount} nafar o'quvchi
                    </div>
                  </div>
                  <span className={`fin-capsule ${g.isLive ? 'fin-paid' : 'fin-shield'}`}>
                    {g.isLive ? 'Hozir dars' : 'Jurnal ➔'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {mode === 'support' && (
        <div id="timetableViewSupport">
          <div className="card-box">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 14 }}>
              <span className="fin-capsule fin-paid">
                Hozir yordamchi ustoz xonasida: 3 / 5 o'quvchi shug'ullanmoqda
              </span>
              <div className="day-filter-pills" id="supportRoleModeToggle">
                <button
                  type="button"
                  onClick={() => setSupportRoleMode('main')}
                  className={`day-pill-btn ${supportRoleMode === 'main' ? 'active' : ''}`}
                >
                  Asosiy ustoz ko'rinishi
                </button>
                <button
                  type="button"
                  onClick={() => setSupportRoleMode('support')}
                  className={`day-pill-btn ${supportRoleMode === 'support' ? 'active' : ''}`}
                >
                  Yordamchi ustoz ko'rinishi
                </button>
              </div>
            </div>

            <div className="support-slots-list" id="supportSlotsListContainer">
              {supportSlots.map((sl) => (
                <div
                  key={sl.id}
                  className={`support-slot-row ${
                    sl.type === 'corridor' ? 'slot-corridor' : sl.type === 'active' ? 'slot-active-green' : ''
                  }`}
                >
                  <div>
                    <strong style={{ fontSize: 14, color: 'var(--indigo-950)' }}>{sl.time}</strong>
                    <div style={{ fontSize: 13, marginTop: 2 }}>{sl.text}</div>
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    {supportRoleMode === 'support' && (sl.type === 'active' || sl.type === 'corridor') && (
                      <button
                        type="button"
                        className="btn btn-indigo btn-sm"
                        onClick={() =>
                          showToast(`${sl.student} 5 talik sinovdan 90% bilan o'tdi (${getNowTimeStr()})`)
                        }
                      >
                        5 talik sinovni tasdiqlash
                      </button>
                    )}
                    {sl.type === 'free' && (
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        onClick={() => openSupportBookingModal('S-10024')}
                      >
                        + O'quvchi yozish
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
