import React, { useState, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { usePlatform } from '../platform/PlatformContext';
import { useTheme } from '../../shared/hooks/useTheme';
import {
  User,
  Send,
  Globe,
  Moon,
  Sun,
  MapPin,
  Lock,
  CreditCard,
  ChevronRight,
  Camera,
  Check,
  X,
  Eye,
  EyeOff,
  ClipboardCheck,
  Calendar,
  Trophy,
  AlertTriangle,
  Bell,
  LogOut,
  Coins,
  Users,
  Trash2,
} from 'lucide-react';

const LANGUAGE_LABELS = {
  uz: "O'zbek tili",
  en: 'English',
  ru: 'Русский',
};

export default function CabinetScreen() {
  const navigate = useNavigate();
  const { isDark, setTheme } = useTheme();
  const {
    teacher,
    saveTeacherProfile,
    enableLessonNotifications,
    changeTeacherPassword,
    appLanguage,
    updateAppLanguage,
    groups,
    coinsLog,
    notifications,
    privacyMode,
    togglePrivacy,
    formatMoney,
    formatSharePct,
    showToast,
    openLogoutConfirmModal,
    openNotificationsDrawer,
  } = usePlatform();

  const [name, setName] = useState(teacher.name);
  const [phone, setPhone] = useState(teacher.phone);
  const [telegram, setTelegram] = useState(teacher.telegram);
  const [cardNumber, setCardNumber] = useState(teacher.cardNumber || '8600 4924 7712 3821');
  const [extraCards, setExtraCards] = useState(() => {
    try {
      const saved = localStorage.getItem('bis_teacher_extra_cards');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [cardModalMode, setCardModalMode] = useState(null); // null | 'edit' | 'add'
  const [modalCardNumber, setModalCardNumber] = useState('');
  const [modalCardLabel, setModalCardLabel] = useState('UZCARD / HUMO');
  const [activeSheet, setActiveSheet] = useState(null);
  const [avatarLoadError, setAvatarLoadError] = useState(false);

  // Password sheet state
  const [currentPwd, setCurrentPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [confirmPwd, setConfirmPwd] = useState('');
  const [showPwdFields, setShowPwdFields] = useState(false);
  const [pwdError, setPwdError] = useState('');
  const [pwdSaving, setPwdSaving] = useState(false);

  const fileInputRef = useRef(null);

  const formatCardNumberDigitsOnly = (raw) => {
    const digits = String(raw || '').replace(/\D/g, '').slice(0, 16);
    return digits.replace(/(\d{4})(?=\d)/g, '$1 ');
  };

  useEffect(() => {
    setName(teacher.name || '');
    setPhone(teacher.phone || '');
    setTelegram(teacher.telegram || '');
    setCardNumber(formatCardNumberDigitsOnly(teacher.cardNumber || '8600 4924 7712 3821'));
    setAvatarLoadError(false);
  }, [teacher.name, teacher.phone, teacher.telegram, teacher.cardNumber, teacher.avatar]);

  let totalPaid = 0;
  groups.forEach((g) => {
    totalPaid += g.paidCount * g.price;
  });
  const shareRate = (teacher.sharePct || 50) / 100;
  const myShare = Math.round(totalPaid * shareRate);
  const unreadNotifsCount = Array.isArray(notifications)
    ? notifications.filter((n) => !n.read).length
    : 0;

  const initials = String(teacher.name || 'BIS')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('') || 'U';

  const handleAvatarChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      if (typeof ev.target?.result === 'string') {
        setAvatarLoadError(false);
        saveTeacherProfile({ avatar: ev.target.result });
        showToast('Profil rasmingiz yangilandi!');
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleRemoveAvatar = () => {
    setAvatarLoadError(false);
    saveTeacherProfile({ avatar: '' });
    showToast("Profil rasmi o'chirildi");
  };

  const handleSaveChanges = () => {
    const formattedCard = formatCardNumberDigitsOnly(cardNumber) || '8600 4924 7712 3821';
    setCardNumber(formattedCard);
    saveTeacherProfile({
      name: name.trim() || teacher.name,
      phone: phone.trim() || teacher.phone,
      telegram: telegram.trim() || teacher.telegram,
      cardNumber: formattedCard,
    });
  };

  const openEditCardModal = () => {
    setModalCardNumber(formatCardNumberDigitsOnly(cardNumber || teacher.cardNumber || '8600 4924 7712 3821'));
    setModalCardLabel('Asosiy karta');
    setCardModalMode('edit');
  };

  const openAddCardModal = () => {
    setModalCardNumber('');
    setModalCardLabel("Qo'shimcha karta");
    setCardModalMode('add');
  };

  const handleSaveCardModal = (e) => {
    e.preventDefault();
    const cleaned = formatCardNumberDigitsOnly(modalCardNumber);
    const digitsCount = cleaned.replace(/\D/g, '').length;
    if (digitsCount < 16) {
      showToast("Karta raqami 16 ta raqamdan iborat bo'lishi kerak");
      return;
    }
    if (cardModalMode === 'edit') {
      setCardNumber(cleaned);
      saveTeacherProfile({ cardNumber: cleaned });
      showToast("Asosiy karta raqami yangilandi");
    } else {
      const nextCards = [
        ...extraCards,
        { id: `card-${Date.now()}`, number: cleaned, label: modalCardLabel || "Qo'shimcha karta" },
      ];
      setExtraCards(nextCards);
      try {
        localStorage.setItem('bis_teacher_extra_cards', JSON.stringify(nextCards));
      } catch {
        // ignore storage errors
      }
      setCardNumber(cleaned);
      saveTeacherProfile({ cardNumber: cleaned });
      showToast("Yangi karta qo'shildi va asosiy karta sifatida belgilandi");
    }
    setCardModalMode(null);
  };

  const handleSelectExtraCardAsMain = (cardObj) => {
    const prevMain = formatCardNumberDigitsOnly(cardNumber || teacher.cardNumber);
    const updatedExtras = extraCards
      .filter((c) => c.id !== cardObj.id)
      .concat(prevMain ? [{ id: `card-${Date.now()}`, number: prevMain, label: 'Zaxira karta' }] : []);
    setExtraCards(updatedExtras);
    try {
      localStorage.setItem('bis_teacher_extra_cards', JSON.stringify(updatedExtras));
    } catch {
      // ignore
    }
    setCardNumber(cardObj.number);
    saveTeacherProfile({ cardNumber: cardObj.number });
    showToast("Asosiy karta almashtirildi");
  };

  const handleDeleteExtraCard = (cardId) => {
    const updated = extraCards.filter((c) => c.id !== cardId);
    setExtraCards(updated);
    try {
      localStorage.setItem('bis_teacher_extra_cards', JSON.stringify(updated));
    } catch {
      // ignore
    }
    showToast("Qo'shimcha karta o'chirildi");
  };

  const handleSaveMobilePersonal = (e) => {
    e.preventDefault();
    const formattedCard = formatCardNumberDigitsOnly(cardNumber) || teacher.cardNumber || '8600 4924 7712 3821';
    setCardNumber(formattedCard);
    saveTeacherProfile({
      name: name.trim() || teacher.name,
      phone: phone.trim() || teacher.phone,
      cardNumber: formattedCard,
    });
    setActiveSheet(null);
  };

  const handleSaveMobileSocial = (e) => {
    e.preventDefault();
    const cleaned = telegram.trim();
    const normalized =
      cleaned && !cleaned.startsWith('@') && !cleaned.startsWith('http')
        ? `@${cleaned}`
        : cleaned || teacher.telegram;
    saveTeacherProfile({ telegram: normalized });
    setActiveSheet(null);
  };

  const openPasswordSheet = () => {
    setCurrentPwd('');
    setNewPwd('');
    setConfirmPwd('');
    setPwdError('');
    setShowPwdFields(false);
    setActiveSheet('password');
  };

  const handlePasswordSubmit = async (e) => {
    e.preventDefault();
    setPwdError('');
    if (!currentPwd.trim()) {
      setPwdError('Joriy parolni kiriting.');
      return;
    }
    if (newPwd.length < 6) {
      setPwdError("Yangi parol kamida 6 ta belgidan iborat bo'lishi kerak.");
      return;
    }
    if (newPwd !== confirmPwd) {
      setPwdError('Yangi parol va tasdiqlash bir xil emas.');
      return;
    }
    setPwdSaving(true);
    try {
      await changeTeacherPassword(currentPwd, newPwd);
      setActiveSheet(null);
    } catch (err) {
      setPwdError(err?.message || "Parolni yangilab bo'lmadi.");
    } finally {
      setPwdSaving(false);
    }
  };

  const SHEET_TITLES = {
    personal: 'Shaxsiyat',
    social: 'Ijtimoiy sahifalarim',
    language: 'Ilova tili',
    appearance: "Ko'rinish va maxfiylik",
    branch: 'Filial ma’lumotlari',
    password: 'Parolni yangilash',
    finance: 'Ish haqi va karta ma’lumotlari',
  };

  const displayedCardNumber = formatCardNumberDigitsOnly(
    teacher.cardNumber || cardNumber || '8600 4924 7712 3821'
  );
  const cardNetworkLabel = displayedCardNumber.startsWith('9860') ? 'HUMO' : 'UZCARD';

  return (
    <section className="screen-view active" id="screen-cabinet">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        onChange={handleAvatarChange}
        style={{ display: 'none' }}
      />

      {/* ==================== DESKTOP VIEW (> 900px) ==================== */}
      <div className="cabinet-desktop-view">
        <div style={{ marginBottom: 14 }}>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => navigate('/app/home')}
          >
            ← Bosh sahifaga qaytish
          </button>
        </div>

        <div className="cabinet-grid-2">
          {/* Left: Teacher Profile + Editable Contact */}
          <div className="card-box" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 18, flexWrap: 'wrap' }}>
              <div className="cabinet-avatar-wrap">
                {teacher.avatar && !avatarLoadError ? (
                  <img
                    src={teacher.avatar}
                    alt={teacher.name}
                    onError={() => setAvatarLoadError(true)}
                  />
                ) : (
                  <div className="cabinet-avatar-fallback">{initials}</div>
                )}
                <button
                  type="button"
                  className="cabinet-cam-btn"
                  onClick={() => fileInputRef.current?.click()}
                  title="Rasm yuklash"
                >
                  <Camera size={14} strokeWidth={2.3} />
                </button>
              </div>
              <div style={{ flex: 1, minWidth: 180 }}>
                <div style={{ fontSize: 20, fontWeight: 800, color: 'var(--text-main)' }}>{teacher.name}</div>
                <div className="page-subtitle" style={{ marginTop: 2 }}>
                  O'qituvchi • {teacher.branch}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={() => fileInputRef.current?.click()}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
                  >
                    <Camera size={14} />
                    <span>{teacher.avatar ? 'Rasmni almashtirish' : 'Rasm yuklash'}</span>
                  </button>
                  {teacher.avatar && !avatarLoadError && (
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={handleRemoveAvatar}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        color: '#E11D48',
                        borderColor: 'rgba(225, 29, 72, 0.35)',
                      }}
                    >
                      <Trash2 size={14} />
                      <span>Rasmni o&apos;chirish</span>
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, paddingTop: 4, borderTop: '1px solid var(--border)' }}>
              <span className="fin-capsule fin-shield">
                O'qituvchi
              </span>
              <span className="fin-capsule fin-paid">
                {groups.length} ta faol guruh
              </span>
            </div>

            <div>
              <div style={{ fontWeight: 800, fontSize: 14, color: 'var(--text-main)', marginBottom: 10 }}>
                Ustoz ma&apos;lumotlari
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div>
                  <label className="page-subtitle">F.I.Sh.:</label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    style={{ width: '100%', padding: '9px 12px', border: '1px solid var(--border)', borderRadius: 10, marginTop: 4, fontWeight: 600 }}
                  />
                </div>
                <div>
                  <label className="page-subtitle">Telefon raqam:</label>
                  <input
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    style={{ width: '100%', padding: '9px 12px', border: '1px solid var(--border)', borderRadius: 10, marginTop: 4, fontWeight: 600 }}
                  />
                </div>
                <div>
                  <label className="page-subtitle">Telegram:</label>
                  <input
                    type="text"
                    value={telegram}
                    onChange={(e) => setTelegram(e.target.value)}
                    style={{ width: '100%', padding: '9px 12px', border: '1px solid var(--border)', borderRadius: 10, marginTop: 4, fontWeight: 600 }}
                  />
                </div>
                <div>
                  <label className="page-subtitle">Plastik karta raqami (faqat raqam):</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    id="inputTeacherCardNumber"
                    value={cardNumber}
                    onChange={(e) => setCardNumber(formatCardNumberDigitsOnly(e.target.value))}
                    placeholder="8600 4924 7712 3821"
                    maxLength={19}
                    style={{ width: '100%', padding: '9px 12px', border: '1px solid var(--border)', borderRadius: 10, marginTop: 4, fontWeight: 700, fontFamily: 'var(--font-mono)', letterSpacing: '0.04em' }}
                  />
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 16, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-indigo"
                  onClick={handleSaveChanges}
                >
                  Saqlash
                </button>
                {!teacher.notificationsEnabled && (
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => enableLessonNotifications(10)}
                  >
                    <Bell size={15} />
                    <span>Dars ogohlantirishlarini yoqish</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Right: Monthly Earnings Summary + BIS PAYROLL Card + Group Share Breakdown */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div className="premium-bank-card" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
                <div>
                  <div style={{ fontSize: 11.5, fontWeight: 800, letterSpacing: '0.1em', color: 'rgba(255,255,255,0.78)' }}>
                    BIS ENGLISH SCHOOL • O&apos;QITUVCHI
                  </div>
                  <div style={{ fontSize: 13.5, fontWeight: 700, color: '#FFFFFF', marginTop: 4 }}>
                    Joriy oylik hisoblangan ulush • {formatSharePct()}
                  </div>
                </div>
                <svg viewBox="0 0 36 26" width="38" height="26" fill="none" style={{ flexShrink: 0 }}>
                  <rect x="1" y="1" width="34" height="24" rx="5" fill="rgba(255,255,255,0.16)" stroke="rgba(255,255,255,0.45)" strokeWidth="1.4" />
                  <line x1="1" y1="10" x2="35" y2="10" stroke="rgba(255,255,255,0.35)" strokeWidth="1.2" />
                  <line x1="13" y1="10" x2="13" y2="25" stroke="rgba(255,255,255,0.35)" strokeWidth="1.2" />
                </svg>
              </div>

              <div style={{ margin: '18px 0 4px' }}>
                <div style={{ fontSize: 32, fontWeight: 800, color: '#FFFFFF', lineHeight: 1.15 }}>
                  {formatMoney(myShare)}
                </div>
                <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.85)', marginTop: 6, fontWeight: 600 }}>
                  Guruhlarning to&apos;langan jami tushumi: <strong>{formatMoney(totalPaid)}</strong> • {groups.length} ta guruh
                </div>
              </div>
            </div>

            {/* Dedicated Bank Card & Management Actions */}
            <div className="premium-bank-card" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', minHeight: 196 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontSize: 12, fontWeight: 800, letterSpacing: '0.12em', color: 'rgba(255,255,255,0.85)' }}>
                  BIS PAYROLL • {cardNetworkLabel}
                </span>
                <svg viewBox="0 0 36 26" width="40" height="28" fill="none">
                  <rect x="1" y="1" width="34" height="24" rx="5" fill="rgba(255,255,255,0.2)" stroke="rgba(255,255,255,0.5)" strokeWidth="1.4" />
                  <line x1="1" y1="10" x2="35" y2="10" stroke="rgba(255,255,255,0.4)" strokeWidth="1.2" />
                  <line x1="13" y1="10" x2="13" y2="25" stroke="rgba(255,255,255,0.4)" strokeWidth="1.2" />
                </svg>
              </div>

              <div
                id="teacherBankCardNumberDisplay"
                style={{
                  fontSize: 25,
                  fontWeight: 800,
                  color: '#FFFFFF',
                  fontFamily: 'var(--font-mono)',
                  letterSpacing: '0.1em',
                  margin: '20px 0 16px',
                  textShadow: '0 2px 8px rgba(0,0,0,0.22)',
                }}
              >
                {displayedCardNumber}
              </div>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  paddingTop: 12,
                  borderTop: '1px solid rgba(255,255,255,0.18)',
                  fontSize: 13,
                  color: 'rgba(255,255,255,0.92)',
                }}
              >
                <span style={{ fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                  {teacher.name}
                </span>
                <span style={{ fontWeight: 800, color: '#A5F3FC' }}>Asosiy karta</span>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <button
                type="button"
                id="btnEditTeacherCard"
                className="btn btn-outline btn-sm"
                onClick={openEditCardModal}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
              >
                <CreditCard size={14} />
                <span>Kartani o&apos;zgartirish</span>
              </button>
              <button
                type="button"
                id="btnAddTeacherCard"
                className="btn btn-indigo btn-sm"
                onClick={openAddCardModal}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
              >
                <span>+ Yangi karta qo&apos;shish</span>
              </button>
            </div>

            {extraCards.length > 0 && (
              <div className="card-box" style={{ padding: '14px 16px' }}>
                <div style={{ fontWeight: 800, fontSize: 13, color: 'var(--text-main)', marginBottom: 8 }}>
                  Qo&apos;shimcha kartalar ({extraCards.length})
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {extraCards.map((c) => (
                    <div
                      key={c.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 10,
                        padding: '9px 12px',
                        borderRadius: 10,
                        background: 'var(--bg-subtle)',
                        border: '1px solid var(--border)',
                      }}
                    >
                      <div>
                        <div style={{ fontFamily: 'var(--font-mono)', fontWeight: 800, fontSize: 13.5, color: 'var(--text-main)' }}>
                          {c.number}
                        </div>
                        <div className="page-subtitle" style={{ fontSize: 11.5 }}>{c.label}</div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          onClick={() => handleSelectExtraCardAsMain(c)}
                        >
                          Asosiy qilish
                        </button>
                        <button
                          type="button"
                          className="act-svg-btn"
                          onClick={() => handleDeleteExtraCard(c.id)}
                          title="Kartani o'chirish"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="card-box">
              <div style={{ fontWeight: 800, fontSize: 15, color: 'var(--text-main)', marginBottom: 12 }}>
                Guruhlar kesimida oylik ulush
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {groups.map((g) => {
                  const grpPaid = (g.paidCount || 0) * (g.price || 0);
                  const grpShare = Math.round(grpPaid * shareRate);
                  return (
                    <div
                      key={g.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 10,
                        padding: '10px 14px',
                        borderRadius: 12,
                        background: 'var(--bg-subtle)',
                        border: '1px solid var(--border)',
                      }}
                    >
                      <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--text-main)' }}>
                        <span>{g.time}</span>
                        <span style={{ margin: '0 6px', color: 'var(--text-muted)' }}>•</span>
                        <strong>{g.name}</strong>
                        <span style={{ margin: '0 6px', color: 'var(--text-muted)' }}>•</span>
                        <span style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>{g.paidCount} nafar</span>
                      </div>
                      <strong style={{ fontSize: 13.5, fontWeight: 800, color: '#4F46E5', whiteSpace: 'nowrap' }}>
                        {formatMoney(grpShare)}
                      </strong>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ==================== MOBILE VIEW (<= 900px) — REFERENCE SCREENSHOT DESIGN ==================== */}
      <div className="cabinet-mobile-view">
        {/* Top Profile Card */}
        <div className="mob-prof-hero-card" id="mobProfileHeroCard">
          <div className="mob-prof-avatar-wrap">
            {teacher.avatar && !avatarLoadError ? (
              <img
                src={teacher.avatar}
                alt={teacher.name}
                className="mob-prof-avatar-img"
                onClick={() => setActiveSheet('personal')}
                onError={() => setAvatarLoadError(true)}
              />
            ) : (
              <div
                className="mob-prof-avatar-fallback"
                onClick={() => setActiveSheet('personal')}
              >
                {initials}
              </div>
            )}
            <button
              type="button"
              className="mob-prof-cam-btn"
              aria-label="Profil rasmini yangilash"
              onClick={() => fileInputRef.current?.click()}
            >
              <Camera size={13} strokeWidth={2.4} />
            </button>
          </div>

          <button
            type="button"
            className="mob-prof-hero-trigger"
            onClick={() => setActiveSheet('personal')}
          >
            <div className="mob-prof-hero-meta">
              <div className="mob-prof-hero-name">{teacher.name}</div>
              <div className="mob-prof-hero-phone">{teacher.phone || '+998 (90) 380-01-30'}</div>
            </div>
            <ChevronRight size={20} strokeWidth={2.1} className="mob-prof-chevron" />
          </button>
        </div>

        {/* Section 1: MENING MA'LUMOTLARIM */}
        <div className="mob-prof-section-title">MENING MA'LUMOTLARIM</div>
        <div className="mob-prof-group-card">
          <button
            type="button"
            className="mob-prof-row"
            id="mobRowPersonal"
            onClick={() => setActiveSheet('personal')}
          >
            <span className="mob-prof-squircle" style={{ background: '#1D4ED8' }}>
              <User size={19} strokeWidth={2.2} color="#FFFFFF" />
            </span>
            <span className="mob-prof-row-label">Shaxsiyat</span>
            <ChevronRight size={19} strokeWidth={2.1} className="mob-prof-chevron" />
          </button>

          <div className="mob-prof-divider" />

          <button
            type="button"
            className="mob-prof-row"
            id="mobRowSocial"
            onClick={() => setActiveSheet('social')}
          >
            <span className="mob-prof-squircle" style={{ background: '#2AABEE' }}>
              <Send size={18} strokeWidth={2.2} color="#FFFFFF" />
            </span>
            <span className="mob-prof-row-label">Ijtimoiy sahifalarim</span>
            <ChevronRight size={19} strokeWidth={2.1} className="mob-prof-chevron" />
          </button>
        </div>

        {/* Section 2: SOZLAMALAR */}
        <div className="mob-prof-section-title">SOZLAMALAR</div>
        <div className="mob-prof-group-card">
          <button
            type="button"
            className="mob-prof-row"
            id="mobRowLanguage"
            onClick={() => setActiveSheet('language')}
          >
            <span className="mob-prof-squircle" style={{ background: '#16C656' }}>
              <Globe size={19} strokeWidth={2.2} color="#FFFFFF" />
            </span>
            <span className="mob-prof-row-label">Til</span>
            <span className="mob-prof-row-value">{LANGUAGE_LABELS[appLanguage] || "O'zbek tili"}</span>
            <ChevronRight size={19} strokeWidth={2.1} className="mob-prof-chevron" />
          </button>

          <div className="mob-prof-divider" />

          <button
            type="button"
            className="mob-prof-row"
            id="mobRowAppearance"
            onClick={() => setActiveSheet('appearance')}
          >
            <span className="mob-prof-squircle" style={{ background: '#111827' }}>
              {isDark ? (
                <Sun size={19} strokeWidth={2.2} color="#FBBF24" />
              ) : (
                <Moon size={19} strokeWidth={2.2} color="#FFFFFF" />
              )}
            </span>
            <span className="mob-prof-row-label">Ko'rinish</span>
            <span className="mob-prof-row-value">{isDark ? 'Tungi' : 'Kunduzgi'}</span>
            <ChevronRight size={19} strokeWidth={2.1} className="mob-prof-chevron" />
          </button>

          <div className="mob-prof-divider" />

          <button
            type="button"
            className="mob-prof-row"
            id="mobRowBranch"
            onClick={() => setActiveSheet('branch')}
          >
            <span className="mob-prof-squircle" style={{ background: '#38BDF8' }}>
              <MapPin size={19} strokeWidth={2.2} color="#FFFFFF" />
            </span>
            <span className="mob-prof-row-label">Filial</span>
            <span className="mob-prof-row-value">{teacher.branch || 'BIS English'}</span>
            <ChevronRight size={19} strokeWidth={2.1} className="mob-prof-chevron" />
          </button>

          <div className="mob-prof-divider" />

          <button
            type="button"
            className="mob-prof-row"
            id="mobRowPassword"
            onClick={openPasswordSheet}
          >
            <span className="mob-prof-squircle" style={{ background: '#71717A' }}>
              <Lock size={18} strokeWidth={2.2} color="#FFFFFF" />
            </span>
            <span className="mob-prof-row-label">Parolni yangilash</span>
            <ChevronRight size={19} strokeWidth={2.1} className="mob-prof-chevron" />
          </button>
        </div>

        {/* Section 3: MOLIYA */}
        <div className="mob-prof-section-title">MOLIYA</div>
        <div className="mob-prof-group-card">
          <button
            type="button"
            className="mob-prof-row"
            id="mobRowFinance"
            onClick={() => setActiveSheet('finance')}
          >
            <span className="mob-prof-squircle" style={{ background: '#F59E0B' }}>
              <CreditCard size={19} strokeWidth={2.2} color="#FFFFFF" />
            </span>
            <span className="mob-prof-row-label">Ish haqi, bonus va jarimalar</span>
            <ChevronRight size={19} strokeWidth={2.1} className="mob-prof-chevron" />
          </button>
        </div>

        {/* Section 4: BO'LIMLAR (Below the fold for secondary desktop links) */}
        <div className="mob-prof-section-title">BO'LIMLAR</div>
        <div className="mob-prof-group-card">
          <button
            type="button"
            className="mob-prof-row"
            id="mobRowGroups"
            onClick={() => navigate('/app/students/groups')}
          >
            <span className="mob-prof-squircle" style={{ background: '#7C3AED' }}>
              <Users size={18} strokeWidth={2.2} color="#FFFFFF" />
            </span>
            <span className="mob-prof-row-label">Guruhlar</span>
            <span className="mob-prof-row-value">{groups.length} ta</span>
            <ChevronRight size={19} strokeWidth={2.1} className="mob-prof-chevron" />
          </button>

          <div className="mob-prof-divider" />

          <button
            type="button"
            className="mob-prof-row"
            onClick={() => navigate('/app/journal')}
          >
            <span className="mob-prof-squircle" style={{ background: '#4F46E5' }}>
              <ClipboardCheck size={18} strokeWidth={2.2} color="#FFFFFF" />
            </span>
            <span className="mob-prof-row-label">Jurnal</span>
            <ChevronRight size={19} strokeWidth={2.1} className="mob-prof-chevron" />
          </button>

          <div className="mob-prof-divider" />

          <button
            type="button"
            className="mob-prof-row"
            onClick={() => navigate('/app/timetable')}
          >
            <span className="mob-prof-squircle" style={{ background: '#0EA5E9' }}>
              <Calendar size={18} strokeWidth={2.2} color="#FFFFFF" />
            </span>
            <span className="mob-prof-row-label">Dars jadvali</span>
            <ChevronRight size={19} strokeWidth={2.1} className="mob-prof-chevron" />
          </button>

          <div className="mob-prof-divider" />

          <button
            type="button"
            className="mob-prof-row"
            onClick={() => navigate('/app/ranking')}
          >
            <span className="mob-prof-squircle" style={{ background: '#EAB308' }}>
              <Trophy size={18} strokeWidth={2.2} color="#FFFFFF" />
            </span>
            <span className="mob-prof-row-label">Reyting</span>
            <ChevronRight size={19} strokeWidth={2.1} className="mob-prof-chevron" />
          </button>

          <div className="mob-prof-divider" />

          <button
            type="button"
            className="mob-prof-row"
            onClick={() => navigate('/app/finance/debtors')}
          >
            <span className="mob-prof-squircle" style={{ background: '#F43F5E' }}>
              <AlertTriangle size={18} strokeWidth={2.2} color="#FFFFFF" />
            </span>
            <span className="mob-prof-row-label">To'lovlar va qarzdorlar</span>
            <ChevronRight size={19} strokeWidth={2.1} className="mob-prof-chevron" />
          </button>

          <div className="mob-prof-divider" />

          <button
            type="button"
            className="mob-prof-row"
            onClick={openNotificationsDrawer}
          >
            <span className="mob-prof-squircle" style={{ background: '#6366F1' }}>
              <Bell size={18} strokeWidth={2.2} color="#FFFFFF" />
            </span>
            <span className="mob-prof-row-label">Bildirishnomalar</span>
            {unreadNotifsCount > 0 && (
              <span className="mob-prof-row-badge">{unreadNotifsCount}</span>
            )}
            <ChevronRight size={19} strokeWidth={2.1} className="mob-prof-chevron" />
          </button>
        </div>

        {/* Logout Card */}
        <div className="mob-prof-group-card" style={{ marginTop: 18 }}>
          <button
            type="button"
            className="mob-prof-row"
            id="mobRowLogout"
            onClick={openLogoutConfirmModal}
          >
            <span className="mob-prof-squircle" style={{ background: '#FFE4E6' }}>
              <LogOut size={18} strokeWidth={2.2} color="#E11D48" />
            </span>
            <span className="mob-prof-row-label" style={{ color: '#E11D48' }}>
              Tark etish
            </span>
            <ChevronRight size={19} strokeWidth={2.1} className="mob-prof-chevron" />
          </button>
        </div>
      </div>

      {/* ==================== MOBILE SLIDE-UP BOTTOM SHEETS ==================== */}
      {activeSheet && (
        <div
          className="mob-sheet-backdrop"
          onClick={() => setActiveSheet(null)}
          role="dialog"
          aria-modal="true"
          aria-label={SHEET_TITLES[activeSheet] || 'Sozlama'}
        >
          <div className="mob-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="mob-sheet-handle" />
            <div className="mob-sheet-header">
              <h2 className="mob-sheet-title">{SHEET_TITLES[activeSheet]}</h2>
              <button
                type="button"
                className="mob-sheet-close"
                aria-label="Yopish"
                onClick={() => setActiveSheet(null)}
              >
                <X size={18} strokeWidth={2.2} />
              </button>
            </div>

            {activeSheet === 'personal' && (
              <form className="mob-sheet-body" onSubmit={handleSaveMobilePersonal}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 4 }}>
                  <button
                    type="button"
                    className="mob-sheet-secondary-btn"
                    onClick={() => fileInputRef.current?.click()}
                    style={{ gap: 6, fontSize: 13.5 }}
                  >
                    <Camera size={16} />
                    <span>{teacher.avatar ? 'Rasmni yangilash' : 'Rasm yuklash'}</span>
                  </button>
                  {teacher.avatar && !avatarLoadError && (
                    <button
                      type="button"
                      className="mob-sheet-secondary-btn"
                      onClick={handleRemoveAvatar}
                      style={{ gap: 6, fontSize: 13.5, color: '#E11D48' }}
                    >
                      <Trash2 size={16} />
                      <span>Rasmni o&apos;chirish</span>
                    </button>
                  )}
                </div>
                <label className="mob-sheet-field">
                  <span>F.I.Sh.</span>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Ism familiya"
                  />
                </label>
                <label className="mob-sheet-field">
                  <span>Telefon raqam</span>
                  <input
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+998 (90) 380-01-30"
                  />
                </label>
                <label className="mob-sheet-field">
                  <span>Plastik karta raqami (faqat raqam)</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={cardNumber}
                    onChange={(e) => setCardNumber(formatCardNumberDigitsOnly(e.target.value))}
                    placeholder="8600 4924 7712 3821"
                    maxLength={19}
                  />
                </label>
                <button type="submit" className="mob-sheet-primary-btn">
                  Saqlash
                </button>
              </form>
            )}

            {activeSheet === 'social' && (
              <form className="mob-sheet-body" onSubmit={handleSaveMobileSocial}>
                <label className="mob-sheet-field">
                  <span>Telegram username</span>
                  <input
                    type="text"
                    value={telegram}
                    onChange={(e) => setTelegram(e.target.value)}
                    placeholder="@username"
                  />
                </label>
                <button type="submit" className="mob-sheet-primary-btn">
                  Saqlash
                </button>
              </form>
            )}

            {activeSheet === 'language' && (
              <div className="mob-sheet-body">
                {[
                  { id: 'uz', label: "O'zbek tili", sub: 'Asosiy interfeys tili' },
                  { id: 'en', label: 'English', sub: 'International mode' },
                  { id: 'ru', label: 'Русский', sub: 'Русский интерфейс' },
                ].map((lang) => {
                  const selected = appLanguage === lang.id;
                  return (
                    <button
                      key={lang.id}
                      type="button"
                      className={`mob-sheet-option ${selected ? 'is-selected' : ''}`}
                      onClick={() => {
                        updateAppLanguage(lang.id);
                        setActiveSheet(null);
                      }}
                    >
                      <div>
                        <div className="mob-sheet-option-title">{lang.label}</div>
                        <div className="mob-sheet-option-sub">{lang.sub}</div>
                      </div>
                      {selected && <Check size={18} strokeWidth={2.6} color="#1D4ED8" />}
                    </button>
                  );
                })}
              </div>
            )}

            {activeSheet === 'appearance' && (
              <div className="mob-sheet-body">
                <button
                  type="button"
                  className={`mob-sheet-option ${!isDark ? 'is-selected' : ''}`}
                  onClick={() => {
                    setTheme('light');
                    showToast('Kunduzgi rejim yoqildi');
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <Sun size={19} color="#F59E0B" />
                    <div>
                      <div className="mob-sheet-option-title">Kunduzgi</div>
                      <div className="mob-sheet-option-sub">Yorug' va tiniq fon</div>
                    </div>
                  </div>
                  {!isDark && <Check size={18} strokeWidth={2.6} color="#1D4ED8" />}
                </button>

                <button
                  type="button"
                  className={`mob-sheet-option ${isDark ? 'is-selected' : ''}`}
                  onClick={() => {
                    setTheme('dark');
                    showToast('Tungi rejim yoqildi');
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <Moon size={19} color="#818CF8" />
                    <div>
                      <div className="mob-sheet-option-title">Tungi</div>
                      <div className="mob-sheet-option-sub">Ko'zga qulay qorong'i rejim</div>
                    </div>
                  </div>
                  {isDark && <Check size={18} strokeWidth={2.6} color="#818CF8" />}
                </button>

                <button
                  type="button"
                  className={`mob-sheet-option ${privacyMode ? 'is-selected' : ''}`}
                  onClick={() => {
                    togglePrivacy();
                    showToast(!privacyMode ? 'Summani yashirish yoqildi' : "Summani ko'rsatish yoqildi");
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    {privacyMode ? <EyeOff size={19} color="#E11D48" /> : <Eye size={19} color="#64748B" />}
                    <div>
                      <div className="mob-sheet-option-title">Maxfiylik rejimi</div>
                      <div className="mob-sheet-option-sub">
                        {privacyMode ? "Oylik summalar yashirilgan" : "Oylik summalar ko'rinadi"}
                      </div>
                    </div>
                  </div>
                  <span className="mob-sheet-pill">{privacyMode ? 'Yoniq' : "O'chiq"}</span>
                </button>
              </div>
            )}

            {activeSheet === 'branch' && (
              <div className="mob-sheet-body">
                <div className="mob-sheet-info-box">
                  <div className="mob-sheet-info-row">
                    <span>Filial</span>
                    <strong>{teacher.branch || 'BIS English'}</strong>
                  </div>
                  <div className="mob-sheet-info-row">
                    <span>Biriktirilgan xona</span>
                    <strong>1-xona</strong>
                  </div>
                  <div className="mob-sheet-info-row">
                    <span>Lavozim</span>
                    <strong>O'qituvchi</strong>
                  </div>
                  <div className="mob-sheet-info-row">
                    <span>Faol guruhlar</span>
                    <strong>{groups.length} ta guruh</strong>
                  </div>
                </div>
                <button
                  type="button"
                  className="mob-sheet-primary-btn"
                  onClick={() => setActiveSheet(null)}
                >
                  Yopish
                </button>
              </div>
            )}

            {activeSheet === 'password' && (
              <form className="mob-sheet-body" onSubmit={handlePasswordSubmit}>
                <label className="mob-sheet-field">
                  <span>Joriy parol</span>
                  <div className="mob-sheet-input-wrap">
                    <input
                      type={showPwdFields ? 'text' : 'password'}
                      value={currentPwd}
                      onChange={(e) => setCurrentPwd(e.target.value)}
                      placeholder="Amaldagi parolingiz"
                      autoComplete="current-password"
                    />
                    <button
                      type="button"
                      className="mob-sheet-eye-btn"
                      aria-label="Parolni ko'rish"
                      onClick={() => setShowPwdFields((v) => !v)}
                    >
                      {showPwdFields ? <EyeOff size={17} /> : <Eye size={17} />}
                    </button>
                  </div>
                </label>

                <label className="mob-sheet-field">
                  <span>Yangi parol</span>
                  <input
                    type={showPwdFields ? 'text' : 'password'}
                    value={newPwd}
                    onChange={(e) => setNewPwd(e.target.value)}
                    placeholder="Kamida 6 ta belgi"
                    autoComplete="new-password"
                  />
                </label>

                <label className="mob-sheet-field">
                  <span>Yangi parolni tasdiqlang</span>
                  <input
                    type={showPwdFields ? 'text' : 'password'}
                    value={confirmPwd}
                    onChange={(e) => setConfirmPwd(e.target.value)}
                    placeholder="Yangi parolni qayta yozing"
                    autoComplete="new-password"
                  />
                </label>

                {pwdError && <div className="mob-sheet-error">{pwdError}</div>}

                <button type="submit" className="mob-sheet-primary-btn" disabled={pwdSaving}>
                  {pwdSaving ? 'Saqlanmoqda...' : 'Parolni yangilash'}
                </button>
              </form>
            )}

            {activeSheet === 'finance' && (
              <div className="mob-sheet-body">
                <div className="premium-bank-card" style={{ padding: 18 }}>
                  <div style={{ fontSize: 11, fontWeight: 700, opacity: 0.85 }}>
                    BIS PAYROLL • {cardNetworkLabel}
                  </div>
                  <div
                    style={{
                      fontSize: 21,
                      fontWeight: 800,
                      fontFamily: 'var(--font-mono)',
                      letterSpacing: '0.08em',
                      margin: '14px 0 10px',
                    }}
                  >
                    {displayedCardNumber}
                  </div>
                  <div style={{ fontSize: 12.5, opacity: 0.9, display: 'flex', justifyContent: 'space-between' }}>
                    <span>{teacher.name}</span>
                    <strong>Asosiy karta</strong>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <button
                    type="button"
                    className="mob-sheet-secondary-btn"
                    onClick={() => {
                      setActiveSheet(null);
                      openEditCardModal();
                    }}
                  >
                    Kartani o&apos;zgartirish
                  </button>
                  <button
                    type="button"
                    className="mob-sheet-primary-btn"
                    onClick={() => {
                      setActiveSheet(null);
                      openAddCardModal();
                    }}
                  >
                    + Yangi karta
                  </button>
                </div>

                {Array.isArray(coinsLog) && coinsLog.length > 0 && (
                  <div className="mob-sheet-info-box">
                    <div style={{ fontWeight: 800, fontSize: 13.5, marginBottom: 6, display: 'flex', alignItems: 'center', gap: 6 }}>
                      <Coins size={15} color="#F59E0B" /> Oxirgi bonus tangalar
                    </div>
                    {coinsLog.slice(0, 3).map((c, idx) => (
                      <div key={idx} className="mob-sheet-info-row">
                        <span>{c.name || c.reason}</span>
                        <strong style={{ color: '#16A34A' }}>{c.amount}</strong>
                      </div>
                    ))}
                  </div>
                )}

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <button
                    type="button"
                    className="mob-sheet-secondary-btn"
                    onClick={() => {
                      setActiveSheet(null);
                      navigate('/app/finance/paid');
                    }}
                  >
                    To'laganlar
                  </button>
                  <button
                    type="button"
                    className="mob-sheet-primary-btn"
                    onClick={() => {
                      setActiveSheet(null);
                      navigate('/app/finance/debtors');
                    }}
                  >
                    Qarzdorlar
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== CARD EDIT / ADD MODAL ==================== */}
      {cardModalMode && (
        <div
          className="overlay-backdrop open"
          onClick={() => setCardModalMode(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="modal-window"
            style={{ maxWidth: 440, width: '92%' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <div style={{ fontWeight: 800, fontSize: 16, color: 'var(--text-main)' }}>
                {cardModalMode === 'edit' ? "Karta raqamini o'zgartirish" : "Yangi plastik karta qo'shish"}
              </div>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => setCardModalMode(null)}
                aria-label="Yopish"
              >
                <X size={16} />
              </button>
            </div>
            <form onSubmit={handleSaveCardModal} style={{ padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div>
                <label className="page-subtitle">16 xonali karta raqami (faqat raqam):</label>
                <input
                  type="text"
                  inputMode="numeric"
                  id="inputModalCardNumber"
                  value={modalCardNumber}
                  onChange={(e) => setModalCardNumber(formatCardNumberDigitsOnly(e.target.value))}
                  placeholder="8600 4924 7712 3821"
                  maxLength={19}
                  autoFocus
                  style={{
                    width: '100%',
                    padding: '11px 14px',
                    borderRadius: 10,
                    border: '1px solid var(--border)',
                    marginTop: 6,
                    fontSize: 16,
                    fontWeight: 800,
                    fontFamily: 'var(--font-mono)',
                    letterSpacing: '0.06em',
                  }}
                />
              </div>
              {cardModalMode === 'add' && (
                <div>
                  <label className="page-subtitle">Karta nomi / turi:</label>
                  <input
                    type="text"
                    value={modalCardLabel}
                    onChange={(e) => setModalCardLabel(e.target.value)}
                    placeholder="Masalan: Asosiy UZCARD yoki HUMO"
                    style={{
                      width: '100%',
                      padding: '10px 14px',
                      borderRadius: 10,
                      border: '1px solid var(--border)',
                      marginTop: 6,
                      fontWeight: 600,
                    }}
                  />
                </div>
              )}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 4 }}>
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => setCardModalMode(null)}
                >
                  Bekor qilish
                </button>
                <button type="submit" className="btn btn-indigo">
                  Saqlash
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
