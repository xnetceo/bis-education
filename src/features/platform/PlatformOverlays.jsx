import React, { useState, useEffect, useRef } from 'react';
import { useTheme } from '../../shared/hooks/useTheme';
import { usePlatform } from './PlatformContext';
import {
  STATUS_CARDS_META,
  RANK_LIST,
  GROUP_SYLLABUS_MAP,
  LIBRARY_BOOKS_CATALOG,
} from './mockData';
import { getNowTimeStr } from '../../shared/utils/format';

export default function PlatformOverlays() {
  const {
    teacher,
    groups,
    students,
    activeGroupId,
    setMergedUnitsText,
    setJournalOnlyNotDone,
    setStudentAttendance,
    giveCoinToStudent,
    removeStudentWithUndo,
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
  } = usePlatform();

  const { theme, setTheme } = useTheme();

  // Escape handler for modals, drawers, and TV reader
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
      {modalState && <UniversalModal modalState={modalState} closeModal={closeModal} theme={theme} setTheme={setTheme} />}
      {drawerState && <UniversalDrawer drawerState={drawerState} closeDrawer={closeDrawer} />}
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

    useEffect(() => {
      setStatusGroupFilter('all');
      setStatusSubTab(0);
      if (type === 'attReason' && payload?.studentId) {
        const s = students.find((x) => x.id === payload.studentId);
        setCustomReason(s?.attReason || '');
      }
    }, [type, payload]);

    let title = "Ma'lumot";
    let body = null;

    if (type === 'statusList') {
      const meta = STATUS_CARDS_META.find((m) => m.key === payload.statusKey) || STATUS_CARDS_META[0];
      title = `${meta.label} (${meta.count} nafar)`;
      const filtered = students.filter((s) => {
        if (statusGroupFilter !== 'all' && s.group !== statusGroupFilter) return false;
        if (payload.statusKey === 'active') return s.finance === 'paid';
        if (payload.statusKey === 'absent') return s.att === 'absent';
        return s.status === payload.statusKey || payload.statusKey === 'active';
      });

      body = (
        <>
          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: 14 }}>
            <div className="day-filter-pills">
              {[
                { id: 'all', label: 'Barcha guruhlar' },
                { id: 'ENG-253', label: '09:00 • ENG-253' },
                { id: 'ENG-512', label: '14:00 • ENG-512' },
                { id: 'ENG-754', label: '15:30 • ENG-754' },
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
                          {s.name} <span style={{ color: 'var(--indigo-700)' }}>({s.id})</span>
                        </div>
                        <div className="page-subtitle">
                          {gObj.time} • {gObj.name} ({gObj.daysUz})
                        </div>
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                      <span className={`fin-capsule ${s.rating >= 80 ? 'fin-paid' : s.rating >= 60 ? 'fin-pending' : 'fin-unpaid'}`}>
                        O'zlashtirish: {s.rating}%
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
                        Xabar yozish
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          closeModal();
                          jumpToJournalGroup(s.group);
                        }}
                        className="btn btn-indigo btn-sm"
                      >
                        Jurnalda ochish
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
      title = `${st.name} — Rag'batlantirish tangasi berish`;
      body = (
        <div>
          <p className="page-subtitle" style={{ marginBottom: 14 }}>
            O'quvchining joriy yig'gan tangalari: <strong>{st.coins} ta tanga</strong>
          </p>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-green"
              onClick={() => {
                giveCoinToStudent(st.id, 5, "Ustoz rag'batlantirishi");
                closeModal();
              }}
            >
              +5 Tanga (Faol qatnashgani uchun)
            </button>
            <button
              type="button"
              className="btn btn-indigo"
              onClick={() => {
                giveCoinToStudent(st.id, 10, "A'lo natija uchun mukofot");
                closeModal();
              }}
            >
              +10 Tanga (A'lo javob va vazifa uchun)
            </button>
          </div>
        </div>
      );
    } else if (type === 'attReason') {
      const s = students.find((x) => x.id === payload.studentId) || students[0];
      const isLate = payload.attType === 'late';
      const presets = isLate
        ? [
            "Yo'lda probka (tirbandlik) — 10 daqiqa kechikdi",
            'Avtobus / metro kechikkani sababli',
            'Maktab darsi kech tugagani sababli',
          ]
        : [
            "Shifokor ko'rigida (Salomatligi sababli)",
            'Ota-onasi oldindan ruxsat olgan',
            'Oilaviy tadbir / safarda',
          ];
      title = `${s.name} — ${isLate ? 'Kechikish sababini' : "Sababli dars qoldirish izohini"} kiriting`;
      body = (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="page-subtitle">Tezkor sabablardan birini tanlang yoki pastga o'zingiz yozing:</div>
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
            <label className="page-subtitle">Boshqa sababni yozish (masalan: yo'lda probka, kasal va h.k.):</label>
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
                const val = customReason.trim() || (isLate ? "Yo'lda probka" : 'Sababli');
                setStudentAttendance(s.id, payload.attType, val);
                closeModal();
                showToast(`${s.name} sababi saqlandi: ${val}`);
              }}
            >
              Sababni saqlash
            </button>
            <button
              type="button"
              className="btn btn-red"
              onClick={() => {
                setStudentAttendance(s.id, 'absent', '🚨 Kelmadi — Qabulxona ogohlantirildi!');
                closeModal();
                showToast(`🚨 ${s.name} kelmadi: Qabulxonaga tezkor xabar yuborildi!`);
              }}
            >
              Kelmadi (Qabulxonani ogohlantirish)
            </button>
          </div>
        </div>
      );
    } else if (type === 'scoreXray') {
      const s = students.find((x) => x.id === payload.studentId) || students[0];
      const score = payload.score ?? s.rating;
      title = `${s.name} (${s.id}) — Uy Vazifasi Tekshiruvi (${score}%)`;
      body = (
        <div>
          <div className="xray-widgets-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', marginBottom: 16 }}>
            <div className="xray-card">
              <span className="page-subtitle">Topshirilgan vaqt</span>
              <strong>21.10.2026, soat 21:15</strong>
            </div>
            <div className="xray-card">
              <span className="page-subtitle">1-urinish va Tuzatish</span>
              <strong>1-urinish: 64% ➔ Yakuniy: {score}%</strong>
            </div>
            <div className="xray-card">
              <span className="page-subtitle">Tushunmagan qoidasi</span>
              <strong style={{ color: 'var(--indigo-900)' }}>{s.weak}</strong>
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 14 }}>
            <div className="card-box">
              <strong>Yozma daftar mashqi (42-bet, 4-mashq)</strong>
              <div style={{ marginTop: 10, padding: 14, background: 'var(--bg-subtle)', border: '1px solid var(--border)', borderRadius: 10, fontSize: 13, lineHeight: 1.7 }}>
                1. Yesterday at 6 PM I{' '}
                <span style={{ background: 'var(--rose-100)', color: 'var(--rose-600)', padding: '2px 6px', borderRadius: 4 }}>was watch</span> ➔{' '}
                <span style={{ background: 'var(--emerald-100)', color: 'var(--emerald-600)', padding: '2px 6px', borderRadius: 4 }}>was watching</span> TV.
                <br />
                2. While she was cooking, the phone rang.
                <br />
                3. What were you doing when I called?
              </div>
            </div>
            <div className="card-box">
              <strong>Og'zaki nutq yozuvi va Tushuntirish yuborish</strong>
              <p className="page-subtitle" style={{ margin: '8px 0' }}>
                O'quvchiga xatosi bo'yicha darhol tushuntirish xabarini yuborishingiz mumkin:
              </p>
              <button
                type="button"
                className="btn btn-indigo btn-sm"
                onClick={() => {
                  closeModal();
                  openMiniChatDrawer(s.id);
                }}
              >
                O'quvchiga qoidani chatda tushuntirib yozish
              </button>
            </div>
          </div>
        </div>
      );
    } else if (type === 'supportBook') {
      const s = students.find((x) => x.id === payload.studentId) || students[0];
      title = `${s.name} — Yordamchi Ustoz Darsiga Yozish`;
      body = (
        <div>
          <p className="page-subtitle" style={{ marginBottom: 14 }}>
            Yordamchi ustoz: <strong>Malika Ahmedova</strong> • Xonada hozir: <strong>3 / 5 o'quvchi</strong>
          </p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <button
              type="button"
              className="btn btn-indigo"
              onClick={() => {
                bookSupportSlot(s.name, '14:30');
                closeModal();
              }}
            >
              Soat 14:30 – 15:00 ga yozish (5 ta bo'sh joy bor)
            </button>
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => {
                bookSupportSlot(s.name, '15:30');
                closeModal();
              }}
            >
              Soat 15:30 – 16:00 ga yozish (4 ta bo'sh joy bor)
            </button>
          </div>
        </div>
      );
    } else if (type === 'mergeUnits') {
      title = "Mavzularni Qo'shib O'tish (Merge Units)";
      body = (
        <div>
          <p className="page-subtitle" style={{ marginBottom: 12 }}>
            Bugungi darsda ikkita mavzuni birlashtirib o'tish uchun tanlang:
          </p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <button
              type="button"
              className="btn btn-indigo"
              onClick={() => {
                setMergedUnitsText('Pre-Intermediate • Unit 12.3 + 12.4');
                closeModal();
                showToast('Unit 12.3 va Unit 12.4 muvaffaqiyatli birlashtirildi!');
              }}
            >
              Pre-Intermediate • Unit 12.3 + Unit 12.4 (Birlashtirish)
            </button>
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => {
                setMergedUnitsText('');
                closeModal();
              }}
            >
              Standart bitta mavzuga qaytarish
            </button>
          </div>
        </div>
      );
    } else if (type === 'hwMistake') {
      title = "4-Mashq Tahlili — Past Continuous So'roq Shakli";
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
            Jurnalda faqat vazifa bajarmaganlarni ajratish
          </button>
        </div>
      );
    } else if (type === 'coinsHistory') {
      title = "O'quvchilarga Berilgan Bonus Tangalar Tarixi";
      body = (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {coinsLog.map((c, idx) => (
            <div key={idx} className="card-box" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
              <div>
                <strong>
                  {c.name} ({c.group})
                </strong>
                <div className="page-subtitle">
                  {c.reason} • Soat {c.time}
                </div>
              </div>
              <span className="fin-capsule fin-paid">{c.amount} Tanga</span>
            </div>
          ))}
        </div>
      );
    } else if (type === 'settings') {
      title = 'Tizim Sozlamalari (Platform Settings)';
      body = (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="card-box">
            <div style={{ fontWeight: 800, fontSize: 14, marginBottom: 8 }}>Interfeys Mavzusi (Theme)</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <button
                type="button"
                className="btn btn-outline"
                style={theme === 'light' ? { borderColor: 'var(--indigo-600)', background: 'var(--indigo-50)', color: 'var(--indigo-900)' } : {}}
                onClick={() => {
                  setTheme('light');
                  showToast("Yorug' rejim (Light Mode) faollashtirildi");
                }}
              >
                <span>☀️ Yorug' (Light)</span>
              </button>
              <button
                type="button"
                className="btn btn-outline"
                style={theme === 'dark' ? { borderColor: 'var(--indigo-500)', background: 'rgba(99,102,241,0.18)', color: '#F8FAFC' } : {}}
                onClick={() => {
                  setTheme('dark');
                  showToast("Tungi rejim (Dark Mode) faollashtirildi (Chat o'z mavzusida qoldi)");
                }}
              >
                <span>🌙 Tungi (Dark)</span>
              </button>
            </div>
          </div>

          <div className="card-box">
            <div style={{ fontWeight: 800, fontSize: 14, marginBottom: 8 }}>Tizim Tili (Language)</div>
            <select
              value={appLang}
              onChange={(e) => setAppLang(e.target.value)}
              style={{ width: '100%', padding: '9px 12px', border: '1.5px solid var(--border)', borderRadius: 10, fontSize: 13, fontWeight: 600 }}
            >
              <option value="uz">O'zbek tili (Lotin)</option>
              <option value="en">English (US)</option>
              <option value="ru">Русский язык</option>
            </select>
          </div>

          <div className="card-box">
            <div style={{ fontWeight: 800, fontSize: 14, marginBottom: 8 }}>Xavfsizlik: Yangi Parol O'rnatish</div>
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
                  showToast(`Sozlamalar muvaffaqiyatli saqlandi (${getNowTimeStr()})`);
                }}
              >
                Saqlash
              </button>
            </div>
          </div>
        </div>
      );
    } else if (type === 'teacherMetrics') {
      const t = RANK_LIST.find((x) => x.name === payload.teacherName) || RANK_LIST[1];
      title = `${t.isMe ? teacher.name : t.name} — 4 ta Yo'nalish Ko'rsatkichi (${t.score}%)`;
      body = (
        <div className="skill-bars-list">
          {[
            { label: "1. O'quvchilarning imtihon va o'zlashtirish o'sishi", val: t.m1, color: '#059669' },
            { label: "2. O'quvchilarni guruhda saqlab qolish ko'rsatkichi", val: t.m2, color: '#059669' },
            { label: '3. Uyga vazifalarning vaqtida bajarilishi', val: t.m3, color: '#3730A3' },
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

    useEffect(() => {
      if (type === 'miniChat') {
        const s = students.find((x) => x.id === payload.targetId);
        const titleName = payload.customTitle || (s ? `${s.name} (${s.id})` : payload.targetId);
        if (s) {
          setMiniMessages([
            {
              mine: false,
              sender: `${s.name} (${s.id})`,
              time: '13:42',
              text: "Ustoz, bugungi Unit 12.3 dagi Past Continuous va Past Simple qachon bir gapda kelishini tushunmay qoldim, tushuntirib bera olasizmi?",
            },
            {
              mine: true,
              sender: `${teacher.name} (Asosiy ustoz)`,
              time: '13:45',
              text: `Albatta, ${s.name.split(' ')[0]}! Diqqat qil: uzoq davom etayotgan ish Past Continuous (was/were + V-ing) bo'ladi, uni bo'lib qo'ygan qisqa harakat esa Past Simple (V2) bo'ladi. Masalan: "I was reading a book (uzoq) when you called (qisqa)."`,
            },
          ]);
        } else {
          setMiniMessages([
            {
              mine: false,
              sender: titleName,
              time: '12:20',
              text: "Assalomu alaykum Javohir ustoz! Guruh bo'yicha qanday savol yoki topshiriq bo'lsa shu yerga yozishingiz mumkin.",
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
      const gObj = groups.find((g) => g.id === s.group) || groups[0];
      title = `${s.name} (${s.id}) — O'quvchi Profili`;
      body = (
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, paddingBottom: 14, borderBottom: '1px solid var(--border)' }}>
            <img src={s.avatar} alt={s.name} style={{ width: 66, height: 66, borderRadius: 14, objectFit: 'cover', border: '2px solid var(--indigo-700)' }} />
            <div>
              <div style={{ fontSize: 18, fontWeight: 800 }}>{s.name}</div>
              <div className="page-subtitle">
                ID: <strong>{s.id}</strong> • Telefon: <strong>{s.phone}</strong>
              </div>
              <div style={{ marginTop: 6 }}>
                <span className={`fin-capsule ${s.finance === 'paid' ? 'fin-paid' : s.finance === 'black' ? 'fin-unpaid' : 'fin-pending'}`}>
                  {s.finance === 'paid' ? "To'langan" : s.finance === 'black' ? 'Qarzdor' : 'Kutilmoqda'} • {formatMoney(s.price)}
                </span>
              </div>
            </div>
          </div>

          <div className="card-box" style={{ marginTop: 14, background: 'var(--bg-hover)' }}>
            <div style={{ fontWeight: 800, marginBottom: 8 }}>Guruh va To'lov Ma'lumotlari</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, fontSize: 12.5 }}>
              <div>
                <span className="page-subtitle">Guruh va Vaqt:</span>
                <br />
                <strong>
                  {gObj.time} • {gObj.name}
                </strong>
              </div>
              <div>
                <span className="page-subtitle">Hafta kunlari:</span>
                <br />
                <strong>{gObj.daysUz}</strong>
              </div>
              <div>
                <span className="page-subtitle">Oxirgi to'lov sanasi:</span>
                <br />
                <strong>{s.lastPaid}</strong>
              </div>
              <div>
                <span className="page-subtitle">Keyingi to'lov muddati:</span>
                <br />
                <strong>{s.nextPaid}</strong>
              </div>
            </div>
          </div>

          <div className="card-box" style={{ marginTop: 12 }}>
            <div style={{ fontWeight: 800, marginBottom: 8 }}>O'tgan darslardagi baholar tarixi</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {(s.history || []).map((h, i) => (
                <div
                  key={i}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '8px 10px',
                    border: '1px solid var(--border)',
                    borderRadius: 8,
                    background: 'var(--bg-card)',
                  }}
                >
                  <div>
                    <strong>{h.date}</strong> • <span className="page-subtitle">{h.unit}</span>
                  </div>
                  <span className={`fin-capsule ${h.score >= 80 ? 'fin-paid' : h.score >= 60 ? 'fin-pending' : 'fin-unpaid'}`}>{h.score}%</span>
                </div>
              ))}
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
              Xabar va tushuntirish yozish
            </button>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => {
                closeDrawer();
                openSupportBookingModal(s.id);
              }}
            >
              Yordamchi ustozga yozish
            </button>
            <button
              type="button"
              className="btn btn-red btn-sm"
              style={{ marginLeft: 'auto' }}
              onClick={() => removeStudentWithUndo(s.id)}
            >
              Guruhdan chiqarish
            </button>
          </div>
        </div>
      );
    } else if (type === 'miniChat') {
      const s = students.find((x) => x.id === payload.targetId);
      const titleName = payload.customTitle || (s ? `${s.name} (${s.id})` : payload.targetId);
      const subRole = payload.customRole || (s ? `${s.group} guruhi o'quvchisi` : "Markaz mas'ul xodimi");
      title = `Muloqot — ${titleName}`;

      const appendMsg = (txt) => {
        if (!txt.trim()) return;
        setMiniMessages((prev) => [...prev, { mine: true, sender: teacher.name, time: getNowTimeStr(), text: txt.trim() }]);
      };

      body = (
        <div>
          <div style={{ marginBottom: 10, fontSize: 12, color: 'var(--text-muted)', fontWeight: 600 }}>
            {subRole} • Barcha xabarlar aniq yuborilgan soati bilan saqlanadi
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
                    color: m.mine ? 'inherit' : 'var(--indigo-800)',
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

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 10 }}>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() =>
                appendMsg(
                  "Qoida: Was/Were + V-ing uzoq davom etgan harakat uchun, Past Simple (V2) esa qisqa tugallangan harakat uchun ishlatiladi."
                )
              }
            >
              + Qoidani yuborish
            </button>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => appendMsg('4-mashq namunasi: What were you doing when the teacher entered the classroom?')}
            >
              + 4-mashq namunasini yuborish
            </button>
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
              placeholder={`${titleName}ga javob yoki tushuntirish yozing...`}
              style={{ flex: 1, padding: '10px 12px', border: '1.5px solid var(--border)', borderRadius: 10 }}
            />
            <button type="submit" className="btn btn-indigo">
              Yuborish
            </button>
          </form>
        </div>
      );
    } else if (type === 'notifications') {
      title = 'Bildirishnomalar va Murojaatlar Markazi';
      body = (
        <div>
          <div className="notif-drawer-top-summary">
            <div>
              <strong style={{ fontSize: 13.5, color: 'var(--indigo-950)' }}>Jami {notifications.length} ta yangi xabarnoma</strong>
              <div style={{ fontSize: 11.5, color: 'var(--indigo-700)' }}>O'quvchilar apellyatsiyasi va qabulxona ma'lumotlari</div>
            </div>
            <button type="button" className="notif-btn-mini primary" onClick={markAllNotificationsRead}>
              ✓ Barchasini o'qish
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
                    <span style={{ fontSize: 10.5, fontWeight: 800, padding: '2px 8px', borderRadius: 6, background: 'rgba(67,56,202,0.08)', color: n.tagColor }}>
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
                      📋 Jurnalda ko'rish
                    </button>
                    <button
                      type="button"
                      className="notif-btn-mini ghost"
                      onClick={() => {
                        closeDrawer();
                        openChatInMessenger(n.studentId, 'direct');
                      }}
                    >
                      💬 Chatda yozish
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
                {book.title} — {syl.unitCode} ({syl.pages})
              </strong>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                style={{ background: '#1E293B', color: '#F8FAFC', borderColor: '#334155' }}
                onClick={() => setShowAnswers((p) => !p)}
              >
                {showAnswers ? 'Javoblarni yashirish' : "Mashq javoblarini ko'rsatish"}
              </button>
              <button
                type="button"
                className="btn btn-indigo btn-sm"
                onClick={() =>
                  sendResourceToGroupChat(cleanGroupName, `TV Doska sahifasi: ${book.title} (${syl.unitCode} • ${syl.pages})`)
                }
              >
                {cleanGroupName} guruhiga yuborish
              </button>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                style={{ background: '#E11D48', color: '#FFFFFF', borderColor: '#E11D48' }}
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
                <strong style={{ color: '#1E1B4B', display: 'block', marginBottom: 6 }}>1. Grammar Focus &amp; Rule ({syl.unitCode}):</strong>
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
                <strong style={{ color: '#0F172A', display: 'block', marginBottom: 6 }}>2. Reading &amp; Listening Script ({tr.code}):</strong>
                <div style={{ color: '#334155' }}>{tr.script}</div>
              </div>

              {showAnswers && (
                <div style={{ padding: '14px 16px', borderRadius: 12, background: '#ECFDF5', border: '1px solid #A7F3D0', color: '#065F46', fontWeight: 700, fontSize: 13.5 }}>
                  Mashq javoblari (Answer Key): {book.teachersGuide.answers}
                </div>
              )}
            </div>

            <div className="fs-board-surface">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                <strong style={{ fontSize: 14, color: '#F8FAFC' }}>Interaktiv Doska (Ekranda chizib tushuntirish)</strong>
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
                onClick={() => showToast(`${tr.code} (${tr.title}) sinf dinamiklarida ijro etilmoqda`)}
              >
                {tr.code} — Audio qo'yish ({tr.dur})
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

