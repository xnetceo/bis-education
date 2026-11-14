import React, { useState, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { usePlatform } from '../platform/PlatformContext';

export default function CabinetScreen() {
  const navigate = useNavigate();
  const {
    teacher,
    saveTeacherProfile,
    groups,
    formatMoney,
    formatSharePct,
    showToast,
  } = usePlatform();

  const [name, setName] = useState(teacher.name);
  const [phone, setPhone] = useState(teacher.phone);
  const [telegram, setTelegram] = useState(teacher.telegram);
  const [bio, setBio] = useState(teacher.bio);
  const fileInputRef = useRef(null);

  let totalPaid = 0;
  groups.forEach((g) => {
    totalPaid += g.paidCount * g.price;
  });
  const myShare = Math.round(totalPaid * (teacher.sharePct / 100));

  const handleAvatarChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      if (typeof ev.target?.result === 'string') {
        saveTeacherProfile({ avatar: ev.target.result });
        showToast('Profil rasmingiz muvaffaqiyatli yangilandi!');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSaveChanges = () => {
    saveTeacherProfile({
      name: name.trim() || teacher.name,
      phone: phone.trim() || teacher.phone,
      telegram: telegram.trim() || teacher.telegram,
      bio: bio.trim() || teacher.bio,
    });
  };

  return (
    <section className="screen-view active" id="screen-cabinet">
      <div className="section-header-bar">
        <div>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => navigate('/app/home')}
            style={{ marginBottom: 8 }}
          >
            ← Boshqaruv paneliga qaytish
          </button>
          <h1 className="page-h1">Shaxsiy kabinet va Moliya</h1>
          <div className="page-subtitle">
            Ustoz shaxsiy ma'lumotlari, xalqaro sertifikatlar va joriy oylik hisoblangan ulush tahlili
          </div>
        </div>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        onChange={handleAvatarChange}
        style={{ display: 'none' }}
      />

      <div className="cabinet-grid-2">
        {/* Left: Teacher Profile + Admin Locked Info + Editable Contact */}
        <div className="card-box" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
            <div className="cabinet-avatar-wrap">
              <img src={teacher.avatar} alt={teacher.name} />
              <button
                type="button"
                className="cabinet-cam-btn"
                onClick={() => fileInputRef.current?.click()}
                title="Profil rasmini yangilash"
              >
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.2">
                  <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                  <circle cx="12" cy="13" r="4" />
                </svg>
              </button>
            </div>
            <div>
              <div style={{ fontSize: 20, fontWeight: 800, color: 'var(--text-main)' }}>{teacher.name}</div>
              <div className="page-subtitle" style={{ marginTop: 2 }}>
                {teacher.role}
              </div>
              <div style={{ fontSize: 12, color: '#4338CA', fontWeight: 700, marginTop: 4 }}>
                {teacher.branch} • ID: T-101
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, paddingTop: 4, borderTop: '1px solid var(--border)' }}>
            <span className="fin-capsule" style={{ background: '#EEF2FF', color: '#4338CA', border: '1px solid #C7D2FE' }}>
              IELTS Academic 8.5
            </span>
            <span className="fin-capsule" style={{ background: '#ECFDF5', color: '#059669', border: '1px solid #A7F3D0' }}>
              Cambridge CELTA Pass A
            </span>
            <span className="fin-capsule" style={{ background: '#FFFBEB', color: '#B45309', border: '1px solid #FDE68A' }}>
              A-Liga Katta Ustoz (#2)
            </span>
          </div>

          <div>
            <div style={{ fontWeight: 800, fontSize: 14, color: 'var(--text-main)', marginBottom: 8 }}>
              🔒 Markaz Ma'muriyati (Admin) Tomonidan Belgilangan Ma'lumotlar
            </div>
            <div className="page-subtitle" style={{ marginBottom: 10 }}>
              Ushbu kasbiy va tarif ko'rsatkichlari faqat O'quv bo'limi hamda Moliya admini tomonidan o'zgartiriladi:
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 16 }}>
              {[
                { label: 'Daraja va Toifa 🔒', val: 'Katta Ustoz (Senior • A-Liga)', color: 'var(--text-main)' },
                { label: 'Tasdiqlangan Sertifikat 🔒', val: 'IELTS 8.5 • CELTA Pass A', color: '#4338CA' },
                { label: 'Biriktirilgan Filial va Xona 🔒', val: `${teacher.branch} (3-xona)`, color: 'var(--text-main)' },
                { label: 'Oylik Ulush Tarifi 🔒', val: `${formatSharePct()} (50% baza + 2% KPI)`, color: '#059669' },
                { label: 'Mehnat Shartnomasi va Staj 🔒', val: '#BIS-101 • 3 yil 4 oy', color: 'var(--text-main)' },
                { label: 'Joriy KPI Reytingi 🔒', val: "96.4% (Markazda 2-o'rin)", color: '#B45309' },
              ].map((item) => (
                <div
                  key={item.label}
                  style={{
                    padding: '10px 12px',
                    borderRadius: 10,
                    background: 'var(--bg-subtle)',
                    border: '1px solid var(--border)',
                  }}
                >
                  <div className="page-subtitle">{item.label}</div>
                  <div style={{ fontWeight: 800, color: item.color, marginTop: 2 }}>{item.val}</div>
                </div>
              ))}
            </div>

            <div style={{ fontWeight: 800, fontSize: 14, color: 'var(--text-main)', marginBottom: 10 }}>
              ✏️ Ustoz O'zi Boshqaradigan Aloqa Ma'lumotlari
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
                <label className="page-subtitle">Shaxsiy telefon raqam:</label>
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  style={{ width: '100%', padding: '9px 12px', border: '1px solid var(--border)', borderRadius: 10, marginTop: 4, fontWeight: 600 }}
                />
              </div>
              <div>
                <label className="page-subtitle">Telegram / Qo'shimcha aloqa:</label>
                <input
                  type="text"
                  value={telegram}
                  onChange={(e) => setTelegram(e.target.value)}
                  style={{ width: '100%', padding: '9px 12px', border: '1px solid var(--border)', borderRadius: 10, marginTop: 4, fontWeight: 600 }}
                />
              </div>
              <div>
                <label className="page-subtitle">Dars uslubi va eslatma:</label>
                <input
                  type="text"
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  style={{ width: '100%', padding: '9px 12px', border: '1px solid var(--border)', borderRadius: 10, marginTop: 4, fontWeight: 600 }}
                />
              </div>
            </div>
            <button
              type="button"
              className="btn btn-indigo"
              onClick={handleSaveChanges}
              style={{ marginTop: 16 }}
            >
              Aloqa ma'lumotlarini saqlash
            </button>
          </div>
        </div>

        {/* Right: Premium Corporate Payroll Card & Per-group Share Breakdown */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="premium-bank-card">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 18 }}>
              <div>
                <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'rgba(255,255,255,0.78)' }}>
                  BIS TEACHER • CORPORATE PAYROLL
                </div>
                <div style={{ fontSize: 14, fontWeight: 700, color: '#FFFFFF', marginTop: 2 }}>
                  Joriy Oylik Hisoblangan Ulush ({formatSharePct()})
                </div>
              </div>
              <svg viewBox="0 0 36 26" width="38" height="28" fill="none">
                <rect x="1" y="1" width="34" height="24" rx="5" fill="rgba(255,255,255,0.18)" stroke="rgba(255,255,255,0.45)" strokeWidth="1.4" />
                <line x1="1" y1="10" x2="35" y2="10" stroke="rgba(255,255,255,0.4)" strokeWidth="1.2" />
                <line x1="13" y1="10" x2="13" y2="25" stroke="rgba(255,255,255,0.4)" strokeWidth="1.2" />
              </svg>
            </div>
            <div style={{ fontSize: 32, fontWeight: 900, color: '#FFFFFF', letterSpacing: '-0.02em', marginBottom: 8 }}>
              {formatMoney(myShare)}
            </div>
            <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.86)', fontWeight: 500, marginBottom: 18 }}>
              Guruhlarning to'langan jami tushumi: <strong style={{ color: '#FFFFFF' }}>{formatMoney(totalPaid)}</strong> ({groups.length} ta guruh)
            </div>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                paddingTop: 14,
                borderTop: '1px solid rgba(255,255,255,0.18)',
                fontSize: 12.5,
                color: 'rgba(255,255,255,0.9)',
              }}
            >
              <span>UZCARD • 8600 49** **** 3821</span>
              <span style={{ fontWeight: 800, color: '#A5F3FC' }}>● Tasdiqlangan ({formatSharePct()})</span>
            </div>
          </div>

          <div className="card-box">
            <div style={{ fontWeight: 800, fontSize: 14.5, color: 'var(--text-main)', marginBottom: 10 }}>
              Guruhlar kesimida oylik ulush hisoboti
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {groups.map((g) => {
                const gPaid = g.paidCount * g.price;
                const gShare = Math.round(gPaid * (teacher.sharePct / 100));
                return (
                  <div
                    key={g.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '9px 12px',
                      borderRadius: 10,
                      background: 'var(--bg-subtle)',
                      border: '1px solid var(--border)',
                      fontSize: 13,
                    }}
                  >
                    <div>
                      <strong style={{ color: 'var(--text-main)' }}>
                        {g.time} • {g.name}
                      </strong>{' '}
                      <span className="page-subtitle">({g.paidCount} nafar)</span>
                    </div>
                    <div style={{ fontWeight: 800, color: '#4338CA' }}>{formatMoney(gShare)}</div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
