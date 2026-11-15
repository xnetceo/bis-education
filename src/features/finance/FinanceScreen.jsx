import React, { useState, useEffect } from 'react';
import { useParams, useLocation } from 'react-router-dom';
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
  const {
    teacher,
    groups,
    students,
    formatMoney,
    formatSharePct,
    showToast,
    openStudentProfileDrawer,
    openContactEditModal,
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

  const isStudentsRoute = location.pathname.startsWith('/app/students');
  const currentSection = sectionKey || (isStudentsRoute ? 'list' : 'paid');

  useEffect(() => {
    if (currentSection !== activeFinanceTab) {
      setActiveFinanceTab(currentSection);
    }
    setSearchQuery('');
    if (currentSection === 'top') {
      setMobileStatusFilter('top');
    } else if (currentSection === 'list') {
      setMobileStatusFilter('all');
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
  const teacherShareAmount = Math.round(totalPaidAmount * ((teacher.sharePct || 50) / 100));
  const totalDebtAmount = debtorStudents.reduce((acc, s) => acc + (s.price || 0), 0);
  const expectedDebtShare = Math.round(totalDebtAmount * ((teacher.sharePct || 50) / 100));

  const filterBySearch = (list) => {
    if (!searchQuery.trim()) return list;
    const q = searchQuery.trim().toLowerCase();
    return list.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        (s.parentName || '').toLowerCase().includes(q) ||
        s.group.toLowerCase().includes(q) ||
        (s.phone || '').toLowerCase().includes(q) ||
        (s.parentPhone || '').toLowerCase().includes(q) ||
        (s.parentTg || '').toLowerCase().includes(q)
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
        onClick={() => copyPhoneValue(phoneStr)}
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
      onClick={() => (isDebtorAction ? openDebtorActionModal(s.id) : openContactEditModal(s.id))}
      className="three-dots-action-btn"
      title={isDebtorAction ? "To'lov qo'shish yoki aloqa" : 'Aloqa raqamlari'}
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
    { key: 'top', label: "A'lochilar 70%+", count: highPerformers.length },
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

  const getMobileBadgeMeta = (s, mode = 'student') => {
    if (mode === 'debtor') {
      return { text: formatMoney(s.price), tone: 'red' };
    }
    if (mode === 'paid') {
      return { text: formatMoney(s.price), tone: 'green' };
    }
    if (Number(s.rating) < 60) {
      return { text: 'Red list', tone: 'red' };
    }
    if (isStudentDebtor(s)) {
      return { text: 'Qarzdor', tone: 'amber' };
    }
    if (isStudentNotPassed(s)) {
      return { text: "O'tmagan", tone: 'amber' };
    }
    return { text: "A'lo", tone: 'green' };
  };

  const getStudentLessonsMeta = (s) => {
    const gObj = groups.find((g) => g.id === s.group) || null;
    return computeStudentPaymentLessonsMeta(s, gObj);
  };

  const renderRemainingLessonsBadge = (s) => {
    const meta = getStudentLessonsMeta(s);
    return (
      <span
        className={`lesson-rem-pill tone-${meta.tone}`}
        title={`Bugun: ${meta.todayDisplay} • Tugash sanasi: ${meta.dueDisplay} (${meta.overdueLabel})`}
      >
        {meta.label}
      </span>
    );
  };

  const renderMobileStudentCard = (s, mode = 'student') => {
    const badge = getMobileBadgeMeta(s, mode);
    const lessonMeta = getStudentLessonsMeta(s);
    const isDebtorCard = mode === 'debtor' || (mobileStatusFilter === 'debtors' && isStudentDebtor(s));
    const dueLabel =
      formatIsoToDisplayDate(parseDueDateIso(s)) || s.nextPaid || "Muddati o'tgan";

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
        <img src={s.avatar} alt={s.name} className="mob-student-card-avatar" />
        <div className="mob-student-card-body">
          <div className="mob-student-card-name">{s.name}</div>
          {s.phone && (
            <div className="mob-student-phone-line">
              <Phone size={11} strokeWidth={2.3} />
              <span>{s.phone}</span>
              <span className={`lesson-rem-pill is-inline tone-${lessonMeta.tone}`}>
                {lessonMeta.compactLabel}
              </span>
            </div>
          )}
          <div className="mob-student-card-meta">
            <span>{s.group}</span>
            <span>•</span>
            {mode === 'debtor' ? (
              <span>
                {dueLabel} ({lessonMeta.overdueLabel})
              </span>
            ) : mode === 'paid' ? (
              <span>{s.lastPaid}</span>
            ) : (
              <>
                <span>{s.rating}%</span>
                <span>•</span>
                <span>{s.hwDone ? 'Vazifa bor' : "O'tmagan"}</span>
              </>
            )}
          </div>
        </div>
        <div className="mob-student-card-right">
          <span className={`mob-student-pill tone-${badge.tone}`}>{badge.text}</span>
          <button
            type="button"
            id={isDebtorCard ? `mob-debtor-dots-${s.id}` : `mob-student-dots-${s.id}`}
            className="mob-card-dots-inline-btn"
            onClick={(e) => {
              e.stopPropagation();
              if (isDebtorCard) {
                openDebtorActionModal(s.id);
              } else {
                openContactEditModal(s.id);
              }
            }}
            aria-label={isDebtorCard ? `${s.name} to'lov qo'shish` : `${s.name} aloqa`}
            title={isDebtorCard ? "To'lov qo'shish yoki aloqa" : "Aloqa va o'zgartirish"}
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

  // ==================== O'QUVCHILAR 1: GURUHLAR (6 TA GURUH) ====================
  if (currentSection === 'groups') {
    const mobileGroupStudents = filterBySearch(groupStudents);
    return (
      <section className="screen-view active" id="screen-students-groups">
        <div className="fin-desktop-view">
          <div className="section-header-bar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            {selectedGroupObj && (
              <button
                type="button"
                id="btn-back-to-groups"
                className="btn btn-outline btn-sm"
                onClick={() => setSelectedFinanceGroupId(null)}
              >
                <ArrowLeft size={15} />
                <span>Guruhlar</span>
              </button>
            )}
            <h1 className="page-h1">
              {selectedGroupObj ? selectedGroupObj.name : 'Guruhlar'}
            </h1>
            <span className="fin-capsule fin-shield">
              {selectedGroupObj ? `${groupStudents.length} ta` : `${groups.length} ta`}
            </span>
          </div>

          {selectedGroupObj && (
            <div className="header-search-box" style={{ width: 250 }}>
              <Search size={15} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="O'quvchi ismi yoki raqami..."
              />
            </div>
          )}
        </div>

        {!selectedGroupObj ? (
          <div className="moliya-groups-selector-grid">
            {groups.map((g) => {
              const stList = getStudentsByGroup(students, g.id);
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
                    <span className="fin-capsule fin-shield">{stList.length} ta</span>
                  </div>
                  <div className="moliya-group-pick-name">{g.name}</div>
                  <div className="moliya-group-pick-level">
                    {g.level} • 1-xona
                  </div>
                  <div
                    style={{
                      marginTop: 8,
                      paddingTop: 8,
                      borderTop: '1px solid var(--border-primary)',
                      fontSize: 12,
                      color: 'var(--text-secondary)',
                      fontWeight: 600,
                    }}
                  >
                    {stList.map((s) => s.name).join(', ')}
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
                    <th>O'quvchi</th>
                    <th>O'quvchi raqami</th>
                    <th>Qolgan darslar</th>
                    <th>Natija</th>
                    <th style={{ width: 64, textAlign: 'center' }}>Amal</th>
                  </tr>
                </thead>
                <tbody>
                  {filterBySearch(groupStudents).map((s, idx) => (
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
                          <img
                            src={s.avatar}
                            alt={s.name}
                            style={{
                              width: 36,
                              height: 36,
                              borderRadius: 10,
                              objectFit: 'cover',
                            }}
                          />
                          <div style={{ fontWeight: 800, color: 'var(--text-main)' }}>
                            {s.name}
                          </div>
                        </div>
                      </td>
                      <td>{renderPhoneCell(s.phone, s.id)}</td>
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
          <div className="mob-fin-header">
            {selectedGroupObj ? (
              <button
                type="button"
                id="mob-btn-back-to-groups"
                className="mob-back-pill-btn"
                onClick={() => setSelectedFinanceGroupId(null)}
              >
                <ArrowLeft size={16} />
                <span>Guruhlar</span>
              </button>
            ) : (
              <div className="mob-fin-title-row">
                <h1 className="mob-fin-title">Guruhlar</h1>
                <span className="fin-capsule fin-shield">{groups.length} ta</span>
              </div>
            )}
            {selectedGroupObj && (
              <div className="mob-fin-title-row">
                <h1 className="mob-fin-title">{selectedGroupObj.name}</h1>
                <span className="fin-capsule fin-shield">{mobileGroupStudents.length} ta</span>
              </div>
            )}
          </div>

          {!selectedGroupObj ? (
            <div className="mob-student-cards-list">
              {groups.map((g) => {
                const stList = getStudentsByGroup(students, g.id);
                return (
                  <button
                    key={`mob-grp-${g.id}`}
                    type="button"
                    id={`mob-select-group-${g.id}`}
                    className="mob-group-card"
                    onClick={() => setSelectedFinanceGroupId(g.id)}
                  >
                    <div className="mob-group-card-icon">
                      <Users size={18} />
                    </div>
                    <div className="mob-group-card-body">
                      <div className="mob-group-card-name">{g.name}</div>
                      <div className="mob-group-card-meta">
                        {g.time} • {g.level} • 1-xona
                      </div>
                    </div>
                    <div className="mob-student-card-right">
                      <span className="mob-student-pill tone-indigo">{stList.length} ta</span>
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
                  <div className="mob-empty-card">O'quvchi topilmadi</div>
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
    const filteredByGroup =
      studentListGroupFilter === 'all'
        ? students
        : students.filter((s) => s.group === studentListGroupFilter);
    const mobileList = getStudentsForMobileFilter();

    return (
      <section className="screen-view active" id="screen-students-list">
        <div className="fin-desktop-view">
          <div className="section-header-bar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <h1 className="page-h1">O'quvchilar</h1>
            <span className="fin-capsule fin-shield">{filteredByGroup.length} ta</span>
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

        <div className="card-box">
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              flexWrap: 'wrap',
              marginBottom: 14,
              paddingBottom: 12,
              borderBottom: '1px solid var(--border)',
            }}
          >
            <button
              type="button"
              onClick={() => setStudentListGroupFilter('all')}
              className={`btn btn-sm ${
                studentListGroupFilter === 'all' ? 'btn-indigo' : 'btn-outline'
              }`}
            >
              <span>Barchasi ({students.length})</span>
            </button>
            {groups.map((g) => {
              const cnt = getStudentsByGroup(students, g.id).length;
              return (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => setStudentListGroupFilter(g.id)}
                  className={`btn btn-sm ${
                    studentListGroupFilter === g.id ? 'btn-indigo' : 'btn-outline'
                  }`}
                >
                  <span>
                    {g.name} ({cnt})
                  </span>
                </button>
              );
            })}
          </div>

          <div className="gradebook-scroll-wrap">
            <table className="gradebook-table" style={{ width: '100%' }}>
              <thead>
                <tr>
                  <th style={{ width: 46 }}>#</th>
                  <th>O'quvchi</th>
                  <th>Guruh</th>
                  <th>O'quvchi raqami</th>
                  <th>Qolgan darslar</th>
                  <th>Natija</th>
                  <th style={{ width: 64, textAlign: 'center' }}>Amal</th>
                </tr>
              </thead>
              <tbody>
                {filterBySearch(filteredByGroup).map((s, idx) => (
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
                        <img
                          src={s.avatar}
                          alt={s.name}
                          style={{
                            width: 36,
                            height: 36,
                            borderRadius: 10,
                            objectFit: 'cover',
                          }}
                        />
                        <div style={{ fontWeight: 800, color: 'var(--text-main)' }}>
                          {s.name}
                        </div>
                      </div>
                    </td>
                    <td>
                      <span style={{ fontWeight: 700, color: 'var(--text-secondary)', fontSize: 13 }}>
                        {s.group}
                      </span>
                    </td>
                    <td>{renderPhoneCell(s.phone, s.id)}</td>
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
        </div>

        <div className="fin-mobile-view">
          <div className="mob-fin-header">
            <div className="mob-fin-title-row">
              <h1 className="mob-fin-title">O'quvchilar</h1>
              <span className="fin-capsule fin-shield">{mobileList.length} ta</span>
            </div>
          </div>

          {renderMobileSearch("O'quvchi ismi yoki raqami...")}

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
              <div className="mob-empty-card">Ushbu filter bo'yicha o'quvchi topilmadi</div>
            ) : (
              mobileList.map((s) => renderMobileStudentCard(s, 'student'))
            )}
          </div>
        </div>
      </section>
    );
  }

  // ==================== O'QUVCHILAR 3: FAOLLAR 70%+ ====================
  if (currentSection === 'top') {
    const mobileList = getStudentsForMobileFilter();
    return (
      <section className="screen-view active" id="screen-students-top">
        <div className="fin-desktop-view">
          <div className="section-header-bar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <h1 className="page-h1">A'lochilar 70%+</h1>
            <span className="fin-capsule fin-shield">{highPerformers.length} ta</span>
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

        <div className="card-box">
          <div className="gradebook-scroll-wrap">
            <table className="gradebook-table" style={{ width: '100%' }}>
              <thead>
                <tr>
                  <th style={{ width: 46 }}>#</th>
                  <th>O'quvchi</th>
                  <th>Guruh</th>
                  <th>Natija</th>
                  <th>O'quvchi raqami</th>
                  <th>Qolgan darslar</th>
                  <th style={{ width: 64, textAlign: 'center' }}>Amal</th>
                </tr>
              </thead>
              <tbody>
                {filterBySearch(highPerformers).map((s, idx) => (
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
                        <img
                          src={s.avatar}
                          alt={s.name}
                          style={{
                            width: 36,
                            height: 36,
                            borderRadius: 10,
                            objectFit: 'cover',
                          }}
                        />
                        <div style={{ fontWeight: 800, color: 'var(--text-main)' }}>
                          {s.name}
                        </div>
                      </div>
                    </td>
                    <td>
                      <span style={{ fontWeight: 700, color: 'var(--text-secondary)', fontSize: 13 }}>
                        {s.group}
                      </span>
                    </td>
                    <td>
                      <strong style={{ fontWeight: 800, color: 'var(--text-main)', fontSize: 13.5 }}>
                        {s.rating}%
                      </strong>
                    </td>
                    <td>{renderPhoneCell(s.phone, s.id)}</td>
                    <td>{renderRemainingLessonsBadge(s)}</td>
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
              <h1 className="mob-fin-title">O'quvchilar</h1>
              <span className="fin-capsule fin-shield">{mobileList.length} ta</span>
            </div>
          </div>

          {renderMobileSearch("O'quvchi ismi yoki raqami...")}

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
              <div className="mob-empty-card">O'quvchi topilmadi</div>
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
          <div className="section-header-bar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <h1 className="page-h1">Qarzdorlar</h1>
            <span className="fin-capsule fin-shield">{debtorStudents.length} ta</span>
          </div>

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
                      {al.lessonTime} • {al.groupName} • 1-xona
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
                  <th>O'quvchi</th>
                  <th>Guruh va Dars vaqti</th>
                  <th>O'quvchi raqami</th>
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
                          <img
                            src={s.avatar}
                            alt={s.name}
                            style={{
                              width: 36,
                              height: 36,
                              borderRadius: 10,
                              objectFit: 'cover',
                            }}
                          />
                          <div style={{ fontWeight: 800, color: 'var(--text-main)', whiteSpace: 'nowrap' }}>
                            {s.name}
                          </div>
                        </div>
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <Clock size={13} style={{ color: 'var(--text-secondary)', flexShrink: 0 }} />
                          <span style={{ color: 'var(--text-main)', fontWeight: 700, fontSize: 13 }}>
                            {gObj.name} • {gObj.time} • 1-xona
                          </span>
                        </div>
                      </td>
                      <td>{renderPhoneCell(s.phone, s.id)}</td>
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
          <div className="mob-fin-header">
            <div className="mob-fin-title-row">
              <h1 className="mob-fin-title">Qarzdorlar</h1>
              <span className="fin-capsule fin-shield">{mobileDebtors.length} ta</span>
            </div>
          </div>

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
              <div className="mob-empty-card">Qarzdor o'quvchi topilmadi</div>
            ) : (
              mobileDebtors.map((s) => renderMobileStudentCard(s, 'debtor'))
            )}
          </div>
        </div>
      </section>
    );
  }

  // ==================== MOLIYA 2: OYLIK DAROMAD (USTOZ OYLIGI) ====================
  if (currentSection === 'salary') {
    return (
      <section className="screen-view active" id="screen-finance-salary">
        <div className="fin-desktop-view">
          <div className="section-header-bar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <h1 className="page-h1">Oylik daromad</h1>
            <span className="fin-capsule fin-shield">{formatSharePct()} ulush</span>
          </div>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
            gap: 16,
            marginBottom: 18,
          }}
        >
          <div className="card-box">
            <div className="page-subtitle">Ustoz oylik maoshi ({formatSharePct()})</div>
            <div
              style={{
                fontSize: 28,
                fontWeight: 800,
                color: 'var(--text-main)',
                marginTop: 6,
              }}
            >
              {formatMoney(teacherShareAmount)}
            </div>
          </div>

          <div className="card-box">
            <div className="page-subtitle">Jami to'langan tushum ({paidStudents.length} ta)</div>
            <div
              style={{
                fontSize: 26,
                fontWeight: 800,
                color: 'var(--text-main)',
                marginTop: 6,
              }}
            >
              {formatMoney(totalPaidAmount)}
            </div>
          </div>

          <div className="card-box">
            <div className="page-subtitle">
              Kutilayotgan ulush ({debtorStudents.length} ta qarzdor)
            </div>
            <div
              style={{
                fontSize: 26,
                fontWeight: 800,
                color: 'var(--text-main)',
                marginTop: 6,
              }}
            >
              +{formatMoney(expectedDebtShare)}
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
                  <th>To'laganlar</th>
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
                  const grpTeacherShare = Math.round(
                    grpPaidSum * ((teacher.sharePct || 50) / 100)
                  );

                  return (
                    <tr key={g.id}>
                      <td>
                        <strong style={{ color: 'var(--text-main)' }}>{g.name}</strong>
                      </td>
                      <td>
                        <span style={{ color: 'var(--text-secondary)', fontSize: 13 }}>
                          {g.time} • 1-xona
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
          <div className="mob-fin-header">
            <div className="mob-fin-title-row">
              <h1 className="mob-fin-title">Oylik daromad</h1>
              <span className="fin-capsule fin-shield">{formatSharePct()} ulush</span>
            </div>
          </div>

          <div className="mob-salary-summary">
            <div className="mob-salary-kpi-card is-primary">
              <span className="mob-salary-kpi-label">Ustoz oylik maoshi ({formatSharePct()})</span>
              <strong className="mob-salary-kpi-val">{formatMoney(teacherShareAmount)}</strong>
            </div>
            <div className="mob-salary-kpi-grid">
              <div className="mob-salary-kpi-card">
                <span className="mob-salary-kpi-label">To'langan ({paidStudents.length} ta)</span>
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
                grpPaidSum * ((teacher.sharePct || 50) / 100)
              );
              return (
                <div key={`mob-sal-${g.id}`} className="mob-salary-group-card">
                  <div className="mob-salary-group-top">
                    <div>
                      <div className="mob-student-card-name">{g.name}</div>
                      <div className="mob-student-card-meta">
                        {g.time} • {paidList.length} to'lagan • {debtCount} qarzdor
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
        <div className="section-header-bar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <h1 className="page-h1">To'laganlar</h1>
          <span className="fin-capsule fin-shield">{paidStudents.length} ta</span>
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

      <div className="card-box">
        <div className="gradebook-scroll-wrap">
          <table className="gradebook-table" style={{ width: '100%' }}>
            <thead>
              <tr>
                <th style={{ width: 46 }}>#</th>
                <th>O'quvchi</th>
                <th>Guruh</th>
                <th>O'quvchi raqami</th>
                <th>To'lov summasi</th>
                <th>To'langan sana</th>
                <th>Keyingi muddat</th>
                <th style={{ width: 56, textAlign: 'center' }}>Amal</th>
              </tr>
            </thead>
            <tbody>
              {filterBySearch(paidStudents).map((s, idx) => (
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
                      <img
                        src={s.avatar}
                        alt={s.name}
                        style={{
                          width: 36,
                          height: 36,
                          borderRadius: 10,
                          objectFit: 'cover',
                        }}
                      />
                      <div style={{ fontWeight: 800, color: 'var(--text-main)' }}>
                        {s.name}
                      </div>
                    </div>
                  </td>
                  <td>
                    <span style={{ fontWeight: 700, color: 'var(--text-secondary)', fontSize: 13 }}>
                      {s.group}
                    </span>
                  </td>
                  <td>{renderPhoneCell(s.phone, s.id)}</td>
                  <td>
                    <strong style={{ color: 'var(--text-main)' }}>
                      {formatMoney(s.price)}
                    </strong>
                  </td>
                  <td>
                    <span style={{ color: 'var(--text-secondary)', fontWeight: 600, fontSize: 12.5 }}>
                      {s.lastPaid}
                    </span>
                  </td>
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
        <div className="mob-fin-header">
          <div className="mob-fin-title-row">
            <h1 className="mob-fin-title">To'laganlar</h1>
            <span className="fin-capsule fin-shield">{mobilePaidStudents.length} ta</span>
          </div>
        </div>

        {renderMobileSearch("O'quvchi ismi yoki raqami...")}

        <div className="mob-student-cards-list">
          {mobilePaidStudents.length === 0 ? (
            <div className="mob-empty-card">O'quvchi topilmadi</div>
          ) : (
            mobilePaidStudents.map((s) => renderMobileStudentCard(s, 'paid'))
          )}
        </div>
      </div>
    </section>
  );
}
