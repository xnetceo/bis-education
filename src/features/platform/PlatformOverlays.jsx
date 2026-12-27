import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { useTheme } from '../../shared/hooks/useTheme';
import { usePlatform } from './PlatformContext';
import Select from '../../shared/components/ui/Select';
import UserAvatar from '../../shared/components/ui/UserAvatar';
import VerifiedBadge from '../../shared/components/ui/VerifiedBadge';
import BadgeNominationModal from '../badges/BadgeNominationModal';
import {
  STATUS_CARDS_META,
  GROUP_SYLLABUS_MAP,
  LIBRARY_BOOKS_CATALOG,
} from './mockData';
import { getNowTimeStr } from '../../shared/utils/format';
import {
  formatTelegramUrl,
  formatTelegramHandle,
  matchesStatusFilter,
  isStudentDebtor,
  getStudentParentContacts,
  parseDueDateIso,
  computeAnchoredNextPaymentDateIso,
  computeStudentPaymentLessonsMeta,
  formatIsoToDisplayDate,
} from '../finance/financeUtils';
import FullscreenClassroomReader from '../lessons/FullscreenClassroomReader';
import { getTodaysUnitForGroup, normalizeGroupBook } from '../lessons/curriculumPlanner';
import { CATALOG_BOOKS } from '../../../shared/catalogBooksData';
import {
  LogOut,
  Phone,
  Send,
  ShieldAlert,
  Clock,
  MapPin,
  UserCheck,
  Pencil,
  MoreHorizontal,
  Wallet,
  CalendarClock,
  ArrowLeft,
  MessageSquare,
  AlertTriangle,
  Plus,
  Users,
  Check,
  BookOpen,
  Calendar,
  Bell,
  BellRing,
  Trash2,
  CheckCheck,
  X,
  BadgeCheck,
} from 'lucide-react';

export default function PlatformOverlays() {
  const navigate = useNavigate();
  const { logout } = useAuth();
  const {
    teacher,
    groups,
    groupUnitProgressMap,
    students,
    curriculumUnits,
    lessonPlans,
    libraryMaterials,
    rankingData,
    appLanguage,
    updateAppLanguage,
    updateUiThemeMode,
    changeTeacherPassword,
    activeGroupId,
    setMergedUnitsText,
    saveGroupCurriculum,
    createGroupLessonPlan,
    deleteGroupLessonPlan,
    setJournalOnlyNotDone,
    setStudentAttendance,
    giveCoinToStudent,
    createStudent,
    updateStudent,
    updateStudentContact,
    recordStudentPayment,
    sendReceptionGateNotification,
    removeStudentWithUndo,
    dispatchStudentToSupport,
    supportSlots,
    notifications,
    markAllNotificationsRead,
    markNotificationRead,
    deleteNotification,
    clearReadNotifications,
    enableLessonNotifications,
    coinsLog,
    formatMoney,
    showToast,
    jumpToJournalGroup,
    openChatInMessenger,
    sendResourceToGroupChat,
    chatHistory,
    sendMessageToChat,
    modalState,
    closeModal,
    drawerState,
    closeDrawer,
    classroomReader,
    closeClassroomReader,
    openStudentProfileDrawer,
    openMiniChatDrawer,
    openSupportBookingModal,
    openContactEditModal,
    openDebtorActionModal,
  } = usePlatform();

  const { theme } = useTheme();
  const [badgeNominationTarget, setBadgeNominationTarget] = useState(null);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') {
        if (classroomReader?.open) closeClassroomReader();
        else if (modalState) closeModal();
        else if (drawerState) closeDrawer();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modalState, drawerState, classroomReader?.open, closeModal, closeDrawer, closeClassroomReader]);

  const activeGroupForReader =
    (Array.isArray(groups) ? groups : []).find((g) => g.id === activeGroupId) || groups?.[0] || null;
  const resolvedReaderMaterial = (() => {
    if (!classroomReader?.open) return null;
    if (classroomReader.material) return classroomReader.material;
    const liveList = Array.isArray(libraryMaterials) ? libraryMaterials : [];
    return (
      liveList.find((m) => m.id === classroomReader.bookIdOrIdx) ||
      liveList[classroomReader.bookIdOrIdx] ||
      liveList[0] ||
      null
    );
  })();
  const todaysUnitForReader = classroomReader?.open
    ? getTodaysUnitForGroup({
      books: (Array.isArray(libraryMaterials) ? libraryMaterials : []).map(normalizeGroupBook),
      groupId: activeGroupForReader?.id || '',
      scheduleDays: activeGroupForReader?.sched || '',
    })
    : null;

  return (
    <>
      {modalState && <UniversalModal />}
      {drawerState && <UniversalDrawer />}
      {badgeNominationTarget && (
        <BadgeNominationModal
          studentUuid={badgeNominationTarget.uuid}
          studentName={badgeNominationTarget.name}
          onClose={() => setBadgeNominationTarget(null)}
        />
      )}
      {classroomReader?.open && resolvedReaderMaterial && (
        <FullscreenClassroomReader
          material={resolvedReaderMaterial}
          groupBooks={classroomReader?.groupBooks || []}
          activeGroup={activeGroupForReader}
          todaysUnit={todaysUnitForReader}
          initialPage={classroomReader?.initialPage || 1}
          initialPrintedPage={classroomReader?.printedPage || null}
          initialPageOffset={classroomReader?.pageOffset ?? 0}
          catalogSlug={classroomReader?.catalogSlug || ''}
          initialUnit={classroomReader?.unitNumber || null}
          initialUnitTitle={classroomReader?.unitTitle || ''}
          initialUnitContext={classroomReader?.unitContext || null}
          onOpenCatalogR2Manager={classroomReader?.onOpenCatalogR2Manager || null}
          onClose={closeClassroomReader}
        />
      )}
    </>
  );

  function UniversalModal() {
    const { type, payload } = modalState;
    const [statusGroupFilter, setStatusGroupFilter] = useState('all');
    const [statusSubTab, setStatusSubTab] = useState(0);
    const [selectedDiagnosticGroupId, setSelectedDiagnosticGroupId] = useState(null);
    const [addingTrial, setAddingTrial] = useState(false);
    const [newTrialName, setNewTrialName] = useState('');
    const [newTrialPhone, setNewTrialPhone] = useState('+998 ');
    const [newTrialLevel, setNewTrialLevel] = useState('Pre-Intermediate B1');
    const [newTrialGroup, setNewTrialGroup] = useState(groups[0]?.id || '');
    const [newTrialNote, setNewTrialNote] = useState('');
    const [customReason, setCustomReason] = useState('');
    const [currentPassword, setCurrentPassword] = useState('');
    const [newPassword, setNewPassword] = useState('');
    const [xrayScore, setXrayScore] = useState(0);
    const [xrayHwDone, setXrayHwDone] = useState(true);

    // Curriculum & Schedule Editor Modal state (2 tabs: current schedule + pre-planned/extra lessons)
    const [currModalTab, setCurrModalTab] = useState('current'); // 'current' | 'plan'
    const [currEditLevel, setCurrEditLevel] = useState('Pre-Intermediate');
    const [currEditSched, setCurrEditSched] = useState('odd');
    const [currEditStartTime, setCurrEditStartTime] = useState('14:00');
    const [currEditEndTime, setCurrEditEndTime] = useState('15:30');
    const [currEditRoom, setCurrEditRoom] = useState('1-xona');
    const [currEditUnitCode, setCurrEditUnitCode] = useState('Unit 12.3');
    const [currEditUnitTitle, setCurrEditUnitTitle] = useState('');
    const [currEditUnitTopic, setCurrEditUnitTopic] = useState('');
    const [currEditMerged, setCurrEditMerged] = useState('');
    const [currEditBookId, setCurrEditBookId] = useState('');
    const [currEditBookTitle, setCurrEditBookTitle] = useState('');
    const [mergePrimaryUnitNum, setMergePrimaryUnitNum] = useState(1);
    const [mergeSelectedUnitNums, setMergeSelectedUnitNums] = useState([]);
    const [isSavingCurriculum, setIsSavingCurriculum] = useState(false);

    // Pre-planned / Extra lesson state
    const [planDate, setPlanDate] = useState(() => new Date().toISOString().slice(0, 10));
    const [planIsExtra, setPlanIsExtra] = useState(false);
    const [planUnitCode, setPlanUnitCode] = useState('');
    const [planBookTitle, setPlanBookTitle] = useState('');
    const [planPagesRange, setPlanPagesRange] = useState('');
    const [planVocabCount, setPlanVocabCount] = useState(20);
    const [planTopic, setPlanTopic] = useState('');
    const [planHomework, setPlanHomework] = useState('');
    const [isSavingPlan, setIsSavingPlan] = useState(false);

    // Contact Aloqa state inside modal
    const targetStudentForContact =
      type === 'editContact' && payload?.studentId
        ? students.find((x) => x.id === payload.studentId)
        : null;
    const [modalAloqaTarget, setModalAloqaTarget] = useState(null);
    const [selectedContactField, setSelectedContactField] = useState(null);
    const [fieldInputValue, setFieldInputValue] = useState('');
    const [contactConfirmOpen, setContactConfirmOpen] = useState(false);
    const [isSavingModalContact, setIsSavingModalContact] = useState(false);
    const [debtorStep, setDebtorStep] = useState('menu');
    const [isSavingDebtorPayment, setIsSavingDebtorPayment] = useState(false);
    const [supportBookTime, setSupportBookTime] = useState('15:00');
    const [supportBookReason, setSupportBookReason] = useState('');
    const [isSavingSupportBook, setIsSavingSupportBook] = useState(false);

    useEffect(() => {
      setStatusGroupFilter('all');
      setStatusSubTab(0);
      setSelectedDiagnosticGroupId(null);
      setAddingTrial(false);
      setIsSavingDebtorPayment(false);
      setIsSavingModalContact(false);
      setIsSavingCurriculum(false);
      setIsSavingPlan(false);
      setSupportBookTime('15:00');
      setSupportBookReason('');
      setIsSavingSupportBook(false);
      if (type === 'curriculumEditor' || type === 'mergeUnits') {
        const targetGrpId = payload?.groupId || activeGroupId;
        const g = groups.find((x) => x.id === targetGrpId) || groups[0];
        setCurrModalTab(payload?.initialTab === 'plan' ? 'plan' : 'current');
        if (g) {
          setCurrEditLevel(g.level || 'Pre-Intermediate');
          setCurrEditSched(g.sched || 'odd');
          const parts = String(g.time || '14:00 – 15:30').split(/[–-]/).map((p) => p.trim());
          setCurrEditStartTime(parts[0] || g.startTime || '14:00');
          setCurrEditEndTime(parts[1] || '15:30');
          setCurrEditRoom(g.room || '1-xona');
          setCurrEditUnitCode(g.unitCode || 'Unit 12.3');
          setCurrEditUnitTitle('');
          setCurrEditUnitTopic(g.unitTopic || '');
          const extraMerged = Array.isArray(g.mergedUnitCodes)
            ? g.mergedUnitCodes.filter((c) => c && c !== g.unitCode)
            : [];
          setCurrEditMerged(extraMerged.join(', '));
          const prog = groupUnitProgressMap?.[g.id] || null;
          const parseNum = (v) => {
            const m = String(v ?? '').match(/\d+/);
            return m ? Number(m[0]) : null;
          };
          const primaryNum =
            Number(prog?.current_unit || prog?.currentUnit) ||
            parseNum(g.unitCode || g.unit) ||
            1;
          const mergedFromProg = Array.isArray(prog?.merged_units || prog?.mergedUnits)
            ? (prog.merged_units || prog.mergedUnits)
              .map((n) => Number(n))
              .filter((n) => Number.isFinite(n) && n > primaryNum)
            : [];
          const mergedFromCodes = extraMerged
            .map((c) => parseNum(c))
            .filter((n) => Number.isFinite(n) && n > primaryNum);
          const initialExtras = Array.from(
            new Set(mergedFromProg.length > 0 ? mergedFromProg : mergedFromCodes)
          ).sort((a, b) => a - b);
          setMergePrimaryUnitNum(primaryNum);
          setMergeSelectedUnitNums(initialExtras);
          setCurrEditBookId(g.bookId || prog?.book_id || '');
          setCurrEditBookTitle(g.bookTitle || prog?.book_title || '');
          const syl = GROUP_SYLLABUS_MAP[g.id];
          setPlanBookTitle(syl?.book || `English File ${g.level || 'Pre-Intermediate'}`);
          setPlanUnitCode('');
          setPlanPagesRange('');
          setPlanVocabCount(20);
          setPlanTopic('');
          setPlanHomework('');
          setPlanIsExtra(false);
          setPlanDate(new Date().toISOString().slice(0, 10));
        }
      }
      if (type === 'attReason' && payload?.studentId) {
        const s = students.find((x) => x.id === payload.studentId);
        setCustomReason(s?.attReason || '');
      }
      if (type === 'scoreXray' && payload?.studentId) {
        const s = students.find((x) => x.id === payload.studentId);
        setXrayScore(Number(payload.score ?? s?.rating ?? 0));
        setXrayHwDone(Boolean(s?.hwDone ?? true));
      }
      if (type === 'debtorAction') {
        setDebtorStep(payload?.initialStep === 'addPayment' ? 'addPayment' : 'menu');
      }
      if (type === 'editContact' && payload?.studentId) {
        setSelectedContactField(null);
        setFieldInputValue('');
        setContactConfirmOpen(false);
        setModalAloqaTarget(payload?.initialField || null);
      }
    }, [type, payload, students]);

    const handleSystemLogout = async () => {
      closeModal();
      await logout();
      navigate('/login');
    };

    let title = "Ma'lumot";
    let body = null;

    if (type === 'debtorAction') {
      const s =
        (payload?.studentId && students.find((x) => x.id === payload.studentId)) ||
        students[0];
      const gObj = s ? groups.find((g) => g.id === s.group) || groups[0] : groups[0];
      const dueIso = s ? parseDueDateIso(s) : null;
      const lessonMeta = s ? computeStudentPaymentLessonsMeta(s, gObj) : null;
      const expiredDisplay =
        (dueIso ? formatIsoToDisplayDate(dueIso) : null) ||
        lessonMeta?.dueDisplay ||
        'Muddati o‘tgan';
      const todayDisplay = lessonMeta?.todayDisplay || formatIsoToDisplayDate(new Date().toISOString().slice(0, 10));
      const overdueLabel = lessonMeta?.overdueLabel || "Muddati o'tgan";
      const anchoredNextIso = computeAnchoredNextPaymentDateIso(dueIso);
      const nextAnchoredDisplay = formatIsoToDisplayDate(anchoredNextIso);

      title = s?.name || "Qarzdorlik amali";
      body = !s ? null : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div
            className="card-box"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              padding: '12px 14px',
              background: 'var(--bg-subtle)',
            }}
          >
            <img
              src={s.avatar}
              alt={s.name}
              style={{ width: 46, height: 46, borderRadius: 12, objectFit: 'cover' }}
            />
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontWeight: 800, fontSize: 15.5, color: 'var(--text-main)' }}>
                {s.name}
              </div>
              <div className="page-subtitle">
                {gObj?.name || s.group} • {formatMoney(s.price)}
              </div>
              {s.phone && (
                <button
                  type="button"
                  onClick={() => {
                    if (navigator.clipboard?.writeText) {
                      navigator.clipboard.writeText(s.phone).catch(() => { });
                    }
                    showToast(`Nusxa olindi: ${s.phone}`);
                  }}
                  style={{
                    marginTop: 4,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    padding: '2px 8px',
                    borderRadius: 6,
                    background: 'var(--bg-card)',
                    border: '1px solid var(--border)',
                    color: 'var(--text-main)',
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                  title="Nusxa olish uchun bosing"
                >
                  <Phone size={11} />
                  <span>{s.phone}</span>
                </button>
              )}
            </div>
            <span className="fin-capsule fin-unpaid">
              {lessonMeta?.overdueDays > 0 ? `+${lessonMeta.overdueDays} kun` : 'Qarzdor'}
            </span>
          </div>

          {debtorStep === 'menu' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <button
                type="button"
                id="btnDebtorAddPayment"
                className="contact-menu-option-btn"
                onClick={() => setDebtorStep('addPayment')}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <div className="contact-menu-option-icon" style={{ color: 'var(--emerald-600)' }}>
                    <Wallet size={17} />
                  </div>
                  <div style={{ textAlign: 'left' }}>
                    <div style={{ fontWeight: 800, fontSize: 14, color: 'var(--text-main)' }}>
                      To'lov qo'shish
                    </div>
                    <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                      Tugagan: {expiredDisplay} ({overdueLabel})
                    </div>
                  </div>
                </div>
                <span className="fin-capsule fin-paid">To'lov</span>
              </button>

              <button
                type="button"
                id="btnDebtorEditContact"
                className="contact-menu-option-btn"
                onClick={() => openContactEditModal(s.id)}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <div className="contact-menu-option-icon">
                    <Phone size={16} />
                  </div>
                  <div style={{ textAlign: 'left' }}>
                    <div style={{ fontWeight: 800, fontSize: 14, color: 'var(--text-main)' }}>
                      Aloqa raqamlari
                    </div>
                    <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                      Ota-ona raqamlari va Telegram bilan bog'lanish
                    </div>
                  </div>
                </div>
                <span className="fin-capsule fin-shield">Aloqa</span>
              </button>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="debtor-payment-summary-grid">
                <div className="xray-card">
                  <span className="page-subtitle">Bugungi sana</span>
                  <strong style={{ fontSize: 15, color: 'var(--text-main)' }}>{todayDisplay}</strong>
                </div>
                <div className="xray-card">
                  <span className="page-subtitle">Oylik to'lov tugagan kun</span>
                  <strong style={{ fontSize: 15, color: 'var(--rose-600)', display: 'flex', alignItems: 'center', gap: 6 }}>
                    <CalendarClock size={15} />
                    <span>{expiredDisplay}</span>
                  </strong>
                </div>
                <div className="xray-card">
                  <span className="page-subtitle">Necha kun o'tgan</span>
                  <strong style={{ fontSize: 15, color: lessonMeta?.overdueDays > 0 ? 'var(--rose-600)' : 'var(--text-main)' }}>
                    {overdueLabel}
                  </strong>
                </div>
                <div className="xray-card">
                  <span className="page-subtitle">Keyingi to'lov sanasi</span>
                  <strong style={{ fontSize: 15, color: 'var(--emerald-600)' }}>
                    {nextAnchoredDisplay}
                  </strong>
                </div>
                <div className="xray-card" style={{ gridColumn: '1 / -1' }}>
                  <span className="page-subtitle">To'lov summasi ({s.name})</span>
                  <strong style={{ fontSize: 15, color: 'var(--text-main)' }}>
                    {formatMoney(s.price)}
                  </strong>
                </div>
              </div>

              <div className="debtor-payment-actions">
                <button
                  type="button"
                  id="btnCancelDebtorPayment"
                  className="btn btn-outline"
                  onClick={() => {
                    if (payload?.initialStep === 'addPayment') closeModal();
                    else setDebtorStep('menu');
                  }}
                >
                  Bekor qilish
                </button>
                <button
                  type="button"
                  id="btnConfirmDebtorPayment"
                  className="btn btn-green"
                  disabled={isSavingDebtorPayment}
                  onClick={async () => {
                    setIsSavingDebtorPayment(true);
                    try {
                      await recordStudentPayment(s.id, {
                        amount: Number(s.price) || undefined,
                        method: 'cash',
                        monthsCovered: 1,
                        note: "Oylik to'lov (ustoz tomonidan qabul qilindi)",
                      });
                      closeModal();
                    } finally {
                      setIsSavingDebtorPayment(false);
                    }
                  }}
                >
                  <Wallet size={15} />
                  <span>{isSavingDebtorPayment ? 'Saqlanmoqda...' : "To'lovni qo'shish • Tasdiqlash"}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      );
    } else if (type === 'editContact') {
      const s = targetStudentForContact || students[0];
      const gObj = s ? groups.find((g) => g.id === s.group) || groups[0] : groups[0];
      const contacts = getStudentParentContacts(s);
      const tgUrl = formatTelegramUrl(contacts.parentTg);
      const tgHandle = formatTelegramHandle(contacts.parentTg);

      const fieldMetaMap = s
        ? {
          fatherName: {
            label: 'Otasi ismi',
            current: contacts.fatherName !== 'Kiritilmagan' ? contacts.fatherName : '',
            placeholder: 'Masalan: Alisher Baxtiyorov',
            defaultPrefix: '',
          },
          fatherPhone: {
            label: 'Otasi raqami',
            current: contacts.fatherPhone,
            placeholder: '+998 90 987 65 43',
            defaultPrefix: '+998 ',
          },
          motherName: {
            label: 'Onasi ismi',
            current: contacts.motherName !== 'Kiritilmagan' ? contacts.motherName : '',
            placeholder: 'Masalan: Malika Baxtiyorova',
            defaultPrefix: '',
          },
          motherPhone: {
            label: 'Onasi raqami',
            current: contacts.motherPhone,
            placeholder: '+998 90 456 78 90',
            defaultPrefix: '+998 ',
          },
          parentTg: {
            label: 'Telegram',
            current: (s.parentTg || '').trim(),
            placeholder: '@username',
            defaultPrefix: '@',
          },
          phone: {
            label: "O'quvchi raqami",
            current: (s.phone || '').trim(),
            placeholder: '+998 90 123 45 67',
            defaultPrefix: '+998 ',
          },
        }
        : {};

      const activeMeta = selectedContactField ? fieldMetaMap[selectedContactField] : null;

      const beginModalFieldEdit = (fldKey) => {
        const meta = fieldMetaMap[fldKey];
        if (!meta) return;
        setModalAloqaTarget(null);
        setSelectedContactField(fldKey);
        setFieldInputValue(meta.current || meta.defaultPrefix);
        setContactConfirmOpen(false);
      };

      const copyContactToClipboard = (val) => {
        const clean = (val || '').trim();
        if (!clean) return;
        if (navigator?.clipboard?.writeText) {
          navigator.clipboard.writeText(clean).catch(() => { });
        }
        showToast(`Nusxa olindi: ${clean}`);
      };

      const renderModalNumberRow = ({
        fieldKey,
        rowLabel,
        displayText,
        emptyText,
        isTelegram = false,
      }) => {
        const hasValue = Boolean(displayText && displayText.trim());
        const isPopoverOpen = modalAloqaTarget === fieldKey;
        const cleanTelHref = hasValue && !isTelegram ? `tel:${displayText.replace(/\s+/g, '')}` : '';

        return (
          <div className="aloqa-number-card" key={fieldKey}>
            <div className={`aloqa-number-row-btn ${isPopoverOpen ? 'is-open' : ''}`}>
              <button
                type="button"
                id={`modal-aloqa-${fieldKey}`}
                className="aloqa-number-copy-area"
                onClick={() => {
                  if (hasValue) {
                    copyContactToClipboard(displayText);
                  } else {
                    beginModalFieldEdit(fieldKey);
                  }
                }}
                title={hasValue ? 'Nusxa olish uchun bosing' : "Kiritish uchun bosing"}
              >
                <span className={`aloqa-number-icon ${isTelegram ? 'is-tg' : ''}`}>
                  {isTelegram ? <Send size={15} strokeWidth={2.2} /> : <Phone size={15} strokeWidth={2.2} />}
                </span>
                <div className="aloqa-number-texts">
                  <span className="aloqa-number-label">{rowLabel}</span>
                  <strong className={`aloqa-number-val ${isTelegram ? 'is-tg' : ''} ${!hasValue ? 'is-empty' : ''}`}>
                    {hasValue ? displayText : emptyText}
                  </strong>
                </div>
              </button>

              <button
                type="button"
                id={`modal-aloqa-dots-${fieldKey}`}
                className={`aloqa-number-dots ${isPopoverOpen ? 'active' : ''}`}
                onClick={(e) => {
                  e.stopPropagation();
                  setModalAloqaTarget((prev) => (prev === fieldKey ? null : fieldKey));
                }}
                title="O'zgartirish yoki telefon qilish"
                aria-label={`${rowLabel} amallari`}
              >
                <MoreHorizontal size={17} strokeWidth={2.2} />
              </button>
            </div>

            {isPopoverOpen && (
              <div className="aloqa-action-popover" id={`modal-aloqa-popover-${fieldKey}`}>
                <button
                  type="button"
                  id={`modal-aloqa-edit-${fieldKey}`}
                  className="aloqa-action-btn is-edit"
                  onClick={() => beginModalFieldEdit(fieldKey)}
                >
                  <Pencil size={14} strokeWidth={2.2} />
                  <span>O'zgartirish</span>
                </button>

                {isTelegram ? (
                  tgUrl ? (
                    <a
                      id={`modal-aloqa-open-${fieldKey}`}
                      href={tgUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="aloqa-action-btn is-call"
                      onClick={() => setModalAloqaTarget(null)}
                    >
                      <Send size={14} strokeWidth={2.2} />
                      <span>Telegramga o'tish</span>
                    </a>
                  ) : (
                    <span className="aloqa-action-btn is-disabled">
                      <Send size={14} strokeWidth={2.2} />
                      <span>Telegramga o'tish</span>
                    </span>
                  )
                ) : hasValue ? (
                  <a
                    id={`modal-aloqa-call-${fieldKey}`}
                    href={cleanTelHref}
                    className="aloqa-action-btn is-call"
                    onClick={() => setModalAloqaTarget(null)}
                  >
                    <Phone size={14} strokeWidth={2.2} />
                    <span>Telefon qilish</span>
                  </a>
                ) : (
                  <span className="aloqa-action-btn is-disabled">
                    <Phone size={14} strokeWidth={2.2} />
                    <span>Telefon qilish</span>
                  </span>
                )}
              </div>
            )}
          </div>
        );
      };

      title = `${s?.name || "O'quvchi"} — Aloqa`;

      body = !s ? null : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div
            className="card-box"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              padding: '10px 14px',
              background: 'var(--bg-subtle)',
            }}
          >
            <img
              src={s.avatar}
              alt={s.name}
              style={{ width: 42, height: 42, borderRadius: 10, objectFit: 'cover' }}
            />
            <div>
              <div style={{ fontWeight: 800, fontSize: 15, color: 'var(--text-main)' }}>
                {s.name}
              </div>
              <div className="page-subtitle">
                {gObj?.name || s.group} {s.phone ? `• ${s.phone}` : ''}
              </div>
            </div>
          </div>

          {selectedContactField && activeMeta ? (
            !contactConfirmOpen ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!fieldInputValue.trim()) return;
                  setContactConfirmOpen(true);
                }}
                className="aloqa-inline-editor"
                style={{ marginBottom: 0 }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <label style={{ fontWeight: 700, fontSize: 13.5, color: 'var(--text-main)' }}>
                    {activeMeta.label}:
                  </label>
                  <input
                    type="text"
                    id="inputContactSingleField"
                    autoFocus
                    value={fieldInputValue}
                    onChange={(e) => setFieldInputValue(e.target.value)}
                    placeholder={activeMeta.placeholder}
                    className="aloqa-inline-input"
                  />
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => {
                        setSelectedContactField(null);
                        setContactConfirmOpen(false);
                      }}
                    >
                      Bekor qilish
                    </button>
                    <button type="submit" id="btnSubmitContactField" className="btn btn-indigo btn-sm">
                      Saqlash
                    </button>
                  </div>
                </div>
              </form>
            ) : (
              <div className="aloqa-confirm-box">
                <div className="aloqa-new-val-badge">
                  {selectedContactField === 'parentTg'
                    ? formatTelegramHandle(fieldInputValue) || fieldInputValue.trim()
                    : fieldInputValue.trim()}
                </div>
                <div className="aloqa-confirm-question">
                  O'zgartirishni tasdiqlaysizmi?
                </div>
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
                  <button
                    type="button"
                    id="btnCancelConfirmContact"
                    className="btn btn-outline btn-sm"
                    onClick={() => setContactConfirmOpen(false)}
                  >
                    Yo'q
                  </button>
                  <button
                    type="button"
                    id="btnConfirmSaveContact"
                    className="btn btn-indigo btn-sm"
                    disabled={isSavingModalContact}
                    onClick={async () => {
                      setIsSavingModalContact(true);
                      try {
                        await updateStudentContact(s.id, {
                          [selectedContactField]: fieldInputValue.trim(),
                        });
                        setSelectedContactField(null);
                        setContactConfirmOpen(false);
                      } finally {
                        setIsSavingModalContact(false);
                      }
                    }}
                  >
                    {isSavingModalContact ? 'Saqlanmoqda...' : 'Tasdiqlash'}
                  </button>
                </div>
              </div>
            )
          ) : (
            <div className="aloqa-parents-and-numbers">
              <div className="aloqa-parents-top-grid">
                <div className="aloqa-parent-name-box">
                  <div className="aloqa-parent-name-top">
                    <span className="page-subtitle">Otasi</span>
                    <button
                      type="button"
                      className="aloqa-parent-edit-icon"
                      onClick={() => beginModalFieldEdit('fatherName')}
                      title="Otasi ismini o'zgartirish"
                    >
                      <Pencil size={12} />
                    </button>
                  </div>
                  <strong className="aloqa-parent-name">{contacts.fatherName}</strong>
                </div>

                <div className="aloqa-parent-name-box">
                  <div className="aloqa-parent-name-top">
                    <span className="page-subtitle">Onasi</span>
                    <button
                      type="button"
                      className="aloqa-parent-edit-icon"
                      onClick={() => beginModalFieldEdit('motherName')}
                      title="Onasi ismini o'zgartirish"
                    >
                      <Pencil size={12} />
                    </button>
                  </div>
                  <strong className="aloqa-parent-name">{contacts.motherName}</strong>
                </div>
              </div>

              <div className="aloqa-numbers-stack">
                {renderModalNumberRow({
                  fieldKey: 'fatherPhone',
                  rowLabel: 'Otasi raqami',
                  displayText: contacts.fatherPhone,
                  emptyText: 'Raqam kiritilmagan',
                })}
                {renderModalNumberRow({
                  fieldKey: 'motherPhone',
                  rowLabel: 'Onasi raqami',
                  displayText: contacts.motherPhone,
                  emptyText: 'Raqam kiritilmagan',
                })}
                {renderModalNumberRow({
                  fieldKey: 'parentTg',
                  rowLabel: 'Telegram',
                  displayText: tgHandle,
                  emptyText: 'Telegram kiritilmagan',
                  isTelegram: true,
                })}
                {renderModalNumberRow({
                  fieldKey: 'phone',
                  rowLabel: "O'quvchi raqami",
                  displayText: s.phone,
                  emptyText: 'Raqam kiritilmagan',
                })}
              </div>
            </div>
          )}
        </div>
      );
    } else if (type === 'receptionGate') {
      const al = payload?.alert;
      title = 'Qabulxona eshik nazorati — Bildirishnoma yuborildi';
      body = al ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div
            style={{
              padding: '12px 14px',
              borderRadius: 12,
              background: 'rgba(225, 29, 72, 0.1)',
              border: '1px solid rgba(225, 29, 72, 0.3)',
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              color: 'var(--rose-600)',
              fontWeight: 700,
              fontSize: 13.5,
            }}
          >
            <ShieldAlert size={20} />
            <span>
              Dars boshlanishidan oldin Qabulxona ekraniga yuborildi — o'quvchi kirish eshigida to'xtatiladi!
            </span>
          </div>

          <div
            className="card-box"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 16,
              padding: 16,
              flexWrap: 'wrap',
            }}
          >
            <img
              src={al.studentAvatar}
              alt={al.studentName}
              style={{
                width: 82,
                height: 82,
                borderRadius: 16,
                objectFit: 'cover',
                border: '3px solid var(--rose-600)',
              }}
            />
            <div style={{ flex: 1, minWidth: 200 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span className="fin-capsule fin-unpaid">ESHIKDA TO'XTATILSIN</span>
              </div>
              <div style={{ fontSize: 20, fontWeight: 800, color: 'var(--text-main)', marginTop: 6 }}>
                {al.studentName}
              </div>
              <div className="page-subtitle" style={{ marginTop: 2 }}>
                O'quvchi raqami: <strong>{al.studentPhone}</strong> • Ota-ona: <strong>{al.parentPhone}</strong>
              </div>
            </div>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
              gap: 12,
            }}
          >
            <div className="xray-card">
              <span className="page-subtitle">Dars boshlanish vaqti</span>
              <strong style={{ fontSize: 16, color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: 6 }}>
                <Clock size={16} style={{ color: 'var(--indigo-600)' }} />
                {al.lessonTime} ({al.daysUz})
              </strong>
            </div>
            <div className="xray-card">
              <span className="page-subtitle">Guruh va Xona</span>
              <strong style={{ fontSize: 16, color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: 6 }}>
                <MapPin size={16} style={{ color: 'var(--indigo-600)' }} />
                {al.groupName} • {al.room}
              </strong>
            </div>
            <div className="xray-card">
              <span className="page-subtitle">To'lanmagan qarz</span>
              <strong style={{ fontSize: 16, color: 'var(--rose-600)' }}>
                {formatMoney(al.debtAmount)}
              </strong>
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <button type="button" className="btn btn-indigo" onClick={closeModal}>
              Tushunarli
            </button>
          </div>
        </div>
      ) : null;
    } else if (type === 'statusList') {
      const meta = STATUS_CARDS_META.find((m) => m.key === payload.statusKey) || STATUS_CARDS_META[0];
      const isTrialView = payload.statusKey === 'new_trial';
      const isRiskOrRedView =
        payload.statusKey === 'potential_fail' || payload.statusKey === 'red_list';

      if (isTrialView) {
        const trialStudentsList = students
          .filter((s) => s.status === 'new_trial' || Boolean(s.isNew))
          .map((s) => {
            const grp = groups.find((g) => g.id === s.group);
            return {
              id: s.id,
              name: s.name,
              phone: s.phone || '—',
              parentPhone: s.parentPhone || s.phone || '',
              level: grp?.level || 'Sinov',
              targetGroup: s.group,
              trialTime: grp?.time || 'Jadval bo\'yicha',
              placementScore: `${s.rating || 0}%`,
              teacherNote: s.weak || "Sinov darsida baholanmoqda",
              avatar: s.avatar || '',
            };
          });
        title = `Sinov darsidagilar — ${trialStudentsList.length} nafar`;

        const handleSaveTrialStudent = async (e) => {
          e.preventDefault();
          const cleanName = newTrialName.trim();
          if (!cleanName) {
            showToast("O'quvchi ismini kiriting", 'error');
            return;
          }
          const grpObj = groups.find((g) => g.id === newTrialGroup) || groups[0];
          const created = await createStudent({
            name: cleanName,
            phone: newTrialPhone.trim() || '+998 90 000 00 00',
            parentPhone: newTrialPhone.trim() || '+998 90 000 00 00',
            group: grpObj?.id || newTrialGroup,
            status: 'new_trial',
            isTrial: true,
            weak: newTrialNote.trim() || `${newTrialLevel} • Sinov darsi`,
          });
          if (created) {
            setAddingTrial(false);
            setNewTrialName('');
            setNewTrialPhone('+998 ');
            setNewTrialNote('');
          }
        };

        const handleAdmitTrialStudent = async (tr) => {
          await updateStudent(tr.id, {
            status: 'active',
            isNew: false,
          });
        };

        body = (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                flexWrap: 'wrap',
              }}
            >
              <span className="page-subtitle">
                Sinov darsiga kelgan yangi o&apos;quvchilar, darajasi va ustoz xulosalari
              </span>
              <button
                type="button"
                id="btnToggleAddTrialStudent"
                className="btn btn-indigo btn-sm"
                onClick={() => setAddingTrial((p) => !p)}
              >
                <Plus size={14} />
                <span>{addingTrial ? 'Bekor qilish' : "Sinov o'quvchisi qo'shish"}</span>
              </button>
            </div>

            {addingTrial && (
              <form
                onSubmit={handleSaveTrialStudent}
                className="card-box"
                style={{
                  padding: 14,
                  background: 'var(--bg-subtle)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                }}
              >
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <div>
                    <label className="form-label">O&apos;quvchi F.I.Sh.</label>
                    <input
                      type="text"
                      className="form-input"
                      value={newTrialName}
                      onChange={(e) => setNewTrialName(e.target.value)}
                      placeholder="Masalan: Jasmina Aliyeva"
                      required
                    />
                  </div>
                  <div>
                    <label className="form-label">Telefon raqami</label>
                    <input
                      type="text"
                      className="form-input"
                      value={newTrialPhone}
                      onChange={(e) => setNewTrialPhone(e.target.value)}
                      placeholder="+998 90 123 45 67"
                    />
                  </div>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <div>
                    <label className="form-label">Darajasi</label>
                    <Select
                      ariaLabel="Darajasi"
                      fullWidth
                      value={newTrialLevel}
                      onChange={(val) => setNewTrialLevel(val)}
                      options={[
                        'Beginner A1',
                        'Elementary A2',
                        'Pre-Intermediate B1',
                        'Intermediate B2',
                        'IELTS Foundation B2',
                      ]}
                    />
                  </div>
                  <div>
                    <label className="form-label">Sinov guruhi</label>
                    <Select
                      ariaLabel="Sinov guruhi"
                      fullWidth
                      value={newTrialGroup}
                      onChange={(val) => setNewTrialGroup(val)}
                      options={groups.map((g) => ({
                        value: g.id,
                        label: `${g.name} (${g.time})`,
                      }))}
                    />
                  </div>
                </div>
                <div>
                  <label className="form-label">Ustoz xulosasi / Placement izohi</label>
                  <input
                    type="text"
                    className="form-input"
                    value={newTrialNote}
                    onChange={(e) => setNewTrialNote(e.target.value)}
                    placeholder="Masalan: Speaking yaxshi, Present Simple mustahkamlash kerak..."
                  />
                </div>
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                  <button type="submit" className="btn btn-indigo btn-sm">
                    Saqlash
                  </button>
                </div>
              </form>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {trialStudentsList.length === 0 ? (
                <div style={{ padding: 28, textAlign: 'center', color: 'var(--text-muted)', fontWeight: 600 }}>
                  Hozircha sinov darsidagi o&apos;quvchilar yo&apos;q.
                </div>
              ) : (
                trialStudentsList.map((tr) => (
                  <div
                    key={tr.id}
                    className="card-box"
                    style={{
                      padding: 14,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 10,
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 12,
                        flexWrap: 'wrap',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <img
                          src={tr.avatar}
                          alt={tr.name}
                          style={{ width: 44, height: 44, borderRadius: 12, objectFit: 'cover' }}
                        />
                        <div>
                          <div style={{ fontWeight: 800, fontSize: 15, color: 'var(--text-main)' }}>
                            {tr.name}
                          </div>
                          <div className="page-subtitle">
                            {tr.targetGroup} • {tr.trialTime}
                          </div>
                        </div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <span className="fin-capsule fin-shield">{tr.level}</span>
                        <span className="fin-capsule fin-paid">{tr.placementScore}</span>
                      </div>
                    </div>

                    <div
                      style={{
                        padding: '9px 12px',
                        borderRadius: 10,
                        background: 'var(--bg-subtle)',
                        border: '1px solid var(--border)',
                        fontSize: 12.5,
                        color: 'var(--text-secondary)',
                        fontWeight: 600,
                        lineHeight: 1.45,
                      }}
                    >
                      <strong style={{ color: 'var(--text-main)' }}>Ustoz izohi:</strong> {tr.teacherNote}
                    </div>

                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 10,
                        flexWrap: 'wrap',
                      }}
                    >
                      <span className="contact-phone-pill">
                        <Phone size={12} />
                        <span>{tr.phone}</span>
                      </span>
                      <button
                        type="button"
                        className="btn btn-green btn-sm"
                        onClick={() => handleAdmitTrialStudent(tr)}
                      >
                        <Check size={14} />
                        <span>{tr.targetGroup} guruhiga qabul qilish</span>
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        );
      } else if (isRiskOrRedView) {
        const isRedList = payload.statusKey === 'red_list';
        const allMatching = students.filter((s) => matchesStatusFilter(s, payload.statusKey));
        const affectedGroups = groups
          .map((g) => ({
            group: g,
            flaggedStudents: allMatching.filter((s) => s.group === g.id),
            allGroupStudents: students.filter((s) => s.group === g.id),
          }))
          .filter((entry) => entry.flaggedStudents.length > 0);

        const activeDiagEntry = selectedDiagnosticGroupId
          ? affectedGroups.find((e) => e.group.id === selectedDiagnosticGroupId) || null
          : null;

        title = activeDiagEntry
          ? `${activeDiagEntry.group.name} — ${isRedList ? 'Red list tahlili' : 'Xavf guruhi diagnostikasi'}`
          : `${meta.label} — ${affectedGroups.length} ta guruh (${allMatching.length} nafar)`;

        const getGroupReasons = (entry) => {
          const reasons = [];
          const hwMissed = entry.flaggedStudents.filter((s) => !s.hwDone);
          const lowScores = entry.flaggedStudents.filter((s) => s.rating < 65);
          const absentOnes = entry.flaggedStudents.filter((s) => s.att === 'absent');
          if (hwMissed.length > 0) {
            reasons.push(
              `Uy vazifasi muntazam bajarilmayapti (${hwMissed.map((x) => x.name).join(', ')})`
            );
          }
          if (lowScores.length > 0) {
            reasons.push(
              `Oraliq test va mavzularni o'zlashtirish 65% dan past (${lowScores.map((x) => `${x.name} ${x.rating}%`).join(', ')})`
            );
          }
          if (absentOnes.length > 0) {
            reasons.push(
              `Dars qoldirish tufayli guruh umumiy tempi orqaga tortilmoqda`
            );
          }
          if (reasons.length === 0) {
            reasons.push(
              isRedList
                ? "Individual qo'shimcha ko'mak darsi (Support) talab etiladi"
                : "O'zlashtirish ko'rsatkichi ustoz nazoratiga olingan"
            );
          }
          return reasons;
        };

        body = !activeDiagEntry ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <span className="page-subtitle">
              {isRedList
                ? "Avval Red list o'quvchilari bor guruhni tanlang, ichida batafsil sabablar va ko'mak jadvali ochiladi."
                : "Avval muammoli guruhni tanlang, ichiga kirganda nima sababdan xavf ostida ekani va kim orqaga tortayotgani ko'rinadi."}
            </span>

            {affectedGroups.length === 0 ? (
              <div style={{ padding: 28, textAlign: 'center', color: 'var(--text-muted)', fontWeight: 600 }}>
                Ushbu bo&apos;limda hozircha guruhlar yo&apos;q.
              </div>
            ) : (
              affectedGroups.map((entry) => {
                const { group: g, flaggedStudents, allGroupStudents } = entry;
                const hwMissCount = flaggedStudents.filter((x) => !x.hwDone).length;
                return (
                  <button
                    key={g.id}
                    type="button"
                    id={`diag-group-${g.id}`}
                    onClick={() => setSelectedDiagnosticGroupId(g.id)}
                    className="card-box"
                    style={{
                      width: '100%',
                      textAlign: 'left',
                      padding: '14px 16px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 12,
                      cursor: 'pointer',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                      <div
                        style={{
                          width: 44,
                          height: 44,
                          borderRadius: 12,
                          background: isRedList ? 'rgba(225, 29, 72, 0.12)' : 'rgba(245, 158, 11, 0.14)',
                          color: isRedList ? '#E11D48' : '#D97706',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                        }}
                      >
                        <Users size={20} />
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 800, fontSize: 15.5, color: 'var(--text-main)' }}>
                          {g.name} • {g.level}
                        </div>
                        <div className="page-subtitle" style={{ marginTop: 2 }}>
                          {g.time} • {g.daysUz} • Jami {allGroupStudents.length} nafar
                        </div>
                        <div style={{ fontSize: 12, fontWeight: 700, color: isRedList ? '#E11D48' : '#B45309', marginTop: 4 }}>
                          {flaggedStudents.length} nafar o&apos;quvchi • {hwMissCount > 0 ? `${hwMissCount} ta vazifa bajarmagan` : "Natija pasayishi"}
                        </div>
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                      <span className="fin-capsule fin-unpaid">
                        {g.rating}% reyting
                      </span>
                      <span className="btn btn-outline btn-sm">Ko&apos;rish →</span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <button
                type="button"
                id="btnBackToDiagGroups"
                className="btn btn-outline btn-sm"
                onClick={() => setSelectedDiagnosticGroupId(null)}
              >
                <ArrowLeft size={14} />
                <span>Barcha guruhlar</span>
              </button>
              <span className="fin-capsule fin-shield">
                {activeDiagEntry.group.time} • {activeDiagEntry.group.daysUz}
              </span>
            </div>

            <div
              className="card-box"
              style={{
                padding: 14,
                background: isRedList ? 'rgba(225, 29, 72, 0.06)' : 'rgba(245, 158, 11, 0.08)',
                border: isRedList ? '1.5px solid rgba(225, 29, 72, 0.25)' : '1.5px solid rgba(245, 158, 11, 0.35)',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 800, fontSize: 14, color: 'var(--text-main)' }}>
                <AlertTriangle size={16} style={{ color: isRedList ? '#E11D48' : '#D97706' }} />
                <span>Nima sababdan {activeDiagEntry.group.name} guruhi ushbu ro&apos;yxatda?</span>
              </div>
              <ul style={{ margin: 0, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 4 }}>
                {getGroupReasons(activeDiagEntry).map((reason, idx) => (
                  <li key={idx} style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                    {reason}
                  </li>
                ))}
              </ul>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {activeDiagEntry.flaggedStudents.map((s) => (
                <div
                  key={s.id}
                  className="card-box"
                  style={{
                    padding: 14,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 10,
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 12,
                      flexWrap: 'wrap',
                    }}
                  >
                    <div
                      onClick={() => {
                        closeModal();
                        openStudentProfileDrawer(s.id);
                      }}
                      style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer' }}
                    >
                      <img
                        src={s.avatar}
                        alt={s.name}
                        style={{ width: 42, height: 42, borderRadius: 10, objectFit: 'cover' }}
                      />
                      <div>
                        <div style={{ fontWeight: 800, fontSize: 14.5, color: 'var(--text-main)' }}>
                          {s.name}
                        </div>
                        <div className="page-subtitle">
                          Natija: <strong>{s.rating}%</strong> • Vazifa:{' '}
                          <strong style={{ color: s.hwDone ? '#059669' : '#E11D48' }}>
                            {s.hwDone ? 'Bajarilgan' : 'Bajarilmagan'}
                          </strong>
                        </div>
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        onClick={() => {
                          closeModal();
                          openMiniChatDrawer(s.id);
                        }}
                        className="btn btn-outline btn-sm"
                      >
                        <MessageSquare size={13} />
                        <span>Xabar</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          closeModal();
                          openSupportBookingModal(s.id);
                        }}
                        className="btn btn-indigo btn-sm"
                      >
                        <CalendarClock size={13} />
                        <span>Ko&apos;makka yozish</span>
                      </button>
                    </div>
                  </div>

                  <div
                    style={{
                      padding: '8px 12px',
                      borderRadius: 10,
                      background: 'var(--bg-subtle)',
                      border: '1px solid var(--border)',
                      fontSize: 12.5,
                      color: 'var(--text-secondary)',
                      fontWeight: 600,
                    }}
                  >
                    <strong style={{ color: 'var(--text-main)' }}>Asosiy muammo:</strong>{' '}
                    {s.watchlistReason || s.weak || "Mavzularni mustahkamlash kerak"}
                    {Array.isArray(s.wrongAnswers) && s.wrongAnswers.length > 0
                      ? ` • ${s.wrongAnswers.length} ta test xatosi aniqlangan`
                      : ''}
                  </div>
                </div>
              ))}
            </div>
          </div>
        );
      } else {
        const allMatching = students.filter((s) => matchesStatusFilter(s, payload.statusKey));
        title = `${meta.label} — ${allMatching.length} nafar`;
        const filtered = allMatching.filter((s) => {
          if (statusGroupFilter !== 'all' && s.group !== statusGroupFilter) return false;
          return true;
        });

        body = (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: 14 }}>
              <div className="day-filter-pills">
                {[
                  { id: 'all', label: 'Barcha guruhlar' },
                  ...groups.map((g) => ({
                    id: g.id,
                    label: `${(g.time || '').split(/[–-]/)[0].trim()} • ${g.name}`,
                  })),
                ].map((gf) => (
                  <button
                    key={gf.id}
                    type="button"
                    onClick={() => setStatusGroupFilter(gf.id)}
                    className={`day-pill-btn ${statusGroupFilter === gf.id ? 'active' : ''}`}
                  >
                    {gf.label}
                  </button>
                ))}
              </div>
              <div className="day-filter-pills">
                {meta.tabs.map((t, i) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setStatusSubTab(i)}
                    className={`day-pill-btn ${i === statusSubTab ? 'active' : ''}`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>

            <div>
              {filtered.length ? (
                filtered.map((s) => {
                  const gObj = groups.find((g) => g.id === s.group) || groups[0];
                  return (
                    <div
                      key={s.id}
                      className="card-box"
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 12,
                        padding: '12px 14px',
                        marginBottom: 8,
                        flexWrap: 'wrap',
                      }}
                    >
                      <div
                        onClick={() => {
                          closeModal();
                          openStudentProfileDrawer(s.id);
                        }}
                        style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer' }}
                      >
                        <img src={s.avatar} alt={s.name} style={{ width: 42, height: 42, borderRadius: 10, objectFit: 'cover' }} />
                        <div>
                          <div style={{ fontWeight: 800, fontSize: 14 }}>
                            {s.name}
                          </div>
                          <div className="page-subtitle">
                            {gObj.time} • {gObj.name} • {gObj.daysUz}
                          </div>
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                        <span className={`fin-capsule ${s.rating >= 80 ? 'fin-paid' : s.rating >= 60 ? 'fin-pending' : 'fin-unpaid'}`}>
                          Natija: {s.rating}%
                        </span>
                        <span className={`fin-capsule ${s.finance === 'paid' ? 'fin-paid' : s.finance === 'black' ? 'fin-unpaid' : 'fin-pending'}`}>
                          {s.finance === 'paid' ? "To'langan" : s.finance === 'black' ? 'Qarzdor' : 'Kutilmoqda'} • {formatMoney(s.price)}
                        </span>
                      </div>

                      <div style={{ display: 'flex', gap: 6 }}>
                        <button
                          type="button"
                          onClick={() => {
                            closeModal();
                            openMiniChatDrawer(s.id);
                          }}
                          className="btn btn-outline btn-sm"
                        >
                          Xabar
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            closeModal();
                            jumpToJournalGroup(s.group);
                          }}
                          className="btn btn-indigo btn-sm"
                        >
                          Jurnal
                        </button>
                      </div>
                    </div>
                  );
                })
              ) : (
                <div style={{ padding: 28, textAlign: 'center', color: 'var(--text-muted)', fontWeight: 600 }}>
                  Tanlangan filtrda o&apos;quvchilar topilmadi.
                </div>
              )}
            </div>
          </>
        );
      }
    } else if (type === 'coinReward') {
      const st = students.find((x) => x.id === payload.studentId) || students[0];
      title = `${st.name} — Bonus tanga berish`;
      body = (
        <div>
          <p className="page-subtitle" style={{ marginBottom: 14 }}>
            Joriy tangalari: <strong>{st.coins} ta tanga</strong>
          </p>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-green"
              onClick={() => {
                giveCoinToStudent(st.id, 5, 'Faol ishtiroki uchun');
                closeModal();
              }}
            >
              +5 tanga — Faol ishtirok
            </button>
            <button
              type="button"
              className="btn btn-indigo"
              onClick={() => {
                giveCoinToStudent(st.id, 10, "A'lo natija uchun");
                closeModal();
              }}
            >
              +10 tanga — A'lo natija
            </button>
          </div>
        </div>
      );
    } else if (type === 'confirmAttendanceChange') {
      const s =
        (payload?.studentId && students.find((x) => x.id === payload.studentId)) ||
        students[0];
      const attLabelMap = {
        present: 'Keldi',
        late: 'Kechikdi',
        excused: 'Sababli',
        absent: 'Kelmadi',
      };
      const currAtt = payload?.currentAtt || s?.att || 'present';
      const nextAtt = payload?.nextAtt || 'absent';
      const currLabel = attLabelMap[currAtt] || currAtt;
      const nextLabel = attLabelMap[nextAtt] || nextAtt;

      title = "Davomatni o'zgartirishni tasdiqlash";
      body = (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {s && (
            <div
              className="card-box"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 12,
                padding: '12px 14px',
                background: 'var(--bg-subtle)',
              }}
            >
              <img
                src={s.avatar}
                alt={s.name}
                style={{ width: 44, height: 44, borderRadius: 11, objectFit: 'cover' }}
              />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 800, fontSize: 15, color: 'var(--text-main)' }}>
                  {s.name}
                </div>
                <div className="page-subtitle">
                  {payload?.groupName || s.group} • Hozirgi holat: <strong>{currLabel}</strong> ➔ Yangi holat: <strong>{nextLabel}</strong>
                </div>
              </div>
            </div>
          )}

          <div
            style={{
              padding: '14px 16px',
              borderRadius: 12,
              background: 'var(--bg-card)',
              border: '1px solid var(--border)',
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
            }}
          >
            <div style={{ fontWeight: 800, fontSize: 15.5, color: 'var(--text-main)' }}>
              Siz davomatni o&apos;zgartirmoqchimisiz?
            </div>
            <div className="page-subtitle" style={{ lineHeight: 1.5 }}>
              Ushbu o&apos;quvchining bugungi davomati allaqachon 1 marta belgilangan ({currLabel}). Tasdiqlasangiz, yangi «{nextLabel}» holati saqlanadi.
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, flexWrap: 'wrap' }}>
            <button
              type="button"
              id="btnCancelAttendanceOverride"
              className="btn btn-outline"
              onClick={closeModal}
            >
              Bekor qilish
            </button>
            <button
              type="button"
              id="btnConfirmAttendanceOverride"
              className="btn btn-indigo"
              onClick={() => {
                if (s) {
                  setStudentAttendance(
                    s.id,
                    nextAtt,
                    payload?.nextReason || '',
                    { confirmedOverride: true }
                  );
                }
                closeModal();
              }}
            >
              <UserCheck size={16} />
              <span>Ha, adashib bosibman — o&apos;zgartirilsin</span>
            </button>
          </div>
        </div>
      );
    } else if (type === 'attReason') {
      const s = students.find((x) => x.id === payload.studentId) || students[0];
      const isLate = payload.attType === 'late';
      const presets = isLate
        ? [
          "Yo'lda tirbandlik — 10 daqiqa kechikdi",
          'Jamoat transporti kechikkani sababli',
          'Maktab darsi kech tugagani sababli',
        ]
        : [
          "Shifokor ko'rigida",
          'Ota-onasi oldindan ruxsat olgan',
          'Oilaviy sabab bilan',
        ];
      title = `${s.name} — ${isLate ? 'Kechikish sababi' : "Dars qoldirish izohi"}`;
      body = (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="page-subtitle">Tezkor sababni tanlang yoki izoh yozing:</div>
          {presets.map((p) => (
            <button
              key={p}
              type="button"
              className="btn btn-outline btn-sm"
              style={{ justifyContent: 'flex-start', textAlign: 'left', padding: '9px 12px' }}
              onClick={() => {
                setStudentAttendance(s.id, payload.attType, p);
                closeModal();
                showToast(`${s.name}: ${p}`);
              }}
            >
              📌 {p}
            </button>
          ))}
          <div style={{ marginTop: 6 }}>
            <label className="page-subtitle">Boshqa sabab:</label>
            <input
              type="text"
              value={customReason}
              onChange={(e) => setCustomReason(e.target.value)}
              placeholder="Sababni kiriting..."
              style={{ width: '100%', padding: '10px 12px', border: '1.5px solid var(--border-strong)', borderRadius: 10, marginTop: 4, fontWeight: 600 }}
            />
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <button
              type="button"
              className="btn btn-indigo"
              style={{ flex: 1 }}
              onClick={() => {
                const val = customReason.trim() || (isLate ? "Yo'lda tirbandlik" : 'Sababli');
                setStudentAttendance(s.id, payload.attType, val);
                closeModal();
                showToast(`${s.name} sababi saqlandi: ${val}`);
              }}
            >
              Saqlash
            </button>
            <button
              type="button"
              className="btn btn-red"
              onClick={() => {
                setStudentAttendance(s.id, 'absent', 'Kelmadi — Qabulxona ogohlantirildi');
                closeModal();
                showToast(`${s.name} kelmadi: Qabulxonaga xabar yuborildi`);
              }}
            >
              Kelmadi • Qabulxonaga
            </button>
          </div>
        </div>
      );
    } else if (type === 'scoreXray') {
      const s = students.find((x) => x.id === payload.studentId) || students[0];
      if (!s) return null;
      const score = payload.score ?? s.rating;
      const wrongList = Array.isArray(s.wrongAnswers) ? s.wrongAnswers : [];
      const stuGroup = groups.find((g) => g.id === s.group);
      const currentUnitCode = stuGroup?.unitCode || stuGroup?.unit || 'Unit';

      title = `${s.name} — Uy vazifasi tahlili • ${score}%`;
      body = (
        <div>
          <div className="xray-widgets-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', marginBottom: 16 }}>
            <div className="xray-card">
              <span className="page-subtitle">Topshirilgan vaqt</span>
              <strong>21.10.2026, 21:15</strong>
            </div>
            <div className="xray-card">
              <span className="page-subtitle">Urinishlar</span>
              <strong>1-urinish: {Math.max(40, score - 12)}% ➔ {score}%</strong>
            </div>
            <div className="xray-card">
              <span className="page-subtitle">Qiynalgan mavzusi</span>
              <strong style={{ color: 'var(--indigo-600)' }}>{s.weak}</strong>
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 14 }}>
            <div className="card-box">
              <strong>Xato bajarilgan mashqlar tahlili</strong>
              <div
                style={{
                  marginTop: 10,
                  padding: 14,
                  background: 'var(--bg-subtle)',
                  border: '1px solid var(--border)',
                  borderRadius: 10,
                  fontSize: 13,
                  lineHeight: 1.7,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                {wrongList.length > 0 ? (
                  wrongList.map((w, idx) => (
                    <div key={idx}>
                      <div style={{ fontWeight: 700 }}>
                        {idx + 1}. {w.question}
                      </div>
                      <div style={{ marginTop: 2 }}>
                        <span
                          style={{
                            background: 'rgba(225,29,72,0.14)',
                            color: 'var(--rose-600)',
                            padding: '2px 7px',
                            borderRadius: 4,
                            fontWeight: 700,
                          }}
                        >
                          {w.studentAnswer}
                        </span>{' '}
                        ➔{' '}
                        <span
                          style={{
                            background: 'rgba(16,185,129,0.14)',
                            color: 'var(--emerald-600)',
                            padding: '2px 7px',
                            borderRadius: 4,
                            fontWeight: 700,
                          }}
                        >
                          {w.correctAnswer}
                        </span>
                      </div>
                    </div>
                  ))
                ) : (
                  <div style={{ color: 'var(--emerald-600)', fontWeight: 700 }}>
                    Barcha mashqlar to'g'ri va to'liq bajarilgan.
                  </div>
                )}
              </div>
            </div>
            <div className="card-box" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 12 }}>
              <div>
                <strong>Vazifa va natijani tahrirlash</strong>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <button
                      type="button"
                      className={`btn btn-sm ${xrayHwDone ? 'btn-green' : 'btn-outline'}`}
                      onClick={() => setXrayHwDone(true)}
                    >
                      Bajarilgan
                    </button>
                    <button
                      type="button"
                      className={`btn btn-sm ${!xrayHwDone ? 'btn-red' : 'btn-outline'}`}
                      onClick={() => setXrayHwDone(false)}
                    >
                      Topshirmagan
                    </button>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <label className="page-subtitle" style={{ whiteSpace: 'nowrap' }}>
                      Foiz bali:
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={xrayScore}
                      onChange={(e) =>
                        setXrayScore(Math.max(0, Math.min(100, Number(e.target.value) || 0)))
                      }
                      style={{
                        width: 84,
                        padding: '6px 10px',
                        border: '1.5px solid var(--border-strong)',
                        borderRadius: 8,
                        fontWeight: 700,
                      }}
                    />
                    <button
                      type="button"
                      className="btn btn-indigo btn-sm"
                      onClick={() => {
                        updateStudent(s.id, {
                          hwDone: xrayHwDone,
                          rating: xrayScore,
                        });
                        closeModal();
                        showToast(`${s.name} natijasi saqlandi (${xrayScore}%)`);
                      }}
                    >
                      Saqlash
                    </button>
                  </div>
                </div>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-indigo btn-sm"
                  onClick={() => {
                    closeModal();
                    openMiniChatDrawer(s.id);
                  }}
                >
                  Chatda tushuntirish yozish
                </button>
                <button
                  type="button"
                  id="btnXraySendSupport"
                  className="btn btn-outline btn-sm"
                  onClick={() => {
                    dispatchStudentToSupport(s.id, {
                      triggerType: 'manual_support',
                      unitCode: currentUnitCode,
                      latestScore: score,
                      reason: `${currentUnitCode} (${score}%) xatolarini qayta ishlash`,
                    });
                    closeModal();
                    showToast(`${s.name} yordamchi ustozga biriktirildi`);
                  }}
                >
                  Yordamchi ustozga biriktirish
                </button>
              </div>
            </div>
          </div>
        </div>
      );
    } else if (type === 'supportBook') {
      const s = students.find((x) => x.id === payload.studentId) || students[0];
      const gObj = s ? groups.find((g) => g.id === s.group) : null;
      const existingSlot = s
        ? (Array.isArray(supportSlots) ? supportSlots : []).find(
            (sl) => sl && (sl.studentId === s.id || sl.studentName === s.name) && sl.supportTeacher
          )
        : null;
      const quickTimes = ['13:30', '14:30', '15:30', '16:30', '17:30'];
      title = s ? `${s.name} — Support darsiga yozish` : 'Support darsiga yozish';
      body = !s ? (
        <div className="page-subtitle">O&apos;quvchi topilmadi.</div>
      ) : (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!supportBookTime.trim()) return;
            setIsSavingSupportBook(true);
            try {
              const reasonText =
                supportBookReason.trim() ||
                `Soat ${supportBookTime.trim()} dagi qo'shimcha support darsiga yozildi`;
              await dispatchStudentToSupport(s.id, {
                triggerType: 'manual_support',
                assignedSlot: supportBookTime.trim(),
                unitCode: gObj?.unitCode || '',
                reason: reasonText,
              });
              closeModal();
            } finally {
              setIsSavingSupportBook(false);
            }
          }}
          style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
        >
          <div
            style={{
              padding: '10px 12px',
              borderRadius: 10,
              background: 'var(--bg-secondary)',
              border: '1px solid var(--border-primary)',
              fontSize: 12.5,
              color: 'var(--text-secondary)',
              lineHeight: 1.5,
            }}
          >
            <div>
              Guruh: <strong style={{ color: 'var(--text-primary)' }}>{gObj?.name || s.group}</strong>
              {gObj?.unitCode ? ` • ${gObj.unitCode}` : ''}
            </div>
            <div>
              Support ustoz:{' '}
              <strong style={{ color: 'var(--text-primary)' }}>
                {existingSlot?.supportTeacher || 'Markaz tomonidan biriktiriladi'}
              </strong>
            </div>
          </div>

          <div>
            <label className="page-subtitle" style={{ display: 'block', marginBottom: 6, fontWeight: 600 }}>
              Qulay vaqtni tanlang
            </label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
              {quickTimes.map((t) => {
                const active = supportBookTime === t;
                return (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setSupportBookTime(t)}
                    style={{
                      padding: '6px 12px',
                      borderRadius: 8,
                      fontSize: 12.5,
                      fontWeight: 600,
                      cursor: 'pointer',
                      border: `1px solid ${active ? 'var(--accent-primary)' : 'var(--border-primary)'}`,
                      background: active ? 'var(--accent-primary)' : 'var(--bg-secondary)',
                      color: active ? '#FFFFFF' : 'var(--text-primary)',
                    }}
                  >
                    {t}
                  </button>
                );
              })}
            </div>
            <input
              type="time"
              value={supportBookTime}
              onChange={(e) => setSupportBookTime(e.target.value)}
              style={{
                width: '100%',
                height: 38,
                padding: '0 10px',
                borderRadius: 8,
                border: '1px solid var(--border-primary)',
                background: 'var(--bg-secondary)',
                color: 'var(--text-primary)',
                fontSize: 13,
              }}
            />
          </div>

          <div>
            <label className="page-subtitle" style={{ display: 'block', marginBottom: 6, fontWeight: 600 }}>
              Mavzu yoki izoh (ixtiyoriy)
            </label>
            <textarea
              rows={3}
              value={supportBookReason}
              onChange={(e) => setSupportBookReason(e.target.value)}
              placeholder="Masalan: Present Continuous mavzusida xatolar ko'p, 15 daqiqa mashq kerak..."
              style={{
                width: '100%',
                padding: 10,
                borderRadius: 8,
                border: '1px solid var(--border-primary)',
                background: 'var(--bg-secondary)',
                color: 'var(--text-primary)',
                fontSize: 13,
                resize: 'vertical',
              }}
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" className="btn btn-outline btn-sm" onClick={closeModal}>
              Bekor qilish
            </button>
            <button
              type="submit"
              className="btn btn-indigo btn-sm"
              disabled={isSavingSupportBook || !supportBookTime}
            >
              {isSavingSupportBook ? 'Yuborilmoqda...' : 'Support navbatiga yozish'}
            </button>
          </div>
        </form>
      );
    } else if (type === 'curriculumEditor') {
      const targetGrpId = payload?.groupId || activeGroupId;
      const g = groups.find((x) => x.id === targetGrpId) || groups[0];
      title = g ? `${g.name} — Dars jadvali va dars rejasi` : 'Dars jadvali va dars rejasi';

      const groupPlans = Array.isArray(lessonPlans) && g
        ? lessonPlans.filter((lp) => lp.groupId === g.id)
        : [];

      const bookSuggestions = Array.from(
        new Set([
          ...(Array.isArray(libraryMaterials) ? libraryMaterials.map((m) => m.title).filter(Boolean) : []),
          ...LIBRARY_BOOKS_CATALOG.map((b) => b.title),
        ])
      ).slice(0, 6);

      const handleCurriculumSubmit = async (e) => {
        e.preventDefault();
        if (!g) return;
        setIsSavingCurriculum(true);
        const mergedList = currEditMerged
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean);
        const daysUzMap = {
          odd: 'Dushanba – Chorshanba – Juma',
          even: 'Seshanba – Payshanba – Shanba',
          daily: 'Har kuni (Dush–Juma)',
        };
        const cleanCode = currEditUnitCode.trim();
        const computedUnitTitle = mergedList.length > 0
          ? `${currEditLevel} • ${[cleanCode, ...mergedList].filter(Boolean).join(' + ')}`
          : `${currEditLevel} • ${cleanCode}`;
        const selectedBookObj = (Array.isArray(libraryMaterials) ? libraryMaterials : []).find(
          (m) => m?.id === currEditBookId
        );
        const res = await saveGroupCurriculum(g.id, {
          level: currEditLevel,
          sched: currEditSched,
          daysUz: daysUzMap[currEditSched] || g.daysUz,
          startTime: currEditStartTime.trim(),
          endTime: currEditEndTime.trim(),
          time: `${currEditStartTime.trim()} – ${currEditEndTime.trim()}`,
          room: currEditRoom.trim() || '1-xona',
          unitCode: cleanCode,
          unitTitle: computedUnitTitle,
          unitTopic: currEditUnitTopic.trim(),
          mergedUnitCodes: mergedList,
          ...(currEditBookId ? { bookId: currEditBookId } : {}),
          ...(selectedBookObj?.title || currEditBookTitle.trim()
            ? { bookTitle: selectedBookObj?.title || currEditBookTitle.trim() }
            : {}),
        });
        setIsSavingCurriculum(false);
        if (res?.ok) {
          setMergedUnitsText('');
          closeModal();
        }
      };

      const handleAddLessonPlanSubmit = async (e) => {
        e.preventDefault();
        if (!g) return;
        if (!planUnitCode.trim() && !planTopic.trim() && !planBookTitle.trim()) {
          showToast("Mavzu, unit yoki kitob nomini kiriting", 'error');
          return;
        }
        setIsSavingPlan(true);
        try {
          const res = await createGroupLessonPlan(g.id, {
            lessonDate: planDate || new Date().toISOString().slice(0, 10),
            unitCode: planUnitCode.trim() || (planIsExtra ? "Qo'shimcha dars" : 'Unit'),
            topic: planTopic.trim(),
            bookTitle: planBookTitle.trim(),
            pagesRange: planPagesRange.trim(),
            vocabCount: Number(planVocabCount) || 0,
            homeworkNote: planHomework.trim(),
            isExtra: planIsExtra,
          });
          if (res?.ok) {
            setPlanUnitCode('');
            setPlanPagesRange('');
            setPlanTopic('');
            setPlanHomework('');
          }
        } finally {
          setIsSavingPlan(false);
        }
      };

      body = !g ? (
        <div className="page-subtitle">Guruh topilmadi</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {/* Clean 2-tab segmented switcher */}
          <div
            role="tablist"
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: 6,
              padding: 5,
              borderRadius: 11,
              background: 'var(--bg-subtle)',
              border: '1px solid var(--border)',
            }}
          >
            <button
              type="button"
              id="currTabCurrent"
              role="tab"
              aria-selected={currModalTab === 'current'}
              onClick={() => setCurrModalTab('current')}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 7,
                padding: '9px 12px',
                borderRadius: 8,
                border: 'none',
                background: currModalTab === 'current' ? '#4F46E5' : 'transparent',
                color: currModalTab === 'current' ? '#FFFFFF' : 'var(--text-secondary)',
                fontWeight: 700,
                fontSize: 13,
                cursor: 'pointer',
              }}
            >
              <Calendar size={14} />
              <span>Hozirgi dars va jadval</span>
            </button>
            <button
              type="button"
              id="currTabPlan"
              role="tab"
              aria-selected={currModalTab === 'plan'}
              onClick={() => setCurrModalTab('plan')}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 7,
                padding: '9px 12px',
                borderRadius: 8,
                border: 'none',
                background: currModalTab === 'plan' ? '#4F46E5' : 'transparent',
                color: currModalTab === 'plan' ? '#FFFFFF' : 'var(--text-secondary)',
                fontWeight: 700,
                fontSize: 13,
                cursor: 'pointer',
              }}
            >
              <BookOpen size={14} />
              <span>Dars rejasi / Qo&apos;shimcha ({groupPlans.length})</span>
            </button>
          </div>

          {currModalTab === 'current' ? (
            <form onSubmit={handleCurriculumSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {/* Step 1: Schedule */}
              <div
                style={{
                  padding: '13px 14px',
                  borderRadius: 12,
                  background: 'var(--bg-subtle)',
                  border: '1px solid var(--border)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                }}
              >
                <div style={{ fontSize: 12.5, fontWeight: 800, color: 'var(--text-main)' }}>
                  1. Dars jadvali va xona
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <div>
                    <label className="form-label" htmlFor="curr-level-select">Daraja</label>
                    <Select
                      id="curr-level-select"
                      ariaLabel="Daraja"
                      fullWidth
                      value={currEditLevel}
                      onChange={(val) => setCurrEditLevel(val)}
                      options={[
                        { value: 'Beginner', label: 'Beginner A1' },
                        { value: 'Elementary', label: 'Elementary A2' },
                        { value: 'Pre-Intermediate', label: 'Pre-Intermediate B1' },
                        { value: 'Intermediate', label: 'Intermediate B1+' },
                        { value: 'Upper-Intermediate', label: 'Upper-Intermediate B2' },
                        { value: 'IELTS Foundation', label: 'IELTS Foundation' },
                        { value: 'IELTS 7+', label: 'IELTS Band 7+' },
                      ]}
                    />
                  </div>
                  <div>
                    <label className="form-label" htmlFor="curr-sched-select">Dars kunlari</label>
                    <Select
                      id="curr-sched-select"
                      ariaLabel="Dars kunlari"
                      fullWidth
                      value={currEditSched}
                      onChange={(val) => setCurrEditSched(val)}
                      options={[
                        { value: 'odd', label: 'Dushanba – Chorshanba – Juma' },
                        { value: 'even', label: 'Seshanba – Payshanba – Shanba' },
                        { value: 'daily', label: 'Har kuni (Dush–Juma)' },
                      ]}
                    />
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
                  <div>
                    <label className="form-label" htmlFor="curr-start-time">Boshlanish</label>
                    <input
                      id="curr-start-time"
                      type="time"
                      className="form-input"
                      value={currEditStartTime}
                      onChange={(e) => setCurrEditStartTime(e.target.value)}
                      required
                    />
                  </div>
                  <div>
                    <label className="form-label" htmlFor="curr-end-time">Tugash</label>
                    <input
                      id="curr-end-time"
                      type="time"
                      className="form-input"
                      value={currEditEndTime}
                      onChange={(e) => setCurrEditEndTime(e.target.value)}
                      required
                    />
                  </div>
                  <div>
                    <label className="form-label" htmlFor="curr-room-input">Xona</label>
                    <input
                      id="curr-room-input"
                      type="text"
                      className="form-input"
                      value={currEditRoom}
                      onChange={(e) => setCurrEditRoom(e.target.value)}
                      placeholder="1-xona"
                    />
                  </div>
                </div>
              </div>

              {/* Step 2: Current Lesson Topic */}
              <div
                style={{
                  padding: '13px 14px',
                  borderRadius: 12,
                  background: 'var(--bg-subtle)',
                  border: '1px solid var(--border)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                }}
              >
                <div style={{ fontSize: 12.5, fontWeight: 800, color: 'var(--text-main)' }}>
                  2. Hozirgi o&apos;tilayotgan mavzu
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <div>
                    <label className="form-label" htmlFor="curr-unit-code">Unit raqami</label>
                    <input
                      id="curr-unit-code"
                      type="text"
                      className="form-input"
                      value={currEditUnitCode}
                      onChange={(e) => setCurrEditUnitCode(e.target.value)}
                      placeholder="Unit 12.3"
                      required
                    />
                  </div>
                  <div>
                    <label className="form-label" htmlFor="curr-merged-units">Qo&apos;shilgan unit</label>
                    <input
                      id="curr-merged-units"
                      type="text"
                      className="form-input"
                      value={currEditMerged}
                      onChange={(e) => setCurrEditMerged(e.target.value)}
                      placeholder="Masalan: Unit 12.4"
                    />
                  </div>
                </div>

                <div>
                  <label className="form-label" htmlFor="curr-unit-topic">Mavzu nomi</label>
                  <input
                    id="curr-unit-topic"
                    type="text"
                    className="form-input"
                    value={currEditUnitTopic}
                    onChange={(e) => setCurrEditUnitTopic(e.target.value)}
                    placeholder="Masalan: Past Continuous vs Past Simple"
                  />
                </div>

                <div>
                  <label className="form-label" htmlFor="curr-book-select">Biriktirilgan darslik (Darslarim bilan sinxronlanadi)</label>
                  <Select
                    id="curr-book-select"
                    ariaLabel="Biriktirilgan darslik"
                    fullWidth
                    value={currEditBookId}
                    onChange={(nextId) => {
                      setCurrEditBookId(nextId);
                      const matched = (Array.isArray(libraryMaterials) ? libraryMaterials : []).find(
                        (m) => m?.id === nextId
                      );
                      setCurrEditBookTitle(matched?.title || '');
                    }}
                    options={[
                      { value: '', label: "Darslikni o'zgarishsiz qoldirish" },
                      ...(Array.isArray(libraryMaterials) ? libraryMaterials : [])
                        .filter((m) => m?.kind === 'book')
                        .map((b) => ({ value: b.id, label: b.title })),
                    ]}
                  />
                </div>

                {Array.isArray(curriculumUnits) && curriculumUnits.length > 0 && (
                  <div>
                    <div className="page-subtitle" style={{ fontSize: 11.5, marginBottom: 6 }}>
                      Tez tanlash:
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {curriculumUnits.slice(0, 6).map((u) => (
                        <button
                          key={u.id || u.unitCode}
                          type="button"
                          className="btn btn-outline btn-sm"
                          onClick={() => {
                            setCurrEditUnitCode(u.unitCode || u.unit || '');
                            setCurrEditUnitTitle(u.rawTitle || u.title || '');
                            setCurrEditUnitTopic(u.topic || '');
                          }}
                        >
                          {u.unitCode || u.unit}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button type="button" className="btn btn-outline" onClick={closeModal}>
                  Bekor qilish
                </button>
                <button
                  type="submit"
                  id="btnSaveCurriculumModal"
                  className="btn btn-indigo"
                  disabled={isSavingCurriculum}
                >
                  {isSavingCurriculum ? 'Saqlanmoqda...' : 'Saqlash'}
                </button>
              </div>
            </form>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <form
                onSubmit={handleAddLessonPlanSubmit}
                style={{
                  padding: '14px',
                  borderRadius: 12,
                  background: 'var(--bg-subtle)',
                  border: '1px solid var(--border)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 11,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                  <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--text-main)' }}>
                    Oldindan dars kiritish yoki qo&apos;shimcha dars qo&apos;shish
                  </div>
                  <div style={{ display: 'inline-flex', gap: 4, padding: 3, borderRadius: 8, background: 'var(--bg-card)', border: '1px solid var(--border)' }}>
                    <button
                      type="button"
                      onClick={() => setPlanIsExtra(false)}
                      style={{
                        padding: '4px 10px',
                        borderRadius: 6,
                        border: 'none',
                        fontSize: 11.5,
                        fontWeight: 700,
                        cursor: 'pointer',
                        background: !planIsExtra ? '#4F46E5' : 'transparent',
                        color: !planIsExtra ? '#FFFFFF' : 'var(--text-secondary)',
                      }}
                    >
                      Rejadagi dars
                    </button>
                    <button
                      type="button"
                      id="btnPlanTypeExtra"
                      onClick={() => setPlanIsExtra(true)}
                      style={{
                        padding: '4px 10px',
                        borderRadius: 6,
                        border: 'none',
                        fontSize: 11.5,
                        fontWeight: 700,
                        cursor: 'pointer',
                        background: planIsExtra ? '#059669' : 'transparent',
                        color: planIsExtra ? '#FFFFFF' : 'var(--text-secondary)',
                      }}
                    >
                      Qo&apos;shimcha dars
                    </button>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <div>
                    <label className="form-label" htmlFor="plan-date-input">Dars sanasi</label>
                    <input
                      id="plan-date-input"
                      type="date"
                      className="form-input"
                      value={planDate}
                      onChange={(e) => setPlanDate(e.target.value)}
                      required
                    />
                  </div>
                  <div>
                    <label className="form-label" htmlFor="plan-unit-input">Unit / Dars raqami</label>
                    <input
                      id="plan-unit-input"
                      type="text"
                      className="form-input"
                      value={planUnitCode}
                      onChange={(e) => setPlanUnitCode(e.target.value)}
                      placeholder="Masalan: Unit 12.4"
                    />
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1.3fr 1fr', gap: 10 }}>
                  <div>
                    <label className="form-label" htmlFor="plan-book-input">Qaysi kitobdan o&apos;tiladi?</label>
                    <input
                      id="plan-book-input"
                      type="text"
                      list="bis-book-suggestions"
                      className="form-input"
                      value={planBookTitle}
                      onChange={(e) => setPlanBookTitle(e.target.value)}
                      placeholder="Masalan: English File Pre-Intermediate"
                    />
                    <datalist id="bis-book-suggestions">
                      {bookSuggestions.map((b) => (
                        <option key={b} value={b} />
                      ))}
                    </datalist>
                  </div>
                  <div>
                    <label className="form-label" htmlFor="plan-pages-input">Qayerdan qayergacha (sahifa)</label>
                    <input
                      id="plan-pages-input"
                      type="text"
                      className="form-input"
                      value={planPagesRange}
                      onChange={(e) => setPlanPagesRange(e.target.value)}
                      placeholder="Masalan: 94–96-betlar"
                    />
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.4fr', gap: 10, alignItems: 'end' }}>
                  <div>
                    <label className="form-label" htmlFor="plan-vocab-input">Yodlanadigan so&apos;zlar soni</label>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <input
                        id="plan-vocab-input"
                        type="number"
                        min={0}
                        max={500}
                        className="form-input"
                        value={planVocabCount}
                        onChange={(e) => setPlanVocabCount(Number(e.target.value))}
                        style={{ width: 78, fontVariantNumeric: 'tabular-nums' }}
                      />
                      <div style={{ display: 'flex', gap: 4 }}>
                        {[15, 20, 25, 30].map((cnt) => (
                          <button
                            key={cnt}
                            type="button"
                            onClick={() => setPlanVocabCount(cnt)}
                            style={{
                              padding: '5px 7px',
                              borderRadius: 7,
                              border: planVocabCount === cnt ? '1px solid #4F46E5' : '1px solid var(--border)',
                              background: planVocabCount === cnt ? 'rgba(79,70,229,0.12)' : 'var(--bg-card)',
                              color: planVocabCount === cnt ? '#4F46E5' : 'var(--text-secondary)',
                              fontSize: 11.5,
                              fontWeight: 800,
                              cursor: 'pointer',
                              fontVariantNumeric: 'tabular-nums',
                            }}
                          >
                            {cnt}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                  <div>
                    <label className="form-label" htmlFor="plan-topic-input">Dars mavzusi</label>
                    <input
                      id="plan-topic-input"
                      type="text"
                      className="form-input"
                      value={planTopic}
                      onChange={(e) => setPlanTopic(e.target.value)}
                      placeholder="Masalan: Modal verbs + Speaking amaliyot"
                    />
                  </div>
                </div>

                <div>
                  <label className="form-label" htmlFor="plan-hw-input">Uyga vazifa va eslatma</label>
                  <input
                    id="plan-hw-input"
                    type="text"
                    className="form-input"
                    value={planHomework}
                    onChange={(e) => setPlanHomework(e.target.value)}
                    placeholder="Masalan: Workbook 72-bet, 1-3 mashqlar va 20 ta yangi so'z"
                  />
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button
                    type="submit"
                    id="btnAddLessonPlan"
                    className="btn btn-indigo btn-sm"
                    disabled={isSavingPlan}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
                  >
                    <Plus size={14} />
                    <span>{isSavingPlan ? 'Saqlanmoqda...' : planIsExtra ? "Qo'shimcha dars qo'shish" : "Rejaga qo'shish"}</span>
                  </button>
                </div>
              </form>

              {/* Saved Lesson Plans List */}
              <div>
                <div style={{ fontSize: 12.5, fontWeight: 800, color: 'var(--text-main)', marginBottom: 8 }}>
                  Kiritilgan darslar ({groupPlans.length} ta)
                </div>
                {groupPlans.length === 0 ? (
                  <div
                    style={{
                      padding: '18px 14px',
                      borderRadius: 10,
                      border: '1px dashed var(--border)',
                      textAlign: 'center',
                      fontSize: 13,
                      color: 'var(--text-muted)',
                      fontWeight: 600,
                    }}
                  >
                    Hozircha oldindan kiritilgan dars rejasi yo&apos;q. Yuqoridagi formadan qo&apos;shing.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 240, overflowY: 'auto', paddingRight: 2 }}>
                    {groupPlans.map((lp) => (
                      <div
                        key={lp.id}
                        style={{
                          padding: '10px 12px',
                          borderRadius: 10,
                          background: 'var(--bg-card)',
                          border: '1px solid var(--border)',
                          display: 'flex',
                          alignItems: 'flex-start',
                          justifyContent: 'space-between',
                          gap: 10,
                        }}
                      >
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                            <strong style={{ fontSize: 13.5, color: 'var(--text-main)' }}>
                              {lp.unitCode || 'Dars'}
                            </strong>
                            <span style={{ fontSize: 12, color: 'var(--text-secondary)', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                              {lp.lessonDate}
                            </span>
                            {lp.isExtra && (
                              <span
                                style={{
                                  fontSize: 10.5,
                                  fontWeight: 800,
                                  padding: '1px 7px',
                                  borderRadius: 5,
                                  background: 'rgba(5, 150, 105, 0.12)',
                                  color: '#059669',
                                }}
                              >
                                Qo&apos;shimcha dars
                              </span>
                            )}
                          </div>
                          {lp.topic && (
                            <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-main)', marginTop: 3 }}>
                              {lp.topic}
                            </div>
                          )}
                          <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 3, display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                            {lp.bookTitle && <span>Kitob: <strong>{lp.bookTitle}</strong></span>}
                            {lp.pagesRange && <span>Sahifa: <strong>{lp.pagesRange}</strong></span>}
                            {lp.vocabCount > 0 && <span>So&apos;zlar: <strong>{lp.vocabCount} ta</strong></span>}
                          </div>
                          {lp.homeworkNote && (
                            <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
                              Vazifa: {lp.homeworkNote}
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          className="act-svg-btn"
                          onClick={() => deleteGroupLessonPlan(g.id, lp.id)}
                          title="Rejadan o'chirish"
                          style={{ flexShrink: 0 }}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      );
    } else if (type === 'mergeUnits') {
      const targetGrp = groups.find((x) => x.id === (payload?.groupId || activeGroupId)) || groups[0];
      const prog = targetGrp ? groupUnitProgressMap?.[targetGrp.id] || null : null;
      const attachedMaterial = (Array.isArray(libraryMaterials) ? libraryMaterials : []).find(
        (m) =>
          m?.kind === 'book' &&
          ((targetGrp?.bookId && m.id === targetGrp.bookId) ||
            (prog?.book_id && m.id === prog.book_id) ||
            (targetGrp?.id && Array.isArray(m.groupIds) && m.groupIds.includes(targetGrp.id)))
      );
      const bookTitleRaw = String(
        attachedMaterial?.title ||
        targetGrp?.bookTitle ||
        prog?.book_title ||
        GROUP_SYLLABUS_MAP[targetGrp?.id]?.book ||
        ''
      ).trim();

      const matchedCatalogBook =
        CATALOG_BOOKS.find((b) => {
          const tLow = bookTitleRaw.toLowerCase();
          if (tLow && (b.title.toLowerCase().includes(tLow) || tLow.includes(b.title.toLowerCase()))) {
            return true;
          }
          if (attachedMaterial?.catalogSlug && b.slug === attachedMaterial.catalogSlug) return true;
          return false;
        }) ||
        CATALOG_BOOKS.find(
          (b) =>
            targetGrp?.level &&
            String(b.cefrLevel || b.level || '')
              .toLowerCase()
              .includes(String(targetGrp.level).toLowerCase())
        ) ||
        null;

      const resolvedBookTitle =
        bookTitleRaw || matchedCatalogBook?.title || `${targetGrp?.level || 'Kurs'} darsligi`;

      // Build ordered real Units list from attached book / catalog / progress
      const realUnitsList = (() => {
        if (matchedCatalogBook && Array.isArray(matchedCatalogBook.units) && matchedCatalogBook.units.length > 0) {
          return matchedCatalogBook.units.map((u, idx) => ({
            num: Number(u.unitNumber ?? u.number ?? idx + 1),
            title: String(u.title || '').trim(),
            pages:
              u.pageStart && u.pageEnd
                ? `${u.pageStart}–${u.pageEnd}-bet`
                : u.pageStart
                  ? `${u.pageStart}-bet`
                  : '',
          }));
        }
        const totalU = Math.max(
          Number(prog?.total_units || prog?.totalUnits || attachedMaterial?.totalUnits || 12),
          mergePrimaryUnitNum + 4
        );
        return Array.from({ length: Math.min(totalU, 30) }, (_, i) => ({
          num: i + 1,
          title: '',
          pages: '',
        }));
      })();

      const maxUnitNum = realUnitsList.length > 0 ? realUnitsList[realUnitsList.length - 1].num : 12;
      const safePrimaryUnit = Math.max(1, Math.min(mergePrimaryUnitNum, maxUnitNum));
      const primaryUnitObj = realUnitsList.find((u) => u.num === safePrimaryUnit) || {
        num: safePrimaryUnit,
        title: '',
        pages: '',
      };
      const subsequentUnits = realUnitsList.filter(
        (u) => u.num > safePrimaryUnit && u.num <= safePrimaryUnit + 6
      );
      const toggleUnitMergeSelection = (unitNum) => {
        setMergeSelectedUnitNums((prev) =>
          prev.includes(unitNum)
            ? prev.filter((n) => n !== unitNum)
            : [...prev, unitNum].sort((a, b) => a - b)
        );
      };

      title = 'Mavzularni birlashtirish';
      body = (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {/* Attached Book + Active Group Header */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              padding: '10px 12px',
              borderRadius: 10,
              background: 'var(--bg-subtle)',
              border: '1px solid var(--border)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0 }}>
              <BookOpen size={16} style={{ color: 'var(--accent-primary)', flexShrink: 0 }} />
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)' }}>
                  Biriktirilgan kitob ({targetGrp?.name || 'Guruh'})
                </div>
                <div
                  style={{
                    fontSize: 13.5,
                    fontWeight: 800,
                    color: 'var(--text-main)',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {resolvedBookTitle}
                </div>
              </div>
            </div>
            <span
              style={{
                fontSize: 11.5,
                fontWeight: 700,
                padding: '3px 8px',
                borderRadius: 7,
                background: 'rgba(79, 70, 229, 0.1)',
                color: 'var(--accent-primary)',
                flexShrink: 0,
              }}
            >
              Jami {realUnitsList.length} Unit
            </span>
          </div>

          {/* Primary Unit Selector (crisp pill strip, NO text input) */}
          <div>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 6,
              }}
            >
              <span className="form-label" style={{ marginBottom: 0 }}>
                Asosiy Unit (joriy dars mavzusi)
              </span>
              <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--accent-primary)' }}>
                Unit {safePrimaryUnit}
                {primaryUnitObj.title ? ` — ${primaryUnitObj.title}` : ''}
              </span>
            </div>
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: 6,
                maxHeight: 84,
                overflowY: 'auto',
                padding: 2,
              }}
            >
              {realUnitsList.map((u) => {
                const isPrimary = u.num === safePrimaryUnit;
                return (
                  <button
                    key={`primary-u-${u.num}`}
                    type="button"
                    onClick={() => {
                      setMergePrimaryUnitNum(u.num);
                      setMergeSelectedUnitNums((prev) => prev.filter((n) => n > u.num));
                    }}
                    style={{
                      padding: '5px 10px',
                      borderRadius: 8,
                      fontSize: 12,
                      fontWeight: 700,
                      cursor: 'pointer',
                      border: isPrimary
                        ? '1.5px solid var(--accent-primary)'
                        : '1px solid var(--border)',
                      background: isPrimary ? 'var(--accent-primary)' : 'var(--bg-surface)',
                      color: isPrimary ? '#FFFFFF' : 'var(--text-main)',
                    }}
                  >
                    Unit {u.num}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Selectable Checkbox / Pill Cards for Subsequent Real Units */}
          <div>
            <span className="form-label" style={{ display: 'block', marginBottom: 6 }}>
              Qo&apos;shib o&apos;tiladigan keyingi mavzularni tanlang:
            </span>
            {subsequentUnits.length === 0 ? (
              <div
                style={{
                  fontSize: 12.5,
                  color: 'var(--text-secondary)',
                  padding: '10px 12px',
                  borderRadius: 10,
                  border: '1px dashed var(--border)',
                }}
              >
                Ushbu kitobda Unit {safePrimaryUnit} dan keyingi mavzu qolmagan.
              </div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 8 }}>
                {subsequentUnits.map((u) => {
                  const checked = mergeSelectedUnitNums.includes(u.num);
                  return (
                    <button
                      key={`merge-opt-${u.num}`}
                      type="button"
                      aria-pressed={checked}
                      onClick={() => toggleUnitMergeSelection(u.num)}
                      style={{
                        display: 'flex',
                        alignItems: 'flex-start',
                        gap: 8,
                        padding: '10px 11px',
                        borderRadius: 10,
                        textAlign: 'left',
                        cursor: 'pointer',
                        border: checked
                          ? '1.5px solid var(--accent-primary)'
                          : '1px solid var(--border)',
                        background: checked ? 'rgba(79, 70, 229, 0.08)' : 'var(--bg-surface)',
                        color: 'var(--text-main)',
                      }}
                    >
                      <span
                        aria-hidden="true"
                        style={{
                          width: 18,
                          height: 18,
                          borderRadius: 5,
                          marginTop: 1,
                          flexShrink: 0,
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          border: checked ? 'none' : '1.5px solid var(--border)',
                          background: checked ? 'var(--accent-primary)' : 'transparent',
                          color: '#FFFFFF',
                        }}
                      >
                        {checked && <Check size={12} strokeWidth={3} />}
                      </span>
                      <span style={{ minWidth: 0 }}>
                        <span style={{ display: 'block', fontSize: 13, fontWeight: 800 }}>
                          Unit {u.num}
                        </span>
                        {(u.title || u.pages) && (
                          <span
                            style={{
                              display: 'block',
                              fontSize: 11.5,
                              color: 'var(--text-secondary)',
                              marginTop: 2,
                              lineHeight: 1.35,
                            }}
                          >
                            {u.title || u.pages}
                          </span>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Live Preview of Merged Selection */}
          <div
            style={{
              padding: '9px 12px',
              borderRadius: 9,
              background: 'var(--bg-subtle)',
              border: '1px solid var(--border)',
              fontSize: 12.5,
              fontWeight: 700,
              color: 'var(--text-main)',
            }}
          >
            Tanlangan dars:{' '}
            <span style={{ color: 'var(--accent-primary)' }}>
              {[safePrimaryUnit, ...mergeSelectedUnitNums]
                .sort((a, b) => a - b)
                .map((n) => `Unit ${n}`)
                .join(' + ')}
            </span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <button
              type="button"
              className="btn btn-indigo"
              disabled={isSavingCurriculum || !targetGrp || mergeSelectedUnitNums.length === 0}
              onClick={async () => {
                if (!targetGrp) return;
                setIsSavingCurriculum(true);
                const sortedAll = Array.from(
                  new Set([safePrimaryUnit, ...mergeSelectedUnitNums])
                ).sort((a, b) => a - b);
                const extraCodes = sortedAll
                  .filter((n) => n !== safePrimaryUnit)
                  .map((n) => `Unit ${n}`);
                const res = await saveGroupCurriculum(targetGrp.id, {
                  unitCode: `Unit ${safePrimaryUnit}`,
                  currentUnit: safePrimaryUnit,
                  mergedUnitCodes: extraCodes,
                  mergedUnits: sortedAll,
                  totalUnits: realUnitsList.length,
                });
                setIsSavingCurriculum(false);
                if (res?.ok) {
                  setMergedUnitsText('');
                  closeModal();
                }
              }}
            >
              {isSavingCurriculum ? 'Saqlanmoqda...' : 'Mavzularni birlashtirib saqlash'}
            </button>
            <button
              type="button"
              className="btn btn-outline"
              disabled={isSavingCurriculum || !targetGrp}
              onClick={async () => {
                if (!targetGrp) return;
                setIsSavingCurriculum(true);
                const res = await saveGroupCurriculum(targetGrp.id, {
                  unitCode: `Unit ${safePrimaryUnit}`,
                  currentUnit: safePrimaryUnit,
                  mergedUnitCodes: [],
                  mergedUnits: [],
                  totalUnits: realUnitsList.length,
                });
                setIsSavingCurriculum(false);
                if (res?.ok) {
                  setMergeSelectedUnitNums([]);
                  setMergedUnitsText('');
                  closeModal();
                }
              }}
            >
              Bitta mavzuga qaytarish
            </button>
          </div>
        </div>
      );
    } else if (type === 'hwMistake') {
      const targetGrp = groups.find((x) => x.id === activeGroupId) || groups[0];
      title = `Uy vazifasi tahlili — ${targetGrp?.unit || 'Bugungi mavzu'}`;
      body = (
        <div>
          <div className="card-box" style={{ fontSize: 14, lineHeight: 1.7, marginBottom: 14 }}>
            <strong>Joriy mavzu:</strong> {targetGrp?.unitTopic || targetGrp?.unit || 'Mavzu belgilanmagan'}
          </div>
          <button
            type="button"
            className="btn btn-indigo"
            onClick={() => {
              setJournalOnlyNotDone(true);
              closeModal();
            }}
          >
            Vazifa bajarmaganlarni ajratish
          </button>
        </div>
      );
    } else if (type === 'coinsHistory') {
      title = 'Bonus tangalar tarixi';
      body = (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {coinsLog.length === 0 ? (
            <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-secondary)', fontWeight: 600 }}>
              Hozircha tangalar tarixi bo&apos;sh.
            </div>
          ) : (
            coinsLog.map((c, idx) => (
              <div key={idx} className="card-box" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
                <div>
                  <strong>
                    {c.name} • {c.group}
                  </strong>
                  <div className="page-subtitle">
                    {c.reason} • {c.time}
                  </div>
                </div>
                <span className="fin-capsule fin-paid">{c.amount} tanga</span>
              </div>
            ))
          )}
        </div>
      );
    } else if (type === 'settings') {
      title = 'Sozlamalar';
      body = (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="card-box">
            <div style={{ fontWeight: 800, fontSize: 14, marginBottom: 8 }}>Interfeys mavzusi</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <button
                type="button"
                className={`btn ${theme === 'light' ? 'btn-indigo' : 'btn-outline'}`}
                onClick={() => updateUiThemeMode('light')}
              >
                <span>☀️ Kun rejimi</span>
              </button>
              <button
                type="button"
                className={`btn ${theme === 'dark' ? 'btn-indigo' : 'btn-outline'}`}
                onClick={() => updateUiThemeMode('dark')}
              >
                <span>🌙 Tun rejimi</span>
              </button>
            </div>
          </div>

          <div className="card-box">
            <div style={{ fontWeight: 800, fontSize: 14, marginBottom: 8 }}>Tizim tili</div>
            <Select
              ariaLabel="Tizim tili"
              fullWidth
              value={appLanguage}
              onChange={(val) => updateAppLanguage(val)}
              options={[
                { value: 'uz', label: "O'zbek tili" },
                { value: 'en', label: 'English' },
                { value: 'ru', label: 'Русский' },
              ]}
            />
          </div>

          <div className="card-box">
            <div style={{ fontWeight: 800, fontSize: 14, marginBottom: 8 }}>Parolni yangilash</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <input
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Joriy parol..."
                style={{ padding: '9px 12px', border: '1.5px solid var(--border)', borderRadius: 10 }}
              />
              <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 10 }}>
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Yangi parol (kamida 6 belgi)..."
                  style={{ padding: '9px 12px', border: '1.5px solid var(--border)', borderRadius: 10 }}
                />
                <button
                  type="button"
                  className="btn btn-indigo"
                  onClick={async () => {
                    if (newPassword.trim().length < 6) {
                      showToast("Yangi parol kamida 6 belgidan iborat bo'lishi kerak", 'error');
                      return;
                    }
                    const res = await changeTeacherPassword(currentPassword, newPassword);
                    if (res?.ok) {
                      setCurrentPassword('');
                      setNewPassword('');
                      closeModal();
                    }
                  }}
                >
                  Saqlash
                </button>
              </div>
            </div>
          </div>

          <div
            className="card-box"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              borderColor: 'rgba(225, 29, 72, 0.28)',
              background: 'rgba(225, 29, 72, 0.06)',
            }}
          >
            <div>
              <div style={{ fontWeight: 800, fontSize: 14, color: 'var(--text-main)' }}>
                Akkauntdan chiqish
              </div>
              <div className="page-subtitle">Ustoz: {teacher.name}</div>
            </div>
            <button
              type="button"
              id="btnSettingsLogout"
              onClick={handleSystemLogout}
              className="btn btn-red"
            >
              <LogOut size={16} />
              <span>Tizimdan chiqish</span>
            </button>
          </div>
        </div>
      );
    } else if (type === 'teacherMetrics') {
      const board = Array.isArray(rankingData?.leaderboard) ? rankingData.leaderboard : [];
      const t =
        board.find((x) => x.name === payload.teacherName) ||
        board[0] || {
          name: payload.teacherName || teacher.name,
          isMe: true,
          score: 0,
          retention: 0,
          students: 0,
        };
      const scoreVal = Number(t.score || 0);
      const retVal = Number(t.retention || 0);
      title = `${t.isMe ? teacher.name : t.name} — Ko'rsatkichlar • ${scoreVal}%`;
      body = (
        <div className="skill-bars-list">
          {[
            { label: "1. Umumiy KPI ko'rsatkichi", val: scoreVal, color: '#059669' },
            { label: "2. O'quvchilarni guruhda saqlab qolish", val: retVal, color: '#059669' },
            { label: "3. O'rtacha o'zlashtirish", val: Number(rankingData?.avgStudentScore || 0), color: '#4F46E5' },
          ].map((m) => (
            <div key={m.label}>
              <div className="skill-bar-top">
                <span>{m.label}</span>
                <strong>{m.val}%</strong>
              </div>
              <div className="skill-bar-track">
                <div className="skill-bar-fill" style={{ width: `${Math.min(100, m.val)}%`, background: m.color }} />
              </div>
            </div>
          ))}
        </div>
      );
    } else if (type === 'imagePreview') {
      const previewTitle = payload.title || 'Rasm';
      const previewSrc = payload.src || '';
      return (
        <div
          className="fixed inset-0 z-[12500] flex flex-col items-center justify-center bg-[#090D16]/95 p-4"
          onClick={closeModal}
          role="dialog"
          aria-modal="true"
          aria-label={previewTitle}
        >
          <div
            className="mb-3 flex w-full max-w-5xl items-center justify-between gap-3 text-white"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="truncate text-sm font-semibold">{previewTitle}</div>
            <div className="flex items-center gap-2 shrink-0">
              {previewSrc ? (
                <a
                  href={previewSrc}
                  download={previewTitle}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-white/15 px-3 text-xs font-semibold text-white hover:bg-white/25 transition"
                >
                  Yuklab olish
                </a>
              ) : null}
              <button
                type="button"
                onClick={closeModal}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-white/15 text-white hover:bg-white/25 transition cursor-pointer"
                aria-label="Yopish"
              >
                <X size={18} />
              </button>
            </div>
          </div>
          <img
            src={previewSrc}
            alt={previewTitle}
            onClick={(e) => e.stopPropagation()}
            style={{
              maxWidth: '94vw',
              maxHeight: '84vh',
              borderRadius: 12,
              objectFit: 'contain',
              background: '#000',
            }}
          />
        </div>
      );
    }

    if (type === 'logoutConfirm') {
      return (
        <div
          className="overlay-backdrop open"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeModal();
          }}
        >
          <div
            className="modal-window"
            id="logoutConfirmModal"
            style={{ maxWidth: 420, padding: '28px 24px 24px' }}
          >
            <h2
              style={{
                fontSize: 20,
                fontWeight: 800,
                color: 'var(--text-main)',
                textAlign: 'center',
                lineHeight: 1.35,
                margin: '0 0 22px',
              }}
            >
              Siz tizimdan chiqishni tasdiqlaysizmi?
            </h2>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <button
                type="button"
                id="btnLogoutCancel"
                className="btn btn-outline"
                onClick={closeModal}
                style={{ justifyContent: 'center', padding: '11px 16px' }}
              >
                Yo'q
              </button>
              <button
                type="button"
                id="btnLogoutConfirm"
                className="btn btn-red"
                onClick={handleSystemLogout}
                style={{ justifyContent: 'center', padding: '11px 16px' }}
              >
                Tasdiqlayman
              </button>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div
        className="overlay-backdrop open"
        onClick={(e) => {
          if (e.target === e.currentTarget) closeModal();
        }}
      >
        <div className="modal-window">
          <div className="modal-header">
            <h3 style={{ fontSize: 16, fontWeight: 800 }}>{title}</h3>
            <button type="button" className="icon-action-btn" onClick={closeModal} style={{ width: 34, height: 34 }}>
              ✕
            </button>
          </div>
          <div className="modal-body">{body}</div>
        </div>
      </div>
    );
  }

  function UniversalDrawer() {
    const { type, payload } = drawerState;
    const [miniMessages, setMiniMessages] = useState([]);
    const [miniInput, setMiniInput] = useState('');
    const [notifFilter, setNotifFilter] = useState('all'); // 'all' | 'unread' | 'lesson' | 'finance'
    const chatBoxRef = useRef(null);

    // Interactive Aloqa state inside studentProfile drawer
    const [aloqaActionTarget, setAloqaActionTarget] = useState(null); // 'fatherPhone' | 'motherPhone' | 'parentTg' | 'phone' | null
    const [aloqaDotsOpen, setAloqaDotsOpen] = useState(false);
    const [aloqaEditField, setAloqaEditField] = useState(null);
    const [aloqaEditValue, setAloqaEditValue] = useState('');
    const [aloqaConfirmOpen, setAloqaConfirmOpen] = useState(false);
    const [isSavingAloqa, setIsSavingAloqa] = useState(false);

    useEffect(() => {
      setAloqaActionTarget(null);
      setAloqaDotsOpen(false);
      setAloqaEditField(null);
      setAloqaEditValue('');
      setAloqaConfirmOpen(false);
      setIsSavingAloqa(false);
      setNotifFilter('all');
    }, [type, payload?.studentId]);

    useEffect(() => {
      if (type === 'miniChat') {
        setMiniMessages([]);
      }
    }, [type, payload, students, teacher.name]);

    useEffect(() => {
      if (chatBoxRef.current) {
        chatBoxRef.current.scrollTop = chatBoxRef.current.scrollHeight;
      }
    }, [miniMessages]);

    let title = 'Tafsilotlar';
    let body = null;

    if (type === 'studentProfile') {
      const s = students.find((x) => x.id === payload.studentId) || students[0];
      if (s) {
        const gObj = groups.find((g) => g.id === s.group) || groups[0];
        const contacts = getStudentParentContacts(s);
        const tgUrl = formatTelegramUrl(contacts.parentTg);
        const tgHandle = formatTelegramHandle(contacts.parentTg);
        const debtor = isStudentDebtor(s);
        const attLabels = {
          present: 'Keldi',
          late: 'Kechikdi',
          absent: 'Kelmadi',
          excused: 'Sababli',
        };

        const aloqaFieldLabels = {
          fatherName: 'Otasi ismi',
          fatherPhone: 'Otasi raqami',
          motherName: 'Onasi ismi',
          motherPhone: 'Onasi raqami',
          parentTg: 'Telegram',
          phone: "O'quvchi raqami",
        };

        const beginInlineAloqaEdit = (fldKey) => {
          const initialMap = {
            fatherName: contacts.fatherName !== 'Kiritilmagan' ? contacts.fatherName : '',
            fatherPhone: contacts.fatherPhone || '+998 ',
            motherName: contacts.motherName !== 'Kiritilmagan' ? contacts.motherName : '',
            motherPhone: contacts.motherPhone || '+998 ',
            parentTg: contacts.parentTg || '@',
            phone: s.phone || '+998 ',
          };
          setAloqaDotsOpen(false);
          setAloqaActionTarget(null);
          setAloqaEditField(fldKey);
          setAloqaEditValue(initialMap[fldKey] || '');
          setAloqaConfirmOpen(false);
        };

        const copyAloqaToClipboard = (val) => {
          const clean = (val || '').trim();
          if (!clean) return;
          if (navigator?.clipboard?.writeText) {
            navigator.clipboard.writeText(clean).catch(() => { });
          }
          showToast(`Nusxa olindi: ${clean}`);
        };

        const renderAloqaInteractiveItem = ({
          fieldKey,
          triggerId,
          rowLabel,
          displayText,
          emptyText,
          isTelegram = false,
        }) => {
          const hasValue = Boolean(displayText && displayText.trim());
          const isPopoverOpen = aloqaActionTarget === fieldKey;
          const cleanTelHref = hasValue && !isTelegram ? `tel:${displayText.replace(/\s+/g, '')}` : '';

          return (
            <div className="aloqa-number-card" key={fieldKey}>
              <div className={`aloqa-number-row-btn ${isPopoverOpen ? 'is-open' : ''}`}>
                <button
                  type="button"
                  id={triggerId}
                  className="aloqa-number-copy-area"
                  onClick={() => {
                    if (hasValue) {
                      copyAloqaToClipboard(displayText);
                    } else {
                      beginInlineAloqaEdit(fieldKey);
                    }
                  }}
                  title={hasValue ? 'Nusxa olish uchun bosing' : 'Kiritish uchun bosing'}
                >
                  <span className={`aloqa-number-icon ${isTelegram ? 'is-tg' : ''}`}>
                    {isTelegram ? <Send size={15} strokeWidth={2.2} /> : <Phone size={15} strokeWidth={2.2} />}
                  </span>
                  <div className="aloqa-number-texts">
                    <span className="aloqa-number-label">{rowLabel}</span>
                    <strong className={`aloqa-number-val ${isTelegram ? 'is-tg' : ''} ${!hasValue ? 'is-empty' : ''}`}>
                      {hasValue ? displayText : emptyText}
                    </strong>
                  </div>
                </button>

                <button
                  type="button"
                  id={`${triggerId}-dots`}
                  className={`aloqa-number-dots ${isPopoverOpen ? 'active' : ''}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setAloqaDotsOpen(false);
                    setAloqaActionTarget((prev) => (prev === fieldKey ? null : fieldKey));
                  }}
                  title="O'zgartirish yoki telefon qilish"
                  aria-label={`${rowLabel} amallari`}
                >
                  <MoreHorizontal size={17} strokeWidth={2.2} />
                </button>
              </div>

              {isPopoverOpen && (
                <div className="aloqa-action-popover" id={`aloqa-popover-${fieldKey}`}>
                  <button
                    type="button"
                    id={`aloqa-opt-edit-${fieldKey}`}
                    className="aloqa-action-btn is-edit"
                    onClick={() => beginInlineAloqaEdit(fieldKey)}
                  >
                    <Pencil size={14} strokeWidth={2.2} />
                    <span>O'zgartirish</span>
                  </button>

                  {isTelegram ? (
                    tgUrl ? (
                      <a
                        id={`aloqa-opt-open-${fieldKey}`}
                        href={tgUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="aloqa-action-btn is-call"
                        onClick={() => setAloqaActionTarget(null)}
                      >
                        <Send size={14} strokeWidth={2.2} />
                        <span>Telegramga o'tish</span>
                      </a>
                    ) : (
                      <span className="aloqa-action-btn is-disabled">
                        <Send size={14} strokeWidth={2.2} />
                        <span>Telegramga o'tish</span>
                      </span>
                    )
                  ) : hasValue ? (
                    <a
                      id={`aloqa-opt-call-${fieldKey}`}
                      href={cleanTelHref}
                      className="aloqa-action-btn is-call"
                      onClick={() => setAloqaActionTarget(null)}
                    >
                      <Phone size={14} strokeWidth={2.2} />
                      <span>Telefon qilish</span>
                    </a>
                  ) : (
                    <span className="aloqa-action-btn is-disabled">
                      <Phone size={14} strokeWidth={2.2} />
                      <span>Telefon qilish</span>
                    </span>
                  )}
                </div>
              )}
            </div>
          );
        };

        title = `${s.name} — O'quvchi profili`;
        body = (
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 14, paddingBottom: 14, borderBottom: '1px solid var(--border)' }}>
              <UserAvatar src={s.avatar} name={s.name} size={60} radius={14} />
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <span>{s.name}</span>
                  <VerifiedBadge verified={Boolean(s.isVerifiedStudent)} reason={s.verifiedBadgeReason} size={17} />
                </div>
                <div className="page-subtitle" style={{ marginTop: 2 }}>
                  Guruh: <strong>{gObj?.name || s.group}</strong> • Natija: <strong>{s.rating}%</strong>
                </div>
                {s.phone && (
                  <button
                    type="button"
                    onClick={() => copyAloqaToClipboard(s.phone)}
                    style={{
                      marginTop: 5,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      padding: '3px 9px',
                      borderRadius: 8,
                      background: 'var(--bg-subtle)',
                      border: '1px solid var(--border)',
                      color: 'var(--text-main)',
                      fontSize: 12.5,
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                    title="Nusxa olish uchun bosing"
                  >
                    <Phone size={12} />
                    <span>{s.phone}</span>
                  </button>
                )}
                <div style={{ marginTop: 6, display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  <span className={`fin-capsule ${!debtor ? 'fin-paid' : s.finance === 'black' ? 'fin-unpaid' : 'fin-pending'}`}>
                    {!debtor ? "To'langan" : 'Qarzdor'} • {formatMoney(s.price)}
                  </span>
                  <span className={`fin-capsule ${s.hwDone ? 'fin-paid' : 'fin-unpaid'}`}>
                    {s.hwDone ? 'Vazifa bajarilgan' : "O'tmagan / Topshirmagan"}
                  </span>
                </div>
              </div>
            </div>

            <div className="card-box" style={{ marginTop: 12, padding: '12px 14px', background: 'var(--bg-subtle)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <span style={{ fontWeight: 700, fontSize: 13.5, color: 'var(--text-main)' }}>
                  Davomat tarixi
                </span>
                <span style={{ fontSize: 12, color: 'var(--text-secondary)', fontWeight: 600 }}>
                  Qo&apos;shilgan: {s.joinedAt ? String(s.joinedAt).slice(0, 10) : '—'}
                </span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 8, textAlign: 'center' }}>
                <div style={{ padding: '7px 4px', borderRadius: 8, background: 'var(--bg-card)', border: '1px solid var(--border)' }}>
                  <div style={{ fontSize: 14, fontWeight: 800, color: '#15803d' }}>{Number(s.presentCount ?? 0)}</div>
                  <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Keldi</div>
                </div>
                <div style={{ padding: '7px 4px', borderRadius: 8, background: 'var(--bg-card)', border: '1px solid var(--border)' }}>
                  <div style={{ fontSize: 14, fontWeight: 800, color: 'var(--text-main)' }}>{Number(s.absentCount ?? 0)}</div>
                  <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Kelmadi</div>
                </div>
                <div style={{ padding: '7px 4px', borderRadius: 8, background: 'var(--bg-card)', border: '1px solid var(--border)' }}>
                  <div style={{ fontSize: 14, fontWeight: 800, color: '#b45309' }}>{Number(s.excusedCount ?? 0)}</div>
                  <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Sababli</div>
                </div>
                <div style={{ padding: '7px 4px', borderRadius: 8, background: 'var(--bg-card)', border: '1px solid var(--border)' }}>
                  <div style={{ fontSize: 14, fontWeight: 800, color: '#dc2626' }}>{Number(s.unexcusedCount ?? 0)}</div>
                  <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Besabab</div>
                </div>
              </div>
              {(s.xavfReasons?.length > 0 || s.nazoratReasons?.length > 0) && (
                <div style={{ marginTop: 8, fontSize: 12, color: '#b45309', lineHeight: 1.4 }}>
                  {[...(s.xavfReasons || []), ...(s.nazoratReasons || [])].join(' • ')}
                </div>
              )}
            </div>

            <div id="drawerAloqaCard" className="card-box aloqa-card" style={{ marginTop: 14, background: 'var(--bg-subtle)' }}>
              <div className="aloqa-card-header">
                <div style={{ fontWeight: 800, fontSize: 15, color: 'var(--text-main)' }}>Aloqa</div>
              </div>

              {aloqaEditField && (
                <div className="aloqa-inline-editor" id="aloqa-inline-editor">
                  {!aloqaConfirmOpen ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!aloqaEditValue.trim()) return;
                        setAloqaConfirmOpen(true);
                      }}
                      style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
                    >
                      <label style={{ fontWeight: 700, fontSize: 13, color: 'var(--text-main)' }}>
                        {aloqaFieldLabels[aloqaEditField]}:
                      </label>
                      <input
                        type="text"
                        id="inputAloqaInlineField"
                        autoFocus
                        value={aloqaEditValue}
                        onChange={(e) => setAloqaEditValue(e.target.value)}
                        placeholder={
                          aloqaEditField === 'parentTg'
                            ? '@username'
                            : aloqaEditField.includes('Name')
                              ? 'Ism familiya...'
                              : '+998 90 123 45 67'
                        }
                        className="aloqa-inline-input"
                      />
                      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                        <button
                          type="button"
                          id="btnAloqaInlineCancel"
                          className="btn btn-outline btn-sm"
                          onClick={() => {
                            setAloqaEditField(null);
                            setAloqaConfirmOpen(false);
                          }}
                        >
                          Bekor qilish
                        </button>
                        <button type="submit" id="btnAloqaSaveStep" className="btn btn-indigo btn-sm">
                          Saqlash
                        </button>
                      </div>
                    </form>
                  ) : (
                    <div className="aloqa-confirm-box" id="aloqa-confirm-box">
                      <div className="aloqa-new-val-badge" id="aloqaConfirmNewValue">
                        {aloqaEditField === 'parentTg'
                          ? formatTelegramHandle(aloqaEditValue) || aloqaEditValue.trim()
                          : aloqaEditValue.trim()}
                      </div>
                      <div className="aloqa-confirm-question">
                        O'zgartirishni tasdiqlaysizmi?
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                        <button
                          type="button"
                          id="btnAloqaConfirmNo"
                          className="btn btn-outline btn-sm"
                          onClick={() => setAloqaConfirmOpen(false)}
                        >
                          Yo'q
                        </button>
                        <button
                          type="button"
                          id="btnAloqaConfirmYes"
                          className="btn btn-indigo btn-sm"
                          disabled={isSavingAloqa}
                          onClick={async () => {
                            setIsSavingAloqa(true);
                            try {
                              const payloadKey =
                                aloqaEditField === 'parentTg'
                                  ? 'parentTelegram'
                                  : aloqaEditField;
                              await updateStudentContact(s.id, {
                                [payloadKey]: aloqaEditValue.trim(),
                              });
                              setAloqaEditField(null);
                              setAloqaConfirmOpen(false);
                            } finally {
                              setIsSavingAloqa(false);
                            }
                          }}
                        >
                          {isSavingAloqa ? 'Saqlanmoqda...' : 'Tasdiqlash'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div className="aloqa-parents-and-numbers">
                <div className="aloqa-parents-top-grid">
                  <div className="aloqa-parent-name-box">
                    <div className="aloqa-parent-name-top">
                      <span className="page-subtitle">Otasi</span>
                      <button
                        type="button"
                        id="aloqa-edit-father-name"
                        className="aloqa-parent-edit-icon"
                        onClick={() => beginInlineAloqaEdit('fatherName')}
                        title="Otasi ismini o'zgartirish"
                      >
                        <Pencil size={12} />
                      </button>
                    </div>
                    <strong className="aloqa-parent-name">{contacts.fatherName}</strong>
                  </div>

                  <div className="aloqa-parent-name-box">
                    <div className="aloqa-parent-name-top">
                      <span className="page-subtitle">Onasi</span>
                      <button
                        type="button"
                        id="aloqa-edit-mother-name"
                        className="aloqa-parent-edit-icon"
                        onClick={() => beginInlineAloqaEdit('motherName')}
                        title="Onasi ismini o'zgartirish"
                      >
                        <Pencil size={12} />
                      </button>
                    </div>
                    <strong className="aloqa-parent-name">{contacts.motherName}</strong>
                  </div>
                </div>

                <div className="aloqa-numbers-stack">
                  {renderAloqaInteractiveItem({
                    fieldKey: 'fatherPhone',
                    triggerId: 'aloqa-father-phone',
                    rowLabel: 'Otasi raqami',
                    displayText: contacts.fatherPhone,
                    emptyText: 'Raqam kiritilmagan',
                  })}

                  {renderAloqaInteractiveItem({
                    fieldKey: 'motherPhone',
                    triggerId: 'aloqa-mother-phone',
                    rowLabel: 'Onasi raqami',
                    displayText: contacts.motherPhone,
                    emptyText: 'Raqam kiritilmagan',
                  })}

                  {renderAloqaInteractiveItem({
                    fieldKey: 'parentTg',
                    triggerId: 'aloqa-parent-tg',
                    rowLabel: 'Telegram',
                    displayText: tgHandle,
                    emptyText: 'Telegram kiritilmagan',
                    isTelegram: true,
                  })}

                  {renderAloqaInteractiveItem({
                    fieldKey: 'phone',
                    triggerId: 'aloqa-student-phone',
                    rowLabel: "O'quvchi raqami",
                    displayText: s.phone,
                    emptyText: 'Raqam kiritilmagan',
                  })}
                </div>
              </div>
            </div>

            <div className="card-box" style={{ marginTop: 12, background: 'var(--bg-subtle)' }}>
              <div style={{ fontWeight: 800, marginBottom: 8 }}>O'zlashtirish va davomat</div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, fontSize: 12.5 }}>
                <div>
                  <span className="page-subtitle">Natija:</span>
                  <br />
                  <strong>{s.rating}%</strong>
                </div>
                <div>
                  <span className="page-subtitle">Bugungi davomat:</span>
                  <br />
                  <strong>{attLabels[s.att || 'present'] || 'Keldi'}</strong>
                </div>
                <div>
                  <span className="page-subtitle">Uy vazifasi:</span>
                  <br />
                  <strong>{s.hwDone ? 'Bajarilgan' : 'Topshirmagan'}</strong>
                </div>
                <div>
                  <span className="page-subtitle">Bonus tangalar:</span>
                  <br />
                  <strong>{s.coins || 0} ta</strong>
                </div>
                {s.weak && (
                  <div style={{ gridColumn: '1 / -1' }}>
                    <span className="page-subtitle">E'tibor / Tavsiya:</span>
                    <br />
                    <strong>{s.weak}</strong>
                  </div>
                )}
              </div>
            </div>

            <div className="card-box" style={{ marginTop: 12, background: 'var(--bg-subtle)' }}>
              <div style={{ fontWeight: 800, marginBottom: 8 }}>Guruh va to'lov</div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, fontSize: 12.5 }}>
                <div>
                  <span className="page-subtitle">Guruh va Vaqt:</span>
                  <br />
                  <strong>
                    {gObj?.time || ''} • {gObj?.name || s.group}
                  </strong>
                </div>
                <div>
                  <span className="page-subtitle">Hafta kunlari:</span>
                  <br />
                  <strong>{gObj?.daysUz || '—'}</strong>
                </div>
                <div>
                  <span className="page-subtitle">Oxirgi to'lov:</span>
                  <br />
                  <strong>{s.lastPaid}</strong>
                </div>
                <div>
                  <span className="page-subtitle">Keyingi muddat:</span>
                  <br />
                  <strong>{s.nextPaid}</strong>
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 16 }}>
              <button
                type="button"
                className="btn btn-indigo btn-sm"
                onClick={() => {
                  closeDrawer();
                  openMiniChatDrawer(s.id);
                }}
              >
                Xabar yozish
              </button>
              {debtor && (
                <button
                  type="button"
                  id={`btn-accept-payment-${s.id}`}
                  className="btn btn-green btn-sm"
                  onClick={() => {
                    closeDrawer();
                    openDebtorActionModal(s.id, 'addPayment');
                  }}
                >
                  To'lov qo'shish
                </button>
              )}
              {debtor && (
                <button
                  type="button"
                  className="btn btn-red btn-sm"
                  onClick={() => {
                    closeDrawer();
                    sendReceptionGateNotification(s.id);
                  }}
                >
                  Qabulxonaga yuborish
                </button>
              )}
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => {
                  closeDrawer();
                  openSupportBookingModal(s.id);
                }}
              >
                Supportga yozish
              </button>
              {!s.isVerifiedStudent && s.uuid && (
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
                  onClick={() => {
                    closeDrawer();
                    setBadgeNominationTarget({ uuid: s.uuid, name: s.name });
                  }}
                >
                  <BadgeCheck size={14} style={{ color: 'var(--accent-primary)' }} />
                  <span>Galochkaga ariza</span>
                </button>
              )}
            </div>
          </div>
        );
      }
    } else if (type === 'miniChat') {
      const s = students.find((x) => x.id === payload.targetId);
      const grpObj = s ? groups.find((g) => g.id === s.group) : null;
      const titleName = payload.customTitle || (s ? s.name : payload.targetId);
      const subRole =
        payload.customRole ||
        (s ? `${s.group} • ${grpObj?.level || 'Pre-Intermediate'} (${s.rating}%)` : 'Markaz xodimi');
      title = titleName;

      const appendMsg = (txt) => {
        if (!txt.trim()) return;
        const cleanTxt = txt.trim();
        setMiniMessages((prev) => [
          ...prev,
          { mine: true, sender: teacher.name, time: getNowTimeStr(), text: cleanTxt },
        ]);
        if (sendMessageToChat && payload?.targetId) {
          sendMessageToChat(payload.targetId, {
            sender: teacher.name,
            role: 'Asosiy Ustoz',
            roleCls: 'rt-main',
            mine: true,
            date: 'Bugun',
            time: getNowTimeStr(),
            text: cleanTxt,
          });
        }
      };

      const quickTemplates = [
        "Bugungi uy vazifasini o'z vaqtida yuboring",
        "Ertaga qo'shimcha ko'mak darsiga keling",
        'Barakalla, bugungi darsda faol qatnashdingiz!',
      ];

      body = (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, height: '100%' }}>
          {/* Messenger Contact Header Card */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              padding: '10px 12px',
              borderRadius: 12,
              background: 'var(--bg-subtle)',
              border: '1px solid var(--border)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
              <div style={{ position: 'relative', flexShrink: 0 }}>
                <UserAvatar src={s?.avatar || ''} name={titleName} size={42} />
                <span
                  style={{
                    position: 'absolute',
                    right: 0,
                    bottom: 0,
                    width: 11,
                    height: 11,
                    borderRadius: '50%',
                    background: s?.online ? '#10B981' : '#94A3B8',
                    border: '2px solid var(--bg-card)',
                  }}
                />
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 800, fontSize: 14, color: 'var(--text-main)' }}>
                  {titleName}
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', fontWeight: 600 }}>
                  {subRole} • {s?.online ? 'Hozir onlayn' : s?.lastSeen || 'Oflayn'}
                </div>
              </div>
            </div>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => {
                closeDrawer();
                openChatInMessenger(payload.targetId, payload.tabType || undefined);
              }}
              title="Asosiy Xabarlar bo'limida ochish"
            >
              <MessageSquare size={14} />
              <span>To&apos;liq chat</span>
            </button>
          </div>

          {/* Telegram/BIS Messenger Thread Box */}
          <div
            ref={chatBoxRef}
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
              minHeight: 340,
              maxHeight: 430,
              overflowY: 'auto',
              padding: '14px 12px',
              background: 'var(--bg-subtle)',
              borderRadius: 14,
              border: '1px solid var(--border)',
            }}
          >
            {miniMessages.map((m, i) => (
              <div
                key={i}
                style={{
                  alignSelf: m.mine ? 'flex-end' : 'flex-start',
                  maxWidth: '84%',
                  padding: '10px 13px',
                  borderRadius: m.mine ? '16px 16px 4px 16px' : '16px 16px 16px 4px',
                  background: m.mine ? 'var(--indigo-600)' : 'var(--bg-card)',
                  color: m.mine ? '#FFFFFF' : 'var(--text-main)',
                  border: m.mine ? 'none' : '1px solid var(--border)',
                  boxShadow: '0 2px 6px rgba(15, 23, 42, 0.06)',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 10,
                    fontSize: 11,
                    fontWeight: 700,
                    color: m.mine ? 'rgba(255,255,255,0.85)' : 'var(--indigo-600)',
                    marginBottom: 4,
                  }}
                >
                  <span>{m.sender}</span>
                  <span>{m.time}</span>
                </div>
                <div style={{ fontSize: 13.5, lineHeight: 1.45 }}>{m.text}</div>
              </div>
            ))}
          </div>

          {/* Quick Teacher Reply Chips */}
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {quickTemplates.map((tpl) => (
              <button
                key={tpl}
                type="button"
                onClick={() => appendMsg(tpl)}
                style={{
                  padding: '5px 10px',
                  borderRadius: 99,
                  fontSize: 11.5,
                  fontWeight: 700,
                  background: 'var(--bg-subtle)',
                  border: '1px solid var(--border)',
                  color: 'var(--text-secondary)',
                  cursor: 'pointer',
                }}
              >
                + {tpl}
              </button>
            ))}
          </div>

          {/* Sleek Composer Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!miniInput.trim()) return;
              appendMsg(miniInput);
              setMiniInput('');
            }}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              padding: '6px 8px 6px 14px',
              borderRadius: 99,
              background: 'var(--bg-subtle)',
              border: '1.5px solid var(--border)',
            }}
          >
            <input
              type="text"
              value={miniInput}
              onChange={(e) => setMiniInput(e.target.value)}
              placeholder={`${titleName}ga xabar yozing...`}
              style={{
                flex: 1,
                border: 'none',
                background: 'transparent',
                color: 'var(--text-main)',
                fontSize: 13.5,
                fontWeight: 600,
                outline: 'none',
              }}
            />
            <button
              type="submit"
              className="btn btn-indigo btn-sm"
              style={{ borderRadius: 99, padding: '8px 14px' }}
            >
              <Send size={14} />
              <span>Yuborish</span>
            </button>
          </form>
        </div>
      );
    } else if (type === 'notifications') {
      const resolveCategory = (n) => {
        const raw = `${n?.category || ''} ${n?.tag || ''} ${n?.name || ''}`.toLowerCase();
        if (raw.includes('davomat') || raw.includes('attendance') || raw.includes('kelmagan')) return 'attendance';
        if (raw.includes('vazifa') || raw.includes('homework') || raw.includes('topshiriq')) return 'homework';
        if (raw.includes('tolov') || raw.includes("to'lov") || raw.includes('qarz') || raw.includes('finance') || raw.includes('payment')) return 'finance';
        if (raw.includes('qabul') || raw.includes('reception') || raw.includes('eshik') || raw.includes('gate')) return 'reception';
        if (raw.includes('dars') || raw.includes('lesson') || raw.includes('jonli') || raw.includes('avto')) return 'lesson';
        return n?.category || 'lesson';
      };

      const allNotifs = (Array.isArray(notifications) ? notifications : []).map((n) => ({
        ...n,
        resolvedCategory: resolveCategory(n),
      }));
      const unreadCount = allNotifs.filter((n) => !n.read).length;
      const readCount = allNotifs.length - unreadCount;
      const lessonNotifsCount = allNotifs.filter((n) => n.resolvedCategory === 'lesson').length;
      const attendanceNotifsCount = allNotifs.filter((n) => n.resolvedCategory === 'attendance').length;
      const homeworkNotifsCount = allNotifs.filter((n) => n.resolvedCategory === 'homework').length;
      const financeNotifsCount = allNotifs.filter(
        (n) => n.resolvedCategory === 'finance' || n.resolvedCategory === 'reception'
      ).length;

      const filteredNotifs = allNotifs.filter((n) => {
        if (notifFilter === 'unread') return !n.read;
        if (notifFilter === 'lesson') return n.resolvedCategory === 'lesson';
        if (notifFilter === 'attendance') return n.resolvedCategory === 'attendance';
        if (notifFilter === 'homework') return n.resolvedCategory === 'homework';
        if (notifFilter === 'finance') {
          return n.resolvedCategory === 'finance' || n.resolvedCategory === 'reception';
        }
        return true;
      });

      const renderNotifIcon = (n) => {
        if (n.avatar && String(n.avatar).startsWith('http')) {
          return (
            <img
              src={n.avatar}
              alt={n.name || 'Bildirishnoma'}
              style={{ width: 40, height: 40, borderRadius: 11, objectFit: 'cover', flexShrink: 0 }}
            />
          );
        }
        const cat = n.category || 'general';
        let IconComp = Bell;
        let bg = 'rgba(79, 70, 229, 0.12)';
        let fg = '#4F46E5';
        if (cat === 'lesson') {
          IconComp = CalendarClock;
          bg = 'rgba(79, 70, 229, 0.12)';
          fg = '#4F46E5';
        } else if (cat === 'finance') {
          IconComp = Wallet;
          bg = 'rgba(220, 38, 38, 0.12)';
          fg = '#DC2626';
        } else if (cat === 'reception') {
          IconComp = ShieldAlert;
          bg = 'rgba(217, 119, 6, 0.12)';
          fg = '#D97706';
        } else if (cat === 'attendance') {
          IconComp = UserCheck;
          bg = 'rgba(5, 150, 105, 0.12)';
          fg = '#059669';
        }
        return (
          <div
            style={{
              width: 40,
              height: 40,
              borderRadius: 11,
              background: bg,
              color: fg,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <IconComp size={19} strokeWidth={2.2} />
          </div>
        );
      };

      title = unreadCount > 0 ? `Bildirishnomalar (${unreadCount})` : 'Bildirishnomalar';
      body = (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {/* Top summary & bulk actions */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              flexWrap: 'wrap',
              padding: '12px 14px',
              borderRadius: 12,
              background: 'var(--bg-subtle)',
              border: '1px solid var(--border)',
            }}
          >
            <div>
              <strong style={{ fontSize: 13.5, color: 'var(--text-main)' }}>
                {unreadCount > 0 ? `${unreadCount} ta o'qilmagan` : "Barcha xabarnomalar o'qilgan"}
              </strong>
              <div className="page-subtitle" style={{ fontSize: 12 }}>
                Jami {allNotifs.length} ta xabarnoma
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              {unreadCount > 0 && (
                <button
                  type="button"
                  id="btnMarkAllNotifsRead"
                  className="btn btn-indigo btn-sm"
                  onClick={markAllNotificationsRead}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
                >
                  <CheckCheck size={14} />
                  <span>Barchasini o&apos;qildi</span>
                </button>
              )}
              {readCount > 0 && (
                <button
                  type="button"
                  id="btnClearReadNotifs"
                  className="btn btn-outline btn-sm"
                  onClick={clearReadNotifications}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
                >
                  <Trash2 size={13} />
                  <span>Tozalash</span>
                </button>
              )}
            </div>
          </div>

          {/* Inline Notification Lead-Time & Alert Settings */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              flexWrap: 'wrap',
              padding: '9px 12px',
              borderRadius: 10,
              background: 'var(--bg-card)',
              border: '1px solid var(--border)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12.5, fontWeight: 700, color: 'var(--text-main)' }}>
              <BellRing size={14} style={{ color: teacher.notificationsEnabled ? '#16A34A' : 'var(--text-muted)' }} />
              <span>Darsdan oldin ogohlantirish:</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
              {[5, 10, 15].map((mins) => {
                const isSelected = Boolean(teacher.notificationsEnabled) && Number(teacher.notifyBeforeMinutes || teacher.notifyBeforeMin || 10) === mins;
                return (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => enableLessonNotifications(mins)}
                    style={{
                      padding: '4px 9px',
                      borderRadius: 7,
                      border: isSelected ? '1px solid #4F46E5' : '1px solid var(--border)',
                      background: isSelected ? '#4F46E5' : 'var(--bg-subtle)',
                      color: isSelected ? '#FFFFFF' : 'var(--text-secondary)',
                      fontSize: 11.5,
                      fontWeight: 700,
                      cursor: 'pointer',
                      fontVariantNumeric: 'tabular-nums',
                    }}
                  >
                    {mins} daq
                  </button>
                );
              })}
            </div>
          </div>

          {/* Segmented filter tabs */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            {[
              { id: 'all', label: 'Barchasi', cnt: allNotifs.length },
              { id: 'unread', label: "O'qilmagan", cnt: unreadCount },
              { id: 'lesson', label: 'Darslar', cnt: lessonNotifsCount },
              { id: 'attendance', label: 'Davomat', cnt: attendanceNotifsCount },
              { id: 'homework', label: 'Uyga vazifa', cnt: homeworkNotifsCount },
              { id: 'finance', label: "Qabulxona / To'lov", cnt: financeNotifsCount },
            ].map((tab) => {
              const active = notifFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  id={`notif-filter-${tab.id}`}
                  onClick={() => setNotifFilter(tab.id)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    padding: '6px 11px',
                    borderRadius: 9,
                    border: active ? '1px solid #4F46E5' : '1px solid var(--border)',
                    background: active ? '#4F46E5' : 'var(--bg-card)',
                    color: active ? '#FFFFFF' : 'var(--text-secondary)',
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  <span>{tab.label}</span>
                  <span style={{ opacity: 0.85, fontVariantNumeric: 'tabular-nums' }}>({tab.cnt})</span>
                </button>
              );
            })}
          </div>

          {/* Notifications list */}
          {filteredNotifs.length === 0 ? (
            <div
              style={{
                padding: '32px 16px',
                borderRadius: 12,
                border: '1px dashed var(--border)',
                textAlign: 'center',
                color: 'var(--text-muted)',
                fontSize: 13.5,
                fontWeight: 600,
              }}
            >
              Ushbu bo&apos;limda bildirishnomalar yo&apos;q.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {filteredNotifs.map((n) => {
                const resolvedGroupCode = n.groupCode || (groups[0]?.id || '');
                const hasStudent = Boolean(n.studentId && students.some((s) => s.id === n.studentId));
                return (
                  <div
                    key={n.id}
                    className={`notif-modern-card ${n.read ? '' : 'unread'}`}
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      if (!n.read) markNotificationRead(n.id);
                      closeDrawer();
                      const rawUrl = String(n.actionUrl || '');
                      if (rawUrl.includes('chat=')) {
                        try {
                          const parsed = new URL(rawUrl, window.location.origin);
                          const cId = parsed.searchParams.get('chat');
                          const cTab = parsed.searchParams.get('tab') || undefined;
                          if (cId) {
                            openChatInMessenger(cId, cTab);
                            return;
                          }
                        } catch {}
                      }
                      if (hasStudent) {
                        openChatInMessenger(n.studentId, 'direct');
                      } else if (n.groupCode) {
                        openChatInMessenger(n.groupCode, 'channels');
                      } else if (rawUrl && rawUrl.startsWith('/')) {
                        window.location.assign(rawUrl);
                      } else if (resolvedGroupCode) {
                        jumpToJournalGroup(resolvedGroupCode);
                      }
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: 12,
                      padding: '12px 13px',
                      borderRadius: 12,
                      cursor: 'pointer',
                      border: n.read ? '1px solid var(--border)' : `1px solid ${n.tagColor || '#4F46E5'}44`,
                      borderLeft: n.read ? '1px solid var(--border)' : `3.5px solid ${n.tagColor || '#4F46E5'}`,
                      background: n.read ? 'var(--bg-card)' : 'var(--bg-subtle)',
                    }}
                  >
                    {renderNotifIcon(n)}
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                          {!n.read && (
                            <span
                              style={{
                                width: 7,
                                height: 7,
                                borderRadius: 99,
                                background: n.tagColor || '#DC2626',
                                flexShrink: 0,
                              }}
                            />
                          )}
                          <strong style={{ fontSize: 13.5, color: 'var(--text-main)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {n.name || 'Bildirishnoma'}
                          </strong>
                        </div>
                        <span style={{ fontSize: 11.5, color: 'var(--text-muted)', fontWeight: 600, flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}>
                          {n.time}
                        </span>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, margin: '4px 0 6px', flexWrap: 'wrap' }}>
                        <span
                          style={{
                            fontSize: 10.5,
                            fontWeight: 800,
                            padding: '2px 7px',
                            borderRadius: 5,
                            background: 'var(--bg-card)',
                            border: '1px solid var(--border)',
                            color: n.tagColor || '#4F46E5',
                          }}
                        >
                          {n.tag || 'Xabarnoma'}
                        </span>
                        {n.groupCode && (
                          <span style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text-secondary)' }}>
                            {n.groupCode}
                          </span>
                        )}
                      </div>

                      <div style={{ fontSize: 12.5, lineHeight: 1.48, color: 'var(--text-secondary)' }}>
                        {n.text}
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 9, flexWrap: 'wrap' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          {resolvedGroupCode && (
                            <button
                              type="button"
                              className="notif-btn-mini primary dark:bg-indigo-500/20 dark:text-indigo-200 dark:border dark:border-indigo-400/35 dark:hover:bg-indigo-600 dark:hover:text-white"
                              onClick={() => {
                                if (!n.read) markNotificationRead(n.id);
                                closeDrawer();
                                jumpToJournalGroup(resolvedGroupCode);
                              }}
                            >
                              Jurnalga o&apos;tish
                            </button>
                          )}
                          {(hasStudent || n.groupCode) && (
                            <button
                              type="button"
                              className="notif-btn-mini ghost dark:bg-slate-800/90 dark:text-slate-200 dark:border dark:border-slate-700 dark:hover:bg-slate-700 dark:hover:text-white"
                              onClick={() => {
                                if (!n.read) markNotificationRead(n.id);
                                closeDrawer();
                                if (hasStudent) {
                                  openChatInMessenger(n.studentId, 'direct');
                                } else {
                                  openChatInMessenger(n.groupCode, 'channels');
                                }
                              }}
                            >
                              {hasStudent ? 'Chatda yozish' : 'Guruh chati'}
                            </button>
                          )}
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                          {!n.read && (
                            <button
                              type="button"
                              className="act-svg-btn"
                              aria-label="O'qildi deb belgilash"
                              onClick={(e) => {
                                e.stopPropagation();
                                markNotificationRead(n.id);
                              }}
                              title="O'qildi deb belgilash"
                            >
                              <Check size={14} />
                            </button>
                          )}
                          <button
                            type="button"
                            className="act-svg-btn"
                            aria-label="Bildirishnomani o'chirish"
                            onClick={(e) => {
                              e.stopPropagation();
                              deleteNotification(n.id);
                            }}
                            title="Bildirishnomani o'chirish"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      );
    }

    return (
      <div
        className="overlay-backdrop open"
        style={{ justifyContent: 'flex-end', padding: 0 }}
        onClick={(e) => {
          if (e.target === e.currentTarget) closeDrawer();
        }}
      >
        <div className="slide-drawer open">
          <div className="modal-header">
            <h3 style={{ fontSize: 18, fontWeight: 800 }}>{title}</h3>
            <button type="button" className="icon-action-btn" onClick={closeDrawer} style={{ width: 34, height: 34 }}>
              ✕
            </button>
          </div>
          <div className="modal-body">{body}</div>
        </div>
      </div>
    );
  }
}
