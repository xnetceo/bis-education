import React, { useEffect, useState } from 'react';
import InstallAppCard from '../../shared/components/InstallAppCard';
import ActiveSessionsCard from '../../shared/components/ActiveSessionsCard';
import TelegramSecurityCard from '../../shared/components/TelegramSecurityCard';
import {
  ArrowLeft,
  BarChart3,
  BookOpen,
  CalendarCheck,
  CheckCircle2,
  ChevronRight,
  Download,
  Eye,
  EyeOff,
  GraduationCap,
  Headphones,
  KeyRound,
  Layers,
  Lock,
  LogOut,
  MessageSquareText,
  Moon,
  PhoneCall,
  Plug,
  Save,
  Send,
  ShieldCheck,
  Sun,
  User,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import {
  useAuth,
  formatRoleLabelUz,
  formatSafeDisplayId,
} from '../auth/AuthContext';
import { useTheme } from '../../shared/hooks/useTheme';
import { stripRoleParentheses } from '../../shared/utils/validation';
import { getStoredAccessToken } from '../../shared/utils/avatar';
import { resolveApiUrl } from '../../shared/utils/apiBase';
import UserAvatar from '../../shared/components/ui/UserAvatar';
import ConfirmModal from '../../shared/components/feedback/ConfirmModal';

async function authJsonFetch(url, options = {}) {
  const token = getStoredAccessToken();
  const headers = {
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {}),
  };
  const resp = await fetch(resolveApiUrl(url), { ...options, headers });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    return { ok: false, error: data?.error || data?.message || `HTTP ${resp.status}`, ...data };
  }
  return data;
}

/**
 * Dedicated Reception / Director Personal Cabinet.
 * Matches Teacher's clean mobile Kabinet hub (mob-prof-hero-card + grouped rows)
 * while remaining strictly separate from Teacher salary & payout cards.
 */
export default function ReceptionCabinetPage() {
  const navigate = useNavigate();
  const { user, logout, refreshSession } = useAuth();
  const { isDark, toggleTheme } = useTheme();

  const [fullName, setFullName] = useState(stripRoleParentheses(user?.name || ''));
  const [phone, setPhone] = useState(user?.phone || '');
  const [telegramHandle, setTelegramHandle] = useState(user?.telegram || user?.telegramHandle || '');
  const [telegramChatId, setTelegramChatId] = useState(user?.telegramChatId || '');
  const [bioText, setBioText] = useState(user?.bio || '');

  const [loadingProfile, setLoadingProfile] = useState(true);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileMsg, setProfileMsg] = useState({ type: '', text: '' });
  const [activeSheet, setActiveSheet] = useState(null); // null | 'personal' | 'password' | 'install'

  // Password change state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [pwdError, setPwdError] = useState('');
  const [pwdSuccess, setPwdSuccess] = useState('');
  const [pwdSaving, setPwdSaving] = useState(false);
  const [confirmPwdModal, setConfirmPwdModal] = useState(false);
  const [confirmLogoutModal, setConfirmLogoutModal] = useState(false);

  const isDirectorRole = ['director', 'admin', 'owner', 'super_admin'].includes(
    String(user?.dbRole || user?.role || '').toLowerCase()
  );

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await authJsonFetch('/api/auth/profile');
        if (alive && res?.ok && res?.profile) {
          setFullName(stripRoleParentheses(res.profile.fullName || user?.name || ''));
          setPhone(res.profile.phone || '');
          setTelegramHandle(res.profile.telegramHandle || '');
          setTelegramChatId(res.profile.telegramChatId || '');
          setBioText(res.profile.bioText || '');
        }
      } catch {
        // Fallback to auth context
      } finally {
        if (alive) setLoadingProfile(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [user?.name]);

  const roleLabel = formatRoleLabelUz(user?.dbRole || user?.role);
  const displayId = formatSafeDisplayId(user?.id, user?.dbRole || user?.role, user?.phone);
  const displayName = fullName.trim() || stripRoleParentheses(user?.name || 'Xodim');

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setProfileMsg({ type: '', text: '' });
    if (fullName.trim().length < 2) {
      setProfileMsg({ type: 'error', text: "Ism-familiya kamida 2 ta harfdan iborat bo'lishi kerak." });
      return;
    }
    setSavingProfile(true);
    try {
      const normalizedTg = telegramHandle.trim()
        ? (telegramHandle.trim().startsWith('@') || telegramHandle.trim().startsWith('http')
          ? telegramHandle.trim()
          : `@${telegramHandle.trim().replace(/^@+/, '')}`)
        : '';
      const res = await authJsonFetch('/api/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          fullName: fullName.trim(),
          phone: phone.trim(),
          telegramHandle: normalizedTg,
          telegramChatId: telegramChatId.trim(),
          bioText: bioText.trim(),
        }),
      });
      if (!res?.ok) {
        setProfileMsg({ type: 'error', text: res?.error || "Profilni saqlab bo'lmadi." });
        return;
      }
      setTelegramHandle(normalizedTg);
      await refreshSession?.().catch(() => {});
      setProfileMsg({ type: 'success', text: "Profil ma'lumotlari muvaffaqiyatli saqlandi." });
    } catch (err) {
      setProfileMsg({ type: 'error', text: err?.message || "Tarmoq xatoligi yuz berdi." });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleRequestPasswordChange = (e) => {
    e.preventDefault();
    setPwdError('');
    setPwdSuccess('');
    if (!currentPassword.trim()) {
      setPwdError('Joriy parolni kiriting.');
      return;
    }
    if (newPassword.length < 6) {
      setPwdError("Yangi parol kamida 6 ta belgidan iborat bo'lishi kerak.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwdError('Yangi parol va tasdiqlash bir xil emas.');
      return;
    }
    setConfirmPwdModal(true);
  };

  const executePasswordChange = async () => {
    setPwdSaving(true);
    setPwdError('');
    try {
      const res = await authJsonFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      if (!res?.ok) {
        setPwdError(res?.error || res?.message || "Parolni yangilab bo'lmadi.");
        setConfirmPwdModal(false);
        return;
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setConfirmPwdModal(false);
      setPwdSuccess('Parolingiz muvaffaqiyatli yangilandi.');
    } catch (err) {
      setPwdError(err?.message || "Parolni yangilab bo'lmadi.");
      setConfirmPwdModal(false);
    } finally {
      setPwdSaving(false);
    }
  };

  const handleConfirmLogout = async () => {
    setConfirmLogoutModal(false);
    await logout();
    navigate('/login', { replace: true });
  };

  const cardStyle = {
    background: 'var(--bg-card)',
    border: '1px solid var(--border-primary)',
    borderRadius: 14,
    padding: 20,
  };

  const inputStyle = {
    width: '100%',
    padding: '10px 12px',
    borderRadius: 10,
    border: '1px solid var(--border-primary)',
    background: 'var(--bg-secondary)',
    color: 'var(--text-primary)',
    fontSize: 14,
    fontWeight: 500,
    outline: 'none',
  };

  const profileFormFields = (
    <form onSubmit={handleSaveProfile} className="space-y-4">
      {loadingProfile ? (
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>Yuklanmoqda...</p>
      ) : (
        <>
          <div>
            <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--text-secondary)' }}>
              Ism va familiya (F.I.Sh.)
            </label>
            <input
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Masalan: Nigora Rahimova"
              style={inputStyle}
              required
              minLength={2}
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--text-secondary)' }}>
              Telefon raqam
            </label>
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+998 90 123 45 67"
              style={inputStyle}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                Telegram username
              </label>
              <div className="relative">
                <Send size={14} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--text-secondary)' }} />
                <input
                  type="text"
                  value={telegramHandle}
                  onChange={(e) => setTelegramHandle(e.target.value)}
                  placeholder="@username"
                  style={{ ...inputStyle, paddingLeft: 32 }}
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                Telegram Chat ID
              </label>
              <input
                type="text"
                value={telegramChatId}
                onChange={(e) => setTelegramChatId(e.target.value)}
                placeholder="123456789"
                style={inputStyle}
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--text-secondary)' }}>
              Qisqacha izoh
            </label>
            <textarea
              rows={2}
              value={bioText}
              onChange={(e) => setBioText(e.target.value)}
              placeholder="Lavozim yoki ish vaqti..."
              style={{ ...inputStyle, resize: 'vertical' }}
            />
          </div>
          {profileMsg.text ? (
            <div
              className="text-xs font-medium px-3 py-2 rounded-lg flex items-center gap-2"
              style={{
                background: profileMsg.type === 'success' ? 'rgba(22, 163, 74, 0.1)' : 'rgba(220, 38, 38, 0.1)',
                color: profileMsg.type === 'success' ? '#15803d' : '#dc2626',
                border: `1px solid ${profileMsg.type === 'success' ? 'rgba(22,163,74,0.25)' : 'rgba(220,38,38,0.25)'}`,
              }}
            >
              {profileMsg.type === 'success' ? <CheckCircle2 size={14} /> : null}
              <span>{profileMsg.text}</span>
            </div>
          ) : null}
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={savingProfile}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-semibold text-white cursor-pointer"
              style={{ background: 'var(--accent-primary)', opacity: savingProfile ? 0.65 : 1 }}
            >
              <Save size={15} />
              {savingProfile ? 'Saqlanmoqda...' : "O'zgarishlarni saqlash"}
            </button>
          </div>
        </>
      )}
    </form>
  );

  const passwordFormFields = (
    <form onSubmit={handleRequestPasswordChange} className="space-y-4">
      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => setShowPwd((v) => !v)}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer"
          style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-primary)', color: 'var(--text-secondary)' }}
        >
          {showPwd ? <EyeOff size={13} /> : <Eye size={13} />}
          {showPwd ? 'Yashirish' : "Ko'rsatish"}
        </button>
      </div>
      <div>
        <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--text-secondary)' }}>Joriy parol</label>
        <input type={showPwd ? 'text' : 'password'} value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} autoComplete="current-password" style={inputStyle} />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--text-secondary)' }}>Yangi parol (min 6)</label>
          <input type={showPwd ? 'text' : 'password'} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} autoComplete="new-password" style={inputStyle} />
        </div>
        <div>
          <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--text-secondary)' }}>Tasdiqlash</label>
          <input type={showPwd ? 'text' : 'password'} value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} autoComplete="new-password" style={inputStyle} />
        </div>
      </div>
      {pwdError ? (
        <div className="text-xs font-medium px-3 py-2 rounded-lg" style={{ background: 'rgba(220, 38, 38, 0.1)', color: '#dc2626', border: '1px solid rgba(220, 38, 38, 0.25)' }}>
          {pwdError}
        </div>
      ) : null}
      {pwdSuccess ? (
        <div className="text-xs font-medium px-3 py-2 rounded-lg flex items-center gap-2" style={{ background: 'rgba(22, 163, 74, 0.1)', color: '#15803d', border: '1px solid rgba(22,163,74,0.25)' }}>
          <CheckCircle2 size={14} /><span>{pwdSuccess}</span>
        </div>
      ) : null}
      <div className="flex justify-end">
        <button
          type="submit"
          disabled={pwdSaving}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-semibold cursor-pointer"
          style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-primary)', color: 'var(--text-primary)' }}
        >
          <KeyRound size={15} />
          Parolni yangilash
        </button>
      </div>
    </form>
  );

  const mobileSections = [
    {
      title: "O'QUV JARAYONI",
      rows: [
        { to: '/reception/trials', label: 'Sinov darslari', icon: CalendarCheck, color: '#2563EB' },
        { to: '/reception/calls', label: "Qo'ng'iroqlar navbati", icon: PhoneCall, color: '#0EA5E9' },
        { to: '/reception/students', label: "O'quvchilar", icon: Users, color: '#4F46E5' },
        { to: '/reception/groups', label: 'Guruhlar', icon: Layers, color: '#7C3AED' },
        { to: '/reception/teachers', label: 'Ustozlar', icon: GraduationCap, color: '#0D9488' },
        { to: '/reception/library', label: 'Kutubxona', icon: BookOpen, color: '#D97706' },
      ],
    },
    {
      title: 'MOLIYA VA NAZORAT',
      rows: [
        { to: '/reception/finance', label: 'Moliya va Oylik', icon: Wallet, color: '#16A34A' },
        ...(isDirectorRole
          ? [{ to: '/reception/reports', label: 'Oylik hisobotlar', icon: BarChart3, color: '#0284C7' }]
          : []),
        { to: '/reception/tickets', label: 'Shikoyat va Support', icon: Headphones, color: '#EA580C' },
        { to: '/reception/sms', label: 'SMS va Kirish', icon: MessageSquareText, color: '#6366F1' },
        { to: '/reception/channels', label: 'Kanallar (TG / Meta)', icon: Plug, color: '#2AABEE' },
      ],
    },
  ];

  return (
    <div data-testid="reception-cabinet-page">
      {/* ==================== MOBILE VIEW (<= 900px) — 1:1 TEACHER KABINET HUB ==================== */}
      <div className="cabinet-mobile-view">
        <div className="mob-prof-hero-card">
          <div className="mob-prof-avatar-wrap">
            <UserAvatar src={user?.avatar} name={displayName} size={56} className="mob-prof-avatar-img" />
          </div>
          <button
            type="button"
            className="mob-prof-hero-trigger"
            onClick={() => setActiveSheet('personal')}
          >
            <div className="mob-prof-hero-meta">
              <div className="mob-prof-hero-name">{displayName}</div>
              <div className="mob-prof-hero-phone" style={{ fontVariantNumeric: 'tabular-nums' }}>
                {roleLabel} • {displayId}
              </div>
            </div>
            <ChevronRight size={20} strokeWidth={2.1} className="mob-prof-chevron" />
          </button>
        </div>

        {mobileSections.map((sec) => (
          <React.Fragment key={sec.title}>
            <div className="mob-prof-section-title">{sec.title}</div>
            <div className="mob-prof-group-card">
              {sec.rows.map((row, idx) => {
                const Icon = row.icon;
                return (
                  <React.Fragment key={row.to}>
                    {idx > 0 && <div className="mob-prof-divider" />}
                    <button
                      type="button"
                      className="mob-prof-row"
                      onClick={() => navigate(row.to)}
                    >
                      <span className="mob-prof-squircle" style={{ background: row.color }}>
                        <Icon size={18} strokeWidth={2.1} color="#FFFFFF" />
                      </span>
                      <span className="mob-prof-row-label">{row.label}</span>
                      <ChevronRight size={19} strokeWidth={2} className="mob-prof-chevron" />
                    </button>
                  </React.Fragment>
                );
              })}
            </div>
          </React.Fragment>
        ))}

        <div className="mob-prof-section-title">SOZLAMALAR</div>
        <div className="mob-prof-group-card">
          <button type="button" className="mob-prof-row" onClick={() => setActiveSheet('personal')}>
            <span className="mob-prof-squircle" style={{ background: '#1D4ED8' }}>
              <User size={18} strokeWidth={2.1} color="#FFFFFF" />
            </span>
            <span className="mob-prof-row-label">Shaxsiyat</span>
            <ChevronRight size={19} strokeWidth={2} className="mob-prof-chevron" />
          </button>
          <div className="mob-prof-divider" />
          <button type="button" className="mob-prof-row" onClick={toggleTheme}>
            <span className="mob-prof-squircle" style={{ background: '#111827' }}>
              {isDark ? <Sun size={18} strokeWidth={2.1} color="#FBBF24" /> : <Moon size={18} strokeWidth={2.1} color="#FFFFFF" />}
            </span>
            <span className="mob-prof-row-label">Ko&apos;rinish</span>
            <span className="mob-prof-row-value">{isDark ? 'Tungi' : 'Kunduzgi'}</span>
            <ChevronRight size={19} strokeWidth={2} className="mob-prof-chevron" />
          </button>
          <div className="mob-prof-divider" />
          <button type="button" className="mob-prof-row" onClick={() => setActiveSheet('password')}>
            <span className="mob-prof-squircle" style={{ background: '#71717A' }}>
              <Lock size={18} strokeWidth={2.1} color="#FFFFFF" />
            </span>
            <span className="mob-prof-row-label">Parolni yangilash</span>
            <ChevronRight size={19} strokeWidth={2} className="mob-prof-chevron" />
          </button>
          <div className="mob-prof-divider" />
          <button type="button" className="mob-prof-row" onClick={() => setActiveSheet('sessions')}>
            <span className="mob-prof-squircle" style={{ background: '#0F766E' }}>
              <ShieldCheck size={18} strokeWidth={2.1} color="#FFFFFF" />
            </span>
            <span className="mob-prof-row-label">Faol sessiyalar</span>
            <ChevronRight size={19} strokeWidth={2} className="mob-prof-chevron" />
          </button>
          <div className="mob-prof-divider" />
          <button type="button" className="mob-prof-row" onClick={() => setActiveSheet('install')}>
            <span className="mob-prof-squircle" style={{ background: '#2563EB' }}>
              <Download size={18} strokeWidth={2.1} color="#FFFFFF" />
            </span>
            <span className="mob-prof-row-label">Ilovani o&apos;rnatish</span>
            <ChevronRight size={19} strokeWidth={2} className="mob-prof-chevron" />
          </button>
          <div className="mob-prof-divider" />
          <button type="button" className="mob-prof-row" onClick={() => setConfirmLogoutModal(true)}>
            <span className="mob-prof-squircle" style={{ background: '#DC2626' }}>
              <LogOut size={18} strokeWidth={2.1} color="#FFFFFF" />
            </span>
            <span className="mob-prof-row-label" style={{ color: '#DC2626' }}>Chiqish</span>
            <ChevronRight size={19} strokeWidth={2} className="mob-prof-chevron" />
          </button>
        </div>
      </div>

      {/* ==================== DESKTOP VIEW (> 900px) ==================== */}
      <div className="cabinet-desktop-view space-y-5 pb-8">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => navigate('/reception/dashboard')}
              className="inline-flex items-center justify-center w-9 h-9 rounded-lg cursor-pointer shrink-0"
              style={{ background: 'var(--bg-card)', border: '1px solid var(--border-primary)', color: 'var(--text-primary)' }}
              aria-label="Orqaga"
            >
              <ArrowLeft size={16} />
            </button>
            <div className="min-w-0">
              <h1 className="text-lg sm:text-xl font-bold truncate" style={{ color: 'var(--text-primary)' }}>
                Shaxsiy kabinet
              </h1>
              <p className="text-xs sm:text-sm truncate" style={{ color: 'var(--text-secondary)' }}>
                {roleLabel} profili va xavfsizlik sozlamalari
              </p>
            </div>
          </div>
          <span
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold tabular-nums"
            style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-primary)', color: 'var(--text-secondary)' }}
          >
            <ShieldCheck size={14} style={{ color: 'var(--accent-primary)' }} />
            ID: {displayId}
          </span>
        </div>

        <div style={cardStyle} className="flex flex-col sm:flex-row sm:items-center gap-4">
          <UserAvatar src={user?.avatar} name={displayName} size={64} />
          <div className="min-w-0 flex-1">
            <div className="text-base sm:text-lg font-bold truncate" style={{ color: 'var(--text-primary)' }}>
              {displayName}
            </div>
            <div className="text-xs sm:text-sm mt-0.5 flex items-center gap-2 flex-wrap" style={{ color: 'var(--text-secondary)' }}>
              <span>{roleLabel}</span>
              <span>•</span>
              <span>{user?.branch || 'Asosiy filial'}</span>
              {phone ? <><span>•</span><span className="tabular-nums">{phone}</span></> : null}
            </div>
            <p className="text-xs mt-2" style={{ color: 'var(--text-secondary)' }}>
              Ustozlarning to&apos;lov kartalari va oylik hisob-kitoblari faqat <strong>Ustozlar</strong> hamda <strong>Moliya</strong> bo&apos;limlarida yuritiladi.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div style={cardStyle} className="space-y-4">
            <div className="flex items-center gap-2">
              <User size={17} style={{ color: 'var(--accent-primary)' }} />
              <h2 className="text-base font-bold" style={{ color: 'var(--text-primary)' }}>Shaxsiy ma&apos;lumotlar</h2>
            </div>
            {profileFormFields}
          </div>

          <div className="space-y-5">
            <div style={cardStyle} className="space-y-4">
              <div className="flex items-center gap-2">
                <KeyRound size={17} style={{ color: 'var(--accent-primary)' }} />
                <h2 className="text-base font-bold" style={{ color: 'var(--text-primary)' }}>Parolni yangilash</h2>
              </div>
              {passwordFormFields}
            </div>

            <div style={cardStyle} className="space-y-3">
              <h2 className="text-base font-bold" style={{ color: 'var(--text-primary)' }}>Sozlamalar va chiqish</h2>
              <div className="flex items-center justify-between gap-3 py-2 border-b" style={{ borderColor: 'var(--border-primary)' }}>
                <div>
                  <div className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Interfeys ko&apos;rinishi</div>
                  <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>{isDark ? 'Tungi rejim yoqilgan' : 'Kunduzgi rejim yoqilgan'}</div>
                </div>
                <button
                  type="button"
                  onClick={toggleTheme}
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer"
                  style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-primary)', color: 'var(--text-primary)' }}
                >
                  {isDark ? <Sun size={14} /> : <Moon size={14} />}
                  {isDark ? 'Kunduzgi' : 'Tungi'}
                </button>
              </div>
              <div className="flex items-center justify-between gap-3 pt-1">
                <div>
                  <div className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Tizimdan chiqish</div>
                  <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>Joriy sessiyani xavfsiz yakunlash</div>
                </div>
                <button
                  type="button"
                  onClick={() => setConfirmLogoutModal(true)}
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer"
                  style={{ background: 'rgba(220, 38, 38, 0.08)', border: '1px solid rgba(220, 38, 38, 0.25)', color: '#dc2626' }}
                >
                  <LogOut size={14} />
                  Chiqish
                </button>
              </div>
            </div>
          </div>
        </div>

        <div className="mt-5 space-y-5">
          <TelegramSecurityCard compact />
          <ActiveSessionsCard compact />
          <InstallAppCard compact />
        </div>
      </div>

      {/* Mobile Sheets for Personal / Password / Install */}
      {activeSheet && (
        <div
          className="fixed inset-0 z-[480] bg-black/55 flex items-end md:hidden"
          onClick={() => setActiveSheet(null)}
        >
          <div
            className="w-full rounded-t-2xl p-5 max-h-[88vh] overflow-y-auto space-y-4"
            style={{ background: 'var(--bg-card)', borderTop: '1px solid var(--border-primary)', color: 'var(--text-primary)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">
                {activeSheet === 'personal'
                  ? 'Shaxsiyat'
                  : activeSheet === 'password'
                    ? 'Parolni yangilash'
                    : activeSheet === 'sessions'
                      ? 'Faol sessiyalar'
                      : "Ilovani o'rnatish"}
              </h3>
              <button
                type="button"
                onClick={() => setActiveSheet(null)}
                className="w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer"
                style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-primary)' }}
                aria-label="Yopish"
              >
                <X size={16} />
              </button>
            </div>
            {activeSheet === 'personal' && profileFormFields}
            {activeSheet === 'password' && passwordFormFields}
            {activeSheet === 'sessions' && <ActiveSessionsCard compact />}
            {activeSheet === 'install' && <InstallAppCard compact />}
          </div>
        </div>
      )}

      <ConfirmModal
        open={confirmPwdModal}
        title="Parolni yangilashni tasdiqlaysizmi?"
        description="Yangi parol saqlanadi va keyingi kirishda shu paroldan foydalanasiz."
        confirmLabel="Ha, yangilash"
        variant="primary"
        loading={pwdSaving}
        onConfirm={executePasswordChange}
        onCancel={() => setConfirmPwdModal(false)}
      />

      <ConfirmModal
        open={confirmLogoutModal}
        title="Tizimdan chiqishni tasdiqlaysizmi?"
        description="Ishni davom ettirish uchun qayta login qilishingiz kerak bo'ladi."
        confirmLabel="Chiqish"
        variant="danger"
        onConfirm={handleConfirmLogout}
        onCancel={() => setConfirmLogoutModal(false)}
      />
    </div>
  );
}
