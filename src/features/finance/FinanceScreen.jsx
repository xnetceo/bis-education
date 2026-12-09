import React, { useState, useEffect } from 'react';
import { useParams, useLocation, useNavigate } from 'react-router-dom';
import { usePlatform } from '../platform/PlatformContext';
import {
  getStudentsByGroup,
  getDebtorStudents,
  getPaidStudents,
  getHighPerformingStudents,
  isStudentNotPassed,
  matchesStatusFilter,
  isStudentDebtor,
  parseDueDateIso,
  formatIsoToDisplayDate,
  computeStudentPaymentLessonsMeta,
  formatStudentParentLabel,
  resolveTeacherSharePct,
  resolveTeacherShareRate,
} from './financeUtils';
import {
  Phone,
  BellRing,
  Search,
  Clock,
  ShieldAlert,
  Check,
  ArrowLeft,
  MoreHorizontal,
  ChevronRight,
  Users,
} from 'lucide-react';

export default function FinanceScreen() {
  const { sectionKey } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const {
    teacher,
    groups,
    students,
    formatMoney,
    formatSharePct,
    showToast,
    openStudentProfileDrawer,
    openDebtorActionModal,
    openReceptionGateModal,
    activeFinanceTab,
    setActiveFinanceTab,
    selectedFinanceGroupId,
    setSelectedFinanceGroupId,
    receptionGateAlerts,
    sendReceptionGateNotification,
    sendAllDebtorsToReception,
  } = usePlatform();

  const [searchQuery, setSearchQuery] = useState('');
  const [studentListGroupFilter, setStudentListGroupFilter] = useState('all');
  const [mobileStatusFilter, setMobileStatusFilter] = useState('all');
  const [desktopStudentTab, setDesktopStudentTab] = useState('all');

  const isStudentsRoute = location.pathname.startsWith('/app/students');
  const currentSection = sectionKey || (isStudentsRoute ? 'list' : 'salary');

  useEffect(() => {
    if (currentSection !== activeFinanceTab) {
      setActiveFinanceTab(currentSection);
    }
    setSearchQuery('');
    if (currentSection === 'top') {
      setMobileStatusFilter('top');
      setDesktopStudentTab('top');
    } else if (currentSection === 'list') {
      setMobileStatusFilter('all');
      setDesktopStudentTab((prev) => (prev === 'top' ? 'all' : prev));
    }
  }, [currentSection, activeFinanceTab, setActiveFinanceTab]);

  const debtorStudents = getDebtorStudents(students);
  const paidStudents = getPaidStudents(students);
  const highPerformers = getHighPerformingStudents(students, 70);
  const selectedGroupObj = selectedFinanceGroupId
    ? groups.find((g) => g.id === selectedFinanceGroupId) || null
    : null;
  const groupStudents = selectedGroupObj
    ? getStudentsByGroup(students, selectedGroupObj.id)
    : [];

  const totalPaidAmount = paidStudents.reduce((acc, s) => acc + (s.price || 0), 0);
  const totalDebtAmount = debtorStudents.reduce((acc, s) => acc + (s.price || 0), 0);
  const groupLookup = new Map(groups.map((g) => [String(g.id), g]));
  const teacherShareAmount = paidStudents.reduce((acc, s) => {
    const grp = groupLookup.get(String(s.group || s.groupId || '')) || null;
    return acc + Math.round((s.price || 0) * resolveTeacherShareRate(teacher, grp));
  }, 0);
  const expectedDebtShare = debtorStudents.reduce((acc, s) => {
    const grp = groupLookup.get(String(s.group || s.groupId || '')) || null;
    return acc + Math.round((s.price || 0) * resolveTeacherShareRate(teacher, grp));
  }, 0);

  const filterBySearch = (list) => {
    if (!searchQuery.trim()) return list;
    const q = searchQuery.trim().toLowerCase();
    return list.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        (s.id || '').toLowerCase().includes(q) ||
        (s.parentName || '').toLowerCase().includes(q) ||
        s.group.toLowerCase().includes(q) ||
        (s.phone || '').toLowerCase().includes(q) ||
        (s.parentPhone || '').toLowerCase().includes(q) ||
        (s.parentTg || '').toLowerCase().includes(q)
    );
  };

  const renderStudentAvatar = (s, className = '') => {
    const src = (s?.avatar || '').trim();
    if (src) {
      return (
        <img
          src={src}
          alt={s?.name || "O'quvchi"}
          className={className || undefined}
          style={
            className
              ? undefined
              : {
                  width: 36,
                  height: 36,
                  borderRadius: 10,
                  objectFit: 'cover',
                  flexShrink: 0,
                }
          }
        />
      );
    }
    const initials = (s?.name || 'O')
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() || '')
      .join('');
    return (
      <div
        className={className || undefined}
        aria-hidden="true"
        style={{
          width: className ? undefined : 36,
          height: className ? undefined : 36,
          borderRadius: className ? undefined : 10,
          background: 'rgba(79, 70, 229, 0.12)',
          color: '#4F46E5',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontWeight: 800,
          fontSize: 13,
          flexShrink: 0,
        }}
      >
        {initials || 'O'}
      </div>
    );
  };

  const copyPhoneValue = (phoneStr) => {
    const clean = (phoneStr || '').trim();
    if (!clean) return;
    if (navigator?.clipboard?.writeText) {
      navigator.clipboard.writeText(clean).catch(() => {});
    }
    showToast(`Nusxa olindi: ${clean}`);
  };

  const renderPhoneCell = (phoneStr) => {
    if (!phoneStr || !phoneStr.trim()) {
      return <span style={{ color: 'var(--text-muted)', fontSize: 13 }}>—</span>;
    }
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          copyPhoneValue(phoneStr);
        }}
        className="contact-phone-pill"
        style={{ whiteSpace: 'nowrap', cursor: 'pointer' }}
        title="Nusxa olish uchun bosing"
      >
        <Phone size={12} strokeWidth={2.2} />
        <span>{phoneStr}</span>
      </button>
    );
  };

  const renderThreeDotsButton = (s, isDebtorAction = false) => (
    <button
      type="button"
      id={isDebtorAction ? `debtor-dots-${s.id}` : `student-dots-${s.id}`}
      onClick={(e) => {
        e.stopPropagation();
        if (isDebtorAction) {
          openDebtorActionModal(s.id);
        } else {
          openStudentProfileDrawer(s.id);
        }
      }}
      className="three-dots-action-btn"
      title={isDebtorAction ? "To'lov qo'shish yoki aloqa" : "O'quvchi ma'lumotlari va aloqa"}
    >
      <MoreHorizontal size={18} strokeWidth={2.3} />
    </button>
  );

  const notPassedStudents = students.filter((s) => isStudentNotPassed(s));
  const redListStudents = students.filter((s) => matchesStatusFilter(s, 'red_list'));
  const riskStudents = students.filter((s) => matchesStatusFilter(s, 'potential_fail'));
  const absentStudents = students.filter((s) => matchesStatusFilter(s, 'absent'));

  const mobileStatusOptions = [
    { key: 'all', label: 'Barchasi', count: students.length },
    { key: 'top', label: "A'lochilar", count: highPerformers.length },
    { key: 'not_passed', label: "O'tmagan", count: notPassedStudents.length },
    { key: 'red_list', label: 'Red list', count: redListStudents.length },
    { key: 'potential_fail', label: 'Xavf guruhi', count: riskStudents.length },
    { key: 'paid', label: "To'laganlar", count: paidStudents.length },
    { key: 'debtors', label: 'Qarzdorlar', count: debtorStudents.length },
    { key: 'absent', label: 'Kelmaganlar', count: absentStudents.length },
  ];

  const getStudentsForMobileFilter = () => {
    let base = students;
    if (mobileStatusFilter === 'top') base = highPerformers;
    else if (mobileStatusFilter === 'not_passed') base = notPassedStudents;
    else if (mobileStatusFilter === 'red_list') base = redListStudents;
    else if (mobileStatusFilter === 'potential_fail') base = riskStudents;
    else if (mobileStatusFilter === 'paid') base = paidStudents;
    else if (mobileStatusFilter === 'debtors') base = debtorStudents;
    else if (mobileStatusFilter === 'absent') base = absentStudents;

    if (studentListGroupFilter !== 'all') {
      base = base.filter((s) => s.group === studentListGroupFilter);
    }
    return filterBySearch(base);
  };

  const getStudentLessonsMeta = (s) => {
    const gObj = groups.find((g) => g.id === s.group) || null;
    return computeStudentPaymentLessonsMeta(s, gObj);
  };

  const renderPaidLessonsProgress = (s) => {
    const meta = getStudentLessonsMeta(s);
    const totalLessons = meta.totalCycleLessons || 12;
    const remLessons = Math.max(0, Math.min(totalLessons, meta.remainingLessons ?? 8));
    const passedLessons = Math.max(0, totalLessons - remLessons);

    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
        <span className="fin-capsule fin-shield" style={{ fontSize: 11.5 }}>
          {passedLessons} dars o&apos;tdi
        </span>
        <span className={`lesson-rem-pill tone-${meta.tone}`}>
          {remLessons} dars qoldi
        </span>
      </div>
    );
  };

  const renderRemainingLessonsBadge = (s) => {
    const meta = getStudentLessonsMeta(s);
    if (isStudentDebtor(s)) {
      return (
        <span className="mob-student-pill tone-amber" title={meta.overdueLabel}>
          Qarzdor
        </span>
      );
    }
    return (
      <span className={`lesson-rem-pill tone-${meta.tone}`}>
        {meta.remainingLessons} dars qoldi
      </span>
    );
  };

  const renderMobileStudentCard = (s, mode = 'student') => {
    const lessonMeta = getStudentLessonsMeta(s);
    const isDebtorCard = mode === 'debtor';
    const dueLabel =
      formatIsoToDisplayDate(parseDueDateIso(s)) || s.nextPaid || "Muddati o'tgan";

    // Clean student card matching r1-mob-students.png
    if (mode === 'student') {
      const debtorFlag = isStudentDebtor(s);
      const redFlag = s.status === 'red_list';
      const notPassedFlag = isStudentNotPassed(s);
      const pillLabel = debtorFlag
        ? 'Qarzdor'
        : redFlag
        ? 'Red list'
        : notPassedFlag
        ? "O'tmagan"
        : 'Faol';
      const pillTone = debtorFlag
        ? 'tone-amber'
        : redFlag || notPassedFlag
        ? 'tone-red'
        : 'tone-green';

      return (
        <div
          key={`mob-${s.id}`}
          role="button"
          tabIndex={0}
          className="mob-student-card"
          onClick={() => openStudentProfileDrawer(s.id)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              openStudentProfileDrawer(s.id);
            }
          }}
        >
          {renderStudentAvatar(s, 'mob-student-card-avatar')}
          <div className="mob-student-card-body">
            <div className="mob-student-card-name">{s.name}</div>
            <div className="mob-student-card-meta">
              <span style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 700 }}>{s.id}</span>
              <span>•</span>
              <span>{s.group}</span>
              <span>•</span>
              <span>{s.rating}%</span>
              <span>•</span>
              <span>{s.hwDone ? 'Vazifa bor' : "O'tmagan"}</span>
            </div>
          </div>
          <div className="mob-student-card-right">
            <span className={`mob-student-pill ${pillTone}`}>{pillLabel}</span>
            <ChevronRight size={16} className="mob-student-chevron" />
          </div>
        </div>
      );
    }

    // Paid or Debtor mobile card
    const totalLessons = lessonMeta.totalCycleLessons || 12;
    const remLessons = Math.max(0, Math.min(totalLessons, lessonMeta.remainingLessons ?? 8));
    const passedLessons = Math.max(0, totalLessons - remLessons);

    return (
      <div
        key={`mob-${s.id}`}
        role="button"
        tabIndex={0}
        className="mob-student-card"
        onClick={() => openStudentProfileDrawer(s.id)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            openStudentProfileDrawer(s.id);
          }
        }}
      >
        {renderStudentAvatar(s, 'mob-student-card-avatar')}
        <div className="mob-student-card-body">
          <div className="mob-student-card-name">{s.name}</div>
          <div className="mob-student-card-meta">
            <span>{s.group}</span>
            <span>•</span>
            {mode === 'debtor' ? (
              <span>
                {dueLabel} ({lessonMeta.overdueLabel})
              </span>
            ) : (
              <span>
                To&apos;langan: {s.lastPaid} • {passedLessons} o&apos;tdi / {remLessons} qoldi
              </span>
            )}
          </div>
        </div>
        <div className="mob-student-card-right">
          {mode === 'debtor' ? (
            <span className="mob-student-pill tone-red">{formatMoney(s.price)}</span>
          ) : (
            <span className={`lesson-rem-pill is-inline tone-${lessonMeta.tone}`}>
              {remLessons} dars qoldi
            </span>
          )}
          <button
            type="button"
            id={isDebtorCard ? `mob-debtor-dots-${s.id}` : `mob-paid-dots-${s.id}`}
            className="mob-card-dots-inline-btn"
            onClick={(e) => {
              e.stopPropagation();
              if (isDebtorCard) {
                openDebtorActionModal(s.id);
              } else {
                openStudentProfileDrawer(s.id);
              }
            }}
            aria-label={isDebtorCard ? `${s.name} to'lov qo'shish` : `${s.name} ma'lumotlari`}
            title={isDebtorCard ? "To'lov qo'shish yoki aloqa" : "O'quvchi ma'lumotlari"}
          >
            <MoreHorizontal size={17} strokeWidth={2.3} />
          </button>
        </div>
      </div>
    );
  };

  const renderMobileSearch = (placeholder = "O'quvchi yoki guruh bo'yicha qidirish...") => (
    <div className="mob-search-bar">
      <Search size={16} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
      <input
        type="text"
        value={searchQuery}
        onChange={(e) => setSearchQuery(e.target.value)}
        placeholder={placeholder}
      />
    </div>
  );

  const renderStudentsDesktopTabs = (activeTabKey) => {
    const tabs = [
      { key: 'all', label: 'Barchasi', count: students.length },
      { key: 'top', label: "A'lochilar", count: highPerformers.length },
      { key: 'red_list', label: 'Nazorat', count: redListStudents.length },
      { key: 'potential_fail', label: 'Xavf', count: riskStudents.length },
    ];
    return (
      <div className="bis-page-tabs" role="tablist" aria-label="O'quvchilar bo'limlari" data-testid="students-page-tabs">
        {tabs.map((tab) => {
          const active = activeTabKey === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={active}
              data-testid={`students-tab-${tab.key}`}
              className={`bis-page-tab-btn ${active ? 'is-active' : ''}`}
              onClick={() => {
                setDesktopStudentTab(tab.key);
                if (tab.key === 'top') {
                  if (location.pathname !== '/app/students/top') {
                    navigate('/app/students/top');
                  }
                } else if (location.pathname !== '/app/students/list') {
                  navigate('/app/students/list');
                }
              }}
            >
              <span>{tab.label}</span>
              <span className="bis-page-tab-count">{tab.count}</span>
            </button>
          );
        })}
      </div>
    );
  };

  const renderFinanceTabs = (activeKey) => {
    const tabs = [
      { key: 'salary', label: 'Oylik daromad', path: '/app/finance/salary', count: null },
      { key: 'paid', label: "To'laganlar", path: '/app/finance/paid', count: paidStudents.length },
      { key: 'debtors', label: 'Qarzdorlar', path: '/app/finance/debtors', count: debtorStudents.length },
    ];
    return (
      <div className="bis-page-tabs" role="tablist" aria-label="Moliya bo'limlari" data-testid="finance-page-tabs">
        {tabs.map((tab) => {
          const active = activeKey === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={active}
              data-testid={`finance-tab-${tab.key}`}
              className={`bis-page-tab-btn ${active ? 'is-active' : ''}`}
              onClick={() => navigate(tab.path)}
            >
              <span>{tab.label}</span>
              {tab.count !== null && (
                <span className={`bis-page-tab-count ${tab.key === 'debtors' && tab.count > 0 ? 'is-warn' : ''}`}>
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>
    );
  };

  // ==================== O'QUVCHILAR 1: GURUHLAR ====================
  if (currentSection === 'groups') {
    const mobileGroupStudents = filterBySearch(groupStudents);
    return (
      <section className="screen-view active" id="screen-students-groups">
        <div className="fin-desktop-view">
          {selectedGroupObj && (
            <div className="section-header-bar" style={{ marginBottom: 14 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  id="btn-back-to-groups"
                  className="btn btn-outline btn-sm"
                  onClick={() => setSelectedFinanceGroupId(null)}
                >
                  <ArrowLeft size={15} />
                  <span>Guruhlar</span>
                </button>
                <span className="fin-capsule fin-shield" style={{ fontSize: 13 }}>
                  {selectedGroupObj.name} • {selectedGroupObj.time} • {selectedGroupObj.level}
                </span>
              </div>

              <div className="header-search-box" style={{ width: 250 }}>
                <Search size={15} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="O'quvchi ismi yoki raqami..."
                />
              </div>
            </div>
          )}

          {!selectedGroupObj && (
            <div className="section-header-bar" style={{ marginBottom: 14 }}>
              <span className="page-subtitle">
                Guruhlar ro&apos;yxati — kerakli guruhni tanlab, o&apos;quvchilar natijalari va qolgan darslarini ko&apos;ring
              </span>
              <span className="fin-capsule fin-shield" style={{ fontSize: 12.5 }}>
                {groups.length} ta guruh • {students.length} nafar o&apos;quvchi
              </span>
            </div>
          )}

          {!selectedGroupObj ? (
            <div className="moliya-groups-selector-grid">
              {groups.map((g) => {
                const grpList = getStudentsByGroup(students, g.id);
                const grpDebtors = grpList.filter(isStudentDebtor).length;
                return (
                  <button
                    key={g.id}
                    type="button"
                    id={`select-group-${g.id}`}
                    onClick={() => setSelectedFinanceGroupId(g.id)}
                    className="moliya-group-pick-card"
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                      }}
                    >
                      <span className="goc-time-badge">{g.time}</span>
                      <span className="fin-capsule fin-shield" style={{ fontSize: 11.5 }}>
                        {grpList.length} nafar
                      </span>
                    </div>
                    <div className="moliya-group-pick-name">{g.name}</div>
                    <div className="moliya-group-pick-level">
                      {g.level}{g.daysUz ? ` • ${g.daysUz}` : ''}
                    </div>
                    <div className="moliya-group-pick-meta">
                      <span>O&apos;rtacha: {g.rating || 0}%</span>
                      <span>•</span>
                      <span>
                        {grpDebtors > 0 ? `${grpDebtors} ta qarzdor` : "To'lovlar to'liq"}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="card-box">
              <div className="gradebook-scroll-wrap">
                <table className="gradebook-table" style={{ width: '100%' }}>
                  <thead>
                    <tr>
                      <th style={{ width: 46 }}>#</th>
                      <th>O&apos;quvchi</th>
                      <th>O&apos;quvchi raqami</th>
                      <th>Qolgan darslar</th>
                      <th>Natija</th>
                      <th style={{ width: 64, textAlign: 'center' }}>Amal</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filterBySearch(groupStudents).map((s, idx) => (
                      <tr
                        key={s.id}
                        onClick={() => openStudentProfileDrawer(s.id)}
                        style={{ cursor: 'pointer' }}
                      >
                        <td>
                          <strong style={{ color: 'var(--text-secondary)' }}>{idx + 1}</strong>
                        </td>
                        <td>
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 10,
                            }}
                          >
                            {renderStudentAvatar(s)}
                            <div>
                              <div style={{ fontWeight: 800, color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                <span>{s.name}</span>
                                <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' }}>
                                  {s.id}
                                </span>
                              </div>
                              {(formatStudentParentLabel(s) || s.parentName) && (
                                <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', fontWeight: 600 }}>
                                  {formatStudentParentLabel(s) || s.parentName}
                                </div>
                              )}
                            </div>
                          </div>
                        </td>
                        <td>{renderPhoneCell(s.phone)}</td>
                        <td>{renderRemainingLessonsBadge(s)}</td>
                        <td>
                          <strong style={{ fontWeight: 800, color: 'var(--text-main)', fontSize: 13.5 }}>
                            {s.rating}%
                          </strong>
                        </td>
                        <td style={{ textAlign: 'center' }}>{renderThreeDotsButton(s)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        <div className="fin-mobile-view">
          {selectedGroupObj && (
            <div className="mob-fin-header">
              <button
                type="button"
                id="mob-btn-back-to-groups"
                className="mob-back-pill-btn"
                onClick={() => setSelectedFinanceGroupId(null)}
              >
                <ArrowLeft size={16} />
                <span>Guruhlar</span>
              </button>
              <span className="fin-capsule fin-shield">
                {selectedGroupObj.name} • {selectedGroupObj.time}
              </span>
            </div>
          )}

          {!selectedGroupObj && (
            <div className="mob-fin-header">
              <div className="mob-fin-title-row">
                <h2 className="mob-fin-title">Guruhlar</h2>
                <span className="mob-sheet-pill">{groups.length} ta</span>
              </div>
            </div>
          )}

          {!selectedGroupObj ? (
            <div className="mob-student-cards-list">
              {groups.map((g) => {
                const grpCount = getStudentsByGroup(students, g.id).length;
                return (
                  <button
                    key={`mob-grp-${g.id}`}
                    type="button"
                    id={`mob-select-group-${g.id}`}
                    className="mob-group-card"
                    onClick={() => setSelectedFinanceGroupId(g.id)}
                  >
                    <div className="mob-group-card-icon">
                      <Users size={18} strokeWidth={2.2} />
                    </div>
                    <div className="mob-group-card-body">
                      <div className="mob-group-card-name">{g.name}</div>
                      <div className="mob-group-card-meta">
                        {g.time} • {g.level}
                      </div>
                    </div>
                    <div className="mob-student-card-right">
                      <span className="mob-student-pill tone-indigo">{grpCount} ta</span>
                      <ChevronRight size={16} className="mob-student-chevron" />
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            <>
              {renderMobileSearch("Guruhdagi o'quvchi ismi...")}
              <div className="mob-student-cards-list">
                {mobileGroupStudents.length === 0 ? (
                  <div className="mob-empty-card">O&apos;quvchi topilmadi</div>
                ) : (
                  mobileGroupStudents.map((s) => renderMobileStudentCard(s, 'student'))
                )}
              </div>
            </>
          )}
        </div>
      </section>
    );
  }

  // ==================== O'QUVCHILAR 2: BARCHA O'QUVCHILAR ====================
  if (currentSection === 'list') {
    let baseDesktopList = students;
    if (desktopStudentTab === 'red_list') baseDesktopList = redListStudents;
    else if (desktopStudentTab === 'potential_fail') baseDesktopList = riskStudents;
    else if (desktopStudentTab === 'top') baseDesktopList = highPerformers;

    const filteredByGroup =
      studentListGroupFilter === 'all'
        ? baseDesktopList
        : baseDesktopList.filter((s) => s.group === studentListGroupFilter);
    const desktopListRows = filterBySearch(filteredByGroup);
    const mobileList = getStudentsForMobileFilter();

    return (
      <section className="screen-view active" id="screen-students-list">
        <div className="fin-desktop-view">
          <div style={{ marginBottom: 14 }}>{renderStudentsDesktopTabs(desktopStudentTab)}</div>
          <div className="card-box">
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                flexWrap: 'wrap',
                marginBottom: 12,
              }}
            >
              <span className="page-subtitle">
                O&apos;quvchilar ro&apos;yxati, telefon raqamlari, qolgan darslar va o&apos;zlashtirish ko&apos;rsatkichlari
              </span>
              <span className="fin-capsule fin-shield" style={{ fontSize: 12.5 }}>
                {desktopListRows.length} nafar o&apos;quvchi • {paidStudents.length} faol • {debtorStudents.length} qarzdor
              </span>
            </div>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                flexWrap: 'wrap',
                marginBottom: 14,
                paddingBottom: 12,
                borderBottom: '1px solid var(--border)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => setStudentListGroupFilter('all')}
                  className={`btn btn-sm ${
                    studentListGroupFilter === 'all' ? 'btn-indigo' : 'btn-outline'
                  }`}
                >
                  <span>Barchasi ({students.length})</span>
                </button>
                {groups.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => setStudentListGroupFilter(g.id)}
                    className={`btn btn-sm ${
                      studentListGroupFilter === g.id ? 'btn-indigo' : 'btn-outline'
                    }`}
                  >
                    <span>{g.name}</span>
                  </button>
                ))}
              </div>

              <div className="header-search-box" style={{ width: 250 }}>
                <Search size={15} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="O'quvchi ismi yoki raqami..."
                />
              </div>
            </div>

            <div className="gradebook-scroll-wrap">
              <table className="gradebook-table" style={{ width: '100%' }}>
                <thead>
                  <tr>
                    <th style={{ width: 46 }}>#</th>
                    <th>O&apos;quvchi</th>
                    <th>Guruh</th>
                    <th>O&apos;quvchi raqami</th>
                    <th>Qolgan darslar</th>
                    <th>Natija</th>
                    <th style={{ width: 64, textAlign: 'center' }}>Amal</th>
                  </tr>
                </thead>
                <tbody>
                  {desktopListRows.length === 0 ? (
                    <tr>
                      <td colSpan={7} style={{ textAlign: 'center', padding: '28px 16px', color: 'var(--text-secondary)', fontWeight: 700 }}>
                        Ushbu filtr bo&apos;yicha o&apos;quvchi topilmadi
                      </td>
                    </tr>
                  ) : (
                    desktopListRows.map((s, idx) => (
                      <tr
                        key={s.id}
                        onClick={() => openStudentProfileDrawer(s.id)}
                        style={{ cursor: 'pointer' }}
                      >
                        <td>
                          <strong style={{ color: 'var(--text-secondary)' }}>{idx + 1}</strong>
                        </td>
                        <td>
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 10,
                            }}
                          >
                            {renderStudentAvatar(s)}
                            <div>
                              <div style={{ fontWeight: 800, color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                <span>{s.name}</span>
                                <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' }}>
                                  {s.id}
                                </span>
                              </div>
                              {(formatStudentParentLabel(s) || s.parentName) && (
                                <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', fontWeight: 600 }}>
                                  {formatStudentParentLabel(s) || s.parentName}
                                </div>
                              )}
                            </div>
                          </div>
                        </td>
                        <td>
                          <span style={{ fontWeight: 700, color: 'var(--text-secondary)', fontSize: 13 }}>
                            {s.group}
                          </span>
                        </td>
                        <td>{renderPhoneCell(s.phone)}</td>
                        <td>{renderRemainingLessonsBadge(s)}</td>
                        <td>
                          <strong style={{ fontWeight: 800, color: 'var(--text-main)', fontSize: 13.5 }}>
                            {s.rating}%
                          </strong>
                        </td>
                        <td style={{ textAlign: 'center' }}>{renderThreeDotsButton(s)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div className="fin-mobile-view">
          <div className="mob-fin-header">
            <div className="mob-fin-title-row">
              <h2 className="mob-fin-title">O&apos;quvchilar</h2>
              <span className="mob-sheet-pill">{mobileList.length} ta</span>
            </div>
          </div>

          {renderMobileSearch("O'quvchi yoki ota-ona ismi...")}

          <div className="mob-filter-strip" role="tablist" aria-label="Holat bo'yicha saralash">
            {mobileStatusOptions.map((opt) => (
              <button
                key={opt.key}
                type="button"
                id={`mob-filter-${opt.key}`}
                onClick={() => setMobileStatusFilter(opt.key)}
                className={`mob-filter-chip ${mobileStatusFilter === opt.key ? 'is-active' : ''}`}
              >
                <span>{opt.label}</span>
                <span className="mob-filter-chip-cnt">{opt.count}</span>
              </button>
            ))}
          </div>

          <div className="mob-filter-strip mob-filter-strip-sub" role="tablist" aria-label="Guruh bo'yicha saralash">
            <button
              type="button"
              onClick={() => setStudentListGroupFilter('all')}
              className={`mob-filter-chip ${studentListGroupFilter === 'all' ? 'is-active' : ''}`}
            >
              <span>Barcha guruhlar</span>
            </button>
            {groups.map((g) => (
              <button
                key={`mob-grp-chip-${g.id}`}
                type="button"
                onClick={() => setStudentListGroupFilter(g.id)}
                className={`mob-filter-chip ${studentListGroupFilter === g.id ? 'is-active' : ''}`}
              >
                <span>{g.name}</span>
              </button>
            ))}
          </div>

          <div className="mob-student-cards-list">
            {mobileList.length === 0 ? (
              <div className="mob-empty-card">Ushbu filter bo&apos;yicha o&apos;quvchi topilmadi</div>
            ) : (
              mobileList.map((s) => renderMobileStudentCard(s, 'student'))
            )}
          </div>
        </div>
      </section>
    );
  }

  // ==================== O'QUVCHILAR 3: A'LOCHILAR ====================
  if (currentSection === 'top') {
    const mobileList = getStudentsForMobileFilter();
    return (
      <section className="screen-view active" id="screen-students-top">
        <div className="fin-desktop-view">
          <div style={{ marginBottom: 14 }}>{renderStudentsDesktopTabs('top')}</div>
          <div className="card-box">
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                marginBottom: 14,
              }}
            >
              <span className="page-subtitle">Yuqori natijali faol o&apos;quvchilar ro&apos;yxati</span>
              <div className="header-search-box" style={{ width: 250 }}>
                <Search size={15} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="O'quvchi ismi yoki raqami..."
                />
              </div>
            </div>

            <div className="gradebook-scroll-wrap">
              <table className="gradebook-table" style={{ width: '100%' }}>
                <thead>
                  <tr>
                    <th style={{ width: 46 }}>#</th>
                    <th>O&apos;quvchi</th>
                    <th>Guruh</th>
                    <th>O&apos;quvchi raqami</th>
                    <th>Natija</th>
                    <th style={{ width: 64, textAlign: 'center' }}>Amal</th>
                  </tr>
                </thead>
                <tbody>
                  {filterBySearch(highPerformers).map((s, idx) => (
                    <tr
                      key={s.id}
                      onClick={() => openStudentProfileDrawer(s.id)}
                      style={{ cursor: 'pointer' }}
                    >
                      <td>
                        <strong style={{ color: 'var(--text-secondary)' }}>{idx + 1}</strong>
                      </td>
                      <td>
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 10,
                          }}
                        >
                          {renderStudentAvatar(s)}
                          <div>
                            <div style={{ fontWeight: 800, color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                              <span>{s.name}</span>
                              <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' }}>
                                {s.id}
                              </span>
                            </div>
                            {(formatStudentParentLabel(s) || s.parentName) && (
                              <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', fontWeight: 600 }}>
                                {formatStudentParentLabel(s) || s.parentName}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td>
                        <span style={{ fontWeight: 700, color: 'var(--text-secondary)', fontSize: 13 }}>
                          {s.group}
                        </span>
                      </td>
                      <td>{renderPhoneCell(s.phone)}</td>
                      <td>
                        <strong style={{ fontWeight: 800, color: 'var(--text-main)', fontSize: 13.5 }}>
                          {s.rating}%
                        </strong>
                      </td>
                      <td style={{ textAlign: 'center' }}>{renderThreeDotsButton(s)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div className="fin-mobile-view">
          <div className="mob-fin-header">
            <div className="mob-fin-title-row">
              <h2 className="mob-fin-title">A&apos;lochilar</h2>
              <span className="mob-sheet-pill">{mobileList.length} ta</span>
            </div>
          </div>

          {renderMobileSearch("O'quvchi yoki ota-ona ismi...")}

          <div className="mob-filter-strip" role="tablist" aria-label="Holat bo'yicha saralash">
            {mobileStatusOptions.map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setMobileStatusFilter(opt.key)}
                className={`mob-filter-chip ${mobileStatusFilter === opt.key ? 'is-active' : ''}`}
              >
                <span>{opt.label}</span>
                <span className="mob-filter-chip-cnt">{opt.count}</span>
              </button>
            ))}
          </div>

          <div className="mob-student-cards-list">
            {mobileList.length === 0 ? (
              <div className="mob-empty-card">O&apos;quvchi topilmadi</div>
            ) : (
              mobileList.map((s) => renderMobileStudentCard(s, 'student'))
            )}
          </div>
        </div>
      </section>
    );
  }

  // ==================== MOLIYA 1: QARZDORLAR ====================
  if (currentSection === 'debtors') {
    const mobileDebtors = filterBySearch(debtorStudents);
    return (
      <section className="screen-view active" id="screen-finance-debtors">
        <div className="fin-desktop-view">
          <div style={{ marginBottom: 14 }}>{renderFinanceTabs('debtors')}</div>
          <div className="section-header-bar" style={{ marginBottom: 14 }}>
            <span className="page-subtitle">To&apos;lov muddati kelgan va qarzdor o&apos;quvchilar</span>

            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <div className="header-search-box" style={{ width: 240 }}>
                <Search size={15} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Qarzdor o'quvchi ismi..."
                />
              </div>
              <button
                type="button"
                className="btn btn-indigo btn-sm"
                onClick={sendAllDebtorsToReception}
              >
                <BellRing size={15} />
                <span>Barchasini qabulxonaga yuborish</span>
              </button>
            </div>
          </div>

          {receptionGateAlerts.length > 0 && (
            <div className="card-box reception-gate-banner" style={{ marginBottom: 16 }}>
              <div
                style={{
                  fontSize: 12.5,
                  fontWeight: 800,
                  color: 'var(--text-main)',
                  marginBottom: 8,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                }}
              >
                <ShieldAlert size={16} style={{ color: 'var(--text-main)' }} />
                <span>Qabulxonaga yuborilganlar ({receptionGateAlerts.length} ta):</span>
              </div>
              <div className="reception-alerts-cards">
                {receptionGateAlerts.map((al) => (
                  <div
                    key={al.id}
                    onClick={() => openReceptionGateModal(al)}
                    className="reception-alert-mini-card"
                  >
                    <img src={al.studentAvatar} alt={al.studentName} />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontWeight: 800, fontSize: 13, color: 'var(--text-main)' }}>
                        {al.studentName}
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                        {al.lessonTime} • {al.groupName}
                      </div>
                    </div>
                    <span className="fin-capsule fin-shield">Yuborilgan</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="card-box">
            <div className="gradebook-scroll-wrap">
              <table className="gradebook-table" style={{ width: '100%' }}>
                <thead>
                  <tr>
                    <th style={{ width: 46 }}>#</th>
                    <th>O&apos;quvchi</th>
                    <th>Guruh va Dars vaqti</th>
                    <th>O&apos;quvchi raqami</th>
                    <th>Tugagan sana</th>
                    <th>Qarzdorlik</th>
                    <th>Qabulxona</th>
                    <th style={{ width: 56, textAlign: 'center' }}>Amal</th>
                  </tr>
                </thead>
                <tbody>
                  {filterBySearch(debtorStudents).map((s, idx) => {
                    const gObj = groups.find((g) => g.id === s.group) || groups[0];
                    const alreadySent = receptionGateAlerts.some((a) => a.studentId === s.id);

                    return (
                      <tr key={s.id}>
                        <td>
                          <strong style={{ color: 'var(--text-secondary)' }}>{idx + 1}</strong>
                        </td>
                        <td>
                          <div
                            onClick={() => openStudentProfileDrawer(s.id)}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 10,
                              cursor: 'pointer',
                            }}
                          >
                            {renderStudentAvatar(s)}
                            <div>
                              <div style={{ fontWeight: 800, color: 'var(--text-main)', whiteSpace: 'nowrap', display: 'flex', alignItems: 'center', gap: 6 }}>
                                <span>{s.name}</span>
                                <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' }}>
                                  {s.id}
                                </span>
                              </div>
                            </div>
                          </div>
                        </td>
                        <td style={{ whiteSpace: 'nowrap' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <Clock size={13} style={{ color: 'var(--text-secondary)', flexShrink: 0 }} />
                            <span style={{ color: 'var(--text-main)', fontWeight: 700, fontSize: 13 }}>
                              {gObj.name} • {gObj.time}
                            </span>
                          </div>
                        </td>
                        <td>{renderPhoneCell(s.phone)}</td>
                        <td style={{ whiteSpace: 'nowrap' }}>
                          {(() => {
                            const meta = getStudentLessonsMeta(s);
                            return (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                                <span style={{ color: 'var(--rose-600)', fontWeight: 700, fontSize: 13 }}>
                                  {meta.dueDisplay}
                                </span>
                                <span style={{ color: 'var(--text-secondary)', fontSize: 11.5, fontWeight: 600 }}>
                                  {meta.overdueLabel}
                                </span>
                              </div>
                            );
                          })()}
                        </td>
                        <td style={{ whiteSpace: 'nowrap' }}>
                          <strong style={{ color: 'var(--text-main)', fontSize: 13.5 }}>
                            {formatMoney(s.price)}
                          </strong>
                        </td>
                        <td style={{ whiteSpace: 'nowrap' }}>
                          <button
                            type="button"
                            id={`send-reception-${s.id}`}
                            onClick={() => sendReceptionGateNotification(s.id)}
                            className={`btn ${alreadySent ? 'btn-outline' : 'btn-indigo'} btn-sm`}
                          >
                            {alreadySent ? <Check size={14} /> : <BellRing size={14} />}
                            <span>{alreadySent ? 'Yuborildi' : 'Qabulxonaga'}</span>
                          </button>
                        </td>
                        <td style={{ textAlign: 'center' }}>{renderThreeDotsButton(s, true)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div className="fin-mobile-view">
          {renderMobileSearch("Qarzdor o'quvchi ismi...")}

          <button
            type="button"
            className="btn btn-indigo"
            style={{ width: '100%', justifyContent: 'center', marginBottom: 12 }}
            onClick={sendAllDebtorsToReception}
          >
            <BellRing size={15} />
            <span>Barchasini qabulxonaga yuborish</span>
          </button>

          <div className="mob-student-cards-list">
            {mobileDebtors.length === 0 ? (
              <div className="mob-empty-card">Qarzdor o&apos;quvchi topilmadi</div>
            ) : (
              mobileDebtors.map((s) => renderMobileStudentCard(s, 'debtor'))
            )}
          </div>
        </div>
      </section>
    );
  }

  // ==================== MOLIYA 2: OYLIK DAROMAD ====================
  if (currentSection === 'salary') {
    return (
      <section className="screen-view active" id="screen-finance-salary">
        <div className="fin-desktop-view">
          <div style={{ marginBottom: 14 }}>{renderFinanceTabs('salary')}</div>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
              gap: 12,
              marginBottom: 16,
            }}
          >
            <div className="card-box" style={{ padding: '14px 16px' }}>
              <div className="page-subtitle" style={{ fontSize: 12.5 }}>
                Mening oylik ulushim ({formatSharePct()})
              </div>
              <div
                style={{
                  fontSize: 24,
                  fontWeight: 800,
                  color: 'var(--text-main)',
                  marginTop: 4,
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {formatMoney(teacherShareAmount)}
              </div>
              <div className="page-subtitle" style={{ fontSize: 11.5, marginTop: 4 }}>
                Qabulxona tomonidan belgilanadi
              </div>
            </div>
            <div className="card-box" style={{ padding: '14px 16px' }}>
              <div className="page-subtitle" style={{ fontSize: 12.5 }}>
                To&apos;langan tushum ({paidStudents.length} ta o&apos;quvchi)
              </div>
              <div
                style={{
                  fontSize: 24,
                  fontWeight: 800,
                  color: '#16A34A',
                  marginTop: 4,
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {formatMoney(totalPaidAmount)}
              </div>
            </div>
            <div className="card-box" style={{ padding: '14px 16px' }}>
              <div className="page-subtitle" style={{ fontSize: 12.5 }}>
                Qarzdorlik ({debtorStudents.length} ta) • Ulush +{formatMoney(expectedDebtShare)}
              </div>
              <div
                style={{
                  fontSize: 24,
                  fontWeight: 800,
                  color: debtorStudents.length > 0 ? '#DC2626' : 'var(--text-main)',
                  marginTop: 4,
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {formatMoney(totalDebtAmount)}
              </div>
            </div>
          </div>

          <div className="card-box">
            <div className="gradebook-scroll-wrap">
              <table className="gradebook-table" style={{ width: '100%' }}>
                <thead>
                  <tr>
                    <th>Guruh</th>
                    <th>Dars vaqti</th>
                    <th>To&apos;laganlar</th>
                    <th>Qarzdorlar</th>
                    <th>Guruh tushumi</th>
                    <th>Ustoz ulushi ({formatSharePct()})</th>
                  </tr>
                </thead>
                <tbody>
                  {groups.map((g) => {
                    const stList = getStudentsByGroup(students, g.id);
                    const paidList = stList.filter((s) => !isStudentDebtor(s));
                    const debtCount = stList.length - paidList.length;
                    const grpPaidSum = paidList.reduce((acc, s) => acc + (s.price || 0), 0);
                    const grpSharePct = resolveTeacherSharePct(teacher, g);
                    const grpTeacherShare = Math.round(
                      grpPaidSum * resolveTeacherShareRate(teacher, g)
                    );

                    return (
                      <tr key={g.id}>
                        <td>
                          <strong style={{ color: 'var(--text-main)' }}>{g.name}</strong>
                        </td>
                        <td>
                          <span style={{ color: 'var(--text-secondary)', fontSize: 13 }}>
                            {g.time} • {g.level}
                          </span>
                        </td>
                        <td>
                          <span style={{ fontWeight: 700, color: 'var(--text-main)' }}>
                            {paidList.length} ta
                          </span>
                        </td>
                        <td>
                          <span style={{ fontWeight: 700, color: 'var(--text-secondary)' }}>
                            {debtCount} ta
                          </span>
                        </td>
                        <td>
                          <strong style={{ color: 'var(--text-main)' }}>
                            {formatMoney(grpPaidSum)}
                          </strong>
                        </td>
                        <td>
                          <strong style={{ color: 'var(--text-main)' }}>
                            +{formatMoney(grpTeacherShare)}
                          </strong>
                          {grpSharePct !== null && grpSharePct !== teacher.sharePct && (
                            <span style={{ marginLeft: 6, fontSize: 11.5, color: 'var(--text-secondary)' }}>
                              ({formatSharePct(grpSharePct)})
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div className="fin-mobile-view">
          <div className="mob-salary-summary">
            <div className="mob-salary-kpi-card is-primary">
              <span className="mob-salary-kpi-label">Ustoz oylik maoshi ({formatSharePct()})</span>
              <strong className="mob-salary-kpi-val">{formatMoney(teacherShareAmount)}</strong>
            </div>
            <div className="mob-salary-kpi-grid">
              <div className="mob-salary-kpi-card">
                <span className="mob-salary-kpi-label">To&apos;langan ({paidStudents.length} ta)</span>
                <strong className="mob-salary-kpi-subval">{formatMoney(totalPaidAmount)}</strong>
              </div>
              <div className="mob-salary-kpi-card">
                <span className="mob-salary-kpi-label">Kutilayotgan ({debtorStudents.length} ta)</span>
                <strong className="mob-salary-kpi-subval">+{formatMoney(expectedDebtShare)}</strong>
              </div>
            </div>
          </div>

          <div className="mob-student-cards-list">
            {groups.map((g) => {
              const stList = getStudentsByGroup(students, g.id);
              const paidList = stList.filter((s) => !isStudentDebtor(s));
              const debtCount = stList.length - paidList.length;
              const grpPaidSum = paidList.reduce((acc, s) => acc + (s.price || 0), 0);
              const grpTeacherShare = Math.round(
                grpPaidSum * resolveTeacherShareRate(teacher, g)
              );
              return (
                <div key={`mob-sal-${g.id}`} className="mob-salary-group-card">
                  <div className="mob-salary-group-top">
                    <div>
                      <div className="mob-student-card-name">{g.name}</div>
                      <div className="mob-student-card-meta">
                        {g.time} • {paidList.length} to&apos;lagan • {debtCount} qarzdor
                      </div>
                    </div>
                    <span className="mob-student-pill tone-green">
                      +{formatMoney(grpTeacherShare)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>
    );
  }

  // ==================== MOLIYA 3: TO'LAGANLAR (DEFAULT) ====================
  const mobilePaidStudents = filterBySearch(paidStudents);
  return (
    <section className="screen-view active" id="screen-finance-paid">
      <div className="fin-desktop-view">
        <div style={{ marginBottom: 14 }}>{renderFinanceTabs('paid')}</div>
        <div className="card-box">
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              marginBottom: 14,
            }}
          >
            <span className="page-subtitle">
              Oylik to&apos;lovni amalga oshirgan o&apos;quvchilar, to&apos;langan sana va darslar holati
            </span>

            <div className="header-search-box" style={{ width: 250 }}>
              <Search size={15} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="O'quvchi ismi yoki raqami..."
              />
            </div>
          </div>

          <div className="gradebook-scroll-wrap">
            <table className="gradebook-table" style={{ width: '100%' }}>
              <thead>
                <tr>
                  <th style={{ width: 46 }}>#</th>
                  <th>O&apos;quvchi</th>
                  <th>Guruh</th>
                  <th>To&apos;lov summasi</th>
                  <th>To&apos;langan sana</th>
                  <th>O&apos;tilgan va qolgan darslar</th>
                  <th>Keyingi muddat</th>
                  <th style={{ width: 56, textAlign: 'center' }}>Amal</th>
                </tr>
              </thead>
              <tbody>
                {filterBySearch(paidStudents).map((s, idx) => (
                  <tr
                    key={s.id}
                    onClick={() => openStudentProfileDrawer(s.id)}
                    style={{ cursor: 'pointer' }}
                  >
                    <td>
                      <strong style={{ color: 'var(--text-secondary)' }}>{idx + 1}</strong>
                    </td>
                    <td>
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 10,
                        }}
                      >
                        {renderStudentAvatar(s)}
                        <div style={{ fontWeight: 800, color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: 6 }}>
                          <span>{s.name}</span>
                          <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' }}>
                            {s.id}
                          </span>
                        </div>
                      </div>
                    </td>
                    <td>
                      <span style={{ fontWeight: 700, color: 'var(--text-secondary)', fontSize: 13 }}>
                        {s.group}
                      </span>
                    </td>
                    <td>
                      <strong style={{ color: 'var(--text-main)' }}>
                        {formatMoney(s.price)}
                      </strong>
                    </td>
                    <td>
                      <span style={{ color: 'var(--text-main)', fontWeight: 700, fontSize: 13 }}>
                        {s.lastPaid}
                      </span>
                    </td>
                    <td>{renderPaidLessonsProgress(s)}</td>
                    <td>
                      <span style={{ color: 'var(--emerald-600)', fontWeight: 700, fontSize: 12.5 }}>
                        {s.nextPaid || '—'}
                      </span>
                    </td>
                    <td style={{ textAlign: 'center' }}>{renderThreeDotsButton(s)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="fin-mobile-view">
        {renderMobileSearch("O'quvchi ismi yoki raqami...")}

        <div className="mob-student-cards-list">
          {mobilePaidStudents.length === 0 ? (
            <div className="mob-empty-card">O&apos;quvchi topilmadi</div>
          ) : (
            mobilePaidStudents.map((s) => renderMobileStudentCard(s, 'paid'))
          )}
        </div>
      </div>
    </section>
  );
}
