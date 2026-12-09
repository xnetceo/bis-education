import React, { useMemo, useState } from 'react';
import { usePlatform } from '../platform/PlatformContext';
import { SKILL_NAMES_UZ } from '../platform/mockData';
import Select from '../../shared/components/ui/Select';
import { clampPercent, dedupeLeaderboardTeachers } from './rankingUtils';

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

  const groupSelectOptions = useMemo(
    () => [
      { value: 'all', label: `Barcha guruhlar (${safeGroups.length})` },
      ...safeGroups.map((g) => ({
        value: g.id,
        label: `${g.name || g.id}${g.time ? ` · ${g.time}` : ''}`,
      })),
    ],
    [safeGroups]
  );

  const avgOfGroups = (selector) => {
    if (!hasStudents || safeGroups.length === 0) return 0;
    const activeGrps = safeGroups.filter((g) => (g.students || 0) > 0);
    if (activeGrps.length === 0) return 0;
    const sum = activeGrps.reduce((acc, g) => acc + clampPercent(selector(g)), 0);
    return clampPercent(sum / activeGrps.length);
  };

  const pts = !hasStudents
    ? [0, 0, 0, 0]
    : selectedGrp
    ? Array.isArray(selectedGrp.chartPts) && selectedGrp.chartPts.length === 4
      ? selectedGrp.chartPts.map((v) => clampPercent(v))
      : [0, 0, 0, 0]
    : [0, 1, 2, 3].map((idx) => avgOfGroups((g) => g.chartPts?.[idx] ?? 0));

  const attPct = !hasStudents
    ? 0
    : selectedGrp
    ? clampPercent(selectedGrp.attPct)
    : avgOfGroups((g) => g.attPct ?? 0);

  const hwPct = !hasStudents
    ? 0
    : selectedGrp
    ? clampPercent(selectedGrp.hwPct)
    : avgOfGroups((g) => g.hwPct ?? 0);

  const skillsArr = !hasStudents
    ? [0, 0, 0, 0, 0]
    : selectedGrp
    ? Array.isArray(selectedGrp.skills) && selectedGrp.skills.length === 5
      ? selectedGrp.skills.map((v) => clampPercent(v))
      : [0, 0, 0, 0, 0]
    : [0, 1, 2, 3, 4].map((idx) => avgOfGroups((g) => g.skills?.[idx] ?? 0));

  const latePct = !hasStudents
    ? 0
    : Math.max(0, Math.min(100 - attPct, Math.round((100 - attPct) * 0.4)));
  const absPct = !hasStudents ? 0 : Math.max(0, 100 - attPct - latePct);

  const yCoords = pts.map((p) =>
    p === 0 ? 128 : Math.max(20, Math.min(128, Math.round(135 - (p - 50) * 2.1)))
  );
  const chartPoints = [
    { x: 30, y: yCoords[0], w: '1-hafta', val: pts[0] },
    { x: 185, y: yCoords[1], w: '2-hafta', val: pts[1] },
    { x: 340, y: yCoords[2], w: '3-hafta', val: pts[2] },
    { x: 490, y: yCoords[3], w: '4-hafta (Hozir)', val: pts[3] },
  ];

  // Deduplicate teachers by user_id / id (fallback normalized name) & clamp all scores to [0, 100]
  const dedupedLeaderboard = useMemo(
    () => dedupeLeaderboardTeachers(rankingData?.leaderboard, teacher?.uuid || teacher?.id),
    [rankingData?.leaderboard, teacher?.uuid, teacher?.id]
  );

  const visibleTeachers = useMemo(() => {
    const filtered =
      league === 'A'
        ? dedupedLeaderboard
        : dedupedLeaderboard.filter((r) => (r.league || 'A') === league || r.isMe);
    return filtered.map((t, idx) => ({ ...t, rank: idx + 1 }));
  }, [dedupedLeaderboard, league]);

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
          <div className="chart-card-header" style={{ gap: 10 }}>
            <div style={{ minWidth: 0 }}>
              <div className="chart-card-title">Guruhlar o&apos;zlashtirish dinamikasi</div>
              <div className="page-subtitle">
                {selectedGrp
                  ? `${selectedGrp.time || ''} • ${selectedGrp.name} • ${selectedGrp.daysUz || ''}`
                  : `Barcha ${safeGroups.length} ta guruh bo'yicha haftalik o'sish`}
              </div>
            </div>
            <Select
              id="rankingGroupFilterSelect"
              ariaLabel="Guruhni tanlang"
              size="sm"
              value={chartGroup}
              onChange={(val) => setChartGroup(val)}
              options={groupSelectOptions}
              style={{ minWidth: 168 }}
            />
          </div>

          <div
            style={{
              padding: '8px 12px',
              marginBottom: 8,
              borderRadius: 10,
              background: hoverWeek ? 'var(--accent-primary)' : 'var(--bg-tertiary)',
              color: hoverWeek ? '#FFFFFF' : 'var(--text-primary)',
              border: '1px solid var(--border-primary)',
              fontSize: 12.5,
              fontWeight: 600,
              display: 'flex',
              justifyContent: 'space-between',
              gap: 8,
              transition: 'background-color 140ms ease, color 140ms ease',
            }}
          >
            <span>{hoverWeek ? `Tanlangan davr: ${hoverWeek.w}` : "Ko'rsatkich: 4-hafta"}</span>
            <span className="tabular-nums">
              {hoverWeek
                ? `O'rtacha: ${hoverWeek.val}% • Vazifa: ${hwPct}%`
                : `O'zlashtirish: ${pts[3]}% • Davomat: ${attPct}%`}
            </span>
          </div>

          <svg viewBox="0 0 520 155" width="100%" height="155" style={{ overflow: 'visible' }}>
            <defs>
              <linearGradient id="indigoGradV5" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#4F46E5" stopOpacity="0.22" />
                <stop offset="100%" stopColor="#4F46E5" stopOpacity="0.0" />
              </linearGradient>
            </defs>
            <line x1="20" y1="35" x2="500" y2="35" stroke="var(--border-primary)" strokeWidth="1" />
            <line x1="20" y1="75" x2="500" y2="75" stroke="var(--border-primary)" strokeWidth="1" />
            <line x1="20" y1="115" x2="500" y2="115" stroke="var(--border-primary)" strokeWidth="1" />
            <path
              d={`M 30,${yCoords[0]} C 105,${yCoords[0]} 115,${yCoords[1]} 185,${yCoords[1]} C 255,${yCoords[1]} 270,${yCoords[2]} 340,${yCoords[2]} C 410,${yCoords[2]} 425,${yCoords[3]} 490,${yCoords[3]} L 490,138 L 30,138 Z`}
              fill="url(#indigoGradV5)"
            />
            <path
              d={`M 30,${yCoords[0]} C 105,${yCoords[0]} 115,${yCoords[1]} 185,${yCoords[1]} C 255,${yCoords[1]} 270,${yCoords[2]} 340,${yCoords[2]} C 410,${yCoords[2]} 425,${yCoords[3]} 490,${yCoords[3]}`}
              fill="none"
              stroke="var(--accent-primary)"
              strokeWidth="2.8"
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
                <circle
                  className="chart-point-circle"
                  cx={pt.x}
                  cy={pt.y}
                  r="5"
                  fill="var(--bg-card)"
                  stroke="var(--accent-primary)"
                  strokeWidth="2.5"
                />
                <text
                  x={pt.x}
                  y={pt.y - 12}
                  textAnchor="middle"
                  fontSize="11"
                  fontWeight="700"
                  fill="var(--text-primary)"
                >
                  {pt.val}%
                </text>
                <text
                  x={pt.x}
                  y="152"
                  textAnchor="middle"
                  fontSize="10.5"
                  fontWeight="500"
                  fill="var(--text-secondary)"
                >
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
            <svg width="112" height="112" viewBox="0 0 42 42" style={{ flexShrink: 0 }}>
              <circle
                cx="21"
                cy="21"
                r="15.915"
                fill="transparent"
                stroke="var(--border-primary)"
                strokeWidth="3.5"
              />
              <circle
                cx="21"
                cy="21"
                r="15.915"
                fill="transparent"
                stroke="#059669"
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
              <text
                x="21"
                y="20.2"
                textAnchor="middle"
                fontSize="6.6"
                fontWeight="700"
                fill="var(--text-primary)"
              >
                {donutHover ? donutHover.pct : `${attPct}%`}
              </text>
              <text
                x="21"
                y="25"
                textAnchor="middle"
                fontSize="2.8"
                fontWeight="600"
                fill="var(--text-secondary)"
              >
                {donutHover ? donutHover.lbl : 'Davomat'}
              </text>
            </svg>

            <div className="donut-legend">
              {[
                { key: 'active', lbl: 'Vaqtida', title: 'Vaqtida qatnashganlar', pct: `${attPct}%`, color: '#059669' },
                { key: 'potential_fail', lbl: 'Vazifa', title: 'Uy vazifasini bajarganlar', pct: `${hwPct}%`, color: '#4F46E5' },
                { key: 'absent', lbl: 'Kelmadi', title: 'Dars qoldirganlar', pct: `${absPct}%`, color: '#DC2626' },
              ].map((item) => (
                <div
                  key={item.key}
                  className="donut-legend-item"
                  onMouseEnter={() => setDonutHover(item)}
                  onMouseLeave={() => setDonutHover(null)}
                  onClick={() => openStatusListModal(item.key)}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', color: 'var(--text-primary)' }}>
                    <span className="legend-dot" style={{ background: item.color }} />
                    {item.title}
                  </span>
                  <strong className="tabular-nums" style={{ fontWeight: 700, color: 'var(--text-primary)' }}>
                    {item.pct}
                  </strong>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* 3. 5 Skills Bars (WCAG AA High-Contrast Light & Dark) */}
        <div className="card-box">
          <div className="chart-card-header">
            <div>
              <div className="chart-card-title">5 ta ko&apos;nikma bo&apos;yicha o&apos;zlashtirish</div>
              <div className="page-subtitle">
                Ko&apos;nikma ustiga bosib tegishli o&apos;quvchilar ro&apos;yxatini ko&apos;ring
              </div>
            </div>
          </div>
          <div className="skill-bars-list">
            {SKILL_NAMES_UZ.map((sk, idx) => {
              const pct = hasStudents ? clampPercent(skillsArr[idx] ?? 0) : 0;
              const fillCol =
                pct >= 80 ? '#4F46E5' : pct >= 65 ? '#D97706' : '#DC2626';
              const badgeStyle =
                pct >= 80
                  ? { background: 'var(--accent-soft)', color: 'var(--accent-primary)' }
                  : pct >= 65
                  ? { background: 'var(--warning-soft)', color: 'var(--warning)' }
                  : { background: 'var(--danger-soft)', color: 'var(--danger)' };
              return (
                <div
                  key={sk.label}
                  className="skill-bar-item"
                  onClick={() => openStatusListModal(sk.status)}
                >
                  <div className="skill-bar-top">
                    <span className="skill-bar-label">{sk.label}</span>
                    <span
                      className="skill-pct-badge tabular-nums"
                      style={{
                        ...badgeStyle,
                        padding: '2px 8px',
                        borderRadius: 6,
                        fontSize: 12,
                        fontWeight: 700,
                      }}
                    >
                      {pct}%
                    </span>
                  </div>
                  <div className="skill-bar-track">
                    <div
                      className="skill-bar-fill"
                      style={{ width: `${pct}%`, background: fillCol }}
                    />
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
          {top3.map((t, idx) => {
            const safeScore = clampPercent(t.score);
            return (
              <div
                key={t.dedupeKey || t.id || idx}
                className={`podium-box podium-card ${t.rank === 1 ? 'podium-1st podium-1' : ''}`}
                style={{ cursor: 'pointer' }}
                onClick={() => openTeacherMetricsModal(t.name)}
              >
                <div
                  style={{
                    fontSize: 11.5,
                    fontWeight: 700,
                    letterSpacing: '0.04em',
                    color: t.rank === 1 ? '#D97706' : 'var(--text-secondary)',
                    marginBottom: 8,
                  }}
                >
                  {t.rank}-O&apos;RIN
                </div>
                {t.isMe && teacher.avatar ? (
                  <img
                    src={teacher.avatar}
                    alt={t.name}
                    style={{ width: 58, height: 58, borderRadius: '50%', objectFit: 'cover', margin: '0 auto 8px' }}
                  />
                ) : t.avatar ? (
                  <img
                    src={t.avatar}
                    alt={t.name}
                    style={{ width: 58, height: 58, borderRadius: '50%', objectFit: 'cover', margin: '0 auto 8px' }}
                  />
                ) : (
                  <div
                    style={{
                      width: 58,
                      height: 58,
                      borderRadius: '50%',
                      margin: '0 auto 8px',
                      display: 'grid',
                      placeItems: 'center',
                      fontWeight: 700,
                      fontSize: 18,
                      background: 'var(--accent-primary)',
                      color: '#FFFFFF',
                    }}
                  >
                    {String(t.isMe ? teacher.name : t.name || 'U').slice(0, 2).toUpperCase()}
                  </div>
                )}
                <div className="podium-name">
                  {t.isMe ? `${teacher.name} (Siz)` : t.name}
                </div>
                <div className="podium-meta" style={{ margin: '4px 0 10px' }}>
                  {t.role || "O'qituvchi"} • {t.room || '—'}
                </div>
                <span
                  className="fin-capsule fin-paid tabular-nums"
                  style={{ fontSize: 13, padding: '4px 12px', fontWeight: 700 }}
                >
                  Natija: {safeScore}%
                </span>
              </div>
            );
          })}
        </div>
      )}

      {/* Full Ranking Table */}
      <div className="card-box">
        <div className="gradebook-scroll-wrap">
          <table className="gradebook-table" style={{ minWidth: 760 }}>
            <thead>
              <tr>
                <th>O&apos;rin</th>
                <th>Ustoz F.I.Sh.</th>
                <th>Daraja va Yo&apos;nalish</th>
                <th>Dars xonasi</th>
                <th>Faol o&apos;quvchilar</th>
                <th>Umumiy natija</th>
              </tr>
            </thead>
            <tbody>
              {visibleTeachers.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    style={{ textAlign: 'center', padding: '28px 16px', color: 'var(--text-secondary)' }}
                  >
                    Hozircha reyting ma&apos;lumotlari shakllanmagan — o&apos;quvchilar va dars natijalari kiritilgach avtomatik hisoblanadi.
                  </td>
                </tr>
              ) : (
                visibleTeachers.map((t, idx) => {
                  const safeScore = clampPercent(t.score);
                  return (
                    <tr
                      key={t.dedupeKey || t.id || idx}
                      style={{
                        cursor: 'pointer',
                        ...(t.isMe ? { background: 'var(--accent-soft)' } : {}),
                      }}
                      onClick={() => openTeacherMetricsModal(t.name)}
                    >
                      <td className="tabular-nums">
                        <strong>#{t.rank}</strong>
                      </td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          {(t.isMe ? teacher.avatar : t.avatar) ? (
                            <img
                              src={t.isMe ? teacher.avatar : t.avatar}
                              alt={t.name}
                              style={{ width: 36, height: 36, borderRadius: 10, objectFit: 'cover' }}
                            />
                          ) : (
                            <div
                              style={{
                                width: 36,
                                height: 36,
                                borderRadius: 10,
                                display: 'grid',
                                placeItems: 'center',
                                fontWeight: 700,
                                fontSize: 12.5,
                                background: 'var(--bg-tertiary)',
                                color: 'var(--text-primary)',
                                border: '1px solid var(--border-primary)',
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
                      <td className="tabular-nums">{Number(t.students) || 0} nafar faol o&apos;quvchi</td>
                      <td>
                        <span className="fin-capsule fin-paid tabular-nums" style={{ fontSize: 13 }}>
                          {safeScore}%
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
