import React, { useState } from 'react';
import { usePlatform } from '../platform/PlatformContext';
import { SKILL_NAMES_UZ } from '../platform/mockData';

export default function RankingScreen() {
  const {
    teacher,
    groups,
    students,
    rankingData,
    openStatusListModal,
    openTeacherMetricsModal,
  } = usePlatform();

  const [league, setLeague] = useState('A');
  const [chartGroup, setChartGroup] = useState('all');
  const [hoverWeek, setHoverWeek] = useState(null);
  const [donutHover, setDonutHover] = useState(null);

  const hasStudents = Array.isArray(students) && students.length > 0;
  const safeGroups = Array.isArray(groups) ? groups : [];
  const selectedGrp = safeGroups.find((g) => g.id === chartGroup);

  const avgOfGroups = (selector) => {
    if (!hasStudents || safeGroups.length === 0) return 0;
    const activeGrps = safeGroups.filter((g) => (g.students || 0) > 0);
    if (activeGrps.length === 0) return 0;
    const sum = activeGrps.reduce((acc, g) => acc + (Number(selector(g)) || 0), 0);
    return Math.round(sum / activeGrps.length);
  };

  const pts = !hasStudents
    ? [0, 0, 0, 0]
    : selectedGrp
    ? Array.isArray(selectedGrp.chartPts) && selectedGrp.chartPts.length === 4
      ? selectedGrp.chartPts
      : [0, 0, 0, 0]
    : [0, 1, 2, 3].map((idx) => avgOfGroups((g) => g.chartPts?.[idx] ?? 0));

  const attPct = !hasStudents
    ? 0
    : selectedGrp
    ? Number(selectedGrp.attPct) || 0
    : avgOfGroups((g) => g.attPct ?? 0);

  const hwPct = !hasStudents
    ? 0
    : selectedGrp
    ? Number(selectedGrp.hwPct) || 0
    : avgOfGroups((g) => g.hwPct ?? 0);

  const skillsArr = !hasStudents
    ? [0, 0, 0, 0, 0]
    : selectedGrp
    ? Array.isArray(selectedGrp.skills) && selectedGrp.skills.length === 5
      ? selectedGrp.skills
      : [0, 0, 0, 0, 0]
    : [0, 1, 2, 3, 4].map((idx) => avgOfGroups((g) => g.skills?.[idx] ?? 0));

  const latePct = !hasStudents ? 0 : Math.max(0, Math.min(100 - attPct, Math.round((100 - attPct) * 0.4)));
  const absPct = !hasStudents ? 0 : Math.max(0, 100 - attPct - latePct);

  const yCoords = pts.map((p) => (p === 0 ? 128 : Math.max(20, Math.min(128, Math.round(135 - (p - 50) * 2.1)))));
  const chartPoints = [
    { x: 30, y: yCoords[0], w: '1-hafta', val: pts[0] },
    { x: 185, y: yCoords[1], w: '2-hafta', val: pts[1] },
    { x: 340, y: yCoords[2], w: '3-hafta', val: pts[2] },
    { x: 490, y: yCoords[3], w: '4-hafta (Hozir)', val: pts[3] },
  ];

  const leaderboard = Array.isArray(rankingData?.leaderboard) ? rankingData.leaderboard : [];
  const visibleTeachers =
    league === 'A'
      ? leaderboard
      : leaderboard.filter((r) => (r.league || 'A') === league || r.isMe);
  const top3 =
    visibleTeachers.length >= 3
      ? [visibleTeachers[1], visibleTeachers[0], visibleTeachers[2]]
      : visibleTeachers;

  return (
    <section className="screen-view active" id="screen-ranking">
      <div className="section-header-bar" style={{ marginBottom: 14 }}>
        <div className="page-subtitle">
          Guruhlar o&apos;zlashtirish dinamikasi, davomat intizomi va ustozlar reytingi
        </div>
        <div className="day-filter-pills" id="rankingLeagueTabs">
          {[
            { id: 'A', label: 'A Liga • Katta ustozlar' },
            { id: 'B', label: 'B Liga • Asosiy ustozlar' },
            { id: 'S', label: 'Yordamchi ustozlar' },
          ].map((l) => (
            <button
              key={l.id}
              type="button"
              onClick={() => setLeague(l.id)}
              className={`day-pill-btn ${league === l.id ? 'active' : ''}`}
            >
              {l.label}
            </button>
          ))}
        </div>
      </div>

      {/* 3 Analytics Charts */}
      <div className="charts-grid-3" style={{ marginBottom: 22 }}>
        {/* 1. Area Chart */}
        <div className="card-box">
          <div className="chart-card-header">
            <div>
              <div className="chart-card-title">Guruhlar o'zlashtirish dinamikasi</div>
              <div className="page-subtitle">
                {selectedGrp
                  ? `${selectedGrp.time} • ${selectedGrp.name} • ${selectedGrp.daysUz}`
                  : `Barcha ${safeGroups.length} ta guruh bo'yicha haftalik o'sish`}
              </div>
            </div>
            <select
              value={chartGroup}
              onChange={(e) => {
                setChartGroup(e.target.value);
              }}
              className="btn btn-outline btn-sm"
            >
              <option value="all">Barcha guruhlar • {safeGroups.length}</option>
              {safeGroups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.time || '--:--'} • {g.id}
                </option>
              ))}
            </select>
          </div>

          <div
            style={{
              padding: '7px 12px',
              marginBottom: 8,
              borderRadius: 10,
              background: hoverWeek ? '#4F46E5' : 'var(--bg-subtle)',
              color: hoverWeek ? '#FFFFFF' : 'var(--text-main)',
              border: '1px solid var(--border)',
              fontSize: 12.5,
              fontWeight: 700,
              display: 'flex',
              justifyContent: 'space-between',
              transition: 'all 0.2s ease',
            }}
          >
            <span>{hoverWeek ? `Tanlangan davr: ${hoverWeek.w}` : "Ko'rsatkich: 4-hafta"}</span>
            <span>
              {hoverWeek
                ? `O'rtacha: ${hoverWeek.val}% • Vazifa: ${hwPct}%`
                : `O'zlashtirish: ${pts[3]}% • Davomat: ${attPct}%`}
            </span>
          </div>

          <svg viewBox="0 0 520 155" width="100%" height="155" style={{ overflow: 'visible' }}>
            <defs>
              <linearGradient id="indigoGradV5" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#4F46E5" stopOpacity="0.25" />
                <stop offset="100%" stopColor="#4F46E5" stopOpacity="0.0" />
              </linearGradient>
            </defs>
            <line x1="20" y1="35" x2="500" y2="35" stroke="#F1F5F9" strokeWidth="1" />
            <line x1="20" y1="75" x2="500" y2="75" stroke="#F1F5F9" strokeWidth="1" />
            <line x1="20" y1="115" x2="500" y2="115" stroke="#F1F5F9" strokeWidth="1" />
            <path
              d={`M 30,${yCoords[0]} C 105,${yCoords[0]} 115,${yCoords[1]} 185,${yCoords[1]} C 255,${yCoords[1]} 270,${yCoords[2]} 340,${yCoords[2]} C 410,${yCoords[2]} 425,${yCoords[3]} 490,${yCoords[3]} L 490,138 L 30,138 Z`}
              fill="url(#indigoGradV5)"
            />
            <path
              d={`M 30,${yCoords[0]} C 105,${yCoords[0]} 115,${yCoords[1]} 185,${yCoords[1]} C 255,${yCoords[1]} 270,${yCoords[2]} 340,${yCoords[2]} C 410,${yCoords[2]} 425,${yCoords[3]} 490,${yCoords[3]}`}
              fill="none"
              stroke="#4F46E5"
              strokeWidth="3.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {chartPoints.map((pt) => (
              <g
                key={pt.w}
                className="chart-point-group"
                onMouseEnter={() => setHoverWeek(pt)}
                onMouseLeave={() => setHoverWeek(null)}
                onClick={() => openStatusListModal('green_list')}
              >
                <circle className="chart-point-circle" cx={pt.x} cy={pt.y} r="5.5" fill="#FFFFFF" stroke="#4F46E5" strokeWidth="3" />
                <text x={pt.x} y={pt.y - 12} textAnchor="middle" fontSize="11" fontWeight="800" fill="currentColor">
                  {pt.val}%
                </text>
                <text x={pt.x} y="152" textAnchor="middle" fontSize="10.5" fontWeight="600" fill="#64748B">
                  {pt.w}
                </text>
              </g>
            ))}
          </svg>
        </div>

        {/* 2. Donut Chart */}
        <div className="card-box">
          <div className="chart-card-header">
            <div>
              <div className="chart-card-title">Davomat va vazifa intizomi</div>
              <div className="page-subtitle">Guruhning davomat va vazifa intizomi balansi</div>
            </div>
          </div>
          <div className="donut-wrap">
            <svg width="138" height="138" viewBox="0 0 42 42" style={{ flexShrink: 0 }}>
              <circle cx="21" cy="21" r="15.915" fill="transparent" stroke="#F1F5F9" strokeWidth="3.5" />
              <circle
                cx="21"
                cy="21"
                r="15.915"
                fill="transparent"
                stroke="#10B981"
                strokeWidth="3.5"
                strokeLinecap="round"
                strokeDasharray={`${Math.max(1, attPct - 3)} ${100 - Math.max(1, attPct - 3)}`}
                strokeDashoffset="25"
              />
              <circle
                cx="21"
                cy="21"
                r="15.915"
                fill="transparent"
                stroke="#4F46E5"
                strokeWidth="3.5"
                strokeLinecap="round"
                strokeDasharray={`${Math.max(1, latePct - 1)} ${100 - Math.max(1, latePct - 1)}`}
                strokeDashoffset={25 - attPct}
              />
              <text x="21" y="20.2" textAnchor="middle" fontSize="6.8" fontWeight="800" fill="currentColor">
                {donutHover ? donutHover.pct : `${attPct}%`}
              </text>
              <text x="21" y="25" textAnchor="middle" fontSize="2.8" fontWeight="600" fill="#64748B">
                {donutHover ? donutHover.lbl : 'Davomat'}
              </text>
            </svg>

            <div className="donut-legend">
              {[
                { key: 'active', lbl: 'Vaqtida', title: 'Vaqtida qatnashganlar', pct: `${attPct}%`, color: '#10B981' },
                { key: 'potential_fail', lbl: 'Vazifa', title: 'Uy vazifasini bajarganlar', pct: `${hwPct}%`, color: '#4F46E5' },
                { key: 'absent', lbl: 'Kelmadi', title: 'Dars qoldirganlar', pct: `${absPct}%`, color: '#F43F5E' },
              ].map((item) => (
                <div
                  key={item.key}
                  className="donut-legend-item"
                  onMouseEnter={() => setDonutHover(item)}
                  onMouseLeave={() => setDonutHover(null)}
                  onClick={() => openStatusListModal(item.key)}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center' }}>
                    <span className="legend-dot" style={{ background: item.color }} />
                    {item.title}
                  </span>
                  <strong style={{ fontWeight: 800 }}>{item.pct}</strong>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* 3. 5 Skills Bars */}
        <div className="card-box">
          <div className="chart-card-header">
            <div>
              <div className="chart-card-title">5 ta ko'nikma bo'yicha o'zlashtirish</div>
              <div className="page-subtitle">Ko'nikma ustiga bosib tegishli o'quvchilar ro'yxatini ko'ring</div>
            </div>
          </div>
          <div className="skill-bars-list">
            {SKILL_NAMES_UZ.map((sk, idx) => {
              const pct = hasStudents ? skillsArr[idx] ?? 80 : 0;
              const grad =
                pct >= 80
                  ? 'linear-gradient(90deg, #4338CA 0%, #6366F1 100%)'
                  : pct >= 65
                  ? 'linear-gradient(90deg, #D97706 0%, #F59E0B 100%)'
                  : 'linear-gradient(90deg, #E11D48 0%, #F43F5E 100%)';
              const badgeBg = pct >= 80 ? '#EEF2FF' : pct >= 65 ? '#FEF3C7' : '#FFE4E6';
              const badgeCol = pct >= 80 ? '#4338CA' : pct >= 65 ? '#B45309' : '#BE123C';
              return (
                <div
                  key={sk.label}
                  className="skill-bar-item"
                  onClick={() => openStatusListModal(sk.status)}
                >
                  <div className="skill-bar-top">
                    <span>{sk.label}</span>
                    <span className="skill-pct-badge" style={{ background: badgeBg, color: badgeCol }}>
                      {pct}%
                    </span>
                  </div>
                  <div className="skill-bar-track">
                    <div className="skill-bar-fill" style={{ width: `${pct}%`, background: grad }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Top-3 Podium */}
      {top3.length > 0 && (
        <div className="ranking-podium-wrap">
          {top3.map((t, idx) => (
            <div
              key={t.id || t.rank || idx}
              className={`podium-box ${t.rank === 1 ? 'podium-1st' : ''}`}
              style={{ cursor: 'pointer' }}
              onClick={() => openTeacherMetricsModal(t.name)}
            >
              <div style={{ fontSize: 12, fontWeight: 800, color: '#FBBF24', marginBottom: 6 }}>{t.rank}-O'RIN</div>
              {t.isMe && teacher.avatar ? (
                <img src={teacher.avatar} alt={t.name} />
              ) : t.avatar ? (
                <img src={t.avatar} alt={t.name} />
              ) : (
                <div
                  style={{
                    width: 64,
                    height: 64,
                    borderRadius: '50%',
                    margin: '0 auto 8px',
                    display: 'grid',
                    placeItems: 'center',
                    fontWeight: 800,
                    fontSize: 20,
                    background: 'var(--accent-primary)',
                    color: '#FFFFFF',
                  }}
                >
                  {String(t.isMe ? teacher.name : t.name || 'U').slice(0, 2).toUpperCase()}
                </div>
              )}
              <div style={{ fontSize: 16, fontWeight: 800 }}>
                {t.isMe ? `${teacher.name} (Siz)` : t.name}
              </div>
              <div style={{ fontSize: 12, opacity: 0.85, margin: '4px 0 8px' }}>
                {t.role || "O'qituvchi"} • {t.room || '—'}
              </div>
              <span className="fin-capsule fin-paid" style={{ fontSize: 14, padding: '5px 14px' }}>
                Natija: {Number(t.score) || 0}%
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Full Ranking Table */}
      <div className="card-box">
        <div className="gradebook-scroll-wrap">
          <table className="gradebook-table" style={{ minWidth: 760 }}>
            <thead>
              <tr>
                <th>O'rin</th>
                <th>Ustoz F.I.Sh.</th>
                <th>Daraja va Yo'nalish</th>
                <th>Dars xonasi</th>
                <th>Faol o'quvchilar</th>
                <th>Umumiy Natija (%)</th>
              </tr>
            </thead>
            <tbody>
              {visibleTeachers.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ textAlign: 'center', padding: '28px 16px', color: 'var(--text-muted)' }}>
                    Hozircha reyting ma&apos;lumotlari shakllanmagan — o&apos;quvchilar va dars natijalari bazaga kiritilgach avtomatik hisoblanadi.
                  </td>
                </tr>
              ) : (
                visibleTeachers.map((t, idx) => (
                  <tr
                    key={t.id || t.rank || idx}
                    style={{ cursor: 'pointer', ...(t.isMe ? { background: 'var(--indigo-50)' } : {}) }}
                    onClick={() => openTeacherMetricsModal(t.name)}
                  >
                    <td>
                      <strong>#{t.rank || idx + 1}</strong>
                    </td>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        {(t.isMe ? teacher.avatar : t.avatar) ? (
                          <img
                            src={t.isMe ? teacher.avatar : t.avatar}
                            alt={t.name}
                            style={{ width: 38, height: 38, borderRadius: 10, objectFit: 'cover' }}
                          />
                        ) : (
                          <div
                            style={{
                              width: 38,
                              height: 38,
                              borderRadius: 10,
                              display: 'grid',
                              placeItems: 'center',
                              fontWeight: 800,
                              fontSize: 13,
                              background: 'var(--bg-subtle)',
                              color: 'var(--text-main)',
                            }}
                          >
                            {String(t.isMe ? teacher.name : t.name || 'U').slice(0, 2).toUpperCase()}
                          </div>
                        )}
                        <strong>{t.isMe ? `${teacher.name} (Siz)` : t.name}</strong>
                      </div>
                    </td>
                    <td>{t.role || "O'qituvchi"}</td>
                    <td>
                      <span className="fin-capsule fin-shield">{t.room || '—'}</span>
                    </td>
                    <td>{Number(t.students) || 0} nafar faol o'quvchi</td>
                    <td>
                      <span className="fin-capsule fin-paid" style={{ fontSize: 13 }}>
                        {Number(t.score) || 0}%
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
