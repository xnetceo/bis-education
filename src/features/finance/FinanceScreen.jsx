import React, { useState } from 'react';
import { usePlatform } from '../platform/PlatformContext';
import { WEEKDAYS_UZ } from '../../shared/utils/constants';
import { getNowTimeStr } from '../../shared/utils/format';

export default function FinanceScreen() {
  const {
    teacher,
    groups,
    students,
    formatMoney,
    formatSharePct,
    showToast,
    jumpToJournalGroup,
    openChatInMessenger,
    openStudentProfileDrawer,
    openMiniChatDrawer,
  } = usePlatform();

  const [dayFilter, setDayFilter] = useState('all');
  const [financeFilter, setFinanceFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');

  let totalStudents = 0;
  let totalPaidStudents = 0;
  let totalUnpaidStudents = 0;
  let totalTurnover = 0;
  let totalPaidTurnover = 0;
  let totalUnpaidTurnover = 0;

  groups.forEach((g) => {
    totalStudents += g.paidCount + g.unpaidCount;
    totalPaidStudents += g.paidCount;
    totalUnpaidStudents += g.unpaidCount;
    totalTurnover += (g.paidCount + g.unpaidCount) * g.price;
    totalPaidTurnover += g.paidCount * g.price;
    totalUnpaidTurnover += g.unpaidCount * g.price;
  });

  const teacherTotalShare = Math.round(totalPaidTurnover * (teacher.sharePct / 100));
  const todayName = WEEKDAYS_UZ[new Date().getDay()];

  const sortedGroups = [...groups]
    .sort((a, b) => a.sortMin - b.sortMin)
    .filter((g) => {
      if (dayFilter === 'today') return g.daysList.includes(todayName) || g.isLive;
      if (dayFilter === 'odd') return g.sched === 'odd';
      if (dayFilter === 'even') return g.sched === 'even';
      return true;
    });

  const filteredStudents = students.filter((s) => {
    if (financeFilter === 'paid' && s.finance !== 'paid') return false;
    if (financeFilter === 'pending' && s.finance !== 'pending') return false;
    if (financeFilter === 'unpaid' && s.finance !== 'black') return false;
    if (financeFilter === 'green' && s.rating < 80) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      return (
        s.id.toLowerCase().includes(q) ||
        s.name.toLowerCase().includes(q) ||
        s.group.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const handleExportCsv = () => {
    const csv =
      "ID,F.I.Sh.,Guruh,Kurs narxi,O'zlashtirish,To'lov holati\n" +
      students
        .map((s) => `${s.id},"${s.name}",${s.group},${s.price},${s.rating}%,${s.finance}`)
        .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'BIS_Oquvchilar_va_Moliya_Hisoboti.csv';
    a.click();
    URL.revokeObjectURL(url);
    showToast(`Moliya hisoboti yuklab olindi (${getNowTimeStr()})`);
  };

  return (
    <section className="screen-view active" id="screen-students">
      <div className="section-header-bar">
        <div>
          <h1 className="page-h1">Moliya va Hisobot (Ustoz Ulushi va To'lovlar)</h1>
          <div className="page-subtitle">
            Ustozning 52% ulushi, har bir guruhdan tushgan pullar va o'quvchilarning kurs to'lovi hisoboti
          </div>
        </div>
        <button type="button" className="btn btn-indigo" onClick={handleExportCsv}>
          Excel (CSV) hisobotni yuklab olish
        </button>
      </div>

      {/* 4 Summary Cards */}
      <div className="xray-widgets-grid" style={{ marginBottom: 18 }}>
        <div className="xray-card">
          <span className="page-subtitle">Jami o'quvchilar va Guruhlar</span>
          <div style={{ fontSize: 25, fontWeight: 800 }}>
            {totalStudents} nafar ({groups.length} guruh)
          </div>
          <span className="fin-capsule fin-paid">
            To'lov qilgan: {totalPaidStudents} nafar | Qarzdor: {totalUnpaidStudents} nafar
          </span>
        </div>

        <div className="xray-card">
          <span className="page-subtitle">Jami oylik guruhlar aylanmasi</span>
          <div style={{ fontSize: 25, fontWeight: 800, color: 'var(--text-main)' }}>
            {formatMoney(totalTurnover)}
          </div>
          <span className="fin-capsule fin-shield">To'langan: {formatMoney(totalPaidTurnover)}</span>
        </div>

        <div className="xray-card">
          <span className="page-subtitle">Ustozning sof oylik ulushi (52%)</span>
          <div style={{ fontSize: 25, fontWeight: 800, color: 'var(--emerald-600)' }}>
            {formatMoney(teacherTotalShare)}
          </div>
          <span className="fin-capsule fin-paid">12+ o'quvchi bonusi (+2%) qo'shilgan</span>
        </div>

        <div className="xray-card">
          <span className="page-subtitle">Kutilayotgan qarzdorlik summasi</span>
          <div style={{ fontSize: 25, fontWeight: 800, color: 'var(--rose-600)' }}>
            {formatMoney(totalUnpaidTurnover)}
          </div>
          <span className="fin-capsule fin-unpaid">{totalUnpaidStudents} nafar o'quvchi to'lovi kutilmoqda</span>
        </div>
      </div>

      {/* Group Revenue Cards */}
      <div className="card-box" style={{ marginBottom: 18 }}>
        <div className="chart-card-header">
          <div>
            <div className="chart-card-title">Guruhlar kesimida tushumlar va Ustozning 52% ulushi</div>
            <div className="page-subtitle">Har bir guruh bo'yicha to'lov qilgan o'quvchilar soni, jami summa va hisoblangan ulush</div>
          </div>
          <div className="day-filter-pills">
            {[
              { id: 'all', label: 'Barcha guruhlar (7)' },
              { id: 'today', label: `Bugungi darslar (${todayName})` },
              { id: 'odd', label: 'Dush – Chor – Jum' },
              { id: 'even', label: 'Sesh – Pay – Shan' },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setDayFilter(f.id)}
                className={`day-pill-btn ${dayFilter === f.id ? 'active' : ''}`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <div className="groups-cards-grid" id="homeGroupsCardsGrid">
          {sortedGroups.map((g) => {
            const totalInGroup = g.paidCount + g.unpaidCount;
            const paidMoney = g.paidCount * g.price;
            const unpaidMoney = g.unpaidCount * g.price;
            const teacherShare = Math.round(paidMoney * (teacher.sharePct / 100));

            return (
              <div
                key={g.id}
                className={`group-overview-card ${g.isLive ? 'live-group-card' : ''}`}
                onClick={() => jumpToJournalGroup(g.id)}
              >
                <div className="goc-top">
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span className="goc-time-badge">{g.time}</span>
                      <span className="fin-capsule fin-shield">{g.room}</span>
                      {g.isLive && <span className="fin-capsule fin-paid">● Hozir dars ketmoqda</span>}
                    </div>
                    <div className="goc-title">
                      {g.name} • {g.level}
                    </div>
                    <div className="goc-days">
                      <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.2">
                        <rect x="3" y="4" width="18" height="18" rx="2" />
                        <line x1="3" y1="10" x2="21" y2="10" />
                      </svg>
                      <span>{g.daysUz}</span>
                    </div>
                  </div>
                  <div className="goc-ring">
                    <span>{g.rating}%</span>
                    <span style={{ fontSize: 9, fontWeight: 700 }}>Natija</span>
                  </div>
                </div>

                <div className="goc-finance-box">
                  <div>
                    <div style={{ color: 'var(--text-muted)', fontSize: 11 }}>
                      To'lov qilgan ({g.paidCount}/{totalInGroup}):
                    </div>
                    <strong style={{ color: 'var(--emerald-600)' }}>{formatMoney(paidMoney)}</strong>
                  </div>
                  <div>
                    <div style={{ color: 'var(--text-muted)', fontSize: 11 }}>
                      Ustoz ulushi ({formatSharePct()}):
                    </div>
                    <strong style={{ color: 'var(--indigo-900)' }}>{formatMoney(teacherShare)}</strong>
                  </div>
                </div>

                <div className="goc-footer">
                  <div>
                    {g.unpaidCount > 0 ? (
                      <span className="fin-capsule fin-unpaid">
                        Qarzdor: {g.unpaidCount} nafar ({formatMoney(unpaidMoney)})
                      </span>
                    ) : (
                      <span className="fin-capsule fin-paid">100% barcha to'lov qilgan</span>
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      type="button"
                      className="act-svg-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        openChatInMessenger(g.id, 'channels');
                      }}
                    >
                      <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                      </svg>
                      <span>Kanal</span>
                    </button>
                    <button type="button" className="btn btn-indigo btn-sm">
                      Jurnal ➔
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Student Finance Table */}
      <div className="card-box">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 14 }}>
          <div className="day-filter-pills">
            {[
              { id: 'all', label: 'Barchasi' },
              { id: 'paid', label: "To'lov qilganlar" },
              { id: 'pending', label: 'Muddati yaqinlar' },
              { id: 'unpaid', label: 'Qarzdorlar (Bloklangan)' },
              { id: 'green', label: "A'lochilar (80%+)" },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFinanceFilter(f.id)}
                className={`day-pill-btn ${financeFilter === f.id ? 'active' : ''}`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="header-search-box" style={{ width: 300 }}>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ID (S-1042), ism yoki guruhni yozing..."
            />
          </div>
        </div>

        <div className="gradebook-scroll-wrap">
          <table className="gradebook-table" style={{ minWidth: 980 }}>
            <thead>
              <tr>
                <th>ID raqami</th>
                <th>O'quvchi F.I.Sh. va Telefon</th>
                <th>Guruh va Dars vaqti</th>
                <th>Kurs to'lovi va Ustoz ulushi</th>
                <th>To'lov holati</th>
                <th>O'zlashtirish</th>
                <th>Amallar</th>
              </tr>
            </thead>
            <tbody>
              {filteredStudents.map((s) => {
                const gObj = groups.find((g) => g.id === s.group) || groups[0];
                const studentShare = Math.round(s.price * (teacher.sharePct / 100));
                return (
                  <tr key={s.id}>
                    <td>
                      <strong>{s.id}</strong>
                    </td>
                    <td>
                      <div
                        onClick={() => openStudentProfileDrawer(s.id)}
                        style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer' }}
                      >
                        <img src={s.avatar} alt={s.name} style={{ width: 36, height: 36, borderRadius: 9, objectFit: 'cover' }} />
                        <div>
                          <div style={{ fontWeight: 800 }}>{s.name}</div>
                          <div className="page-subtitle">{s.phone}</div>
                        </div>
                      </div>
                    </td>
                    <td>
                      <strong>
                        {gObj.time} • {gObj.name}
                      </strong>
                      <div className="page-subtitle">{gObj.daysUz}</div>
                    </td>
                    <td>
                      <div>
                        Kurs: <strong>{formatMoney(s.price)}</strong>
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--indigo-800)', fontWeight: 700 }}>
                        Ustoz ulushi ({formatSharePct()}): {formatMoney(studentShare)}
                      </div>
                    </td>
                    <td>
                      {s.finance === 'paid' ? (
                        <span className="fin-capsule fin-paid">To'langan ({s.lastPaid})</span>
                      ) : s.finance === 'pending' ? (
                        <span className="fin-capsule fin-pending">Muddati yaqin ({s.nextPaid})</span>
                      ) : s.finance === 'shield' ? (
                        <span className="fin-capsule fin-shield">Qabulxona ruxsati</span>
                      ) : (
                        <span className="fin-capsule fin-unpaid">Qarzdor (Bloklangan)</span>
                      )}
                    </td>
                    <td>
                      <span className={`fin-capsule ${s.rating >= 80 ? 'fin-paid' : s.rating >= 60 ? 'fin-pending' : 'fin-unpaid'}`}>
                        {s.rating}%
                      </span>
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          onClick={() => openStudentProfileDrawer(s.id)}
                        >
                          Profil
                        </button>
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          onClick={() => openMiniChatDrawer(s.id)}
                        >
                          Xabar
                        </button>
                        <button
                          type="button"
                          className="btn btn-indigo btn-sm"
                          onClick={() => jumpToJournalGroup(s.group)}
                        >
                          Jurnal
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
