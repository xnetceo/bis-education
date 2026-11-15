import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { useTheme } from '../../shared/hooks/useTheme';
import { usePlatform } from './PlatformContext';
import {
  STATUS_CARDS_META,
  RANK_LIST,
  GROUP_SYLLABUS_MAP,
  LIBRARY_BOOKS_CATALOG,
  INITIAL_STUDENTS,
  UNITS_LIST,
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
} from 'lucide-react';

export default function PlatformOverlays() {
  const navigate = useNavigate();
  const { logout } = useAuth();
  const {
    teacher,
    groups,
    students,
    activeGroupId,
    setMergedUnitsText,
    setJournalOnlyNotDone,
    setStudentAttendance,
    giveCoinToStudent,
    updateStudent,
    updateStudentContact,
    recordStudentPayment,
    sendReceptionGateNotification,
    removeStudentWithUndo,
    dispatchStudentToSupport,
    bookSupportSlot,
    notifications,
    markAllNotificationsRead,
    coinsLog,
    formatMoney,
    showToast,
    jumpToJournalGroup,
    openChatInMessenger,
    sendResourceToGroupChat,
    modalState,
    closeModal,
    drawerState,
    closeDrawer,
    tvReaderModal,
    closePresentationMode,
    openStudentProfileDrawer,
    openMiniChatDrawer,
    openSupportBookingModal,
    openContactEditModal,
    openDebtorActionModal,
  } = usePlatform();

  const { theme, setTheme } = useTheme();

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') {
        if (tvReaderModal.open) closePresentationMode();
        else if (modalState) closeModal();
        else if (drawerState) closeDrawer();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modalState, drawerState, tvReaderModal.open, closeModal, closeDrawer, closePresentationMode]);

  return (
    <>
      {modalState && <UniversalModal />}
      {drawerState && <UniversalDrawer />}
      {tvReaderModal.open && <FullscreenTvReader />}
    </>
  );

  function UniversalModal() {
    const { type, payload } = modalState;
    const [statusGroupFilter, setStatusGroupFilter] = useState('all');
    const [statusSubTab, setStatusSubTab] = useState(0);
    const [customReason, setCustomReason] = useState('');
    const [newPassword, setNewPassword] = useState('');
    const [appLang, setAppLang] = useState('uz');
    const [xrayScore, setXrayScore] = useState(0);
    const [xrayHwDone, setXrayHwDone] = useState(true);

    // Contact Aloqa state inside modal (shows numbers first; clicking a number shows O'zgartirish + Telefon qilish)
    const targetStudentForContact =
      type === 'editContact' && payload?.studentId
        ? students.find((x) => x.id === payload.studentId)
        : null;
    const [modalAloqaTarget, setModalAloqaTarget] = useState(null); // 'fatherPhone' | 'motherPhone' | 'parentTg' | 'phone' | null
    const [selectedContactField, setSelectedContactField] = useState(null);
    const [fieldInputValue, setFieldInputValue] = useState('');
    const [contactConfirmOpen, setContactConfirmOpen] = useState(false);
    const [isSavingModalContact, setIsSavingModalContact] = useState(false);
    const [debtorStep, setDebtorStep] = useState('menu'); // 'menu' | 'addPayment'
    const [isSavingDebtorPayment, setIsSavingDebtorPayment] = useState(false);

    useEffect(() => {
      setStatusGroupFilter('all');
      setStatusSubTab(0);
      setIsSavingDebtorPayment(false);
      setIsSavingModalContact(false);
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
                      navigator.clipboard.writeText(s.phone).catch(() => {});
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
                      await recordStudentPayment(s.id);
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
          navigator.clipboard.writeText(clean).catch(() => {});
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
                Tanlangan filtrda o'quvchilar topilmadi.
              </div>
            )}
          </div>
        </>
      );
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
      const score = payload.score ?? s.rating;
      const seedStudent = INITIAL_STUDENTS.find((x) => x.id === s.id);
      const wrongList =
        Array.isArray(s.wrongAnswers) && s.wrongAnswers.length > 0
          ? s.wrongAnswers
          : Array.isArray(seedStudent?.wrongAnswers)
          ? seedStudent.wrongAnswers
          : [];
      const currentUnitCode = UNITS_LIST[2]?.code || 'Unit 12.3';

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
                      Ball (%):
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
                        showToast(`${s.name} natijasi bazaga saqlandi (${xrayScore}%)`);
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
      title = `${s.name} — Yordamchi ustozga yozish`;
      body = (
        <div>
          <p className="page-subtitle" style={{ marginBottom: 14 }}>
            Yordamchi ustoz: <strong>Malika Ahmedova</strong> • Bo'sh joylar mavjud
          </p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <button
              type="button"
              className="btn btn-indigo"
              onClick={() => {
                bookSupportSlot(s.name, '14:30', s.id);
                closeModal();
              }}
            >
              Soat 14:30 – 15:00 ga yozish
            </button>
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => {
                bookSupportSlot(s.name, '15:30', s.id);
                closeModal();
              }}
            >
              Soat 15:30 – 16:00 ga yozish
            </button>
          </div>
        </div>
      );
    } else if (type === 'mergeUnits') {
      title = "Mavzularni birlashtirish";
      body = (
        <div>
          <p className="page-subtitle" style={{ marginBottom: 12 }}>
            Bugungi darsda ikkita mavzuni birga o'tish:
          </p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <button
              type="button"
              className="btn btn-indigo"
              onClick={() => {
                setMergedUnitsText('Pre-Intermediate • Unit 12.3 + 12.4');
                closeModal();
                showToast('Unit 12.3 va Unit 12.4 birlashtirildi');
              }}
            >
              Unit 12.3 + Unit 12.4 birlashtirish
            </button>
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => {
                setMergedUnitsText('');
                closeModal();
              }}
            >
              Bitta mavzuga qaytarish
            </button>
          </div>
        </div>
      );
    } else if (type === 'hwMistake') {
      title = "4-mashq tahlili — Past Continuous";
      body = (
        <div>
          <div className="card-box" style={{ fontSize: 15, lineHeight: 1.8, marginBottom: 14 }}>
            <strong>Doskada tushuntirish uchun misol:</strong>
            <br />
            Noto'g'ri: What <span style={{ color: 'var(--rose-600)', textDecoration: 'line-through' }}>you were doing</span> when the teacher entered?
            <br />
            To'g'ri: What <span style={{ color: 'var(--emerald-600)', fontWeight: 800 }}>were you doing</span> when the teacher entered?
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
      title = "Bonus tangalar tarixi";
      body = (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {coinsLog.map((c, idx) => (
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
          ))}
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
                onClick={() => {
                  setTheme('light');
                  showToast("Kun rejimi yoqildi");
                }}
              >
                <span>☀️ Kun rejimi</span>
              </button>
              <button
                type="button"
                className={`btn ${theme === 'dark' ? 'btn-indigo' : 'btn-outline'}`}
                onClick={() => {
                  setTheme('dark');
                  showToast("Tun rejimi yoqildi");
                }}
              >
                <span>🌙 Tun rejimi</span>
              </button>
            </div>
          </div>

          <div className="card-box">
            <div style={{ fontWeight: 800, fontSize: 14, marginBottom: 8 }}>Tizim tili</div>
            <select
              value={appLang}
              onChange={(e) => setAppLang(e.target.value)}
              style={{ width: '100%', padding: '9px 12px', border: '1.5px solid var(--border)', borderRadius: 10, fontSize: 13, fontWeight: 600 }}
            >
              <option value="uz">O'zbek tili</option>
              <option value="en">English</option>
              <option value="ru">Русский</option>
            </select>
          </div>

          <div className="card-box">
            <div style={{ fontWeight: 800, fontSize: 14, marginBottom: 8 }}>Parolni yangilash</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 10 }}>
              <input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Yangi parol..."
                style={{ padding: '9px 12px', border: '1.5px solid var(--border)', borderRadius: 10 }}
              />
              <button
                type="button"
                className="btn btn-indigo"
                onClick={() => {
                  closeModal();
                  showToast(`Sozlamalar saqlandi`);
                }}
              >
                Saqlash
              </button>
            </div>
          </div>

          {/* Logout inside Settings as requested */}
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
              <div className="page-subtitle">
                Ustoz: {teacher.name}
              </div>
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
      const t = RANK_LIST.find((x) => x.name === payload.teacherName) || RANK_LIST[1];
      title = `${t.isMe ? teacher.name : t.name} — Ko'rsatkichlar • ${t.score}%`;
      body = (
        <div className="skill-bars-list">
          {[
            { label: "1. O'quvchilarning o'zlashtirish o'sishi", val: t.m1, color: '#059669' },
            { label: "2. O'quvchilarni guruhda saqlab qolish", val: t.m2, color: '#059669' },
            { label: '3. Uyga vazifalar bajarilishi', val: t.m3, color: '#4F46E5' },
            { label: '4. Dars va davomat intizomi', val: t.m4, color: '#059669' },
          ].map((m) => (
            <div key={m.label}>
              <div className="skill-bar-top">
                <span>{m.label}</span>
                <strong>{m.val}%</strong>
              </div>
              <div className="skill-bar-track">
                <div className="skill-bar-fill" style={{ width: `${m.val}%`, background: m.color }} />
              </div>
            </div>
          ))}
        </div>
      );
    } else if (type === 'imagePreview') {
      title = payload.title || 'Media';
      body = (
        <div style={{ textAlign: 'center', padding: 10 }}>
          <img
            src={payload.src}
            alt={title}
            style={{ maxWidth: '100%', maxHeight: '70vh', borderRadius: 16, margin: '0 auto', objectFit: 'cover' }}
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
    }, [type, payload?.studentId]);

    useEffect(() => {
      if (type === 'miniChat') {
        const s = students.find((x) => x.id === payload.targetId);
        const titleName = payload.customTitle || (s ? s.name : payload.targetId);
        if (s) {
          setMiniMessages([
            {
              mine: false,
              sender: s.name,
              time: '13:42',
              text: "Ustoz, bugungi Unit 12.3 dagi Past Continuous va Past Simple qachon bir gapda kelishini tushuntirib bera olasizmi?",
            },
            {
              mine: true,
              sender: teacher.name,
              time: '13:45',
              text: `Albatta, ${s.name.split(' ')[0]}! Uzoq davom etayotgan ish Past Continuous (was/were + V-ing), uni bo'lib qo'ygan qisqa harakat esa Past Simple (V2) bo'ladi.`,
            },
          ]);
        } else {
          setMiniMessages([
            {
              mine: false,
              sender: titleName,
              time: '12:20',
              text: "Assalomu alaykum Javohir ustoz! Savol yoki topshiriq bo'lsa shu yerga yozishingiz mumkin.",
            },
          ]);
        }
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
            navigator.clipboard.writeText(clean).catch(() => {});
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
              <img src={s.avatar} alt={s.name} style={{ width: 66, height: 66, borderRadius: 14, objectFit: 'cover', border: '2px solid var(--indigo-600)' }} />
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--text-main)' }}>{s.name}</div>
                <div className="page-subtitle" style={{ marginTop: 2 }}>
                  Guruh: <strong>{gObj?.name || s.group}</strong> • Natija: <strong>{s.rating}%</strong>
                </div>
                {s.phone && (
                  <button
                    type="button"
                    onClick={() => copyContactToClipboard(s.phone)}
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
                              await updateStudentContact(s.id, {
                                [aloqaEditField]: aloqaEditValue.trim(),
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
                Yordamchi ustozga
              </button>
            </div>
          </div>
        );
      }
    } else if (type === 'miniChat') {
      const s = students.find((x) => x.id === payload.targetId);
      const titleName = payload.customTitle || (s ? s.name : payload.targetId);
      const subRole = payload.customRole || (s ? `${s.group} guruhi o'quvchisi` : "Markaz xodimi");
      title = `Muloqot — ${titleName}`;

      const appendMsg = (txt) => {
        if (!txt.trim()) return;
        setMiniMessages((prev) => [...prev, { mine: true, sender: teacher.name, time: getNowTimeStr(), text: txt.trim() }]);
      };

      body = (
        <div>
          <div style={{ marginBottom: 10, fontSize: 12, color: 'var(--text-muted)', fontWeight: 600 }}>
            {subRole}
          </div>
          <div
            ref={chatBoxRef}
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
              minHeight: 310,
              maxHeight: 390,
              overflowY: 'auto',
              padding: 12,
              background: 'var(--bg-subtle)',
              borderRadius: 12,
              border: '1px solid var(--border)',
            }}
          >
            {miniMessages.map((m, i) => (
              <div key={i} className={`chat-bubble-card ${m.mine ? 'mine' : ''}`}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    gap: 10,
                    fontSize: 11,
                    fontWeight: 700,
                    color: m.mine ? 'inherit' : 'var(--indigo-600)',
                    opacity: m.mine ? 0.85 : 1,
                    marginBottom: 4,
                  }}
                >
                  <span>{m.sender}</span>
                  <span>{m.time}</span>
                </div>
                <div>{m.text}</div>
              </div>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!miniInput.trim()) return;
              appendMsg(miniInput);
              setMiniInput('');
            }}
            style={{ display: 'flex', gap: 8, marginTop: 10 }}
          >
            <input
              type="text"
              value={miniInput}
              onChange={(e) => setMiniInput(e.target.value)}
              placeholder={`${titleName}ga xabar yozing...`}
              style={{ flex: 1, padding: '10px 12px', border: '1.5px solid var(--border)', borderRadius: 10 }}
            />
            <button type="submit" className="btn btn-indigo">
              Yuborish
            </button>
          </form>
        </div>
      );
    } else if (type === 'notifications') {
      title = 'Bildirishnomalar';
      body = (
        <div>
          <div className="notif-drawer-top-summary">
            <div>
              <strong style={{ fontSize: 13.5, color: 'var(--text-main)' }}>
                Jami {notifications.length} ta xabarnoma
              </strong>
              <div className="page-subtitle">Qabulxona va o'quvchilar ma'lumotlari</div>
            </div>
            <button type="button" className="notif-btn-mini primary" onClick={markAllNotificationsRead}>
              ✓ O'qildi
            </button>
          </div>

          <div>
            {notifications.map((n) => (
              <div key={n.id} className={`notif-modern-card ${n.read ? '' : 'unread'}`}>
                <div className="notif-avatar-box">
                  <img src={n.avatar} alt={n.name} />
                  <span className="notif-type-mini-icon" style={{ background: n.tagColor }}>
                    {n.icon}
                  </span>
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                    <strong style={{ fontSize: 13.5 }}>{n.name}</strong>
                    <span className="notif-time-pill">🕒 {n.time}</span>
                  </div>
                  <div style={{ margin: '3px 0 5px' }}>
                    <span style={{ fontSize: 10.5, fontWeight: 800, padding: '2px 8px', borderRadius: 6, background: 'rgba(99,102,241,0.12)', color: n.tagColor }}>
                      {n.tag}
                    </span>
                  </div>
                  <div style={{ fontSize: 12.5, lineHeight: 1.45, color: 'var(--text-secondary)' }}>{n.text}</div>
                  <div className="notif-actions-row">
                    <button
                      type="button"
                      className="notif-btn-mini primary"
                      onClick={() => {
                        closeDrawer();
                        jumpToJournalGroup('ENG-512');
                      }}
                    >
                      Jurnalda ko'rish
                    </button>
                    <button
                      type="button"
                      className="notif-btn-mini ghost"
                      onClick={() => {
                        closeDrawer();
                        openChatInMessenger(n.studentId, 'direct');
                      }}
                    >
                      Chatda yozish
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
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

  function FullscreenTvReader() {
    const currGroup = groups.find((g) => g.id === activeGroupId) || groups[2];
    const cleanGroupName = currGroup.id;
    const syl = GROUP_SYLLABUS_MAP[currGroup.id] || GROUP_SYLLABUS_MAP['ENG-512'];
    const book =
      typeof tvReaderModal.bookIdOrIdx === 'string'
        ? LIBRARY_BOOKS_CATALOG.find((b) => b.id === tvReaderModal.bookIdOrIdx) || LIBRARY_BOOKS_CATALOG[4]
        : LIBRARY_BOOKS_CATALOG.find((b) => b.id === syl.bookId) || LIBRARY_BOOKS_CATALOG[4];
    const tr = book.tracks[0] || { code: 'Track 2.14', title: 'Unit Audio', dur: '03:12', script: '' };

    const [showAnswers, setShowAnswers] = useState(false);
    const [penColor, setPenColor] = useState('#4F46E5');
    const canvasRef = useRef(null);
    const drawingRef = useRef(false);

    const startDraw = (e) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      const rect = canvas.getBoundingClientRect();
      const scaleX = canvas.width / rect.width;
      const scaleY = canvas.height / rect.height;
      drawingRef.current = true;
      ctx.beginPath();
      ctx.moveTo((e.clientX - rect.left) * scaleX, (e.clientY - rect.top) * scaleY);
    };

    const moveDraw = (e) => {
      if (!drawingRef.current || !canvasRef.current) return;
      const canvas = canvasRef.current;
      const ctx = canvas.getContext('2d');
      const rect = canvas.getBoundingClientRect();
      const scaleX = canvas.width / rect.width;
      const scaleY = canvas.height / rect.height;
      ctx.lineTo((e.clientX - rect.left) * scaleX, (e.clientY - rect.top) * scaleY);
      ctx.strokeStyle = penColor;
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.stroke();
    };

    const endDraw = () => {
      drawingRef.current = false;
    };

    const clearCanvas = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
    };

    return (
      <div className="overlay-backdrop open" style={{ padding: 0 }}>
        <div className="fullscreen-reader-shell">
          <div className="fs-reader-topbar">
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
              <span className="fin-capsule fin-paid">{cleanGroupName} • TV Doska</span>
              <strong style={{ fontSize: 15, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {book.title} — {syl.unitCode} • {syl.pages}
              </strong>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                style={{ background: '#1E293B', color: '#F8FAFC', borderColor: '#334155' }}
                onClick={() => setShowAnswers((p) => !p)}
              >
                {showAnswers ? 'Javoblarni yashirish' : "Javoblarni ko'rsatish"}
              </button>
              <button
                type="button"
                className="btn btn-indigo btn-sm"
                onClick={() =>
                  sendResourceToGroupChat(cleanGroupName, `TV Doska sahifasi: ${book.title} • ${syl.unitCode}`)
                }
              >
                {cleanGroupName} guruhiga yuborish
              </button>
              <button
                type="button"
                className="btn btn-red btn-sm"
                onClick={closePresentationMode}
              >
                Yopish ✕
              </button>
            </div>
          </div>

          <div className="fs-reader-workspace">
            <div className="fs-book-page-surface">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingBottom: 12, borderBottom: '1px solid #E2E8F0' }}>
                <div>
                  <div style={{ fontSize: 12, fontWeight: 800, color: '#4F46E5', textTransform: 'uppercase' }}>
                    {book.levelBadge} • {syl.unitCode} • {syl.pages}
                  </div>
                  <h3 style={{ fontSize: 20, fontWeight: 800, color: '#0F172A', marginTop: 2 }}>{syl.topic}</h3>
                </div>
                <span className="fin-capsule fin-shield">Sahifa 42 / {book.pagesCount}</span>
              </div>

              <div style={{ padding: '14px 16px', borderRadius: 12, background: '#F8FAFC', border: '1px solid #E2E8F0', fontSize: 14, lineHeight: 1.65 }}>
                <strong style={{ color: '#1E1B4B', display: 'block', marginBottom: 6 }}>1. Grammar Rule • {syl.unitCode}:</strong>
                <div style={{ color: '#0F172A' }}>{syl.grammarNote}</div>
                <div style={{ marginTop: 10, padding: '10px 14px', background: '#EEF2FF', borderRadius: 10, color: '#1E1B4B', fontWeight: 600 }}>
                  • I <strong>was studying</strong> when my friend <strong>called</strong>.
                  <br />
                  • What <strong>were you doing</strong> at 8:00 PM yesterday evening?
                  <br />
                  • While they <strong>were playing</strong> football, it suddenly <strong>started</strong> to rain.
                </div>
              </div>

              <div style={{ padding: '14px 16px', borderRadius: 12, background: '#FFFFFF', border: '1px solid #E2E8F0', fontSize: 14, lineHeight: 1.65 }}>
                <strong style={{ color: '#0F172A', display: 'block', marginBottom: 6 }}>2. Reading &amp; Listening • {tr.code}:</strong>
                <div style={{ color: '#334155' }}>{tr.script}</div>
              </div>

              {showAnswers && (
                <div style={{ padding: '14px 16px', borderRadius: 12, background: '#ECFDF5', border: '1px solid #A7F3D0', color: '#065F46', fontWeight: 700, fontSize: 13.5 }}>
                  Mashq javoblari: {book.teachersGuide.answers}
                </div>
              )}
            </div>

            <div className="fs-board-surface">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                <strong style={{ fontSize: 14, color: '#F8FAFC' }}>Interaktiv Doska</strong>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  {['#4F46E5', '#E11D48', '#10B981'].map((col) => (
                    <button
                      key={col}
                      type="button"
                      onClick={() => setPenColor(col)}
                      style={{
                        width: 22,
                        height: 22,
                        borderRadius: '50%',
                        background: col,
                        border: penColor === col ? '3px solid #FBBF24' : '2px solid #FFFFFF',
                      }}
                      title="Qalam rangi"
                    />
                  ))}
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    style={{ background: '#1E293B', color: '#F8FAFC', borderColor: '#334155', padding: '4px 10px' }}
                    onClick={clearCanvas}
                  >
                    Tozalash
                  </button>
                </div>
              </div>
              <canvas
                ref={canvasRef}
                width={560}
                height={420}
                onMouseDown={startDraw}
                onMouseMove={moveDraw}
                onMouseUp={endDraw}
                onMouseLeave={endDraw}
                style={{ width: '100%', flex: 1, background: '#FFFFFF', borderRadius: 10, cursor: 'crosshair' }}
              />
            </div>
          </div>

          <div className="fs-reader-audio-footer">
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <button
                type="button"
                className="btn btn-indigo btn-sm"
                onClick={() => showToast(`${tr.code} ijro etilmoqda`)}
              >
                {tr.code} — Audio qo'yish • {tr.dur}
              </button>
              <span style={{ fontSize: 13, color: '#CBD5E1' }}>{tr.title}</span>
            </div>
            <span style={{ fontSize: 12.5, color: '#94A3B8' }}>Uyga vazifa: {syl.hwText}</span>
          </div>
        </div>
      </div>
    );
  }
}
