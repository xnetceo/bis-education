// ============================================================================
// «BIS TEACHER» — INTERAKTIV DASTUR YADROSI (app.js v5.0)
// ============================================================================
(function () {
  "use strict";

  const WEEKDAYS_UZ = ["Yakshanba", "Dushanba", "Seshanba", "Chorshanba", "Payshanba", "Juma", "Shanba"];
  const MONTHS_UZ = ["Yanvar", "Fevral", "Mart", "Aprel", "May", "Iyun", "Iyul", "Avgust", "Sentyabr", "Oktyabr", "Noyabr", "Dekabr"];

  function getNowTimeStr() {
    const d = new Date();
    const hh = String(d.getHours()).padStart(2, "0");
    const mm = String(d.getMinutes()).padStart(2, "0");
    return `${hh}:${mm}`;
  }

  function getTodayUzString() {
    const d = new Date();
    const dayName = WEEKDAYS_UZ[d.getDay()];
    return `${dayName}, ${d.getDate()}-${MONTHS_UZ[d.getMonth()]} ${d.getFullYear()}`;
  }

  function formatMoney(num) {
    if (state && state.privacyMode) return "••• ••• so'm";
    return Number(num || 0).toLocaleString("ru-RU").replace(/\s/g, ",") + " so'm";
  }

  function formatSharePct(pct) {
    if (state && state.privacyMode) return "••%";
    return `${pct !== undefined ? pct : state.teacherSharePct}%`;
  }

  const state = {
    currentScreen: "home",
    themeMode: "light",
    privacyMode: false,
    sidebarCollapsed: false,
    teacherName: "Javohir Abdurasulov",
    teacherPhone: "+998 90 123 45 67",
    teacherRole: "Katta ustoz (IELTS 8.5 • CELTA)",
    teacherBranch: "Chilonzor Bosh Filiali",
    teacherSharePct: 52,
    teacherAvatar: "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=160&auto=format&fit=crop&q=80",
    homeChartGroup: "all",
    homeDonutMode: "finance",
    homeDayFilter: "all",
    homeBentoSched: "today",
    marksSchedFilter: "all",
    activeGroupId: "ENG-512",
    unitIndex: 2,
    mergedUnitsText: "",
    journalOnlyNotDone: false,
    studentFinanceFilter: "all",
    studentTableQuery: "",
    lessonsSubTab: "curriculum",
    lessonsLevel: "Pre-Intermediate",
    timetableMode: "calendar",
    selectedCalendarDay: WEEKDAYS_UZ[new Date().getDay()] === "Yakshanba" ? "Payshanba" : WEEKDAYS_UZ[new Date().getDay()],
    supportRoleMode: "main",
    msgTabType: "channels",
    activeChatId: "ENG-512",
    chatTheme: "slate"
  };

  const NAV_STATE_KEY = "bis_teacher_nav_state_v5";
  const VALID_SCREENS = ["home", "marks", "students", "lessons", "timetable", "messages", "ranking", "cabinet"];
  let isRestoringNavState = false;

  function saveNavState() {
    if (isRestoringNavState) return;
    try {
      const payload = {
        currentScreen: state.currentScreen,
        themeMode: state.themeMode || "light",
        activeGroupId: state.activeGroupId,
        unitIndex: state.unitIndex,
        marksSchedFilter: state.marksSchedFilter,
        studentFinanceFilter: state.studentFinanceFilter,
        lessonsSubTab: state.lessonsSubTab,
        lessonsLevel: state.lessonsLevel,
        selectedBookId: state.selectedBookId || null,
        timetableMode: state.timetableMode,
        selectedCalendarDay: state.selectedCalendarDay,
        supportRoleMode: state.supportRoleMode,
        msgTabType: state.msgTabType,
        activeChatId: state.activeChatId,
        chatTheme: state.chatTheme || "slate",
        privacyMode: !!state.privacyMode
      };
      localStorage.setItem(NAV_STATE_KEY, JSON.stringify(payload));
      if (window.history && window.history.replaceState) {
        const targetHash = `#${state.currentScreen}`;
        if (window.location.hash !== targetHash) {
          window.history.replaceState(null, "", targetHash);
        }
      }
    } catch (_) {}
  }

  function restoreNavState() {
    try {
      const raw = localStorage.getItem(NAV_STATE_KEY);
      if (raw) {
        const saved = JSON.parse(raw);
        if (saved && typeof saved === "object") {
          if (saved.currentScreen && VALID_SCREENS.includes(saved.currentScreen)) state.currentScreen = saved.currentScreen;
          if (saved.themeMode === "dark" || saved.themeMode === "light") state.themeMode = saved.themeMode;
          if (saved.activeGroupId && GROUPS.some(g => g.id === saved.activeGroupId)) state.activeGroupId = saved.activeGroupId;
          if (typeof saved.unitIndex === "number" && saved.unitIndex >= 0 && saved.unitIndex < UNITS_LIST.length) state.unitIndex = saved.unitIndex;
          if (saved.marksSchedFilter) state.marksSchedFilter = saved.marksSchedFilter;
          if (saved.studentFinanceFilter) state.studentFinanceFilter = saved.studentFinanceFilter;
          if (saved.lessonsSubTab) state.lessonsSubTab = saved.lessonsSubTab;
          if (saved.lessonsLevel) state.lessonsLevel = saved.lessonsLevel;
          if (saved.selectedBookId !== undefined) state.selectedBookId = saved.selectedBookId;
          if (saved.timetableMode) state.timetableMode = saved.timetableMode;
          if (saved.selectedCalendarDay) state.selectedCalendarDay = saved.selectedCalendarDay;
          if (saved.supportRoleMode) state.supportRoleMode = saved.supportRoleMode;
          if (saved.msgTabType) state.msgTabType = saved.msgTabType;
          if (saved.activeChatId) state.activeChatId = saved.activeChatId;
          if (saved.chatTheme) state.chatTheme = saved.chatTheme;
          if (typeof saved.privacyMode === "boolean") state.privacyMode = saved.privacyMode;
        }
      }
      const hashScreen = (window.location.hash || "").replace(/^#/, "").trim();
      if (hashScreen && VALID_SCREENS.includes(hashScreen)) {
        state.currentScreen = hashScreen;
      }
    } catch (_) {}
  }

  function applyThemeMode(mode) {
    state.themeMode = mode === "dark" ? "dark" : "light";
    document.body.classList.toggle("theme-dark", state.themeMode === "dark");
    const lbl = document.getElementById("headerThemeLabelText");
    const svg = document.getElementById("headerThemeIconSvg");
    if (lbl) lbl.textContent = state.themeMode === "dark" ? "Kun rejimi" : "Tun rejimi";
    if (svg) {
      svg.innerHTML = state.themeMode === "dark"
        ? `<circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/>`
        : `<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>`;
    }
    saveNavState();
  }

  state.coinsLog = [
    { name: "Mirsaid Komilov", group: "ENG-512", amount: "+10", reason: "Uy vazifasini 96% bajargani va darsda 5 faollik olgani uchun", time: "14:08" },
    { name: "Baxtiyorov Sardor", group: "ENG-512", amount: "+5", reason: "Darsda savollarga aniq javob bergani uchun", time: "14:05" },
    { name: "Aziza Mahmudova", group: "ENG-253", amount: "+10", reason: "Lug'at sinovidan 10/10 natija olgani uchun", time: "10:15" }
  ];

  state.notifications = [
    { id: "n1", studentId: "S-10024", name: "Aliyev Sardor", avatar: "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=100&auto=format&fit=crop&q=80", text: "Unit 12.3 daftar rasmini qayta yukladi — apellyatsiyani ko'rib chiqing", time: "14:04" },
    { id: "n2", studentId: "S-1055", name: "Karimov Jasur", avatar: "https://images.unsplash.com/photo-1522075469751-3a6694fb2f61?w=100&auto=format&fit=crop&q=80", text: "Yordamchi ustoz xonasiga yo'naltirildi (soat 15:30 ga yozildi)", time: "13:52" },
    { id: "n3", studentId: "S-1073", name: "Diyora Saidova", avatar: "https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=100&auto=format&fit=crop&q=80", text: "Qabulxona tasdiqladi: to'lov kvitansiyasi kiritildi", time: "13:30" },
    { id: "n4", studentId: "S-1089", name: "Bekzod O'ktamov", avatar: "https://images.unsplash.com/photo-1519085360753-af0119f7cbe7?w=100&auto=format&fit=crop&q=80", text: "2-dars to'lov qilinmagani sababli darsga kirishi vaqtincha cheklandi", time: "12:15" }
  ];

  // GURUHLAR SOAT BO'YICHA QAT'IY KETMA-KET (09:00 -> 10:30 -> 14:00 -> 15:30 -> 16:00 -> 17:00 -> 18:30)
  const GROUPS = [
    { id: "ENG-253", sortMin: 540, name: "ENG-253", level: "Pre-Intermediate", room: "2-xona", sched: "odd", daysList: ["Dushanba", "Chorshanba", "Juma"], daysUz: "Dushanba – Chorshanba – Juma", time: "09:00 – 10:30", price: 500000, paidCount: 13, unpaidCount: 1, rating: 88, attPct: 92, hwPct: 86, chartPts: [76, 81, 85, 88], skills: [90, 85, 82, 74, 72] },
    { id: "GEN-210", sortMin: 630, name: "GEN-210", level: "Elementary", room: "4-xona", sched: "even", daysList: ["Seshanba", "Payshanba", "Shanba"], daysUz: "Seshanba – Payshanba – Shanba", time: "10:30 – 12:00", price: 500000, paidCount: 13, unpaidCount: 1, rating: 85, attPct: 89, hwPct: 82, chartPts: [72, 77, 81, 85], skills: [84, 80, 78, 70, 65] },
    { id: "ENG-512", sortMin: 840, name: "ENG-512", level: "Pre-Intermediate", room: "3-xona", sched: "odd", daysList: ["Dushanba", "Chorshanba", "Payshanba", "Juma"], daysUz: "Dushanba – Chorshanba – Juma", time: "14:00 – 15:30", isLive: true, price: 500000, paidCount: 14, unpaidCount: 2, rating: 91, attPct: 90, hwPct: 78, chartPts: [78, 83, 88, 91], skills: [88, 82, 76, 64, 54] },
    { id: "ENG-754", sortMin: 930, name: "ENG-754", level: "Intermediate", room: "5-xona", sched: "odd", daysList: ["Dushanba", "Chorshanba", "Juma"], daysUz: "Dushanba – Chorshanba – Juma", time: "15:30 – 17:00", price: 550000, paidCount: 12, unpaidCount: 2, rating: 79, attPct: 82, hwPct: 74, chartPts: [70, 73, 76, 79], skills: [80, 76, 72, 62, 58] },
    { id: "KIDS-105", sortMin: 960, name: "KIDS-105", level: "Kids English", room: "6-xona", sched: "daily", daysList: ["Dushanba", "Seshanba", "Chorshanba", "Payshanba", "Juma"], daysUz: "Har kuni: Dushanba – Juma", time: "16:00 – 17:00", price: 450000, paidCount: 14, unpaidCount: 0, rating: 93, attPct: 96, hwPct: 91, chartPts: [82, 86, 90, 93], skills: [92, 94, 88, 80, 86] },
    { id: "IELTS-104", sortMin: 1020, name: "IELTS-104", level: "IELTS Academic", room: "1-xona", sched: "odd", daysList: ["Dushanba", "Chorshanba", "Juma"], daysUz: "Dushanba – Chorshanba – Juma", time: "17:00 – 18:30", price: 650000, paidCount: 15, unpaidCount: 0, rating: 95, attPct: 97, hwPct: 94, chartPts: [85, 89, 92, 95], skills: [95, 92, 94, 88, 86] },
    { id: "GEN-104", sortMin: 1110, name: "GEN-104 (O'rindosh)", level: "Pre-Intermediate", room: "3-xona", sched: "even", daysList: ["Seshanba", "Payshanba", "Shanba"], daysUz: "Seshanba – Payshanba – Shanba", time: "18:30 – 20:00", isZamena: true, price: 500000, paidCount: 11, unpaidCount: 0, rating: 83, attPct: 86, hwPct: 80, chartPts: [74, 78, 81, 83], skills: [82, 79, 75, 68, 62] }
  ];

  const UNITS_LIST = [
    { code: "Unit 1.1", title: "Pre-Intermediate • Unit 1.1", topic: "So'roq gaplar va Present Simple", level: "Pre-Intermediate", pages: "Kitob 12–13-betlar" },
    { code: "Unit 1.2", title: "Pre-Intermediate • Unit 1.2", topic: "Sifatlar va Old ko'makchilar (Prepositions)", level: "Pre-Intermediate", pages: "Kitob 14–15-betlar" },
    { code: "Unit 12.3", title: "Pre-Intermediate • Unit 12.3", topic: "Past Continuous va Past Simple farqi", level: "Pre-Intermediate", pages: "Kitob 42–43-betlar" },
    { code: "Unit 12.4", title: "Pre-Intermediate • Unit 12.4", topic: "Modal fe'llar (Must / Have to / Should)", level: "Pre-Intermediate", pages: "Kitob 44–45-betlar" }
  ];

  let STUDENTS = [
    { id: "S-1042", name: "Baxtiyorov Sardor", group: "ENG-512", phone: "+998 90 123 45 67", avatar: "https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=100&auto=format&fit=crop&q=80", status: "green_list", finance: "paid", price: 500000, lastPaid: "04.10.2026", nextPaid: "04.11.2026", rating: 92, weak: "Mavzuni to'liq o'zlashtirgan", hwDone: true, att: "present", act: 5, coins: 45, appeal: false, history: [{ date: "14-Okt", unit: "Unit 11.2", score: 88 }, { date: "19-Okt", unit: "Unit 12.1", score: 90 }, { date: "22-Okt", unit: "Unit 12.3", score: 92 }] },
    { id: "S-10024", name: "Aliyev Sardor", group: "ENG-512", phone: "+998 90 456 78 90", avatar: "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=100&auto=format&fit=crop&q=80", status: "red_list", finance: "pending", price: 500000, lastPaid: "25.09.2026", nextPaid: "25.10.2026 (3 kun qoldi)", rating: 54, weak: "4-mashq: Past Continuous so'roq shakli", hwDone: false, att: "present", act: 3, coins: 15, appeal: true, history: [{ date: "14-Okt", unit: "Unit 11.2", score: 62 }, { date: "19-Okt", unit: "Unit 12.1", score: 48 }, { date: "22-Okt", unit: "Unit 12.3", score: 54 }] },
    { id: "S-1018", name: "Mirsaid Komilov", group: "ENG-512", phone: "+998 93 222 33 44", avatar: "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=100&auto=format&fit=crop&q=80", status: "green_list", finance: "paid", price: 500000, lastPaid: "02.10.2026", nextPaid: "02.11.2026", rating: 96, weak: "Barcha mashqlarni 1-urinishda 95%+ bajargan", hwDone: true, att: "present", act: 5, coins: 80, appeal: false, history: [{ date: "14-Okt", unit: "Unit 11.2", score: 94 }, { date: "19-Okt", unit: "Unit 12.1", score: 95 }, { date: "22-Okt", unit: "Unit 12.3", score: 96 }] },
    { id: "S-1055", name: "Karimov Jasur", group: "ENG-512", phone: "+998 94 555 66 77", avatar: "https://images.unsplash.com/photo-1522075469751-3a6694fb2f61?w=100&auto=format&fit=crop&q=80", status: "red_list", finance: "paid", price: 500000, lastPaid: "08.10.2026", nextPaid: "08.11.2026", rating: 45, weak: "Noto'g'ri fe'llar (Irregular Verbs) yodlanmagan", hwDone: false, att: "late", act: 2, coins: 10, supportBooked: "Bugun 15:30", history: [{ date: "14-Okt", unit: "Unit 11.2", score: 52 }, { date: "19-Okt", unit: "Unit 12.1", score: 42 }, { date: "22-Okt", unit: "Unit 12.3", score: 45 }] },
    { id: "S-1061", name: "Nilufar Toshmatova", group: "ENG-512", phone: "+998 97 888 99 11", avatar: "https://images.unsplash.com/photo-1544005313-94ddf0286df2?w=100&auto=format&fit=crop&q=80", status: "new_trial", isNew: true, finance: "pending", price: 500000, lastPaid: "1-bepul sinov darsi", nextPaid: "24.10.2026", rating: 85, weak: "Sinov darsidagi yangi o'quvchi", hwDone: true, att: "present", act: 4, coins: 10, history: [{ date: "22-Okt", unit: "Unit 12.3 (Sinov)", score: 85 }] }
  ];

  STUDENTS.push(
    { id: "S-1073", name: "Diyora Saidova", group: "ENG-512", phone: "+998 91 333 44 55", avatar: "https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=100&auto=format&fit=crop&q=80", status: "potential_fail", finance: "shield", price: 500000, lastPaid: "Qabulxona tasdiqlagan", nextPaid: "28.10.2026", rating: 72, weak: "Yordamchi ustoz bilan 4-mashqni yopdi", hwDone: true, supportFixed: true, att: "present", act: 4, coins: 25, history: [{ date: "14-Okt", unit: "Unit 11.2", score: 68 }, { date: "19-Okt", unit: "Unit 12.1", score: 70 }, { date: "22-Okt", unit: "Unit 12.3", score: 72 }] },
    { id: "S-1089", name: "Bekzod O'ktamov", group: "ENG-512", phone: "+998 99 777 11 22", avatar: "https://images.unsplash.com/photo-1519085360753-af0119f7cbe7?w=100&auto=format&fit=crop&q=80", status: "black_list", finance: "black", price: 500000, lastPaid: "2-dars to'lov qilinmagan", nextPaid: "Qarzdor (500,000 so'm)", rating: 38, weak: "To'lov kechikkani sababli bloklangan", hwDone: false, att: "absent", act: 1, coins: 0, history: [{ date: "14-Okt", unit: "Unit 11.2", score: 50 }, { date: "19-Okt", unit: "Unit 12.1", score: 38 }] },
    { id: "S-1094", name: "Aziza Mahmudova", group: "ENG-253", phone: "+998 90 999 00 11", avatar: "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=100&auto=format&fit=crop&q=80", status: "green_list", finance: "paid", price: 500000, lastPaid: "05.10.2026", nextPaid: "05.11.2026", rating: 94, weak: "Grammatika va nutq ko'nikmasi a'lo", hwDone: true, att: "present", act: 5, coins: 65, history: [{ date: "19-Okt", unit: "Unit 12.1", score: 94 }, { date: "22-Okt", unit: "Unit 12.3", score: 94 }] },
    { id: "S-1102", name: "Akhmad Rakhimov", group: "ENG-754", phone: "+998 93 654 32 10", avatar: "https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?w=100&auto=format&fit=crop&q=80", status: "potential_fail", finance: "paid", price: 550000, lastPaid: "10.10.2026", nextPaid: "10.11.2026", rating: 68, weak: "Og'zaki nutqda ravonlik ustida ishlash kerak", hwDone: false, att: "absent", act: 3, coins: 20, history: [{ date: "19-Okt", unit: "Unit 12.1", score: 66 }, { date: "22-Okt", unit: "Unit 12.3", score: 68 }] },
    { id: "S-1115", name: "Diyorbek Nurmatov", group: "IELTS-104", phone: "+998 90 321 65 47", avatar: "https://images.unsplash.com/photo-1501196354995-cbb51c65aaea?w=100&auto=format&fit=crop&q=80", status: "green_list", finance: "paid", price: 650000, lastPaid: "01.10.2026", nextPaid: "01.11.2026", rating: 95, weak: "IELTS Writing Task 2 — Band 7.5", hwDone: true, att: "present", act: 5, coins: 90, history: [{ date: "19-Okt", unit: "IELTS Writing", score: 94 }, { date: "22-Okt", unit: "IELTS Reading", score: 95 }] }
  );

  // 8 XIL STATUS KARTA — HAR BIRIDA ALOHIDA VEKTOR SVG IKONKA VA TOZA O'ZBEKCHA MATN
  const STATUS_CARDS_META = [
    {
      key: "active", label: "Faol o'quvchilar", sub: "To'lov qilgan va darsda faol", count: 92, pct: 94, color: "#059669", bg: "#D1FAE5",
      svg: `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="8.5" cy="7" r="4"/><polyline points="17 11 19 13 23 9"/></svg>`,
      tabs: ["Barchasi", "09:00 • ENG-253", "14:00 • ENG-512", "17:00 • IELTS-104"]
    },
    {
      key: "new_trial", label: "Sinov darsidagilar", sub: "1-bepul sinov darsidagi yangilar", count: 4, pct: 100, color: "#2563EB", bg: "#DBEAFE",
      svg: `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="8.5" cy="7" r="4"/><line x1="20" y1="8" x2="20" y2="14"/><line x1="23" y1="11" x2="17" y2="11"/></svg>`,
      tabs: ["Bugun 1-darsda", "Xulosa kutilmoqda", "Guruhga qabul qilingan"]
    },
    {
      key: "green_list", label: "A'lochilar (80%+)", sub: "Yuqori o'zlashtirayotganlar", count: 64, pct: 78, color: "#059669", bg: "#ECFDF5",
      svg: `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="12" cy="8" r="6"/><path d="M15.477 12.89L17 22l-5-3-5 3 1.523-9.11"/></svg>`,
      tabs: ["Barchasi", "90%+ natijalilar", "Guruhlar bo'yicha"]
    },
    {
      key: "potential_fail", label: "Xavf guruhi (60–79%)", sub: "Qo'shimcha e'tibor kerak", count: 14, pct: 68, color: "#D97706", bg: "#FEF3C7",
      svg: `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`,
      tabs: ["Barchasi", "Uy vazifasi past", "Og'zaki nutqi past"]
    },
    {
      key: "red_list", label: "Qoloqlar (<60%)", sub: "Yordamchi ustozga biriktirilgan", count: 6, pct: 48, color: "#E11D48", bg: "#FFE4E6",
      svg: `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>`,
      tabs: ["Ko'mak darsi kerak", "Yordamchi ustozga yozilgan", "Topshirib yopganlar"]
    },
    {
      key: "absent", label: "Bugun kelmaganlar", sub: "Sababli va sababsiz dars qoldirgan", count: 5, pct: 35, color: "#EA580C", bg: "#FFEDD5",
      svg: `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="8.5" cy="7" r="4"/><line x1="18" y1="8" x2="23" y2="13"/><line x1="23" y1="8" x2="18" y2="13"/></svg>`,
      tabs: ["Sababsiz kelmagan", "Qabulxona ogohlantirgan", "Kechikib kelganlar"]
    },
    {
      key: "black_list", label: "To'lovi qarzdorlar", sub: "2-dars to'lovsiz (Bloklangan)", count: 6, pct: 25, color: "#0F172A", bg: "#E2E8F0",
      svg: `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>`,
      tabs: ["Bloklangan o'quvchilar", "Muddati 3 kun qolganlar"]
    },
    {
      key: "lost", label: "Guruhdan ketganlar", sub: "Shu oyda o'qishni to'xtatgan", count: 1, pct: 12, color: "#64748B", bg: "#F1F5F9",
      svg: `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="8.5" cy="7" r="4"/><line x1="23" y1="11" x2="17" y2="11"/></svg>`,
      tabs: ["Uzrli sabab (Ko'chish/Salomatlik)", "Uzrsiz ketganlar"]
    }
  ];

  const SKILL_NAMES_UZ = [
    { label: "Grammatika (Qoidalar va zamonlar)", status: "green_list" },
    { label: "So'z boyligi (Yangi lug'atlar)", status: "green_list" },
    { label: "O'qib tushunish (Matn tahlili)", status: "potential_fail" },
    { label: "Yozma nutq (Insho va xulosa)", status: "potential_fail" },
    { label: "Og'zaki nutq (Talaffuz va ravonlik)", status: "red_list" }
  ];

  function showToast(msg, undoCallback) {
    const stack = document.getElementById("toastStack");
    if (!stack) return;
    const item = document.createElement("div");
    item.className = "toast-item";
    item.innerHTML = `<span>${msg}</span>` + (undoCallback ? `<button class="btn btn-sm btn-indigo" id="toastUndoBtn">Bekor qilish (10s)</button>` : "");
    stack.appendChild(item);
    if (undoCallback) {
      item.querySelector("#toastUndoBtn")?.addEventListener("click", () => {
        undoCallback();
        item.remove();
      });
    }
    setTimeout(() => { if (item.parentNode) item.remove(); }, undoCallback ? 10000 : 3800);
  }

  function openModal(title, htmlContent) {
    const bd = document.getElementById("universalModalBackdrop");
    const t = document.getElementById("universalModalTitle");
    const b = document.getElementById("universalModalBody");
    if (!bd || !t || !b) return;
    t.textContent = title;
    b.innerHTML = htmlContent;
    bd.classList.add("open");
  }

  function closeModal() {
    document.getElementById("universalModalBackdrop")?.classList.remove("open");
  }

  function openDrawer(title, htmlContent) {
    const bd = document.getElementById("universalDrawerBackdrop");
    const t = document.getElementById("universalDrawerTitle");
    const b = document.getElementById("universalDrawerBody");
    if (!bd || !t || !b) return;
    t.textContent = title;
    b.innerHTML = htmlContent;
    bd.classList.add("open");
  }

  function closeDrawer() {
    document.getElementById("universalDrawerBackdrop")?.classList.remove("open");
  }

  const SCREEN_TITLES_MAP = {
    home: "Bosh sahifa",
    marks: "Jurnal va Davomat",
    students: "O'quvchilar va Moliya",
    lessons: "Darsliklar va Raqamli Kutubxona",
    timetable: "Dars Jadvali va Ko'mak",
    messages: "BIS Messenger",
    ranking: "Ustozlar Reytingi va Analitika",
    cabinet: "Shaxsiy Kabinet va Moliya"
  };

  function switchScreen(screenId, opts) {
    if (!VALID_SCREENS.includes(screenId)) screenId = "home";
    state.currentScreen = screenId;
    document.body.classList.toggle("in-chat-mode", screenId === "messages");
    const hdrTxt = document.getElementById("headerActiveSectionText");
    if (hdrTxt) hdrTxt.textContent = SCREEN_TITLES_MAP[screenId] || "Bosh sahifa";
    document.querySelectorAll(".screen-view").forEach(s => {
      s.classList.toggle("active", s.id === `screen-${screenId}`);
    });
    document.querySelectorAll("#mainNavList .nav-btn, .mobile-bottom-nav .mob-nav-btn").forEach(btn => {
      btn.classList.toggle("active", btn.dataset.screen === screenId);
    });
    saveNavState();
    if (!opts || !opts.skipScroll) {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }

  // --- 1. HOME: 8 TA KPI KARTOCHKALARI (BENTO USLUBI: TOZA OQ, SVETAFORSIZ, HOVER -3PX VA "RO'YXAT ↗") ---
  function renderHome8StatusCards() {
    const box = document.getElementById("home8StatusCards");
    if (!box) return;
    box.innerHTML = STATUS_CARDS_META.map(c => `
      <button class="status-card" data-status-key="${c.key}">
        <div class="sc-top">
          <div>
            <div class="sc-label">${c.label}</div>
            <div class="sc-sub">${c.sub}</div>
          </div>
          <div class="sc-icon" style="background:${c.bg};color:${c.color};">
            ${c.svg}
          </div>
        </div>
        <div style="display:flex;align-items:baseline;justify-content:space-between;margin-top:6px;">
          <div class="sc-num">${c.count} <span style="font-size:13px;font-weight:600;color:#64748B;">nafar</span></div>
          <span class="sc-hover-link">Ro'yxat ↗</span>
        </div>
      </button>
    `).join("");

    box.querySelectorAll(".status-card").forEach(btn => {
      btn.addEventListener("click", () => openStatusListModal(btn.dataset.statusKey));
    });
  }

  function openStatusListModal(statusKey) {
    const meta = STATUS_CARDS_META.find(m => m.key === statusKey) || STATUS_CARDS_META[0];
    let activeSubTab = 0;
    let groupFilter = "all";

    function renderModalInner() {
      const filtered = STUDENTS.filter(s => {
        if (groupFilter !== "all" && s.group !== groupFilter) return false;
        if (statusKey === "active") return s.finance === "paid";
        if (statusKey === "absent") return s.att === "absent";
        return s.status === statusKey || statusKey === "active";
      });

      const rowsHtml = filtered.length ? filtered.map(s => {
        const gObj = GROUPS.find(g => g.id === s.group) || GROUPS[0];
        const finBadge = s.finance === "paid" ? `<span class="fin-capsule fin-paid">To'langan • ${formatMoney(s.price)}</span>`
          : (s.finance === "black" ? `<span class="fin-capsule fin-unpaid">Qarzdor • ${formatMoney(s.price)}</span>` : `<span class="fin-capsule fin-pending">Kutilmoqda • ${formatMoney(s.price)}</span>`);
        return `
          <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 14px;border:1.5px solid var(--border);border-radius:12px;margin-bottom:8px;background:#FFFFFF;">
            <div style="display:flex;align-items:center;gap:10px;cursor:pointer;" class="modal-student-trigger" data-sid="${s.id}">
              <img src="${s.avatar}" style="width:42px;height:42px;border-radius:10px;object-fit:cover;">
              <div>
                <div style="font-weight:800;font-size:14px;">${s.name} <span style="color:var(--indigo-700);">(${s.id})</span></div>
                <div class="page-subtitle">${gObj.time} • ${gObj.name} (${gObj.daysUz})</div>
              </div>
            </div>
            <div style="display:flex;align-items:center;gap:10px;">
              <span class="fin-capsule ${s.rating >= 80 ? "fin-paid" : s.rating >= 60 ? "fin-pending" : "fin-unpaid"}">O'zlashtirish: ${s.rating}%</span>
              ${finBadge}
            </div>
            <div style="display:flex;gap:6px;">
              <button class="btn btn-outline btn-sm modal-chat-btn" data-sid="${s.id}">Xabar yozish</button>
              <button class="btn btn-indigo btn-sm modal-jump-jurnal" data-sid="${s.id}" data-gid="${s.group}">Jurnalda ochish</button>
            </div>
          </div>
        `;
      }).join("") : `<div style="padding:28px;text-align:center;color:var(--text-muted);font-weight:600;">Tanlangan filtrda o'quvchilar topilmadi.</div>`;

      openModal(`${meta.label} (${meta.count} nafar)`, `
        <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:14px;">
          <div class="day-filter-pills" id="modalGroupChips">
            <button class="day-pill-btn ${groupFilter === "all" ? "active" : ""}" data-gf="all">Barcha guruhlar</button>
            <button class="day-pill-btn ${groupFilter === "ENG-253" ? "active" : ""}" data-gf="ENG-253">09:00 • ENG-253</button>
            <button class="day-pill-btn ${groupFilter === "ENG-512" ? "active" : ""}" data-gf="ENG-512">14:00 • ENG-512</button>
            <button class="day-pill-btn ${groupFilter === "ENG-754" ? "active" : ""}" data-gf="ENG-754">15:30 • ENG-754</button>
          </div>
          <div class="day-filter-pills" id="modalInnerSubTabs">
            ${meta.tabs.map((t, i) => `<button class="day-pill-btn ${i === activeSubTab ? "active" : ""}" data-st="${i}">${t}</button>`).join("")}
          </div>
        </div>
        <div>${rowsHtml}</div>
      `);

      document.querySelectorAll("#modalGroupChips .day-pill-btn").forEach(b => {
        b.addEventListener("click", () => { groupFilter = b.dataset.gf; renderModalInner(); });
      });
      document.querySelectorAll("#modalInnerSubTabs .day-pill-btn").forEach(b => {
        b.addEventListener("click", () => { activeSubTab = Number(b.dataset.st); renderModalInner(); });
      });
      document.querySelectorAll(".modal-student-trigger").forEach(el => {
        el.addEventListener("click", () => { closeModal(); openStudentProfileDrawer(el.dataset.sid); });
      });
      document.querySelectorAll(".modal-chat-btn").forEach(b => {
        b.addEventListener("click", () => { closeModal(); openMiniChatDrawer(b.dataset.sid); });
      });
      document.querySelectorAll(".modal-jump-jurnal").forEach(b => {
        b.addEventListener("click", () => {
          closeModal();
          state.activeGroupId = b.dataset.gid;
          switchScreen("marks");
          renderMarksScreen();
          highlightStudentRow(b.dataset.sid);
        });
      });
    }
    renderModalInner();
  }

  // --- 2. HOME: 3 TA ZAMONAVIY ANALITIK GRAFIK (SMOOTH CUBIC BEZIER + ROUND DONUT + 5 SKILLS BADGES) ---
  function renderHomeChartsAndGroups() {
    const selectedGrp = GROUPS.find(g => g.id === state.homeChartGroup);
    const pts = selectedGrp ? selectedGrp.chartPts : [78, 83, 88, 91];
    const attPct = selectedGrp ? selectedGrp.attPct : 91;
    const hwPct = selectedGrp ? selectedGrp.hwPct : 85;
    const skillsArr = selectedGrp ? selectedGrp.skills : [88, 84, 78, 69, 62];
    const titleSub = document.getElementById("areaChartSubLabel");
    if (titleSub) {
      titleSub.textContent = selectedGrp
        ? `${selectedGrp.time} • ${selectedGrp.name} (${selectedGrp.daysUz}) guruhining 4 haftalik o'sishi`
        : "Barcha 7 ta guruh bo'yicha haftalik o'sish (nuqtalar ustiga sichqonchani olib boring)";
    }

    const yCoords = pts.map(p => Math.round(135 - (p - 50) * 2.1));
    const areaBox = document.getElementById("areaChartContainer");
    if (areaBox) {
      areaBox.innerHTML = `
        <div id="chartHoverBanner" style="padding:7px 12px;margin-bottom:8px;border-radius:10px;background:#EEF2FF;color:#312E81;font-size:12.5px;font-weight:700;display:flex;justify-content:space-between;">
          <span>Ko'rsatkich: 4-hafta (Joriy natija)</span>
          <span>O'zlashtirish: ${pts[3]}% • Davomat: ${attPct}%</span>
        </div>
        <svg viewBox="0 0 520 155" width="100%" height="155" style="overflow:visible;">
          <defs>
            <linearGradient id="indigoGradV5" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#4F46E5" stop-opacity="0.25"/>
              <stop offset="100%" stop-color="#4F46E5" stop-opacity="0.0"/>
            </linearGradient>
          </defs>
          <line x1="20" y1="35" x2="500" y2="35" stroke="#F1F5F9" stroke-width="1"/>
          <line x1="20" y1="75" x2="500" y2="75" stroke="#F1F5F9" stroke-width="1"/>
          <line x1="20" y1="115" x2="500" y2="115" stroke="#F1F5F9" stroke-width="1"/>
          <path d="M 30,${yCoords[0]} C 105,${yCoords[0]} 115,${yCoords[1]} 185,${yCoords[1]} C 255,${yCoords[1]} 270,${yCoords[2]} 340,${yCoords[2]} C 410,${yCoords[2]} 425,${yCoords[3]} 490,${yCoords[3]} L 490,138 L 30,138 Z" fill="url(#indigoGradV5)"></path>
          <path d="M 30,${yCoords[0]} C 105,${yCoords[0]} 115,${yCoords[1]} 185,${yCoords[1]} C 255,${yCoords[1]} 270,${yCoords[2]} 340,${yCoords[2]} C 410,${yCoords[2]} 425,${yCoords[3]} 490,${yCoords[3]}" fill="none" stroke="#4F46E5" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"></path>
          ${[
            { x: 30, y: yCoords[0], w: "1-hafta", val: pts[0] },
            { x: 185, y: yCoords[1], w: "2-hafta", val: pts[1] },
            { x: 340, y: yCoords[2], w: "3-hafta", val: pts[2] },
            { x: 490, y: yCoords[3], w: "4-hafta (Hozir)", val: pts[3] }
          ].map(pt => `
            <g class="chart-point-group" data-week="${pt.w}" data-val="${pt.val}">
              <circle class="chart-point-circle" cx="${pt.x}" cy="${pt.y}" r="5.5" fill="#FFFFFF" stroke="#4F46E5" stroke-width="3"></circle>
              <text x="${pt.x}" y="${pt.y - 12}" text-anchor="middle" font-size="11" font-weight="800" fill="#0F172A">${pt.val}%</text>
              <text x="${pt.x}" y="152" text-anchor="middle" font-size="10.5" font-weight="600" fill="#64748B">${pt.w}</text>
            </g>
          `).join("")}
        </svg>
      `;

      const banner = document.getElementById("chartHoverBanner");
      areaBox.querySelectorAll(".chart-point-group").forEach(g => {
        g.addEventListener("mouseenter", () => {
          if (banner) {
            banner.style.background = "#312E81";
            banner.style.color = "#FFFFFF";
            banner.innerHTML = `<span>Tanlangan davr: ${g.dataset.week}</span><span>O'rtacha o'zlashtirish: ${g.dataset.val}% • Uy vazifasi: ${hwPct}%</span>`;
          }
        });
        g.addEventListener("click", () => openStatusListModal("green_list"));
      });
    }

    // 2. Donut Chart (StrokeCap.round, ingichkaroq va nafis xalqalar + ixcham toza ko'rsatkichlar)
    const donutBox = document.getElementById("homeDonutContainer");
    if (donutBox) {
      const latePct = Math.max(4, 96 - attPct);
      const absPct = Math.max(2, 100 - attPct - latePct);
      donutBox.innerHTML = `
        <svg width="138" height="138" viewBox="0 0 42 42" style="flex-shrink:0;">
          <circle cx="21" cy="21" r="15.915" fill="transparent" stroke="#F1F5F9" stroke-width="3.5"></circle>
          <circle cx="21" cy="21" r="15.915" fill="transparent" stroke="#10B981" stroke-width="3.5" stroke-linecap="round" stroke-dasharray="${Math.max(1, attPct - 3)} ${100 - Math.max(1, attPct - 3)}" stroke-dashoffset="25"></circle>
          <circle cx="21" cy="21" r="15.915" fill="transparent" stroke="#4F46E5" stroke-width="3.5" stroke-linecap="round" stroke-dasharray="${Math.max(1, latePct - 1)} ${100 - Math.max(1, latePct - 1)}" stroke-dashoffset="${25 - attPct}"></circle>
          <text x="21" y="20.2" text-anchor="middle" font-size="6.8" font-weight="800" fill="#0F172A" id="donutCenterBig">${attPct}%</text>
          <text x="21" y="25" text-anchor="middle" font-size="2.8" font-weight="600" fill="#64748B" id="donutCenterSub">Davomat</text>
        </svg>
        <div class="donut-legend">
          <div class="donut-legend-item" data-open-status="active" data-lbl="Vaqtida" data-pct="${attPct}%">
            <span style="display:inline-flex;align-items:center;"><span class="legend-dot" style="background:#10B981;"></span>Vaqtida qatnashganlar</span>
            <strong style="color:#0F172A;font-weight:800;">${attPct}%</strong>
          </div>
          <div class="donut-legend-item" data-open-status="potential_fail" data-lbl="Vazifa" data-pct="${hwPct}%">
            <span style="display:inline-flex;align-items:center;"><span class="legend-dot" style="background:#4F46E5;"></span>Uy vazifasini bajarganlar</span>
            <strong style="color:#0F172A;font-weight:800;">${hwPct}%</strong>
          </div>
          <div class="donut-legend-item" data-open-status="absent" data-lbl="Kelmadi" data-pct="${absPct}%">
            <span style="display:inline-flex;align-items:center;"><span class="legend-dot" style="background:#F43F5E;"></span>Dars qoldirganlar</span>
            <strong style="color:#0F172A;font-weight:800;">${absPct}%</strong>
          </div>
        </div>
      `;

      donutBox.querySelectorAll(".donut-legend-item").forEach(el => {
        el.addEventListener("mouseenter", () => {
          const big = document.getElementById("donutCenterBig");
          const sub = document.getElementById("donutCenterSub");
          if (big) big.textContent = el.dataset.pct;
          if (sub) sub.textContent = el.dataset.lbl;
        });
        el.addEventListener("click", () => openStatusListModal(el.dataset.openStatus));
      });
    }

    // 3. 5 ta ko'nikma bo'yicha o'zlashtirish (hover effekti, gradient progress bar va rangli badge)
    const skillsBox = document.getElementById("homeSkillBarsList");
    if (skillsBox) {
      skillsBox.innerHTML = SKILL_NAMES_UZ.map((sk, idx) => {
        const pct = skillsArr[idx] || 80;
        const grad = pct >= 80
          ? "linear-gradient(90deg, #4338CA 0%, #6366F1 100%)"
          : pct >= 65
          ? "linear-gradient(90deg, #D97706 0%, #F59E0B 100%)"
          : "linear-gradient(90deg, #E11D48 0%, #F43F5E 100%)";
        const badgeBg = pct >= 80 ? "#EEF2FF" : pct >= 65 ? "#FEF3C7" : "#FFE4E6";
        const badgeCol = pct >= 80 ? "#4338CA" : pct >= 65 ? "#B45309" : "#BE123C";
        return `
          <div class="skill-bar-item" data-skill-status="${sk.status}">
            <div class="skill-bar-top">
              <span>${sk.label}</span>
              <span class="skill-pct-badge" style="background:${badgeBg};color:${badgeCol};">${pct}%</span>
            </div>
            <div class="skill-bar-track">
              <div class="skill-bar-fill" style="width:${pct}%;background:${grad};"></div>
            </div>
          </div>
        `;
      }).join("");
      skillsBox.querySelectorAll(".skill-bar-item").forEach(el => {
        el.addEventListener("click", () => openStatusListModal(el.dataset.skillStatus));
      });
    }

    renderHomeSortedGroups();
    renderHomeInterNationWorkspace();
  }

  // INTER NATION USLUBIDAGI BOSH SAHIFA ISH STOLI
  function renderHomeInterNationWorkspace() {
    const wrap = document.getElementById("homeInterNationWorkspace");
    if (!wrap) return;

    const todayName = WEEKDAYS_UZ[new Date().getDay()] === "Yakshanba" ? "Juma" : WEEKDAYS_UZ[new Date().getDay()];
    const sortedGroups = [...GROUPS].sort((a, b) => a.sortMin - b.sortMin);
    const filteredGroups = sortedGroups.filter(g => {
      if (state.homeBentoSched === "today") return g.daysList.includes(todayName) || g.isLive;
      if (state.homeBentoSched === "odd") return g.sched === "odd";
      if (state.homeBentoSched === "even") return g.sched === "even";
      if (state.homeBentoSched === "daily") return g.sched === "daily";
      return true;
    });

    const homeGroupId = filteredGroups.some(g => g.id === state.activeGroupId)
      ? state.activeGroupId
      : (filteredGroups[0] ? filteredGroups[0].id : state.activeGroupId);

    const currGroup = GROUPS.find(g => g.id === homeGroupId) || GROUPS[2];
    const currUnit = UNITS_LIST[state.unitIndex] || UNITS_LIST[2];
    const isLessonLive = Boolean(currGroup.isLive);

    let groupStudents = STUDENTS.filter(s => s.group === currGroup.id);
    if (groupStudents.length < 5) groupStudents = STUDENTS.slice(0, 7);
    if (state.journalOnlyNotDone) groupStudents = groupStudents.filter(s => !s.hwDone);

    const totalGrpCount = currGroup.paidCount + currGroup.unpaidCount;
    const hwDoneCount = Math.round(totalGrpCount * (currGroup.hwPct / 100));
    const hwNotDoneCount = Math.max(1, totalGrpCount - hwDoneCount);
    const notDonePct = Math.max(1, 100 - currGroup.hwPct);

    wrap.innerHTML = `
      <div class="in-day-switcher-row">
        <div class="in-day-pills-box" style="flex-wrap:wrap;justify-content:center;">
          <button class="in-day-pill ${state.homeBentoSched === "today" ? "active" : ""}" data-insched="today">Bugungi darslarim (${todayName})</button>
          <button class="in-day-pill ${state.homeBentoSched === "odd" ? "active" : ""}" data-insched="odd">Dush • Chor • Jum</button>
          <button class="in-day-pill ${state.homeBentoSched === "even" ? "active" : ""}" data-insched="even">Sesh • Pay • Shan</button>
          <button class="in-day-pill ${state.homeBentoSched === "daily" ? "active" : ""}" data-insched="daily">Har kuni (Dush–Jum)</button>
          <button class="in-day-pill ${state.homeBentoSched === "all" ? "active" : ""}" data-insched="all">Barcha Guruhlar (${GROUPS.length})</button>
        </div>
      </div>

      <div class="in-group-tabs-bar">
        ${filteredGroups.map(g => `
          <button class="in-group-tab ${g.id === currGroup.id ? "active" : ""}" data-ingid="${g.id}">
            <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
            <div style="text-align:left;">
              <div style="display:flex;align-items:center;gap:6px;">
                <span>${g.name}</span>
                ${g.isLive ? `<span class="in-group-tab-live-dot" title="Hozir dars vaqti"></span>` : ""}
              </div>
              <div style="font-size:11px;color:#64748B;font-weight:600;">${g.time} • ${g.room}</div>
            </div>
          </button>
        `).join("")}
      </div>
      <div class="in-bento-4-grid">
        <div class="in-bento-card" style="flex-direction:column;align-items:stretch;gap:8px;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
            <button class="in-unit-nav-btn" id="btnInPrevUnit" title="Oldingi mavzu">&lt;</button>
            <div style="text-align:center;flex:1;min-width:0;">
              <div style="font-size:11px;color:#64748B;font-weight:700;">${currGroup.level} • ${currGroup.daysUz}</div>
              <div style="font-size:14.5px;font-weight:800;color:#0F172A;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                ${state.mergedUnitsText || currUnit.title}
              </div>
            </div>
            <button class="in-unit-nav-btn" id="btnInNextUnit" title="Keyingi mavzu">&gt;</button>
          </div>
          <button class="btn btn-outline btn-sm" id="btnInOpenTvBook" style="width:100%;padding:5px 10px;font-size:11.5px;border-color:#C7D2FE;color:#4338CA;background:#EEF2FF;display:inline-flex;align-items:center;justify-content:center;gap:6px;">
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="7" width="20" height="15" rx="2" ry="2"/><polyline points="17 2 12 7 7 2"/></svg>
            <span>Kitobni TV Ekranda ochish (${currUnit.code})</span>
          </button>
        </div>

        <div class="in-bento-card" style="cursor:pointer;" id="btnInShowAllHw">
          <div style="flex:1;">
            <div style="display:flex;align-items:center;gap:6px;">
              <span style="font-size:12px;color:#64748B;font-weight:600;">Vazifa bajarganlar</span>
              <span class="fin-capsule fin-paid" style="padding:2px 8px !important;font-size:11px !important;">${currGroup.hwPct}%</span>
            </div>
            <div style="font-size:23px;font-weight:800;color:#0F172A;margin-top:4px;">${hwDoneCount} <span style="font-size:12.5px;font-weight:600;color:#64748B;">/ ${totalGrpCount} nafar</span></div>
            <div style="height:5px;background:#F1F5F9;border-radius:99px;margin-top:6px;overflow:hidden;"><div style="width:${currGroup.hwPct}%;height:100%;background:#10B981;border-radius:99px;"></div></div>
          </div>
          <div class="in-house-badge" style="background:#10B981;">
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>
          </div>
        </div>

        <div class="in-bento-card" style="cursor:pointer;${state.journalOnlyNotDone ? "border-color:#F43F5E;background:#FFF1F2;" : ""}" id="btnInFilterNotDoneHw">
          <div style="flex:1;">
            <div style="display:flex;align-items:center;gap:6px;">
              <span style="font-size:12px;color:#64748B;font-weight:600;">Bajarmaganlar</span>
              <span class="fin-capsule fin-unpaid" style="padding:2px 8px !important;font-size:11px !important;">${notDonePct}%</span>
            </div>
            <div style="font-size:23px;font-weight:800;color:#0F172A;margin-top:4px;">${hwNotDoneCount} <span style="font-size:12.5px;font-weight:600;color:#E11D48;">nafar (Ajratish)</span></div>
            <div style="height:5px;background:#F1F5F9;border-radius:99px;margin-top:6px;overflow:hidden;"><div style="width:${notDonePct}%;height:100%;background:#F43F5E;border-radius:99px;"></div></div>
          </div>
          <div class="in-house-badge" style="background:#F43F5E;">
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><line x1="9" y1="14" x2="15" y2="14"/></svg>
          </div>
        </div>

        <div class="in-bento-card">
          <div>
            <div style="font-size:12px;color:#64748B;font-weight:600;">Guruh o'zlashtirishi (KPI)</div>
            <div style="font-size:23px;font-weight:800;color:#0F172A;margin-top:3px;">
              ${currGroup.rating}% <span style="font-size:12px;color:#059669;font-weight:800;">+4.2% ▲</span>
            </div>
            <div style="font-size:11px;color:#64748B;margin-top:3px;display:inline-flex;align-items:center;gap:4px;">
              <span>Davomat: <strong>${currGroup.attPct}%</strong> • AI Tekshiruv</span>
              <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:-1px;"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
            </div>
          </div>
          <svg width="52" height="52" viewBox="0 0 42 42" style="flex-shrink:0;">
            <circle cx="21" cy="21" r="15.915" fill="transparent" stroke="#F1F5F9" stroke-width="4"></circle>
            <circle cx="21" cy="21" r="15.915" fill="transparent" stroke="#10B981" stroke-width="4" stroke-linecap="round" stroke-dasharray="${currGroup.rating} ${100 - currGroup.rating}" stroke-dashoffset="25"></circle>
            <text x="21" y="23.5" text-anchor="middle" font-size="9.5" font-weight="800" fill="#0F172A">${currGroup.rating}%</text>
          </svg>
        </div>
      </div>

      <div class="card-box" style="padding:16px 18px;">
        <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;margin-bottom:14px;">
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
            <div style="display:inline-flex;align-items:center;gap:8px;background:#F8FAFC;border:1px solid #E2E8F0;padding:6px 12px;border-radius:10px;font-weight:700;font-size:13px;">
              <span>&lt;</span><span>Oktyabr 2026</span><span>&gt;</span>
            </div>
            ${isLessonLive
              ? `<span class="fin-capsule fin-paid">● Hozir dars vaqti (${currGroup.time}) — «Keldi / Kelmadi» yo'qlamasi ochiq</span>`
              : `<span class="fin-capsule" style="background:#EEF2FF !important;color:#4338CA !important;border:1px solid #C7D2FE !important;">🕒 Dars vaqti: ${currGroup.time} (${currGroup.daysUz}) — Darsgacha o'quvchilar tahlili</span>`}
          </div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <button class="btn ${isLessonLive ? "btn-outline" : "btn-indigo"} btn-sm" id="btnToggleGroupLiveMode">
              ${isLessonLive ? "Darsgacha ko'rinishga o'tish" : "Dars vaqti boshlandi (Yo'qlamani ochish)"}
            </button>
            ${isLessonLive ? `<button class="btn btn-green btn-sm" id="btnInMarkAllPresent">Barchasini «Keldi» qilish</button>` : ""}
            <button class="btn btn-outline btn-sm" id="btnInMergeUnits">Mavzularni qo'shish (Merge units)</button>
          </div>
        </div>

        <div class="gradebook-scroll-wrap">
          <table class="gradebook-table" style="min-width:940px;">
            <thead>
              <tr>
                <th style="width:220px;">👥 O'quvchilar (${groupStudents.length})</th>
                ${isLessonLive
                  ? `<th style="width:230px;">Bugungi Davomat (Keldi / Ketdi)</th><th style="width:120px;">Faollik va Tanga</th>`
                  : `<th style="width:350px;">O'quvchi haqida ma'lumot va Zaif nuqtasi (Darsgacha)</th>`}
                <th style="text-align:center;background:#1E293B;color:#FFFFFF;border-radius:8px 0 0 0;">03-Okt<div style="font-size:10px;opacity:0.8;">10.1</div></th>
                <th style="text-align:center;background:#1E293B;color:#FFFFFF;">10-Okt<div style="font-size:10px;opacity:0.8;">11.1</div></th>
                <th style="text-align:center;background:#1E293B;color:#FFFFFF;">14-Okt<div style="font-size:10px;opacity:0.8;">11.2</div></th>
                <th style="text-align:center;background:#1E293B;color:#FFFFFF;">19-Okt<div style="font-size:10px;opacity:0.8;">12.1</div></th>
                <th style="text-align:center;background:#EA580C;color:#FFFFFF;border-radius:0 8px 0 0;">22-Okt<div style="font-size:10px;">12.3</div></th>
              </tr>
            </thead>
            <tbody id="inMatrixTableBody"></tbody>
          </table>
        </div>
      </div>
    `;

    renderHomeInterNationTableRows(groupStudents, isLessonLive, currGroup);
  }

  function renderHomeInterNationTableRows(groupStudents, isLessonLive, currGroup) {
    const tbody = document.getElementById("inMatrixTableBody");
    if (tbody) {
      tbody.innerHTML = groupStudents.map((s, idx) => {
        const s1 = Math.min(100, Math.max(40, s.rating - 6));
        const s2 = Math.min(100, Math.max(45, s.rating - 3));
        const s3 = Math.min(100, Math.max(38, s.rating - 4));
        const s4 = Math.min(100, Math.max(42, s.rating - 2));
        const s5 = s.hwDone ? s.rating : 0;
        const bCls = v => v >= 80 ? "sb-green" : v >= 60 ? "sb-yellow" : "sb-red";

        return `
          <tr>
            <td>
              <div style="display:flex;align-items:center;gap:10px;cursor:pointer;" class="js-in-student-profile" data-sid="${s.id}">
                <span style="font-weight:800;color:#64748B;width:18px;">${idx + 1}</span>
                <img src="${s.avatar}" style="width:36px;height:36px;border-radius:50%;object-fit:cover;border:2px solid ${s.rating >= 80 ? "#10B981" : s.rating >= 60 ? "#F59E0B" : "#F43F5E"};">
                <div>
                  <div style="font-weight:800;font-size:13px;color:#0F172A;">${s.name}</div>
                  <div style="font-size:11px;color:#64748B;">${s.id} • ${s.phone}</div>
                </div>
              </div>
            </td>
            ${isLessonLive ? `
              <td>
                <div style="display:flex;flex-direction:column;gap:5px;">
                  <div class="att-segment-group">
                    <button class="att-seg-btn seg-present ${s.att === "present" ? "active" : ""}" data-sid="${s.id}" data-att="present">Keldi</button>
                    <button class="att-seg-btn seg-late ${s.att === "late" ? "active" : ""}" data-sid="${s.id}" data-att="late">Kechikdi</button>
                    <button class="att-seg-btn ${s.att === "excused" ? "active" : ""}" data-sid="${s.id}" data-att="excused" style="${s.att === "excused" ? "background:#4338CA;color:#FFF;" : ""}">Sababli</button>
                    <button class="att-seg-btn seg-absent ${s.att === "absent" ? "active" : ""}" data-sid="${s.id}" data-att="absent">Kelmadi</button>
                  </div>
                  ${s.attReason ? `<div style="font-size:11px;font-weight:700;color:${s.att === "absent" ? "#E11D48" : "#4338CA"};">${s.attReason}</div>` : ""}
                </div>
              </td>
              <td>
                <div style="display:flex;align-items:center;gap:6px;">
                  <button class="act-svg-btn js-in-give-coin" data-sid="${s.id}" title="Tanga berish">+${s.coins}</button>
                  <button class="act-svg-btn js-in-open-chat" data-sid="${s.id}" title="Xabar yozish">Chat</button>
                </div>
              </td>
            ` : `
              <td>
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
                  <div>
                    <div style="font-size:12.5px;font-weight:700;color:${s.rating < 60 ? "#E11D48" : "#1E293B"};">${s.weak}</div>
                    <div style="font-size:11px;color:#64748B;">O'rtacha: <strong>${s.rating}%</strong> • Vazifa: <strong>${s.hwDone ? "Bajarilgan" : "Topshirmagan"}</strong> ${s.attReason ? `• <span style="color:#4338CA;">${s.attReason}</span>` : ""}</div>
                  </div>
                  <div style="display:flex;gap:4px;">
                    <button class="btn btn-outline btn-sm js-in-student-profile" data-sid="${s.id}" style="padding:4px 8px;font-size:11px;">Profil</button>
                    <button class="btn btn-outline btn-sm js-in-open-chat" data-sid="${s.id}" style="padding:4px 8px;font-size:11px;">Chat</button>
                  </div>
                </div>
              </td>
            `}
            <td style="text-align:center;"><span class="score-bubble ${bCls(s1)} js-in-score-bubble" data-sid="${s.id}" data-score="${s1}">${s1}</span></td>
            <td style="text-align:center;"><span class="score-bubble ${bCls(s2)} js-in-score-bubble" data-sid="${s.id}" data-score="${s2}">${s2}</span></td>
            <td style="text-align:center;"><span class="score-bubble ${bCls(s3)} js-in-score-bubble" data-sid="${s.id}" data-score="${s3}">${s3}</span></td>
            <td style="text-align:center;"><span class="score-bubble ${bCls(s4)} js-in-score-bubble" data-sid="${s.id}" data-score="${s4}">${s4}</span></td>
            <td style="text-align:center;"><span class="score-bubble ${bCls(s5)} js-in-score-bubble" data-sid="${s.id}" data-score="${s5}">${s5}</span></td>
          </tr>
        `;
      }).join("");
    }
    const wrap = document.getElementById("homeInterNationWorkspace");
    if (!wrap) return;

    wrap.querySelectorAll(".in-day-pill").forEach(btn => {
      btn.addEventListener("click", () => {
        state.homeBentoSched = btn.dataset.insched;
        renderHomeInterNationWorkspace();
      });
    });

    wrap.querySelectorAll(".in-group-tab").forEach(tab => {
      tab.addEventListener("click", () => {
        state.activeGroupId = tab.dataset.ingid;
        renderHomeInterNationWorkspace();
      });
    });

    document.getElementById("btnInPrevUnit")?.addEventListener("click", () => {
      state.mergedUnitsText = "";
      state.unitIndex = (state.unitIndex - 1 + UNITS_LIST.length) % UNITS_LIST.length;
      renderHomeInterNationWorkspace();
      renderMarksScreen();
    });

    document.getElementById("btnInNextUnit")?.addEventListener("click", () => {
      state.mergedUnitsText = "";
      state.unitIndex = (state.unitIndex + 1) % UNITS_LIST.length;
      renderHomeInterNationWorkspace();
      renderMarksScreen();
    });

    document.getElementById("btnInShowAllHw")?.addEventListener("click", () => {
      state.journalOnlyNotDone = false;
      renderHomeInterNationWorkspace();
    });

    document.getElementById("btnInFilterNotDoneHw")?.addEventListener("click", () => {
      state.journalOnlyNotDone = !state.journalOnlyNotDone;
      renderHomeInterNationWorkspace();
    });

    document.getElementById("btnToggleGroupLiveMode")?.addEventListener("click", () => {
      currGroup.isLive = !currGroup.isLive;
      renderHomeInterNationWorkspace();
      showToast(currGroup.isLive
        ? `${currGroup.name}: Dars vaqti boshlandi — «Keldi / Kelmadi» yo'qlamasi ochildi!`
        : `${currGroup.name}: Darsdan oldingi o'quvchilar tahlili ko'rinishiga o'tildi.`);
    });

    document.getElementById("btnInMarkAllPresent")?.addEventListener("click", () => {
      groupStudents.forEach(s => { if (s.finance !== "black") s.att = "present"; });
      renderHomeInterNationWorkspace();
      showToast(`${currGroup.name} guruhidagi barcha o'quvchilar «Keldi» deb belgilandi!`);
    });

    document.getElementById("btnInMergeUnits")?.addEventListener("click", openMergeUnitsModal);
    document.getElementById("btnInOpenTvBook")?.addEventListener("click", () => openPresentationModeModal(state.unitIndex));

    wrap.querySelectorAll(".att-seg-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        const st = STUDENTS.find(x => x.id === btn.dataset.sid);
        if (!st) return;
        const att = btn.dataset.att;
        if (att === "present") {
          st.att = "present";
          st.attReason = "";
          renderHomeInterNationWorkspace();
          showToast(`${st.name}: Keldi (${getNowTimeStr()})`);
        } else if (att === "late" || att === "excused") {
          openAttendanceReasonModal(st.id, att);
        } else if (att === "absent") {
          st.att = "absent";
          st.attReason = "🚨 Kelmadi — Qabulxona ogohlantirildi!";
          renderHomeInterNationWorkspace();
          showToast(`🚨 ${st.name} kelmadi: Qabulxonaga tezkor xabar yuborildi!`);
        }
      });
    });

    wrap.querySelectorAll(".js-in-student-profile").forEach(el => {
      el.addEventListener("click", () => openStudentProfileDrawer(el.dataset.sid));
    });

    wrap.querySelectorAll(".js-in-open-chat").forEach(el => {
      el.addEventListener("click", () => openMiniChatDrawer(el.dataset.sid));
    });

    wrap.querySelectorAll(".js-in-give-coin").forEach(el => {
      el.addEventListener("click", () => openCoinRewardModal(el.dataset.sid));
    });

    wrap.querySelectorAll(".js-in-score-bubble").forEach(el => {
      el.addEventListener("click", () => openScoreXrayModal(el.dataset.sid, Number(el.dataset.score)));
    });
  }

  function openMergeUnitsModal() {
    openModal("Mavzularni Qo'shib O'tish (Merge Units)", `
      <p class="page-subtitle" style="margin-bottom:12px;">Bugungi darsda ikkita mavzuni birlashtirib o'tish uchun tanlang:</p>
      <div style="display:flex;flex-direction:column;gap:8px;">
        <button class="btn btn-indigo" id="btnConfirmMerge123">Pre-Intermediate • Unit 12.3 + Unit 12.4 (Birlashtirish)</button>
        <button class="btn btn-outline" id="btnResetMerge">Standart bitta mavzuga qaytarish</button>
      </div>
    `);
    document.getElementById("btnConfirmMerge123")?.addEventListener("click", () => {
      state.mergedUnitsText = "Pre-Intermediate • Unit 12.3 + 12.4";
      closeModal();
      renderHomeInterNationWorkspace();
      renderMarksScreen();
      showToast("Unit 12.3 va Unit 12.4 muvaffaqiyatli birlashtirildi!");
    });
    document.getElementById("btnResetMerge")?.addEventListener("click", () => {
      state.mergedUnitsText = "";
      closeModal();
      renderHomeInterNationWorkspace();
      renderMarksScreen();
    });
  }

  function openAttendanceReasonModal(sid, attType) {
    const s = STUDENTS.find(x => x.id === sid) || STUDENTS[0];
    const isLate = attType === "late";
    const presets = isLate
      ? ["Yo'lda probka (tirbandlik) — 10 daqiqa kechikdi", "Avtobus / metro kechikkani sababli", "Maktab darsi kech tugagani sababli"]
      : ["Shifokor ko'rigida (Salomatligi sababli)", "Ota-onasi oldindan ruxsat olgan", "Oilaviy tadbir / safarda"];

    openModal(`${s.name} — ${isLate ? "Kechikish sababini" : "Sababli dars qoldirish izohini"} kiriting`, `
      <div style="display:flex;flex-direction:column;gap:10px;">
        <div class="page-subtitle">Tezkor sabablardan birini tanlang yoki pastga o'zingiz yozing:</div>
        ${presets.map(p => `<button type="button" class="btn btn-outline btn-sm js-att-preset" data-reason="${p}" style="justify-content:flex-start;text-align:left;padding:9px 12px;">📌 ${p}</button>`).join("")}
        <div style="margin-top:6px;">
          <label class="page-subtitle">Boshqa sababni yozish (masalan: yo'lda probka, kasal va h.k.):</label>
          <input type="text" id="customAttReasonInput" value="${s.attReason || ""}" placeholder="Sababni kiriting..." style="width:100%;padding:10px 12px;border:1.5px solid #CBD5E1;border-radius:10px;margin-top:4px;font-weight:600;">
        </div>
        <div style="display:flex;gap:8px;margin-top:8px;">
          <button type="button" class="btn btn-indigo" id="btnSaveAttReason" style="flex:1;">Sababni saqlash</button>
          <button type="button" class="btn btn-red" id="btnMarkUnexcusedReception">Kelmadi (Qabulxonani ogohlantirish)</button>
        </div>
      </div>
    `);

    document.querySelectorAll(".js-att-preset").forEach(b => {
      b.addEventListener("click", () => {
        s.att = attType;
        s.attReason = b.dataset.reason;
        closeModal();
        renderHomeInterNationWorkspace();
        renderMarksScreen();
        showToast(`${s.name}: ${s.attReason}`);
      });
    });

    document.getElementById("btnSaveAttReason")?.addEventListener("click", () => {
      const val = document.getElementById("customAttReasonInput")?.value.trim() || (isLate ? "Yo'lda probka" : "Sababli");
      s.att = attType;
      s.attReason = val;
      closeModal();
      renderHomeInterNationWorkspace();
      renderMarksScreen();
      showToast(`${s.name} sababi saqlandi: ${val}`);
    });

    document.getElementById("btnMarkUnexcusedReception")?.addEventListener("click", () => {
      s.att = "absent";
      s.attReason = "🚨 Kelmadi — Qabulxona ogohlantirildi!";
      closeModal();
      renderHomeInterNationWorkspace();
      renderMarksScreen();
      showToast(`🚨 ${s.name} kelmadi: Qabulxonaga tezkor xabar yuborildi!`);
    });
  }
  function renderHomeSortedGroups() {
    const groupsBox = document.getElementById("homeGroupsCardsGrid");
    if (!groupsBox) return;

    const todayName = WEEKDAYS_UZ[new Date().getDay()];
    const sorted = [...GROUPS].sort((a, b) => a.sortMin - b.sortMin).filter(g => {
      if (state.homeDayFilter === "today") return g.daysList.includes(todayName) || g.isLive;
      if (state.homeDayFilter === "odd") return g.sched === "odd";
      if (state.homeDayFilter === "even") return g.sched === "even";
      return true;
    });

    groupsBox.innerHTML = sorted.map(g => {
      const totalStudents = g.paidCount + g.unpaidCount;
      const paidMoney = g.paidCount * g.price;
      const unpaidMoney = g.unpaidCount * g.price;
      const teacherShare = Math.round(paidMoney * (state.teacherSharePct / 100));

      return `
        <div class="group-overview-card ${g.isLive ? "live-group-card" : ""}" data-gid="${g.id}">
          <div class="goc-top">
            <div>
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                <span class="goc-time-badge">${g.time}</span>
                <span class="fin-capsule fin-shield">${g.room}</span>
                ${g.isLive ? `<span class="fin-capsule fin-paid">● Hozir dars ketmoqda</span>` : ""}
              </div>
              <div class="goc-title">${g.name} • ${g.level}</div>
              <div class="goc-days">
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
                <span>${g.daysUz}</span>
              </div>
            </div>
            <div class="goc-ring">
              <span>${g.rating}%</span>
              <span style="font-size:9px;font-weight:700;">Natija</span>
            </div>
          </div>

          <div class="goc-finance-box">
            <div>
              <div style="color:var(--text-muted);font-size:11px;">To'lov qilgan (${g.paidCount}/${totalStudents}):</div>
              <strong style="color:var(--emerald-600);">${formatMoney(paidMoney)}</strong>
            </div>
            <div>
              <div style="color:var(--text-muted);font-size:11px;">Ustoz ulushi (${formatSharePct()}):</div>
              <strong style="color:var(--indigo-900);">${formatMoney(teacherShare)}</strong>
            </div>
          </div>

          <div class="goc-footer">
            <div>
              ${g.unpaidCount > 0
                ? `<span class="fin-capsule fin-unpaid">Qarzdor: ${g.unpaidCount} nafar (${formatMoney(unpaidMoney)})</span>`
                : `<span class="fin-capsule fin-paid">100% barcha to'lov qilgan</span>`}
            </div>
            <div style="display:flex;gap:6px;">
              <button class="act-svg-btn group-card-chat-btn" data-gid="${g.id}">
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
                <span>Kanal</span>
              </button>
              <button class="btn btn-indigo btn-sm">Jurnal ➔</button>
            </div>
          </div>
        </div>
      `;
    }).join("");

    groupsBox.querySelectorAll(".group-overview-card").forEach(card => {
      card.addEventListener("click", e => {
        if (e.target.closest(".group-card-chat-btn")) {
          e.stopPropagation();
          state.activeChatId = card.dataset.gid;
          switchScreen("messages");
          renderMessagesScreen();
          return;
        }
        state.activeGroupId = card.dataset.gid;
        switchScreen("marks");
        renderMarksScreen();
      });
    });
  }

  // --- 3. JURNAL VA DAVOMAT (FAQAT BUGUNGI DARS, TOZA KELDI/KETDI VA VEKTOR SVG AMALLAR) ---
  function renderMarksScreen() {
    const sortedGroups = [...GROUPS].sort((a, b) => a.sortMin - b.sortMin);
    const tabsStrip = document.getElementById("marksGroupTabsStrip");
    if (tabsStrip) {
      const visible = sortedGroups.filter(g => state.marksSchedFilter === "all" || g.sched === state.marksSchedFilter || g.id === state.activeGroupId);
      tabsStrip.innerHTML = visible.map(g => `
        <button class="group-tab-btn ${g.id === state.activeGroupId ? "active" : ""}" data-gid="${g.id}">
          <span style="opacity:0.85;font-weight:800;">${g.time.split("–")[0].trim()}</span>
          <span>• ${g.name}</span>
          ${g.isLive ? `<span class="fin-capsule fin-paid" style="padding:2px 7px;font-size:10px;">Hozir dars</span>` : ""}
        </button>
      `).join("");

      tabsStrip.querySelectorAll(".group-tab-btn").forEach(btn => {
        btn.addEventListener("click", () => {
          state.activeGroupId = btn.dataset.gid;
          renderMarksScreen();
        });
      });
    }

    const currGroup = GROUPS.find(g => g.id === state.activeGroupId) || GROUPS[2];
    const heading = document.getElementById("gradebookGroupHeading");
    if (heading) heading.textContent = `${currGroup.time} • ${currGroup.name} (${currGroup.level}) • ${currGroup.daysUz} • ${currGroup.room}`;

    const paidSum = currGroup.paidCount * currGroup.price;
    const shareSum = Math.round(paidSum * (state.teacherSharePct / 100));
    const elPaidBadge = document.getElementById("marksGroupPaidBadge");
    const elShareText = document.getElementById("marksGroupShareText");
    const elRevText = document.getElementById("marksGroupTotalRevenueText");
    if (elPaidBadge) elPaidBadge.textContent = `${currGroup.paidCount} to'lagan / ${currGroup.unpaidCount} qarzdor`;
    if (elShareText) elShareText.textContent = `Ulush: ${formatMoney(shareSum)}`;
    if (elRevText) elRevText.textContent = `Guruh tushumi: ${formatMoney(paidSum)} (${formatSharePct()} ulush)`;

    const unitDisp = document.getElementById("currentUnitTitleDisplay");
    const currUnit = UNITS_LIST[state.unitIndex] || UNITS_LIST[2];
    if (unitDisp) unitDisp.textContent = state.mergedUnitsText || currUnit.title;

    const filterChip = document.getElementById("activeJournalFilterChip");
    if (filterChip) filterChip.style.display = state.journalOnlyNotDone ? "inline-flex" : "none";
    renderMarksTableRows();
    saveNavState();
  }

  function renderMarksTableRows() {
    const tbody = document.getElementById("gradebookTableBody");
    if (!tbody) return;

    let rows = STUDENTS.filter(s => s.group === state.activeGroupId || state.activeGroupId === "ENG-512");
    if (state.journalOnlyNotDone) rows = rows.filter(s => !s.hwDone);

    tbody.innerHTML = rows.map((s, idx) => {
      const isBlack = s.finance === "black";
      const finHtml = s.finance === "paid"
        ? `<span class="fin-capsule fin-paid">To'langan • ${formatMoney(s.price)}</span>`
        : s.finance === "pending"
        ? `<span class="fin-capsule fin-pending">Muddati yaqin • ${formatMoney(s.price)}</span>`
        : s.finance === "shield"
        ? `<span class="fin-capsule fin-shield">Qabulxona tasdiqlagan</span>`
        : `<div style="display:flex;align-items:center;gap:6px;"><span class="fin-capsule fin-unpaid">Qarzdor • ${formatMoney(s.price)}</span><button class="btn btn-red btn-sm btn-call-reception" data-sid="${s.id}" style="padding:4px 8px;font-size:11px;">Qabulxonaga aytish</button></div>`;

      const hwBadge = s.hwDone
        ? `<button class="fin-capsule fin-paid js-score-bubble" data-sid="${s.id}" data-score="${s.rating}">Bajarilgan • ${s.rating}% (Ko'rish)</button>`
        : `<button class="fin-capsule fin-unpaid js-score-bubble" data-sid="${s.id}" data-score="${s.rating}">Xatolik bor • ${s.rating}% (Ko'rish)</button>`;

      return `
        <tr class="${isBlack ? "row-blacklist" : ""}" id="student-row-${s.id}">
          <td>
            <div style="display:flex;align-items:center;gap:10px;cursor:pointer;" class="js-open-student-drawer" data-sid="${s.id}">
              <span style="font-weight:800;width:20px;color:var(--text-muted);">${idx + 1}</span>
              <img src="${s.avatar}" alt="${s.name}" style="width:40px;height:40px;border-radius:10px;object-fit:cover;border:2px solid ${isBlack ? "#E11D48" : s.rating >= 80 ? "#10B981" : "#F59E0B"};">
              <div>
                <div style="font-weight:800;font-size:13.5px;color:var(--text-main);">
                  ${s.name}
                  ${s.isNew ? `<span class="fin-capsule fin-shield" style="padding:1px 6px;font-size:10px;margin-left:4px;">Sinov darsi</span>` : ""}
                </div>
                <div style="font-size:11.5px;color:var(--text-muted);">${s.id} • ${s.phone}</div>
              </div>
            </div>
          </td>
          <td>${finHtml}</td>
          <td>
            ${isBlack ? `<span class="fin-capsule fin-unpaid">To'lov qilinmagani sababli cheklangan</span>` : `
              <div class="att-segment-group">
                <button class="att-seg-btn seg-present ${s.att === "present" ? "active" : ""}" data-sid="${s.id}" data-att="present">Keldi</button>
                <button class="att-seg-btn seg-late ${s.att === "late" ? "active" : ""}" data-sid="${s.id}" data-att="late">Kechikdi</button>
                <button class="att-seg-btn seg-absent ${s.att === "absent" ? "active" : ""}" data-sid="${s.id}" data-att="absent">Kelmadi</button>
              </div>
            `}
          </td>
          <td>
            ${isBlack ? `—` : `
              <div class="act-pills-wrap">
                ${[1, 2, 3, 4, 5].map(n => `<button class="act-pill ${s.act === n ? "active" : ""}" data-sid="${s.id}" data-act="${n}">${n}</button>`).join("")}
              </div>
            `}
          </td>
          <td>${hwBadge}</td>
          <td>
            <div class="action-svg-group">
              <button class="act-svg-btn js-q-chat" data-sid="${s.id}" title="O'quvchiga xabar va tushuntirish yozish">
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
                <span>Xabar</span>
              </button>
              <button class="act-svg-btn js-q-coin" data-sid="${s.id}" title="Rag'batlantirish tangasi berish">
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
                <span>+${s.coins}</span>
              </button>
              <button class="act-svg-btn js-q-support" data-sid="${s.id}" title="Yordamchi ustozga biriktirish">
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="12" y1="10" x2="12" y2="16"/><line x1="9" y1="13" x2="15" y2="13"/></svg>
                <span>Ko'mak</span>
              </button>
              <button class="act-svg-btn js-open-student-drawer" data-sid="${s.id}" title="O'quvchi profili va o'tgan dars baholari">
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
                <span>Tarix</span>
              </button>
            </div>
          </td>
        </tr>
      `;
    }).join("");

    bindGradebookRowEvents(tbody);
  }

  function bindGradebookRowEvents(tbody) {
    tbody.querySelectorAll(".js-open-student-drawer").forEach(el => {
      el.addEventListener("click", () => openStudentProfileDrawer(el.dataset.sid));
    });
    tbody.querySelectorAll(".att-seg-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        const st = STUDENTS.find(x => x.id === btn.dataset.sid);
        if (!st) return;
        st.att = btn.dataset.att;
        renderMarksScreen();
        const labelUz = st.att === "present" ? "Keldi" : st.att === "late" ? "Kechikdi" : "Kelmadi";
        showToast(`${st.name}: bugungi davomat «${labelUz}» deb saqlandi (${getNowTimeStr()})`);
      });
    });
    tbody.querySelectorAll(".act-pill").forEach(btn => {
      btn.addEventListener("click", () => {
        const st = STUDENTS.find(x => x.id === btn.dataset.sid);
        if (!st) return;
        st.act = Number(btn.dataset.act);
        if (st.act === 5) {
          st.coins += 5;
          state.coinsLog.unshift({ name: st.name, group: st.group, amount: "+5", reason: "Darsda 5 faollik bahosi olgani uchun", time: getNowTimeStr() });
          showToast(`${st.name}: faollik 5 baho va +5 Tanga qo'shildi!`);
        } else {
          showToast(`${st.name}: darsdagi faollik ${st.act} baho deb saqlandi`);
        }
        renderMarksScreen();
      });
    });
    tbody.querySelectorAll(".js-q-chat").forEach(btn => {
      btn.addEventListener("click", () => openMiniChatDrawer(btn.dataset.sid));
    });
    tbody.querySelectorAll(".js-q-coin").forEach(btn => {
      btn.addEventListener("click", () => {
        const st = STUDENTS.find(x => x.id === btn.dataset.sid);
        if (!st) return;
        openModal(`${st.name} — Rag'batlantirish tangasi berish`, `
          <p class="page-subtitle" style="margin-bottom:14px;">O'quvchining joriy yig'gan tangalari: <strong>${st.coins} ta tanga</strong></p>
          <div style="display:flex;gap:12px;">
            <button class="btn btn-green" id="give5CoinBtn">+5 Tanga (Faol qatnashgani uchun)</button>
            <button class="btn btn-indigo" id="give10CoinBtn">+10 Tanga (A'lo javob va vazifa uchun)</button>
          </div>
        `);
        document.getElementById("give5CoinBtn")?.addEventListener("click", () => {
          st.coins += 5;
          state.coinsLog.unshift({ name: st.name, group: st.group, amount: "+5", reason: "Ustoz rag'batlantirishi", time: getNowTimeStr() });
          closeModal();
          renderMarksScreen();
          showToast(`${st.name}ga +5 Tanga berildi (${getNowTimeStr()})`);
        });
        document.getElementById("give10CoinBtn")?.addEventListener("click", () => {
          st.coins += 10;
          state.coinsLog.unshift({ name: st.name, group: st.group, amount: "+10", reason: "A'lo natija uchun mukofot", time: getNowTimeStr() });
          closeModal();
          renderMarksScreen();
          showToast(`${st.name}ga +10 Tanga berildi (${getNowTimeStr()})`);
        });
      });
    });
    tbody.querySelectorAll(".js-q-support").forEach(btn => {
      btn.addEventListener("click", () => openSupportBookingModal(btn.dataset.sid));
    });
    tbody.querySelectorAll(".js-score-bubble").forEach(btn => {
      btn.addEventListener("click", () => openScoreXrayModal(btn.dataset.sid, btn.dataset.score));
    });
    tbody.querySelectorAll(".btn-call-reception").forEach(btn => {
      btn.addEventListener("click", () => {
        const st = STUDENTS.find(x => x.id === btn.dataset.sid);
        showToast(`Qabulxonaga xabar yuborildi (${getNowTimeStr()}): ${st ? st.name : ""} to'lov muddati o'tgan.`);
      });
    });
  }

  function highlightStudentRow(sid) {
    setTimeout(() => {
      const row = document.getElementById(`student-row-${sid}`);
      if (row) {
        row.scrollIntoView({ behavior: "smooth", block: "center" });
        row.classList.add("row-highlight");
        setTimeout(() => row.classList.remove("row-highlight"), 2600);
      }
    }, 120);
  }

  function openScoreXrayModal(sid, score) {
    const s = STUDENTS.find(x => x.id === sid) || STUDENTS[0];
    openModal(`${s.name} (${s.id}) — Uy Vazifasi Tekshiruvi (${score}%)`, `
      <div class="xray-widgets-grid" style="grid-template-columns:repeat(3,1fr);margin-bottom:16px;">
        <div class="xray-card"><span class="page-subtitle">Topshirilgan vaqt</span><strong>21.10.2026, soat 21:15</strong></div>
        <div class="xray-card"><span class="page-subtitle">1-urinish va Tuzatish</span><strong>1-urinish: 64% ➔ Yakuniy: ${score}%</strong></div>
        <div class="xray-card"><span class="page-subtitle">Tushunmagan qoidasi</span><strong style="color:var(--indigo-900);">${s.weak}</strong></div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;">
        <div class="card-box">
          <strong>Yozma daftar mashqi (42-bet, 4-mashq)</strong>
          <div style="margin-top:10px;padding:14px;background:#F8FAFC;border:1px solid var(--border);border-radius:10px;font-size:13px;line-height:1.7;">
            1. Yesterday at 6 PM I <span style="background:var(--rose-100);color:var(--rose-600);padding:2px 6px;border-radius:4px;">was watch</span> ➔ <span style="background:var(--emerald-100);color:var(--emerald-600);padding:2px 6px;border-radius:4px;">was watching</span> TV.<br>
            2. While she was cooking, the phone rang.<br>
            3. What were you doing when I called?
          </div>
        </div>
        <div class="card-box">
          <strong>Og'zaki nutq yozuvi va Tushuntirish yuborish</strong>
          <p class="page-subtitle" style="margin:8px 0;">O'quvchiga xatosi bo'yicha darhol tushuntirish xabarini yuborishingiz mumkin:</p>
          <button class="btn btn-indigo btn-sm" id="btnExplainFromXray" data-sid="${s.id}">O'quvchiga qoidani chatda tushuntirib yozish</button>
        </div>
      </div>
    `);
    document.getElementById("btnExplainFromXray")?.addEventListener("click", () => {
      closeModal();
      openMiniChatDrawer(s.id);
    });
  }

  // O'QUVCHI PROFILI VA O'TGAN DARSLAR BAHOLARI TARIXI (SHU YERDA KO'RINADI)
  function openStudentProfileDrawer(sid) {
    const s = STUDENTS.find(x => x.id === sid) || STUDENTS[0];
    const gObj = GROUPS.find(g => g.id === s.group) || GROUPS[0];
    const finBadge = s.finance === "paid" ? `<span class="fin-capsule fin-paid">To'langan • ${formatMoney(s.price)}</span>`
      : s.finance === "black" ? `<span class="fin-capsule fin-unpaid">Qarzdor • ${formatMoney(s.price)}</span>`
      : `<span class="fin-capsule fin-pending">Kutilmoqda • ${formatMoney(s.price)}</span>`;

    openDrawer(`${s.name} (${s.id}) — O'quvchi Profili`, `
      <div style="display:flex;align-items:center;gap:14px;padding-bottom:14px;border-bottom:1px solid var(--border);">
        <img src="${s.avatar}" style="width:66px;height:66px;border-radius:14px;object-fit:cover;border:2px solid var(--indigo-700);">
        <div>
          <div style="font-size:18px;font-weight:800;">${s.name}</div>
          <div class="page-subtitle">ID: <strong>${s.id}</strong> • Telefon: <strong>${s.phone}</strong></div>
          <div style="margin-top:6px;">${finBadge}</div>
        </div>
      </div>

      <div class="card-box" style="margin-top:14px;background:var(--bg-hover);">
        <div style="font-weight:800;margin-bottom:8px;">Guruh va To'lov Ma'lumotlari</div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;font-size:12.5px;">
          <div><span class="page-subtitle">Guruh va Vaqt:</span><br><strong>${gObj.time} • ${gObj.name}</strong></div>
          <div><span class="page-subtitle">Hafta kunlari:</span><br><strong>${gObj.daysUz}</strong></div>
          <div><span class="page-subtitle">Oxirgi to'lov sanasi:</span><br><strong>${s.lastPaid}</strong></div>
          <div><span class="page-subtitle">Keyingi to'lov muddati:</span><br><strong>${s.nextPaid}</strong></div>
        </div>
      </div>

      <div class="card-box" style="margin-top:12px;">
        <div style="font-weight:800;margin-bottom:8px;">O'tgan darslardagi baholar tarixi</div>
        <div style="display:flex;flex-direction:column;gap:8px;">
          ${(s.history || []).map(h => `
            <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 10px;border:1px solid var(--border);border-radius:8px;background:#FFFFFF;">
              <div><strong>${h.date}</strong> • <span class="page-subtitle">${h.unit}</span></div>
              <span class="fin-capsule ${h.score >= 80 ? "fin-paid" : h.score >= 60 ? "fin-pending" : "fin-unpaid"}">${h.score}%</span>
            </div>
          `).join("")}
        </div>
      </div>

      <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:16px;">
        <button class="btn btn-indigo btn-sm" id="drwChatBtn">Xabar va tushuntirish yozish</button>
        <button class="btn btn-outline btn-sm" id="drwSupportBtn">Yordamchi ustozga yozish</button>
        <button class="btn btn-red btn-sm" id="drwRemoveStudentBtn" style="margin-left:auto;">Guruhdan chiqarish</button>
      </div>
    `);

    document.getElementById("drwChatBtn")?.addEventListener("click", () => { closeDrawer(); openMiniChatDrawer(s.id); });
    document.getElementById("drwSupportBtn")?.addEventListener("click", () => { closeDrawer(); openSupportBookingModal(s.id); });
    document.getElementById("drwRemoveStudentBtn")?.addEventListener("click", () => {
      const idx = STUDENTS.findIndex(x => x.id === s.id);
      if (idx > -1) {
        const removed = STUDENTS.splice(idx, 1)[0];
        closeDrawer();
        renderMarksScreen();
        renderStudentsFinanceScreen();
        showToast(`${removed.name} guruhdan chiqarildi`, () => {
          STUDENTS.splice(idx, 0, removed);
          renderMarksScreen();
          renderStudentsFinanceScreen();
          showToast(`${removed.name} guruhga qayta tiklandi!`);
        });
      }
    });
  }

  // O'QUVCHI YOKI XODIM BILAN SHAXSIY MULOQOT (USTOZ SHU YERNING O'ZIDA TUSHUNTIRIB BERADI VA ANIQ SOAT CHIQAIDI)
  function openMiniChatDrawer(targetId, customTitle, customRole) {
    const s = STUDENTS.find(x => x.id === targetId);
    const titleName = customTitle || (s ? `${s.name} (${s.id})` : targetId);
    const subRole = customRole || (s ? `${s.group} guruhi o'quvchisi` : "Markaz mas'ul xodimi");

    const initialMessages = s ? `
      <div class="chat-bubble-card">
        <div style="display:flex;justify-content:space-between;gap:10px;font-size:11px;font-weight:700;color:var(--indigo-800);margin-bottom:4px;">
          <span>${s.name} (${s.id})</span>
          <span>13:42</span>
        </div>
        <div>Ustoz, bugungi Unit 12.3 dagi Past Continuous va Past Simple qachon bir gapda kelishini tushunmay qoldim, tushuntirib bera olasizmi?</div>
      </div>
      <div class="chat-bubble-card mine">
        <div style="display:flex;justify-content:space-between;gap:10px;font-size:11px;opacity:0.85;margin-bottom:4px;">
          <span>${state.teacherName} (Asosiy ustoz)</span>
          <span>13:45</span>
        </div>
        <div>Albatta, ${s.name.split(" ")[0]}! Diqqat qil: uzoq davom etayotgan ish <strong>Past Continuous (was/were + V-ing)</strong> bo'ladi, uni bo'lib qo'ygan qisqa harakat esa <strong>Past Simple (V2)</strong> bo'ladi. Masalan: <em>"I was reading a book (uzoq) when you called (qisqa)."</em></div>
      </div>
    ` : `
      <div class="chat-bubble-card">
        <div style="display:flex;justify-content:space-between;gap:10px;font-size:11px;font-weight:700;color:var(--indigo-800);margin-bottom:4px;">
          <span>${titleName}</span>
          <span>12:20</span>
        </div>
        <div>Assalomu alaykum Javohir ustoz! Guruh bo'yicha qanday savol yoki topshiriq bo'lsa shu yerga yozishingiz mumkin.</div>
      </div>
    `;

    openDrawer(`Muloqot — ${titleName}`, `
      <div style="margin-bottom:10px;font-size:12px;color:var(--text-muted);font-weight:600;">${subRole} • Barcha xabarlar aniq yuborilgan soati bilan saqlanadi</div>
      <div id="miniChatHistoryBox" style="display:flex;flex-direction:column;gap:10px;min-height:310px;max-height:390px;overflow-y:auto;padding:12px;background:#F8FAFC;border-radius:12px;border:1px solid var(--border);">
        ${initialMessages}
      </div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:10px;">
        <button type="button" class="btn btn-outline btn-sm js-quick-explain" data-txt="Qoida: Was/Were + V-ing uzoq davom etgan harakat uchun, Past Simple (V2) esa qisqa tugallangan harakat uchun ishlatiladi.">+ Qoidani yuborish</button>
        <button type="button" class="btn btn-outline btn-sm js-quick-explain" data-txt="4-mashq namunasi: What were you doing when the teacher entered the classroom?">+ 4-mashq namunasini yuborish</button>
      </div>
      <form id="miniChatSendForm" style="display:flex;gap:8px;margin-top:10px;">
        <input type="text" id="miniChatInput" placeholder="${titleName}ga javob yoki tushuntirish yozing..." style="flex:1;padding:10px 12px;border:1.5px solid var(--border);border-radius:10px;">
        <button type="submit" class="btn btn-indigo">Yuborish</button>
      </form>
    `);

    const appendMsg = txt => {
      const box = document.getElementById("miniChatHistoryBox");
      if (!box) return;
      box.insertAdjacentHTML("beforeend", `
        <div class="chat-bubble-card mine">
          <div style="display:flex;justify-content:space-between;gap:10px;font-size:11px;opacity:0.85;margin-bottom:4px;">
            <span>${state.teacherName}</span>
            <span>${getNowTimeStr()}</span>
          </div>
          <div>${txt}</div>
        </div>
      `);
      box.scrollTop = box.scrollHeight;
    };

    document.querySelectorAll(".js-quick-explain").forEach(b => {
      b.addEventListener("click", () => appendMsg(b.dataset.txt));
    });

    document.getElementById("miniChatSendForm")?.addEventListener("submit", e => {
      e.preventDefault();
      const inp = document.getElementById("miniChatInput");
      if (!inp || !inp.value.trim()) return;
      appendMsg(inp.value.trim());
      inp.value = "";
    });
  }

  function openSupportBookingModal(sid) {
    const s = STUDENTS.find(x => x.id === sid) || STUDENTS[0];
    openModal(`${s.name} — Yordamchi Ustoz Darsiga Yozish`, `
      <p class="page-subtitle" style="margin-bottom:14px;">Yordamchi ustoz: <strong>Malika Ahmedova</strong> • Xonada hozir: <strong>3 / 5 o'quvchi</strong></p>
      <div style="display:flex;flex-direction:column;gap:10px;">
        <button class="btn btn-indigo" id="btnBookSupport1430">Soat 14:30 – 15:00 ga yozish (5 ta bo'sh joy bor)</button>
        <button class="btn btn-outline" id="btnBookSupport1530">Soat 15:30 – 16:00 ga yozish (4 ta bo'sh joy bor)</button>
      </div>
    `);
    document.getElementById("btnBookSupport1430")?.addEventListener("click", () => {
      closeModal();
      showToast(`${s.name} soat 14:30 dagi yordamchi ustoz darsiga yozildi (${getNowTimeStr()})`);
    });
    document.getElementById("btnBookSupport1530")?.addEventListener("click", () => {
      closeModal();
      showToast(`${s.name} soat 15:30 dagi yordamchi ustoz darsiga yozildi (${getNowTimeStr()})`);
    });
  }

  // --- SCREEN 3: O'QUVCHILAR VA MOLIYA HISOB-KITOBI ---
  function renderStudentsFinanceScreen() {
    saveNavState();
    const tbody = document.getElementById("allStudentsFinanceBody");
    if (!tbody) return;

    let totalStudents = 0;
    let totalPaidStudents = 0;
    let totalUnpaidStudents = 0;
    let totalTurnover = 0;
    let totalPaidTurnover = 0;
    let totalUnpaidTurnover = 0;

    GROUPS.forEach(g => {
      totalStudents += g.paidCount + g.unpaidCount;
      totalPaidStudents += g.paidCount;
      totalUnpaidStudents += g.unpaidCount;
      totalTurnover += (g.paidCount + g.unpaidCount) * g.price;
      totalPaidTurnover += g.paidCount * g.price;
      totalUnpaidTurnover += g.unpaidCount * g.price;
    });

    const teacherTotalShare = Math.round(totalPaidTurnover * (state.teacherSharePct / 100));

    const elTot = document.getElementById("finTotalStudentsCount");
    const elTurn = document.getElementById("finTotalTurnoverText");
    const elShare = document.getElementById("finTeacherShareTotalText");
    const elUnp = document.getElementById("finUnpaidAmountText");
    if (elTot) elTot.textContent = `${totalStudents} nafar (${GROUPS.length} guruh)`;
    if (elTurn) elTurn.textContent = formatMoney(totalTurnover);
    if (elShare) elShare.textContent = formatMoney(teacherTotalShare);
    if (elUnp) elUnp.textContent = formatMoney(totalUnpaidTurnover);

    let list = STUDENTS.filter(s => {
      if (state.studentFinanceFilter === "paid" && s.finance !== "paid") return false;
      if (state.studentFinanceFilter === "pending" && s.finance !== "pending") return false;
      if (state.studentFinanceFilter === "unpaid" && s.finance !== "black") return false;
      if (state.studentFinanceFilter === "green" && s.rating < 80) return false;
      if (state.studentTableQuery) {
        const q = state.studentTableQuery.toLowerCase();
        return s.id.toLowerCase().includes(q) || s.name.toLowerCase().includes(q) || s.group.toLowerCase().includes(q);
      }
      return true;
    });

    tbody.innerHTML = list.map(s => {
      const gObj = GROUPS.find(g => g.id === s.group) || GROUPS[0];
      const studentShare = Math.round(s.price * (state.teacherSharePct / 100));
      const finHtml = s.finance === "paid" ? `<span class="fin-capsule fin-paid">To'langan (${s.lastPaid})</span>`
        : s.finance === "pending" ? `<span class="fin-capsule fin-pending">Muddati yaqin (${s.nextPaid})</span>`
        : s.finance === "shield" ? `<span class="fin-capsule fin-shield">Qabulxona ruxsati</span>`
        : `<span class="fin-capsule fin-unpaid">Qarzdor (Bloklangan)</span>`;

      return `
        <tr>
          <td><strong>${s.id}</strong></td>
          <td>
            <div style="display:flex;align-items:center;gap:10px;cursor:pointer;" class="js-fin-open-profile" data-sid="${s.id}">
              <img src="${s.avatar}" style="width:36px;height:36px;border-radius:9px;object-fit:cover;">
              <div>
                <div style="font-weight:800;">${s.name}</div>
                <div class="page-subtitle">${s.phone}</div>
              </div>
            </div>
          </td>
          <td><strong>${gObj.time} • ${gObj.name}</strong><div class="page-subtitle">${gObj.daysUz}</div></td>
          <td>
            <div>Kurs: <strong>${formatMoney(s.price)}</strong></div>
            <div style="font-size:11.5px;color:var(--indigo-800);font-weight:700;">Ustoz ulushi (${formatSharePct()}): ${formatMoney(studentShare)}</div>
          </td>
          <td>${finHtml}</td>
          <td><span class="fin-capsule ${s.rating >= 80 ? "fin-paid" : s.rating >= 60 ? "fin-pending" : "fin-unpaid"}">${s.rating}%</span></td>
          <td>
            <div style="display:flex;gap:6px;">
              <button class="btn btn-outline btn-sm js-fin-open-profile" data-sid="${s.id}">Profil</button>
              <button class="btn btn-outline btn-sm js-fin-chat" data-sid="${s.id}">Xabar</button>
              <button class="btn btn-indigo btn-sm js-fin-jurnal" data-sid="${s.id}" data-gid="${s.group}">Jurnal</button>
            </div>
          </td>
        </tr>
      `;
    }).join("");

    tbody.querySelectorAll(".js-fin-open-profile").forEach(b => b.addEventListener("click", () => openStudentProfileDrawer(b.dataset.sid)));
    tbody.querySelectorAll(".js-fin-chat").forEach(b => b.addEventListener("click", () => openMiniChatDrawer(b.dataset.sid)));
    tbody.querySelectorAll(".js-fin-jurnal").forEach(b => b.addEventListener("click", () => {
      state.activeGroupId = b.dataset.gid;
      switchScreen("marks");
      renderMarksScreen();
      highlightStudentRow(b.dataset.sid);
    }));
  }

  // --- SCREEN 4: RAQAMLI DARSLIKLAR, KUTUBXONA, KITOB TAFSILOTLARI VA TV DOSKA (FIGMA + 4-RASM) ---
  const GROUP_SYLLABUS_MAP = {
    "ENG-253": { bookId: "bk-ef-b1", unitCode: "Unit 12.1", topic: "Present Perfect va Past Simple farqi", pages: "38–39-betlar", hwText: "Workbook 28-bet (1–4 mashqlar) + Audio Track 2.11", grammarNote: "have/has + V3 (natija muhim) vs V2/ed (aniq o'tgan zamon vaqti bilan)." },
    "GEN-210": { bookId: "bk-ef-a2", unitCode: "Unit 6.2", topic: "Object Pronouns va Like + V-ing", pages: "24–25-betlar", hwText: "Workbook 16-bet + Audio Track 1.42 eshitish", grammarNote: "me, you, him, her, it, us, them + Verb-ing shakllari." },
    "ENG-512": { bookId: "bk-ef-b1", unitCode: "Unit 12.3", topic: "Past Continuous va Past Simple bog'lanishi", pages: "42–43-betlar", hwText: "Workbook 31-bet (Past Continuous) + Audio Track 2.14", grammarNote: "was / were + V-ing (uzoq davom etgan harakat) + when/while + Past Simple." },
    "ENG-754": { bookId: "bk-out-b2", unitCode: "Unit 8.2", topic: "First & Second Conditionals (Real va Unreal)", pages: "54–55-betlar", hwText: "Workbook 40-bet + Essay Outline yozish", grammarNote: "If + Present Simple, will + V1 / If + Past Simple, would + V1." },
    "KIDS-105": { bookId: "bk-ef-a1", unitCode: "Unit 4.1", topic: "At the Market — Countable & Uncountable Nouns", pages: "32–33-betlar", hwText: "Activity Book 22-bet (rasmli lug'at) + Track 1.14", grammarNote: "How much / How many, some / any olmoslari va meva-sabzavot lug'ati." },
    "IELTS-104": { bookId: "bk-ielts-19", unitCode: "Test 2 • Passage 2", topic: "Academic Reading: Matching Headings & Writing Task 2", pages: "48–52-betlar", hwText: "Cambridge 19 Test 2 Reading Passage 3 + 250 so'zlik Essay", grammarNote: "Paragraph main idea tahlili va Opinion Essay kirish paragrafi." },
    "GEN-104": { bookId: "bk-murphy-b1", unitCode: "Unit 12.3", topic: "Past Continuous va Old ko'makchilar (Prepositions)", pages: "42–43-betlar", hwText: "Murphy Grammar 14-unit mashqlari + Audio Track 2.14", grammarNote: "was/were + V-ing hamda at / in / on vaqt va joy old ko'makchilari." }
  };

  const LIBRARY_BOOKS_CATALOG = [
    {
      id: "bk-ef-a1",
      title: "English File Beginner (4th Edition) — Student's Book",
      author: "Christina Latham-Koenig, Clive Oxenden (Oxford)",
      level: "Beginner",
      levelBadge: "Beginner (A1)",
      category: "books",
      pagesCount: 152,
      likes: 42,
      views: 618,
      isNew: false,
      assignedGroups: ["KIDS-105"],
      cover: "https://images.unsplash.com/photo-1544716278-ca5e3f4abd8c?w=480&auto=format&fit=crop&q=80",
      desc: "Noldan boshlovchilar uchun kundalik muloqot, asosiy grammatika, talaffuz jadvallari va interaktiv eshitish mashqlari jamlangan darslik.",
      teachersGuide: {
        duration: "80 daqiqa",
        steps: [
          "1. Warm-up (10 daqiqa): O'tgan darsdagi 12 ta asosiy so'zni tezkor savol-javob orqali tekshirish.",
          "2. Grammar Presentation (20 daqiqa): TV doskada 'To be (am/is/are)' jadvalini misollar bilan tushuntirish.",
          "3. Listening & Pronunciation (20 daqiqa): Track 1.14 ni qo'yib berish va juftlikda dialogni mashq qilish.",
          "4. Controlled Practice (20 daqiqa): 12–13-betdagi 3- va 4-mashqlarni bajarish va javoblarni ekranda tekshirish."
        ],
        answers: "1-mashq: 1) am  2) is  3) are  4) isn't  5) Are you  |  2-mashq: 1-B, 2-A, 3-C, 4-A"
      },
      tracks: [
        { code: "Track 1.14", title: "Unit 1 — Introducing Yourself & Countries", dur: "02:18", script: "A: Hello, I'm Marco. What's your name? B: Hi Marco, I'm Sofia from Spain." },
        { code: "Track 1.15", title: "Pronunciation — Vowel Sounds & Numbers 1–20", dur: "01:45", script: "Listen and repeat: one, two, three, four, five, six, seven, eight..." }
      ],
      worksheets: [
        { title: "Worksheet 1.1 — Verb 'To Be' & Possessive Adjectives", pages: "2 bet • PDF (Chop etishga tayyor)" },
        { title: "Vocabulary Flashcards — Countries & Nationalities", pages: "4 bet • Rasmli tarqatma" }
      ]
    },
    {
      id: "bk-story-a1",
      title: "A Promised Land — Graded Reader (Starter Level)",
      author: "Oxford Bookworms • Adapted Edition",
      level: "Beginner",
      levelBadge: "Beginner (A1)",
      category: "books",
      pagesCount: 64,
      likes: 34,
      views: 563,
      isNew: true,
      assignedGroups: [],
      cover: "https://images.unsplash.com/photo-1512820790803-83ca734da794?w=480&auto=format&fit=crop&q=80",
      desc: "Boshlang'ich darajadagi o'quvchilar uyda o'qishi va so'z boyligini oshirishi uchun soddalashtirilgan badiiy-biografik kitob va audio to'plam.",
      teachersGuide: {
        duration: "Mustaqil o'qish + 15 daq muhokama",
        steps: [
          "1. Pre-reading: Kitob muqovasi va 1-bobdagi 10 ta kalit so'zni tushuntirish.",
          "2. Reading Task: Uyda 1–12-betlarni o'qib kelish va audio yozuvni eshitish.",
          "3. Post-reading Quiz: Dars boshida 5 ta savollik qisqa og'zaki retelling o'tkazish."
        ],
        answers: "Chapter 1 Quiz: 1) True  2) False  3) Honolulu  4) To study law  5) True"
      },
      tracks: [
        { code: "Chapter 1 Audio", title: "Early Years & Dreams (Full Narration)", dur: "04:32", script: "Every big journey begins with a small step and a curious mind..." }
      ],
      worksheets: [
        { title: "Reading Comprehension Questions (Chapters 1–3)", pages: "2 bet • PDF" }
      ]
    },
    {
      id: "bk-ef-a2",
      title: "English File Elementary — Student's Book & Workbook",
      author: "Clive Oxenden, Paul Seligson (Oxford)",
      level: "Elementary",
      levelBadge: "Elementary (A2)",
      category: "books",
      pagesCount: 164,
      likes: 58,
      views: 740,
      isNew: false,
      assignedGroups: ["GEN-210"],
      cover: "https://images.unsplash.com/photo-1497633762265-9d179a990aa6?w=480&auto=format&fit=crop&q=80",
      desc: "Elementary (A2) guruhlari uchun asosiy darslik. Grammatika qoidalari, lug'at banki va kommunikativ mashqlar to'plami.",
      teachersGuide: {
        duration: "90 daqiqa",
        steps: [
          "1. Homework Check (12 daqiqa): Workbook 15-betdagi mashqlarni tezkor tekshirish.",
          "2. Grammar Focus (25 daqiqa): Object Pronouns (me, him, her, us, them) va Like/Love/Hate + V-ing.",
          "3. Listening Drill (20 daqiqa): Track 1.42 dialogini eshitish va bo'sh joylarni to'ldirish.",
          "4. Speaking Activity (25 daqiqa): 'Find someone who...' jadvali bilan guruhda suhbat."
        ],
        answers: "3A-mashq: 1) it  2) him  3) them  4) us  5) her  |  3B-mashq: 1) cooking  2) cycling  3) reading"
      },
      tracks: [
        { code: "Track 1.42", title: "Unit 6.2 — What do you think of it?", dur: "02:50", script: "Do you like classical music? Yes, I love it! What about heavy metal? I can't stand it." },
        { code: "Track 1.43", title: "Sentence Stress & Intonation Practice", dur: "01:55", script: "Listen to the stressed words in each sentence and repeat." }
      ],
      worksheets: [
        { title: "Grammar Handout 6.2 — Object Pronouns vs Subject Pronouns", pages: "2 bet • PDF" },
        { title: "Extra Speaking Cards — Free Time Activities", pages: "1 bet • PDF" }
      ]
    },
    {
      id: "bk-alibaba-a2",
      title: "Alibaba: The House That Jack Ma Built (Reader A2)",
      author: "Duncan Clark • Graded Business Reader",
      level: "Elementary",
      levelBadge: "Elementary (A2)",
      category: "books",
      pagesCount: 86,
      likes: 39,
      views: 590,
      isNew: true,
      assignedGroups: [],
      cover: "https://images.unsplash.com/photo-1589829085413-56de8ae18c73?w=480&auto=format&fit=crop&q=80",
      desc: "Ingliz tili o'qituvchisi bo'lgan Jek Maning dunyodagi eng yirik kompaniyalardan birini qanday qurgani haqida motivatsion o'quv kitobi.",
      teachersGuide: {
        duration: "Uyga vazifa (Extended Reading)",
        steps: [
          "1. Haftalik vazifa sifatida 10 betdan o'qish va yangi 15 ta biznes/kundalik iborani yozib olish.",
          "2. Juma kungi darsda 3 daqiqalik summary taqdimot qilish."
        ],
        answers: "Vocabulary Key: 1) entrepreneur  2) customer  3) persist  4) global  5) teaching"
      },
      tracks: [
        { code: "Audio Part 1", title: "From English Teacher to Tech Founder", dur: "05:14", script: "In Hangzhou, young Jack rode his bicycle every morning to practice English with tourists..." }
      ],
      worksheets: [
        { title: "Book Summary & New Words Template", pages: "1 bet • PDF" }
      ]
    },
    {
      id: "bk-ef-b1",
      title: "English File Pre-Intermediate (B1) — Student's Book",
      author: "Christina Latham-Koenig, Clive Oxenden (Oxford)",
      level: "Pre-Intermediate",
      levelBadge: "Pre-Intermediate (B1)",
      category: "books",
      pagesCount: 168,
      likes: 84,
      views: 1240,
      isNew: true,
      assignedGroups: ["ENG-512", "ENG-253", "GEN-104"],
      cover: "https://images.unsplash.com/photo-1532012197267-da84d127e765?w=480&auto=format&fit=crop&q=80",
      desc: "ENG-512, ENG-253 va GEN-104 guruhlarining asosiy darsligi. Unit 12.3 (Past Continuous & Past Simple) to'liq sahifalari, audio treklari va metodik qo'llanmasi bilan.",
      teachersGuide: {
        duration: "90 daqiqa",
        steps: [
          "1. Lead-in (10 daqiqa): 'Kecha soat 20:00 da nima qilayotgan edingiz?' savoli bilan Past Continuous-ga kirish.",
          "2. Grammar Explanation (25 daqiqa): 42-betdagi jadval asosida uzoq harakat (was/were + V-ing) va uni kesib o'tgan qisqa harakat (Past Simple) formulasini TV doskada chizib ko'rsatish.",
          "3. Listening Comprehension (20 daqiqa): Track 2.14 va Track 2.15 ni eshitib, 43-betdagi mashqni bajarish.",
          "4. Production & Homework (15 daqiqa): O'quvchilar juftlikda hikoya tuzadi; yakunda 1-klikda Workbook 31-bet uyga vazifa qilib yuboriladi."
        ],
        answers: "4-mashq javoblari (43-bet): 1) were you doing  2) was watching  3) did you see  4) was driving  5) called  6) weren't listening"
      },
      tracks: [
        { code: "Track 2.14", title: "Unit 12.3 — Past Continuous Dialogues (p. 42)", dur: "03:12", script: "1. I was studying in the library when my friend called me. 2. What were you doing at 8:00 PM yesterday evening? 3. While they were playing football in the park, it suddenly started to rain." },
        { code: "Track 2.15", title: "Grammar Bank 12C — Weak Forms of Was / Were", dur: "02:05", script: "Notice how 'was' and 'were' are pronounced in affirmative sentences vs short answers." },
        { code: "Track 2.16", title: "Listening Story — A Mysterious Evening in London", dur: "04:18", script: "Inspector Morton arrived at 9:30 PM. Everyone in the house was doing something different..." }
      ],
      worksheets: [
        { title: "Worksheet 12.3 — Past Continuous vs Past Simple (Grammar Drill)", pages: "2 bet • PDF (Chop etish va guruhga yuborish uchun)" },
        { title: "Speaking Board Game — What were you doing when...?", pages: "1 bet • A4 Tarqatma" }
      ]
    },
    {
      id: "bk-murphy-b1",
      title: "English Grammar in Use (Blue Murphy — B1/B2)",
      author: "Raymond Murphy (Cambridge University Press)",
      level: "Pre-Intermediate",
      levelBadge: "Pre-Intermediate (B1)",
      category: "books",
      pagesCount: 380,
      likes: 112,
      views: 1890,
      isNew: false,
      assignedGroups: ["GEN-104", "ENG-512"],
      cover: "https://images.unsplash.com/photo-1456513080510-7bf3a84b82f8?w=480&auto=format&fit=crop&q=80",
      desc: "Grammatika qoidalarini televizor ekranida o'quvchilarga sodda misollar bilan tushuntirish va uyga qo'shimcha grammatik mashq berish uchun oltin standart kitob.",
      teachersGuide: {
        duration: "Grammatika bloki (30 daqiqa)",
        steps: [
          "1. Chap sahifa (Unit 6 & Unit 14): Qoida va 3 ta hayotiy vaziyat rasmini TV ekranda tahlil qilish.",
          "2. O'ng sahifa (Exercises): 6.1, 6.2 va 6.3 mashqlarni doskada birgalikda yechish.",
          "3. Uyga vazifa: Unit 14.1 – 14.4 mashqlarini daftarga yozib kelish uchun guruhga yuborish."
        ],
        answers: "Unit 6.1: 1) was reading  2) were carrying  3) wasn't looking  |  Unit 6.3: 1) broke / was playing  2) arrived / was waiting"
      },
      tracks: [
        { code: "Audio Guide 6", title: "Unit 6 — Past Continuous Examples & Pronunciation", dur: "02:34", script: "Yesterday Karen and Jim played tennis. They began at 10 o'clock and finished at 11:30. So, at 10:30 they were playing tennis." }
      ],
      worksheets: [
        { title: "Murphy Unit 6 & 14 — Extra Practice Sheet with Answer Key", pages: "2 bet • PDF" }
      ]
    },
    {
      id: "bk-out-b2",
      title: "Outcomes Intermediate (B1+/B2) — Student's Book",
      author: "Hugh Dellar, Andrew Walkley (National Geographic)",
      level: "Intermediate",
      levelBadge: "Intermediate (B2)",
      category: "books",
      pagesCount: 210,
      likes: 47,
      views: 680,
      isNew: true,
      assignedGroups: ["ENG-754"],
      cover: "https://images.unsplash.com/photo-1524995997946-a1c2e315a42f?w=480&auto=format&fit=crop&q=80",
      desc: "ENG-754 guruhi uchun jonli tabiiy ingliz tili, akademik collocation'lar va chuqurlashtirilgan grammatika darsligi.",
      teachersGuide: {
        duration: "90 daqiqa",
        steps: [
          "1. Collocations Quiz (15 daqiqa): Unit 8 so'z birikmalarini eslash.",
          "2. Grammar Presentation (25 daqiqa): First & Second Conditionals farqini real vaziyatlarda ko'rsatish.",
          "3. Debate & Speaking (30 daqiqa): Kichik guruhlarda munozara o'tkazish."
        ],
        answers: "Ex 2 (p. 54): 1) If it rains, we'll stay in  2) If I had more time, I'd learn Spanish  3) unless you hurry"
      },
      tracks: [
        { code: "Track 3.08", title: "Unit 8.2 — Real & Hypothetical Situations", dur: "03:40", script: "If we don't leave now, we're going to miss the last train..." }
      ],
      worksheets: [
        { title: "Conditionals Comparison & Collocations Worksheet", pages: "2 bet • PDF" }
      ]
    },
    {
      id: "bk-ielts-19",
      title: "Cambridge IELTS 19 Academic — Authentic Practice Tests",
      author: "Cambridge Assessment English",
      level: "IELTS",
      levelBadge: "IELTS Academic",
      category: "books",
      pagesCount: 144,
      likes: 96,
      views: 1540,
      isNew: true,
      assignedGroups: ["IELTS-104"],
      cover: "https://images.unsplash.com/photo-1434030216411-0b793f4b4173?w=480&auto=format&fit=crop&q=80",
      desc: "IELTS-104 guruhi uchun 4 ta to'liq haqiqiy imtihon testlari, Listening audiolari, Reading matnlari va Band 8.0+ Writing namunalar kitobi.",
      teachersGuide: {
        duration: "90 daqiqa (IELTS Intensive)",
        steps: [
          "1. Reading Passage 2 Tahlili (30 daqiqa): Matching Headings strategiyasi va sinonimlar jadvali.",
          "2. Listening Section 3 (25 daqiqa): Track 2.03 ni qo'yib, chalg'ituvchi (distractor) javoblarni TV doskada belgilash.",
          "3. Writing Task 2 Strukturasi (35 daqiqa): Band 8.5 namunaviy inshoni ekranda paragrafma-paragraf tahlil qilish."
        ],
        answers: "Test 2 Reading Passage 2: 14) iv  15) vii  16) ii  17) v  18) i  19) TRUE  20) NOT GIVEN  21) FALSE"
      },
      tracks: [
        { code: "Track 2.03", title: "Test 2 — Listening Section 3 (Academic Discussion)", dur: "06:45", script: "Tutor: So, Liam and Kiara, let's review your research project on urban green spaces..." },
        { code: "Track 2.04", title: "Test 2 — Listening Section 4 (University Lecture)", dur: "07:12", script: "Today I'm going to talk about the history of ancient navigation techniques..." }
      ],
      worksheets: [
        { title: "IELTS Reading Synonym Table & Answer Sheet (Test 2)", pages: "2 bet • PDF" },
        { title: "Band 8.5 Writing Task 2 Model Essays & Lexical Resource List", pages: "3 bet • PDF" }
      ]
    }
  ];



  state.libraryTopCategory = state.libraryTopCategory || "books";
  state.libraryLevelFilter = state.libraryLevelFilter || "all";
  state.selectedBookId = state.selectedBookId || null;
  state.activeAudioTrackIdx = 0;
  state.isAudioPlaying = false;
  state.audioSpeed = "1.0x";
  state.showTeachersGuideInDetails = false;

  function renderLessonsAndLibrary() {
    saveNavState();
    const root = document.getElementById("lessonsLibraryRoot");
    if (!root) return;

    if (state.selectedBookId) {
      const book = LIBRARY_BOOKS_CATALOG.find(b => b.id === state.selectedBookId) || LIBRARY_BOOKS_CATALOG[4];
      renderBookDetailsView(root, book);
      return;
    }

    const currGroup = GROUPS.find(g => g.id === state.activeGroupId) || GROUPS[2];
    const cleanGroupName = currGroup.id;
    const syl = GROUP_SYLLABUS_MAP[currGroup.id] || GROUP_SYLLABUS_MAP["ENG-512"];
    const assignedBook = LIBRARY_BOOKS_CATALOG.find(b => b.id === syl.bookId) || LIBRARY_BOOKS_CATALOG[4];

    const levelsOrder = ["Beginner", "Elementary", "Pre-Intermediate", "Intermediate", "IELTS"];
    const levelTitles = {
      "Beginner": "Beginner (A1)",
      "Elementary": "Elementary (A2)",
      "Pre-Intermediate": "Pre-Intermediate (B1)",
      "Intermediate": "Intermediate (B2)",
      "IELTS": "IELTS Academic"
    };

    const shelvesHtml = levelsOrder
      .filter(lvl => state.libraryLevelFilter === "all" || state.libraryLevelFilter === lvl)
      .map(lvl => {
        const booksInLvl = LIBRARY_BOOKS_CATALOG.filter(b => b.level === lvl);
        if (!booksInLvl.length) return "";
        return `
          <div class="lib-level-shelf-block">
            <div class="lib-shelf-header">
              <div class="lib-shelf-title">
                <span>${levelTitles[lvl]}</span>
                <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
              </div>
              <span class="page-subtitle">${booksInLvl.length} ta kitob va media to'plam</span>
            </div>
            <div class="lib-books-grid">
              ${booksInLvl.map(bk => `
                <div class="lib-book-item-card js-open-book-details" data-bkid="${bk.id}">
                  <div class="lib-book-cover-frame">
                    ${bk.isNew ? `
                      <span class="lib-new-ribbon-badge">
                        <svg viewBox="0 0 24 24" width="11" height="11" fill="currentColor"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
                        <span>New</span>
                      </span>
                    ` : ""}
                    ${bk.assignedGroups.includes(currGroup.id) ? `<span class="lib-group-tag-badge">${cleanGroupName} darsligi</span>` : ""}
                    <img src="${bk.cover}" alt="${bk.title}" loading="lazy">
                  </div>
                  <div class="lib-book-title">${bk.title}</div>
                  <div class="lib-book-stats-row">
                    <span>
                      <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3zM7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3"/></svg>
                      ${bk.likes}
                    </span>
                    <span>
                      <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                      ${bk.views}
                    </span>
                    <span>${bk.pagesCount} bet</span>
                  </div>
                </div>
              `).join("")}
            </div>
          </div>
        `;
      }).join("");

    const podcastsListHtml = LIBRARY_BOOKS_CATALOG.flatMap(bk => bk.tracks.map(tr => ({ ...tr, bookTitle: bk.title, levelBadge: bk.levelBadge, bookId: bk.id, cover: bk.cover }))).map(tr => `
      <div class="card-box" style="display:flex;align-items:center;justify-content:space-between;gap:14px;padding:14px 16px;">
        <div style="display:flex;align-items:center;gap:14px;min-width:0;">
          <img src="${tr.cover}" alt="${tr.title}" style="width:48px;height:62px;border-radius:8px;object-fit:cover;flex-shrink:0;">
          <div style="min-width:0;">
            <div style="display:flex;align-items:center;gap:8px;margin-bottom:4px;">
              <span class="fin-capsule fin-shield">${tr.code} • ${tr.dur}</span>
              <span class="page-subtitle">${tr.levelBadge}</span>
            </div>
            <div style="font-weight:800;font-size:14px;">${tr.title}</div>
            <div class="page-subtitle">${tr.bookTitle}</div>
          </div>
        </div>
        <div style="display:flex;gap:8px;flex-shrink:0;">
          <button class="btn btn-outline btn-sm js-open-book-details" data-bkid="${tr.bookId}">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><polygon points="5 3 19 12 5 21 5 3"/></svg>
            <span>Pleerda eshitish</span>
          </button>
          <button class="btn btn-indigo btn-sm js-quick-assign-group" data-title="${tr.code}: ${tr.title}">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>
            <span>${cleanGroupName} ga yuborish</span>
          </button>
        </div>
      </div>
    `).join("");

    const worksheetsListHtml = LIBRARY_BOOKS_CATALOG.flatMap(bk => bk.worksheets.map(ws => ({ ...ws, bookTitle: bk.title, levelBadge: bk.levelBadge, bookId: bk.id }))).map(ws => `
      <div class="card-box" style="display:flex;align-items:center;justify-content:space-between;gap:14px;padding:14px 16px;">
        <div>
          <span class="fin-capsule fin-paid">${ws.levelBadge}</span>
          <div style="font-weight:800;font-size:14.5px;margin-top:6px;">${ws.title}</div>
          <div class="page-subtitle">${ws.bookTitle} • ${ws.pages}</div>
        </div>
        <div style="display:flex;gap:8px;flex-shrink:0;">
          <button class="btn btn-outline btn-sm js-print-worksheet" data-title="${ws.title}">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect width="12" height="8" x="6" y="14"/></svg>
            <span>Chop etish</span>
          </button>
          <button class="btn btn-indigo btn-sm js-quick-assign-group" data-title="${ws.title}">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>
            <span>Vazifa qilib yuborish</span>
          </button>
        </div>
      </div>
    `).join("");

    root.innerHTML = `
      <div class="section-header-bar">
        <div>
          <h1 class="page-h1">Raqamli Darsliklar, Kutubxona va Doska</h1>
          <div class="page-subtitle">Guruhni tanlang: Admin biriktirgan darslikni 1-klikda katta ekranga (TV) chiqaring yoki o'quvchilarga uyga vazifa qilib yuboring</div>
        </div>
      </div>

      <div class="lib-top-group-strip">
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
          <span style="font-size:12.5px;font-weight:800;color:var(--text-muted);text-transform:uppercase;letter-spacing:0.04em;">Guruh darsligi:</span>
          <div class="lib-group-pills-row">
            ${GROUPS.map(g => `
              <button type="button" class="lib-clean-group-btn js-lib-pick-group ${g.id === currGroup.id ? "active" : ""}" data-gid="${g.id}">
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>
                <span>${g.id}</span>
              </button>
            `).join("")}
          </div>
        </div>
        <span class="fin-capsule fin-shield">${currGroup.level} • ${currGroup.room}</span>
      </div>

      <div class="lib-group-assigned-desk">
        <div class="lib-assigned-book-card">
          <div class="lib-assigned-cover-thumb js-open-book-details" data-bkid="${assignedBook.id}" title="Kitob tafsilotlarini ochish">
            <img src="${assignedBook.cover}" alt="${assignedBook.title}">
          </div>
          <div style="flex:1;min-width:0;">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
              <span class="fin-capsule fin-paid">${cleanGroupName} • Admin Dars Rejasi</span>
              <span class="page-subtitle">${syl.unitCode} • ${syl.pages}</span>
            </div>
            <div style="font-size:17.5px;font-weight:800;color:var(--text-main);line-height:1.3;">${assignedBook.title}</div>
            <div style="font-size:13px;font-weight:700;color:#4F46E5;margin-top:4px;">Bugungi mavzu: ${syl.topic}</div>
            <div class="page-subtitle" style="margin-top:4px;">${syl.grammarNote}</div>
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:14px;">
              <button type="button" class="btn btn-indigo btn-sm" id="btnOpenAssignedBookTv">
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>
                <span>Ekranda (TV) Ochish</span>
              </button>
              <button type="button" class="btn btn-outline btn-sm js-open-book-details" data-bkid="${assignedBook.id}">
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
                <span>Kitob &amp; Teacher's Guide</span>
              </button>
              <button type="button" class="btn btn-outline btn-sm" id="btnSendAssignedBookToChat">
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>
                <span>${cleanGroupName} guruhiga yuborish</span>
              </button>
            </div>
          </div>
        </div>

        <div class="card-box" style="display:flex;flex-direction:column;justify-content:space-between;gap:12px;">
          <div>
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;">
              <span style="font-size:12px;font-weight:800;color:var(--text-muted);text-transform:uppercase;">Avto Uyga Vazifa (${cleanGroupName})</span>
              <span class="fin-capsule fin-shield">${syl.unitCode}</span>
            </div>
            <div style="font-size:15px;font-weight:800;color:var(--text-main);">${syl.hwText}</div>
            <div class="page-subtitle" style="margin-top:6px;">Dars yakunlanganda ushbu kitob sahifalari va listening audio yozuvi avtomatik ravishda ${cleanGroupName} o'quvchilariga vazifa bo'lib tushadi.</div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" class="btn btn-indigo btn-sm" id="btnSendAutoHwNow" style="width:100%;">
              <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>
              <span>Tayyor uyga vazifani ${cleanGroupName} ga yuborish</span>
            </button>
          </div>
        </div>
      </div>
      <div class="lib-tabs-bar-container">
        <div class="lib-sliding-tabs">
          <button type="button" class="lib-tab-btn ${state.libraryTopCategory === "books" ? "active" : ""}" data-libcat="books">Books (Kitoblar &amp; Teacher's Guide)</button>
          <button type="button" class="lib-tab-btn ${state.libraryTopCategory === "podcasts" ? "active" : ""}" data-libcat="podcasts">Podcasts &amp; Audio</button>
          <button type="button" class="lib-tab-btn ${state.libraryTopCategory === "worksheets" ? "active" : ""}" data-libcat="worksheets">Worksheets (Tarqatma materiallar)</button>
        </div>
        <div class="day-filter-pills">
          <button type="button" class="day-pill-btn ${state.libraryLevelFilter === "all" ? "active" : ""} js-lib-lvl" data-lvl="all">Barcha darajalar</button>
          <button type="button" class="day-pill-btn ${state.libraryLevelFilter === "Beginner" ? "active" : ""} js-lib-lvl" data-lvl="Beginner">A1</button>
          <button type="button" class="day-pill-btn ${state.libraryLevelFilter === "Elementary" ? "active" : ""} js-lib-lvl" data-lvl="Elementary">A2</button>
          <button type="button" class="day-pill-btn ${state.libraryLevelFilter === "Pre-Intermediate" ? "active" : ""} js-lib-lvl" data-lvl="Pre-Intermediate">B1</button>
          <button type="button" class="day-pill-btn ${state.libraryLevelFilter === "Intermediate" ? "active" : ""} js-lib-lvl" data-lvl="Intermediate">B2</button>
          <button type="button" class="day-pill-btn ${state.libraryLevelFilter === "IELTS" ? "active" : ""} js-lib-lvl" data-lvl="IELTS">IELTS</button>
        </div>
      </div>

      ${state.libraryTopCategory === "books" ? shelvesHtml : ""}
      ${state.libraryTopCategory === "podcasts" ? `<div style="display:flex;flex-direction:column;gap:10px;">${podcastsListHtml}</div>` : ""}
      ${state.libraryTopCategory === "worksheets" ? `<div style="display:flex;flex-direction:column;gap:10px;">${worksheetsListHtml}</div>` : ""}
    `;

    root.querySelectorAll(".js-lib-pick-group").forEach(btn => {
      btn.addEventListener("click", () => {
        state.activeGroupId = btn.dataset.gid;
        renderLessonsAndLibrary();
        showToast(`${state.activeGroupId} guruhining darslik va vazifalari ochildi`);
      });
    });

    root.querySelectorAll("[data-libcat]").forEach(btn => {
      btn.addEventListener("click", () => {
        state.libraryTopCategory = btn.dataset.libcat;
        renderLessonsAndLibrary();
      });
    });

    root.querySelectorAll(".js-lib-lvl").forEach(btn => {
      btn.addEventListener("click", () => {
        state.libraryLevelFilter = btn.dataset.lvl;
        renderLessonsAndLibrary();
      });
    });

    root.querySelectorAll(".js-open-book-details").forEach(el => {
      el.addEventListener("click", () => {
        state.selectedBookId = el.dataset.bkid;
        state.activeAudioTrackIdx = 0;
        renderLessonsAndLibrary();
        window.scrollTo({ top: 0, behavior: "smooth" });
      });
    });

    document.getElementById("btnOpenAssignedBookTv")?.addEventListener("click", () => {
      openPresentationModeModal(assignedBook.id);
    });

    document.getElementById("btnSendAssignedBookToChat")?.addEventListener("click", () => {
      sendResourceToGroupChat(cleanGroupName, `Kitob: ${assignedBook.title} (${syl.unitCode} • ${syl.pages})`);
    });

    document.getElementById("btnSendAutoHwNow")?.addEventListener("click", () => {
      sendResourceToGroupChat(cleanGroupName, `Uyga vazifa (${syl.unitCode}): ${syl.hwText}`);
    });

    root.querySelectorAll(".js-quick-assign-group").forEach(btn => {
      btn.addEventListener("click", () => {
        sendResourceToGroupChat(cleanGroupName, btn.dataset.title);
      });
    });

    root.querySelectorAll(".js-print-worksheet").forEach(btn => {
      btn.addEventListener("click", () => {
        showToast(`«${btn.dataset.title}» chop etish (Print PDF) oynasiga yuborildi`);
      });
    });
  }

  function sendResourceToGroupChat(groupId, resourceText) {
    if (typeof GROUP_CHAT_HISTORY !== "undefined") {
      if (!GROUP_CHAT_HISTORY[groupId]) GROUP_CHAT_HISTORY[groupId] = [];
      GROUP_CHAT_HISTORY[groupId].push({
        sender: state.teacherName,
        role: "Ustoz",
        roleCls: "rt-main",
        avatar: state.teacherAvatar,
        mine: true,
        date: "Bugun, 24-Oktyabr",
        time: getNowTimeStr(),
        text: `${resourceText} — guruhga biriktirildi.`
      });
    }
    showToast(`«${resourceText}» ${groupId} guruhiga yuborildi (${getNowTimeStr()})`);
  }

  function renderBookDetailsView(root, book) {
    const currGroup = GROUPS.find(g => g.id === state.activeGroupId) || GROUPS[2];
    const cleanGroupName = currGroup.id;
    const syl = GROUP_SYLLABUS_MAP[currGroup.id] || GROUP_SYLLABUS_MAP["ENG-512"];
    const activeTrack = book.tracks[state.activeAudioTrackIdx] || book.tracks[0];

    root.innerHTML = `
      <div class="lib-book-details-shell">
        <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;margin-bottom:16px;">
          <button type="button" class="btn btn-outline btn-sm" id="btnBackToBooksShelf">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>
            <span>Kitoblar javoniga qaytish</span>
          </button>
          <div class="lib-group-pills-row">
            <span class="page-subtitle" style="margin-right:4px;">Yuboriladigan guruh:</span>
            ${GROUPS.map(g => `
              <button type="button" class="lib-clean-group-btn js-det-pick-group ${g.id === currGroup.id ? "active" : ""}" data-gid="${g.id}" style="padding:5px 12px;font-size:12px;">
                <span>${g.id}</span>
              </button>
            `).join("")}
          </div>
        </div>

        <div class="lib-details-hero-grid">
          <div class="lib-details-cover-large">
            <img src="${book.cover}" alt="${book.title}">
          </div>
          <div style="display:flex;flex-direction:column;justify-content:space-between;gap:16px;">
            <div>
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
                <span class="fin-capsule fin-paid">${book.levelBadge}</span>
                <span class="fin-capsule fin-shield">${book.pagesCount} sahifa • PDF &amp; Audio</span>
                ${book.isNew ? `<span class="fin-capsule" style="background:#FEF3C7 !important;color:#B45309 !important;border:1px solid #FDE68A !important;">★ New (Yangi)</span>` : ""}
              </div>
              <h2 style="font-size:22px;font-weight:800;line-height:1.28;color:var(--text-main);">${book.title}</h2>
              <div style="font-size:13.5px;font-weight:700;color:#4F46E5;margin-top:4px;">Muallif: ${book.author}</div>
              <p class="page-subtitle" style="margin-top:10px;font-size:13.5px;line-height:1.55;">${book.desc}</p>
            </div>

            <div style="display:flex;flex-wrap:wrap;gap:10px;padding-top:12px;border-top:1px solid var(--border);">
              <button type="button" class="btn btn-indigo" id="btnDetailsReadFullscreen">
                <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.2"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>
                <span>O'qish / TV Ekranga Chiqarish (PDF)</span>
              </button>
              <button type="button" class="btn btn-outline" id="btnDetailsAssignToGroup">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>
                <span>${cleanGroupName} guruhiga vazifa qilib jo'natish</span>
              </button>
              <button type="button" class="btn btn-outline" id="btnDetailsDownloadOffline">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                <span>Oflayn yuklab olish</span>
              </button>
            </div>
          </div>
        </div>

        <div style="display:grid;grid-template-columns:1.15fr 1fr;gap:18px;margin-bottom:18px;">
          <div class="card-box">
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;">
              <div>
                <div class="chart-card-title">Teacher's Book (Metodik Qo'llanma va Dars Rejasi)</div>
                <div class="page-subtitle">Ustoz dars o'tayotganda dars bosqichlari va mashq javoblarini tez ko'rib oladi</div>
              </div>
              <span class="fin-capsule fin-shield">${book.teachersGuide.duration}</span>
            </div>
            <div style="display:flex;flex-direction:column;gap:8px;margin-bottom:12px;">
              ${book.teachersGuide.steps.map(st => `
                <div style="padding:10px 12px;border-radius:10px;background:var(--bg-subtle);border:1px solid var(--border);font-size:13px;font-weight:600;">${st}</div>
              `).join("")}
            </div>
            <div style="padding:11px 14px;border-radius:10px;background:rgba(16,185,129,0.1);border:1px solid rgba(16,185,129,0.3);font-size:12.5px;font-weight:700;color:#059669;">
              Mashq javoblari (Answer Key): ${book.teachersGuide.answers}
            </div>
          </div>

          <div class="card-box" style="display:flex;flex-direction:column;justify-content:space-between;gap:14px;">
            <div>
              <div class="chart-card-title" style="margin-bottom:4px;">Tarqatma Materiallar (Worksheets &amp; Handouts)</div>
              <div class="page-subtitle" style="margin-bottom:12px;">Darsda tarqatish (chop etish) yoki uyga vazifa berish uchun tayyor qo'shimcha mashqlar</div>
              <div style="display:flex;flex-direction:column;gap:10px;">
                ${book.worksheets.map(ws => `
                  <div style="padding:12px 14px;border-radius:12px;background:var(--bg-subtle);border:1px solid var(--border);display:flex;align-items:center;justify-content:space-between;gap:10px;">
                    <div>
                      <div style="font-weight:800;font-size:13.5px;">${ws.title}</div>
                      <div class="page-subtitle">${ws.pages}</div>
                    </div>
                    <div style="display:flex;gap:6px;flex-shrink:0;">
                      <button type="button" class="btn btn-outline btn-sm js-det-print-ws" data-title="${ws.title}">Chop etish</button>
                      <button type="button" class="btn btn-indigo btn-sm js-det-send-ws" data-title="${ws.title}">Yuborish</button>
                    </div>
                  </div>
                `).join("")}
              </div>
            </div>
          </div>
        </div>

        <!-- KITOB TAGIGA BIRIKTIRILGAN AUDIO / VIDEO PLEER (STICKY MEDIA DOCK) -->
        <div class="lib-sticky-audio-dock">
          <div style="display:flex;align-items:center;gap:14px;min-width:240px;">
            <button type="button" class="btn btn-indigo" id="btnToggleBookAudioPlay" style="width:44px;height:44px;border-radius:50%;padding:0;">
              ${state.isAudioPlaying
                ? `<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>`
                : `<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><polygon points="5 3 19 12 5 21 5 3"/></svg>`}
            </button>
            <div>
              <div style="font-size:13.5px;font-weight:800;color:var(--text-main);">${activeTrack.code} — ${activeTrack.title}</div>
              <div class="page-subtitle">${state.isAudioPlaying ? "Ijro etilmoqda • 01:14 / " + activeTrack.dur : "Tayyor audio pleer • Davomiyligi: " + activeTrack.dur}</div>
            </div>
          </div>

          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            ${book.tracks.map((t, idx) => `
              <button type="button" class="day-pill-btn ${idx === state.activeAudioTrackIdx ? "active" : ""} js-pick-book-track" data-tidx="${idx}">${t.code}</button>
            `).join("")}
          </div>

          <div style="display:flex;align-items:center;gap:8px;">
            <button type="button" class="btn btn-outline btn-sm" id="btnCycleAudioSpeed">${state.audioSpeed}</button>
            <button type="button" class="btn btn-outline btn-sm" id="btnSendTrackToGroupChat">${cleanGroupName} ga audio yuborish</button>
          </div>
        </div>
      </div>
    `;
    document.getElementById("btnBackToBooksShelf")?.addEventListener("click", () => {
      state.selectedBookId = null;
      renderLessonsAndLibrary();
    });

    root.querySelectorAll(".js-det-pick-group").forEach(btn => {
      btn.addEventListener("click", () => {
        state.activeGroupId = btn.dataset.gid;
        renderLessonsAndLibrary();
      });
    });

    document.getElementById("btnDetailsReadFullscreen")?.addEventListener("click", () => {
      openPresentationModeModal(book.id);
    });

    document.getElementById("btnDetailsAssignToGroup")?.addEventListener("click", () => {
      sendResourceToGroupChat(cleanGroupName, `Kitob va Uyga vazifa: ${book.title} (${syl.unitCode} • ${syl.pages})`);
    });

    document.getElementById("btnDetailsDownloadOffline")?.addEventListener("click", () => {
      showToast(`«${book.title}» (${book.pagesCount} sahifa + audio) oflayn xotiraga saqlandi`);
    });

    document.getElementById("btnToggleBookAudioPlay")?.addEventListener("click", () => {
      state.isAudioPlaying = !state.isAudioPlaying;
      renderLessonsAndLibrary();
      if (state.isAudioPlaying) {
        showToast(`${activeTrack.code} (${activeTrack.title}) ijro etilmoqda`);
      }
    });

    root.querySelectorAll(".js-pick-book-track").forEach(btn => {
      btn.addEventListener("click", () => {
        state.activeAudioTrackIdx = Number(btn.dataset.tidx) || 0;
        state.isAudioPlaying = true;
        renderLessonsAndLibrary();
      });
    });

    document.getElementById("btnCycleAudioSpeed")?.addEventListener("click", () => {
      const speeds = ["0.75x", "1.0x", "1.25x", "1.5x"];
      const nextIdx = (speeds.indexOf(state.audioSpeed) + 1) % speeds.length;
      state.audioSpeed = speeds[nextIdx];
      renderLessonsAndLibrary();
    });

    document.getElementById("btnSendTrackToGroupChat")?.addEventListener("click", () => {
      sendResourceToGroupChat(cleanGroupName, `Audio yozuv: ${activeTrack.code} — ${activeTrack.title} (${activeTrack.dur})`);
    });

    root.querySelectorAll(".js-det-print-ws").forEach(btn => {
      btn.addEventListener("click", () => {
        showToast(`«${btn.dataset.title}» printer orqali chop etishga tayyorlandi`);
      });
    });

    root.querySelectorAll(".js-det-send-ws").forEach(btn => {
      btn.addEventListener("click", () => {
        sendResourceToGroupChat(cleanGroupName, `Tarqatma mashq (Worksheet): ${btn.dataset.title}`);
      });
    });
  }

  function openPresentationModeModal(bookIdOrIdx) {
    const currGroup = GROUPS.find(g => g.id === state.activeGroupId) || GROUPS[2];
    const cleanGroupName = currGroup.id;
    const syl = GROUP_SYLLABUS_MAP[currGroup.id] || GROUP_SYLLABUS_MAP["ENG-512"];
    const book = typeof bookIdOrIdx === "string"
      ? (LIBRARY_BOOKS_CATALOG.find(b => b.id === bookIdOrIdx) || LIBRARY_BOOKS_CATALOG[4])
      : (LIBRARY_BOOKS_CATALOG.find(b => b.id === syl.bookId) || LIBRARY_BOOKS_CATALOG[4]);
    const tr = book.tracks[0] || { code: "Track 2.14", title: "Unit Audio", dur: "03:12", script: "" };

    const bd = document.getElementById("fullscreenBookReaderBackdrop");
    const shell = document.getElementById("fullscreenReaderShell");
    if (!bd || !shell) return;

    shell.innerHTML = `
      <div class="fs-reader-topbar">
        <div style="display:flex;align-items:center;gap:12px;min-width:0;">
          <span class="fin-capsule fin-paid">${cleanGroupName} • TV Doska</span>
          <strong style="font-size:15px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${book.title} — ${syl.unitCode} (${syl.pages})</strong>
        </div>
        <div style="display:flex;align-items:center;gap:8px;">
          <button type="button" class="btn btn-outline btn-sm" id="btnFsToggleAnswers" style="background:#1E293B;color:#F8FAFC;border-color:#334155;">Mashq javoblarini ko'rsatish</button>
          <button type="button" class="btn btn-indigo btn-sm" id="btnFsSendPageToGroup">${cleanGroupName} guruhiga yuborish</button>
          <button type="button" class="btn btn-outline btn-sm" id="btnCloseFullscreenReader" style="background:#E11D48;color:#FFFFFF;border-color:#E11D48;">Yopish ✕</button>
        </div>
      </div>

      <div class="fs-reader-workspace">
        <div class="fs-book-page-surface">
          <div style="display:flex;align-items:center;justify-content:space-between;padding-bottom:12px;border-bottom:1px solid #E2E8F0;">
            <div>
              <div style="font-size:12px;font-weight:800;color:#4F46E5;text-transform:uppercase;">${book.levelBadge} • ${syl.unitCode} • ${syl.pages}</div>
              <h3 style="font-size:20px;font-weight:800;color:#0F172A;margin-top:2px;">${syl.topic}</h3>
            </div>
            <span class="fin-capsule fin-shield">Sahifa 42 / ${book.pagesCount}</span>
          </div>

          <div style="padding:14px 16px;border-radius:12px;background:#F8FAFC;border:1px solid #E2E8F0;font-size:14px;line-height:1.65;">
            <strong style="color:#1E1B4B;display:block;margin-bottom:6px;">1. Grammar Focus &amp; Rule (${syl.unitCode}):</strong>
            <div>${syl.grammarNote}</div>
            <div style="margin-top:10px;padding:10px 14px;background:#EEF2FF;border-radius:10px;color:#1E1B4B;font-weight:600;">
              • I <strong>was studying</strong> when my friend <strong>called</strong>.<br>
              • What <strong>were you doing</strong> at 8:00 PM yesterday evening?<br>
              • While they <strong>were playing</strong> football, it suddenly <strong>started</strong> to rain.
            </div>
          </div>

          <div style="padding:14px 16px;border-radius:12px;background:#FFFFFF;border:1px solid #E2E8F0;font-size:14px;line-height:1.65;">
            <strong style="color:#0F172A;display:block;margin-bottom:6px;">2. Reading &amp; Listening Script (${tr.code}):</strong>
            <div style="color:#334155;">${tr.script}</div>
          </div>

          <div id="fsReaderAnswerKeyBox" style="display:none;padding:14px 16px;border-radius:12px;background:#ECFDF5;border:1px solid #A7F3D0;color:#065F46;font-weight:700;font-size:13.5px;">
            Mashq javoblari (Answer Key): ${book.teachersGuide.answers}
          </div>
        </div>

        <div class="fs-board-surface">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
            <strong style="font-size:14px;color:#F8FAFC;">Interaktiv Doska (Ekranda chizib tushuntirish)</strong>
            <div style="display:flex;align-items:center;gap:6px;">
              <button type="button" class="js-fs-pen" data-col="#4F46E5" style="width:22px;height:22px;border-radius:50%;background:#4F46E5;border:2px solid #FFFFFF;"></button>
              <button type="button" class="js-fs-pen" data-col="#E11D48" style="width:22px;height:22px;border-radius:50%;background:#E11D48;border:2px solid #FFFFFF;"></button>
              <button type="button" class="js-fs-pen" data-col="#10B981" style="width:22px;height:22px;border-radius:50%;background:#10B981;border:2px solid #FFFFFF;"></button>
              <button type="button" class="btn btn-outline btn-sm" id="btnFsClearCanvas" style="background:#1E293B;color:#F8FAFC;border-color:#334155;padding:4px 10px;">Tozalash</button>
            </div>
          </div>
          <canvas id="fsWhiteboardCanvas" width="560" height="420" style="width:100%;flex:1;background:#FFFFFF;border-radius:10px;cursor:crosshair;"></canvas>
        </div>
      </div>

      <div class="fs-reader-audio-footer">
        <div style="display:flex;align-items:center;gap:12px;">
          <button type="button" class="btn btn-indigo btn-sm" id="btnFsPlayAudio">${tr.code} — Audio qo'yish (${tr.dur})</button>
          <span style="font-size:13px;color:#CBD5E1;">${tr.title}</span>
        </div>
        <span style="font-size:12.5px;color:#94A3B8;">Uyga vazifa: ${syl.hwText}</span>
      </div>
    `;

    bd.classList.add("open");

    document.getElementById("btnCloseFullscreenReader")?.addEventListener("click", () => {
      bd.classList.remove("open");
    });

    document.getElementById("btnFsToggleAnswers")?.addEventListener("click", () => {
      const box = document.getElementById("fsReaderAnswerKeyBox");
      if (box) box.style.display = box.style.display === "none" ? "block" : "none";
    });

    document.getElementById("btnFsSendPageToGroup")?.addEventListener("click", () => {
      sendResourceToGroupChat(cleanGroupName, `TV Doska sahifasi: ${book.title} (${syl.unitCode} • ${syl.pages})`);
    });

    document.getElementById("btnFsPlayAudio")?.addEventListener("click", () => {
      showToast(`${tr.code} (${tr.title}) sinf dinamiklarida ijro etilmoqda`);
    });

    const canvas = document.getElementById("fsWhiteboardCanvas");
    if (canvas) {
      const ctx = canvas.getContext("2d");
      let drawing = false;
      let penColor = "#4F46E5";
      shell.querySelectorAll(".js-fs-pen").forEach(b => {
        b.addEventListener("click", () => { penColor = b.dataset.col; });
      });
      canvas.addEventListener("mousedown", e => { drawing = true; ctx.beginPath(); ctx.moveTo(e.offsetX, e.offsetY); });
      canvas.addEventListener("mousemove", e => {
        if (!drawing) return;
        ctx.lineTo(e.offsetX, e.offsetY);
        ctx.strokeStyle = penColor;
        ctx.lineWidth = 3;
        ctx.stroke();
      });
      canvas.addEventListener("mouseup", () => { drawing = false; });
      document.getElementById("btnFsClearCanvas")?.addEventListener("click", () => ctx.clearRect(0, 0, canvas.width, canvas.height));
    }
  }





  // --- SCREEN 5: DARS JADVALI (KUN TANLASH VA SOAT TARTIBI BILAN) VA YORDAMCHI USTOZ XONASI ---
  function renderTimetableAndSupport() {
    const calView = document.getElementById("timetableViewCalendar");
    const supView = document.getElementById("timetableViewSupport");
    if (calView) calView.style.display = state.timetableMode === "calendar" ? "grid" : "none";
    if (supView) supView.style.display = state.timetableMode === "support" ? "block" : "none";
    saveNavState();

    const todayReal = WEEKDAYS_UZ[new Date().getDay()];
    const calBox = document.getElementById("weeklyCalendarGridContainer");
    if (calBox) {
      const days = ["Dushanba", "Seshanba", "Chorshanba", "Payshanba", "Juma", "Shanba"];
      calBox.innerHTML = `<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:12px;">` + days.map(dayName => {
        const isSelected = state.selectedCalendarDay === dayName;
        const isRealToday = todayReal === dayName;
        const dayGroups = [...GROUPS].sort((a, b) => a.sortMin - b.sortMin).filter(g => g.daysList.includes(dayName));
        return `
          <div class="card-box js-select-cal-day" data-day="${dayName}" style="cursor:pointer;${isSelected ? "border:2px solid var(--indigo-800);background:var(--indigo-50);" : ""}">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
              <strong style="font-size:14px;color:${isSelected ? "var(--indigo-900)" : "var(--text-main)"};">${dayName}</strong>
              ${isRealToday ? `<span class="fin-capsule fin-paid" style="font-size:10px;padding:2px 7px;">Bugun</span>` : `<span class="page-subtitle">${dayGroups.length} ta dars</span>`}
            </div>
            <div style="display:flex;flex-direction:column;gap:6px;">
              ${dayGroups.map(g => `
                <div style="padding:8px 10px;border-radius:8px;background:#FFFFFF;border:1px solid var(--border);font-size:12px;display:flex;justify-content:space-between;align-items:center;" class="js-cal-group-jump" data-gid="${g.id}">
                  <span><strong>${g.time.split("–")[0].trim()}</strong> • ${g.name}</span>
                  <span style="color:var(--text-muted);font-size:11px;">${g.room}</span>
                </div>
              `).join("")}
            </div>
          </div>
        `;
      }).join("") + `</div>`;

      calBox.querySelectorAll(".js-select-cal-day").forEach(el => {
        el.addEventListener("click", () => {
          state.selectedCalendarDay = el.dataset.day;
          renderTimetableAndSupport();
        });
      });
      calBox.querySelectorAll(".js-cal-group-jump").forEach(el => {
        el.addEventListener("click", e => {
          e.stopPropagation();
          state.activeGroupId = el.dataset.gid;
          switchScreen("marks");
          renderMarksScreen();
        });
      });
    }

    const agendaBox = document.getElementById("todayAgendaList");
    if (agendaBox) {
      const dayGroups = [...GROUPS].sort((a, b) => a.sortMin - b.sortMin).filter(g => g.daysList.includes(state.selectedCalendarDay));
      agendaBox.innerHTML = dayGroups.map(g => `
        <div class="card-box" style="padding:12px 14px;display:flex;justify-content:space-between;align-items:center;cursor:pointer;" data-gid="${g.id}">
          <div>
            <div style="font-weight:800;color:var(--indigo-900);">${g.time} — ${g.name} (${g.room})</div>
            <div class="page-subtitle">${g.level} • ${g.paidCount + g.unpaidCount} nafar o'quvchi</div>
          </div>
          <span class="fin-capsule ${g.isLive ? "fin-paid" : "fin-shield"}">${g.isLive ? "Hozir dars" : "Jurnal ➔"}</span>
        </div>
      `).join("");
      agendaBox.querySelectorAll(".card-box").forEach(el => {
        el.addEventListener("click", () => { state.activeGroupId = el.dataset.gid; switchScreen("marks"); renderMarksScreen(); });
      });
    }

    const supBox = document.getElementById("supportSlotsListContainer");
    if (supBox) {
      const slots = [
        { time: "14:00 – 14:30", type: "corridor", text: "Karimov Jasur (ENG-512 — Noto'g'ri fe'llar va Past Simple mashqi)", student: "Karimov Jasur" },
        { time: "14:30 – 15:00", type: "free", text: "Bo'sh vaqt — 5 ta joy mavjud (O'quvchi biriktirish uchun bosing)" },
        { time: "15:00 – 15:30", type: "active", text: "Shug'ullanmoqda (2/5): Akhmad Rakhimov (ENG-754), Diyora Saidova (ENG-512)", student: "Akhmad Rakhimov" },
        { time: "15:30 – 16:00", type: "free", text: "Bo'sh vaqt — 4 ta joy mavjud (O'quvchi biriktirish uchun bosing)" },
        { time: "17:00 – 18:00", type: "exam", text: "Yakuniy sinov (Main Exam) — IELTS-104 guruhi (1-xona)" }
      ];
      supBox.innerHTML = slots.map(sl => `
        <div class="support-slot-row ${sl.type === "corridor" ? "slot-corridor" : sl.type === "active" ? "slot-active-green" : ""}">
          <div>
            <strong style="font-size:14px;color:var(--indigo-950);">${sl.time}</strong>
            <div style="font-size:13px;margin-top:2px;">${sl.text}</div>
          </div>
          <div style="display:flex;gap:8px;">
            ${state.supportRoleMode === "support" && (sl.type === "active" || sl.type === "corridor") ? `<button class="btn btn-indigo btn-sm js-sup-minitest" data-st="${sl.student}">5 talik sinovni tasdiqlash</button>` : ""}
            ${sl.type === "free" ? `<button class="btn btn-outline btn-sm js-sup-book-slot" data-time="${sl.time}">+ O'quvchi yozish</button>` : ""}
          </div>
        </div>
      `).join("");

      supBox.querySelectorAll(".js-sup-minitest").forEach(b => {
        b.addEventListener("click", () => showToast(`${b.dataset.st} 5 talik sinovdan 90% bilan o'tdi (${getNowTimeStr()})`));
      });
      supBox.querySelectorAll(".js-sup-book-slot").forEach(b => {
        b.addEventListener("click", () => openSupportBookingModal("S-10024"));
      });
    }
  }

  // --- SCREEN 6: "QIMMAT AKADEMIK" TELEGRAM-USLUBIDAGI MULOQOT VA GURUH KANALLARI ---
  state.chatTheme = state.chatTheme || "slate";
  state.chatMembersOpen = false;
  state.chatSearchQuery = "";

  const AVT = [
    "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=100&auto=format&fit=crop&q=80",
    "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=100&auto=format&fit=crop&q=80",
    "https://images.unsplash.com/photo-1544005313-94ddf0286df2?w=100&auto=format&fit=crop&q=80",
    "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=100&auto=format&fit=crop&q=80",
    "https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=100&auto=format&fit=crop&q=80",
    "https://images.unsplash.com/photo-1519085360753-af0119f7cbe7?w=100&auto=format&fit=crop&q=80",
    "https://images.unsplash.com/photo-1522075469751-3a6694fb2f61?w=100&auto=format&fit=crop&q=80",
    "https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=100&auto=format&fit=crop&q=80"
  ];

  const GROUP_PHOTOS_MAP = {
    "ENG-253": "https://images.unsplash.com/photo-1523240795612-9a054b0db644?w=160&auto=format&fit=crop&q=80",
    "GEN-210": "https://images.unsplash.com/photo-1522202176988-66273c2fd55f?w=160&auto=format&fit=crop&q=80",
    "ENG-512": "https://images.unsplash.com/photo-1517486808906-6ca8b3f04846?w=160&auto=format&fit=crop&q=80",
    "ENG-754": "https://images.unsplash.com/photo-1529156069898-49953e39b3ac?w=160&auto=format&fit=crop&q=80",
    "KIDS-105": "https://images.unsplash.com/photo-1503676260728-1c00da094a0b?w=160&auto=format&fit=crop&q=80",
    "IELTS-104": "https://images.unsplash.com/photo-1434030216411-0b793f4b4173?w=160&auto=format&fit=crop&q=80",
    "GEN-104": "https://images.unsplash.com/photo-1531482615713-2afd69097998?w=160&auto=format&fit=crop&q=80"
  };

  const GROUP_ROSTERS_BY_ID = {
    "ENG-253": [
      { id: "S-1094", name: "Aziza Mahmudova", level: "Pre-Intermediate B1 (94%)", origin: "Asosiy guruh", online: true, lastSeen: "Hozir onlayn", avatar: AVT[0] },
      { id: "S-2011", name: "Javlonbek Oripov", level: "Pre-Intermediate B1 (89%)", origin: "Asosiy guruh", online: true, lastSeen: "Hozir onlayn", avatar: AVT[1] },
      { id: "S-2015", name: "Madina Zufarova", level: "Elementary A2+ (84%)", origin: "Mehmon: GEN-210 dan", online: false, lastSeen: "5 daqiqa oldin onlayn edi", avatar: AVT[2] },
      { id: "S-2019", name: "Ulug'bek Qodirov", level: "Pre-Intermediate B1 (78%)", origin: "Asosiy guruh", online: false, lastSeen: "Bugun 11:20 da kirgan", avatar: AVT[3] }
    ],
    "GEN-210": [
      { id: "S-3010", name: "Shoxrux Ismoilov", level: "Elementary A2 (87%)", origin: "Asosiy guruh", online: true, lastSeen: "Hozir onlayn", avatar: AVT[5] },
      { id: "S-3014", name: "Zarina Umarova", level: "Elementary A2 (91%)", origin: "Asosiy guruh", online: false, lastSeen: "12 daqiqa oldin onlayn edi", avatar: AVT[0] },
      { id: "S-3018", name: "Temur Bekmurodov", level: "Beginner A1+ (75%)", origin: "Yunusobod filialidan", online: true, lastSeen: "Hozir onlayn", avatar: AVT[6] }
    ],
    "ENG-512": [
      { id: "S-1042", name: "Baxtiyorov Sardor", level: "Pre-Intermediate B1 (92%)", origin: "Asosiy guruh", online: true, lastSeen: "Hozir onlayn", avatar: AVT[7] },
      { id: "S-10024", name: "Aliyev Sardor", level: "Pre-Intermediate B1 (54%)", origin: "Asosiy guruh", online: true, lastSeen: "Hozir onlayn", avatar: AVT[3] },
      { id: "S-1018", name: "Mirsaid Komilov", level: "Intermediate B1+ (96%)", origin: "Guruh sardori", online: true, lastSeen: "Hozir onlayn", avatar: AVT[1] },
      { id: "S-1055", name: "Karimov Jasur", level: "Elementary A2+ (45%)", origin: "Boshqa guruhdan: ENG-253", online: false, lastSeen: "8 daqiqa oldin onlayn edi", avatar: AVT[6] },
      { id: "S-1061", name: "Nilufar Toshmatova", level: "Pre-Intermediate B1 (85%)", origin: "1-sinov darsi (Yangi)", online: true, lastSeen: "Hozir onlayn", avatar: AVT[2] },
      { id: "S-1073", name: "Diyora Saidova", level: "Pre-Intermediate B1 (72%)", origin: "Asosiy guruh", online: false, lastSeen: "Bugun 13:50 da kirgan", avatar: AVT[4] },
      { id: "S-1089", name: "Bekzod O'ktamov", level: "Elementary A2 (38%)", origin: "Asosiy guruh", online: false, lastSeen: "Kecha 21:30 da kirgan", avatar: AVT[5] }
    ],
    "ENG-754": [
      { id: "S-1102", name: "Akhmad Rakhimov", level: "Intermediate B1+ (68%)", origin: "Asosiy guruh", online: true, lastSeen: "Hozir onlayn", avatar: AVT[3] },
      { id: "S-4012", name: "Kamola Yusupova", level: "Intermediate B1+ (90%)", origin: "Asosiy guruh", online: true, lastSeen: "Hozir onlayn", avatar: AVT[0] },
      { id: "S-4019", name: "Sanjar Tursunov", level: "Pre-Intermediate B1 (76%)", origin: "Mehmon: ENG-512 dan", online: false, lastSeen: "18 daqiqa oldin onlayn edi", avatar: AVT[1] }
    ],
    "KIDS-105": [
      { id: "S-5011", name: "Amirxon Alimov", level: "Kids Level 3 (95%)", origin: "Asosiy guruh", online: true, lastSeen: "Hozir onlayn", avatar: AVT[7] },
      { id: "S-5015", name: "Yasmina Rustamova", level: "Kids Level 3 (93%)", origin: "Asosiy guruh", online: true, lastSeen: "Hozir onlayn", avatar: AVT[2] },
      { id: "S-5021", name: "Biloliddin Normatov", level: "Kids Level 2 (86%)", origin: "Mehmon: KIDS-102 dan", online: false, lastSeen: "35 daqiqa oldin onlayn edi", avatar: AVT[3] }
    ],
    "IELTS-104": [
      { id: "S-1115", name: "Diyorbek Nurmatov", level: "IELTS Band 7.5 (95%)", origin: "Asosiy guruh", online: true, lastSeen: "Hozir onlayn", avatar: AVT[1] },
      { id: "S-6012", name: "Sevara Abdullayeva", level: "IELTS Band 7.0 (92%)", origin: "Asosiy guruh", online: true, lastSeen: "Hozir onlayn", avatar: AVT[0] },
      { id: "S-6018", name: "Boburjon Ergashev", level: "Upper-Int B2 (87%)", origin: "Boshqa ustoz guruhidan", online: true, lastSeen: "Hozir onlayn", avatar: AVT[5] },
      { id: "S-6023", name: "Nigina Murodova", level: "IELTS Band 6.5 (89%)", origin: "Asosiy guruh", online: false, lastSeen: "7 daqiqa oldin onlayn edi", avatar: AVT[4] }
    ],
    "GEN-104": [
      { id: "S-7011", name: "Otabek Xolmatov", level: "Pre-Intermediate B1 (84%)", origin: "O'rindosh (Shoxrux ustoz)", online: true, lastSeen: "Hozir onlayn", avatar: AVT[5] },
      { id: "S-7016", name: "Maftuna Jalilova", level: "Pre-Intermediate B1 (88%)", origin: "O'rindosh guruh", online: false, lastSeen: "15 daqiqa oldin onlayn edi", avatar: AVT[2] },
      { id: "S-7022", name: "Sardor Qosimov", level: "Elementary A2+ (74%)", origin: "Mehmon o'quvchi", online: false, lastSeen: "Bugun 12:40 da kirgan", avatar: AVT[6] }
    ]
  };

  const GROUP_CHAT_HISTORY = {
    "ENG-253": [
      { sender: "Javohir Abdurasulov", role: "Asosiy Ustoz", roleCls: "rt-main", mine: true, time: "08:45", text: "Xayrli tong ENG-253 guruhi! Bugun soat 09:00 da 2-xonada Present Perfect mavzusini boshlaymiz." },
      { sender: "Aziza Mahmudova", role: "Pre-Intermediate B1 • Asosiy guruh", roleCls: "rt-student", avatar: AVT[0], mine: false, time: "08:50", text: "Assalomu alaykum ustoz! Lug'at daftarimdagi 30 ta yangi so'zni yodlab keldim." },
      { sender: "Madina Zufarova", role: "Elementary A2+ • Mehmon (GEN-210 dan)", roleCls: "rt-support", avatar: AVT[2], mine: false, time: "08:53", text: "Ustoz, men bugun GEN-210 guruhidan sizning darsingizga mehmon o'quvchi bo'lib qatnashsam bo'ladimi?" },
      { sender: "Javohir Abdurasulov", role: "Asosiy Ustoz", roleCls: "rt-main", mine: true, time: "08:55", text: "Albatta Madina, 2-xonaga bemalol kiravering, sizga alohida tarqatma material tayyorlab qo'ydim." }
    ],
    "GEN-210": [
      { sender: "Javohir Abdurasulov", role: "Asosiy Ustoz", roleCls: "rt-main", mine: true, time: "10:15", text: "Hurmatli GEN-210 (Elementary) guruhi! Bugungi darsimizda Past Simple irregular fe'llarni o'yin shaklida mustahkamlaymiz." },
      { sender: "Temur Bekmurodov", role: "Beginner A1+ • Yunusobod filialidan", roleCls: "rt-support", avatar: AVT[6], mine: false, time: "10:20", text: "Ustoz, men Yunusobod filialidan ko'chib o'tgan edim, kitobning 28-betidagi mashqni bajardim!" },
      { sender: "Shoxrux Ismoilov", role: "Elementary A2 • Asosiy guruh", roleCls: "rt-student", avatar: AVT[5], mine: false, time: "10:24", text: "Ustoz, audio faylni ham guruhga tashlab bera olasizmi?" }
    ],
    "ENG-512": [
      { sender: "Javohir Abdurasulov", role: "Asosiy Ustoz", roleCls: "rt-main", mine: true, date: "22-Oktyabr", time: "13:40", text: "Hurmatli ENG-512 guruhi! Bugungi Unit 12.3 darsimiz soat 14:00 da 3-xonada boshlanadi. Kitobning 42-betini ochib tayyor turinglar." },
      { sender: "Aliyev Sardor", role: "Pre-Intermediate B1 • S-10024", roleCls: "rt-student", avatar: AVT[3], mine: false, date: "22-Oktyabr", time: "13:44", text: "Ustoz, 42-betdagi 4-mashqda 'was/were' qachon gap boshiga chiqishini tushuntirib bera olasizmi?", reaction: { emoji: "👍", user: "Aliyev Sardor", avatar: AVT[3], isMine: false } },
      { sender: "Javohir Abdurasulov", role: "Asosiy Ustoz", roleCls: "rt-main", mine: true, date: "Bugun, 24-Oktyabr", time: "13:47", text: "Sardor, so'roq gaplarda doim so'roq so'zdan keyin 'was' yoki 'were' keladi: 'What WERE you doing?' (sen nima qilayotgan eding?). Darsda hozir doskada yana 3 ta misol bilan ko'rsataman!", reaction: { emoji: "❤️", user: "Javohir Abdurasulov", avatar: AVT[0], isMine: true } },
      { sender: "Karimov Jasur", role: "Elementary A2+ • Boshqa guruhdan: ENG-253", roleCls: "rt-support", avatar: AVT[6], mine: false, date: "Bugun, 24-Oktyabr", time: "13:52", text: "Ustoz, men bugun soat 15:30 da Malika ustoz bilan qo'shimcha darsga yozildim." }
    ],
    "ENG-754": [
      { sender: "Kamola Yusupova", role: "Intermediate B1+ • Asosiy guruh", roleCls: "rt-student", avatar: AVT[0], mine: false, time: "15:10", text: "Ustoz, bugungi Speaking Club bahsimiz mavzusi 'Artificial Intelligence in Education' bo'ladimi?" },
      { sender: "Javohir Abdurasulov", role: "Asosiy Ustoz", roleCls: "rt-main", mine: true, time: "15:14", text: "Ha Kamola! Har biringiz 3 tadan kuchli argument va B1+ linking words tayyorlab kelinglar." }
    ],
    "KIDS-105": [
      { sender: "Javohir Abdurasulov", role: "Asosiy Ustoz", roleCls: "rt-main", mine: true, time: "15:45", text: "Aziz KIDS-105 o'quvchilari va ota-onalar! Bugun rangli kartochkalar bilan 'Animals & Nature' mavzusini o'tamiz." },
      { sender: "Amirxon Alimov", role: "Kids Level 3 • 95% A'lochi", roleCls: "rt-student", avatar: AVT[7], mine: false, time: "15:50", text: "Ustoz, men bugun barcha rasmli vazifalarni bo'yab, +10 tanga yig'ishga tayyorman!" }
    ],
    "IELTS-104": [
      { sender: "Diyorbek Nurmatov", role: "IELTS Band 7.5 • S-1115", roleCls: "rt-student", avatar: AVT[1], mine: false, time: "16:40", text: "Javohir ustoz, Writing Task 2 essayimni tekshirib berganingiz uchun rahmat! Cohesion & Coherence bo'yicha 7.5 chiqibdi." },
      { sender: "Boburjon Ergashev", role: "Upper-Int B2 • Boshqa ustoz guruhidan", roleCls: "rt-support", avatar: AVT[5], mine: false, time: "16:45", text: "Ustoz, men Sherzod ustozning B2 guruhidanman, bugungi Reading Passage 3 tahlilingizga qatnashsam maylimi?" },
      { sender: "Javohir Abdurasulov", role: "Asosiy Ustoz", roleCls: "rt-main", mine: true, time: "16:48", text: "Marhamat Boburjon! Bugun Cambridge 19 Test 2 Reading tahlilini birga ko'rib chiqamiz." }
    ],
    "GEN-104": [
      { sender: "Javohir Abdurasulov", role: "Asosiy Ustoz (O'rindosh)", roleCls: "rt-main", mine: true, time: "18:10", text: "Hurmatli GEN-104 guruhi! Bugun Shoxrux ustoz o'rniga darsni men o'taman. Unit 8 mavzusini davom ettiramiz." },
      { sender: "Otabek Xolmatov", role: "Pre-Intermediate B1 • Shoxrux ustoz guruhi", roleCls: "rt-student", avatar: AVT[5], mine: false, time: "18:15", text: "Xush kelibsiz Javohir ustoz! Biz 3-xonada to'liq yig'ildik." }
    ]
  };

  const CENTER_STAFF_LIST = [
    { id: "STF-1", name: "Malika Ahmedova", role: "Yordamchi Ustoz (Support)", cls: "rt-support", online: true, lastSeen: "Hozir onlayn", avatar: AVT[2] },
    { id: "STF-2", name: "Sardorbek Nurmatov", role: "O'quv bo'limi Bosh Admini", cls: "rt-admin", online: true, lastSeen: "Hozir onlayn", avatar: AVT[3] },
    { id: "STF-3", name: "Dilnoza Karimova", role: "Qabulxona va To'lov Admini", cls: "rt-admin", online: true, lastSeen: "Hozir onlayn", avatar: AVT[4] },
    { id: "STF-4", name: "Bosh Direktor", role: "Markaz Rahbariyati", cls: "rt-admin", online: false, lastSeen: "15 daqiqa oldin onlayn edi", avatar: AVT[1] },
    { id: "STF-5", name: "BIS AI Yordamchi", role: "24/7 Qoida va Lug'at Tizimi", cls: "rt-support", online: true, lastSeen: "Doim onlayn (24/7)", avatar: AVT[7] }
  ];

  function getAllChatStudents() {
    const all = [];
    const seen = new Set();
    Object.keys(GROUP_ROSTERS_BY_ID).forEach(gid => {
      GROUP_ROSTERS_BY_ID[gid].forEach(st => {
        if (!seen.has(st.id)) {
          seen.add(st.id);
          all.push({ ...st, group: gid });
        }
      });
    });
    return all;
  }

  state.chatProfileTab = "members";
  state.chatUnreadOnly = false;
  state.chatMutedMap = {};
  state.chatFolders = {
    channels: { name: "Guruhlar", excluded: [], included: [] },
    direct: { name: "O'quvchilar", excluded: [], included: [] },
    staff: { name: "Admin/Ustoz", excluded: [], included: [] }
  };
  state.chatSharedMedia = [
    { type: "photo", title: "Unit 12.3 Doska sxemasi.jpg", url: "https://images.unsplash.com/photo-1517486808906-6ca8b3f04846?w=400&auto=format&fit=crop&q=80", date: "Bugun, 14:02" },
    { type: "photo", title: "O'quvchilar guruh jamoasi.jpg", url: "https://images.unsplash.com/photo-1523240795612-9a054b0db644?w=400&auto=format&fit=crop&q=80", date: "21-Okt, 15:20" },
    { type: "file", title: "Pre_Intermediate_Unit_12_3_Workbook.pdf", size: "2.4 MB", date: "Bugun, 13:40" },
    { type: "file", title: "Irregular_Verbs_Top_100_Audio_List.docx", size: "840 KB", date: "20-Okt, 16:10" },
    { type: "link", title: "Cambridge Dictionary — Past Continuous Grammar", url: "https://dictionary.cambridge.org", date: "Bugun, 13:48" },
    { type: "voice", title: "Javohir ustoz — Talaffuz bo'yicha ovozli izoh (01:24)", size: "1.1 MB", date: "Bugun, 13:55" }
  ];

  // TELEGRAM USLUBIDA VAQT BO'YICHA SARALASH (lastMessageTime) VA YANGI XABARLAR SONI (unreadCount)
  const CHAT_META_BY_ID = {
    "ENG-512": { lastMessageTime: 1729778100000, unreadCount: 3 },
    "IELTS-104": { lastMessageTime: 1729777800000, unreadCount: 2 },
    "ENG-253": { lastMessageTime: 1729777200000, unreadCount: 1 },
    "GEN-104": { lastMessageTime: 1729776500000, unreadCount: 0 },
    "KIDS-105": { lastMessageTime: 1729775900000, unreadCount: 4 },
    "ENG-754": { lastMessageTime: 1729775100000, unreadCount: 0 },
    "GEN-210": { lastMessageTime: 1729774200000, unreadCount: 2 },
    "S-10024": { lastMessageTime: 1729778200000, unreadCount: 2, lastText: "Ustoz, 42-betdagi 4-mashqni qaytadan yozdim, ko'rib berasizmi?" },
    "S-1042": { lastMessageTime: 1729777900000, unreadCount: 1, lastText: "Assalomu alaykum ustoz! Bugungi darsga 5 daqiqa oldin keldim." },
    "S-2011": { lastMessageTime: 1729777500000, unreadCount: 0, lastText: "Barakalla Javlonbek! Darsda birgalikda tekshirib, +10 tanga qo'shib beraman." },
    "S-1094": { lastMessageTime: 1729777100000, unreadCount: 3, lastText: "Ustoz, yangi 30 ta so'z bo'yicha quizni 100% ishladim!" },
    "STF-2": { lastMessageTime: 1729778000000, unreadCount: 1, lastText: "Juma kuni soat 14:00 da oylik oraliq test materiallari 3-xonaga tayyorlanadi." },
    "STF-1": { lastMessageTime: 1729777400000, unreadCount: 2, lastText: "ENG-512 guruhidan 3 nafar o'quvchi qo'shimcha darsni muvaffaqiyatli topshirdi." }
  };

  function getChatMeta(id) {
    if (!CHAT_META_BY_ID[id]) {
      CHAT_META_BY_ID[id] = { lastMessageTime: 1729770000000, unreadCount: 0, lastText: "Yangi xabar yo'q" };
    }
    return CHAT_META_BY_ID[id];
  }

  // WEBSOCKET / SOCKET.IO REAL-TIME CONNECTION LAYER
  const RealtimeChatSocket = {
    listeners: [],
    onMessage(cb) { this.listeners.push(cb); },
    emitMessage(chatId, msgObj) {
      if (!GROUP_CHAT_HISTORY[chatId]) GROUP_CHAT_HISTORY[chatId] = [];
      GROUP_CHAT_HISTORY[chatId].push(msgObj);
      const meta = getChatMeta(chatId);
      meta.lastMessageTime = Date.now();
      meta.lastText = msgObj.text;
      if (!msgObj.mine && chatId !== state.activeChatId) {
        meta.unreadCount = (meta.unreadCount || 0) + 1;
      }
      this.listeners.forEach(fn => fn(chatId, msgObj));
    }
  };

  state.chatSelectMode = false;
  state.selectedMsgIndices = [];
  state.editingMsgIndex = null;
  state.replyingToMsg = null;
  state.contextMsgIndex = null;
  state.contextChatId = null;
  state.chatPinnedMap = { "ENG-512": true };
  state.autoDeleteMap = {};
  state.chatLeftPaneMode = "list";

  function closeLeftPanelSubView() {
    state.chatLeftPaneMode = "list";
    const listWrap = document.getElementById("leftPanelListContainer");
    const subView = document.getElementById("leftPanelSubView");
    if (listWrap) listWrap.style.display = "flex";
    if (subView) {
      subView.classList.remove("open");
      subView.innerHTML = "";
    }
    renderMessagesScreen();
  }

  function renderMessagesScreen() {
    if (state.activeChatId && state.manualUnreadChatId !== state.activeChatId) {
      getChatMeta(state.activeChatId).unreadCount = 0;
    }
    const chList = document.getElementById("msgChannelsList");
    const btnCh = document.getElementById("folderTabBtn_channels");
    const btnDir = document.getElementById("folderTabBtn_direct");
    const btnStf = document.getElementById("folderTabBtn_staff");
    if (btnCh) btnCh.textContent = state.chatFolders.channels.name;
    if (btnDir) btnDir.textContent = state.chatFolders.direct.name;
    if (btnStf) btnStf.textContent = state.chatFolders.staff.name;

    document.querySelectorAll("#msgTypeSwitch .day-pill-btn").forEach(x => {
      x.classList.toggle("active", x.dataset.mtype === state.msgTabType);
    });
    const chatShellEl = document.getElementById("qimmatChatShell");
    if (chatShellEl) {
      chatShellEl.classList.toggle("theme-chat-day", state.chatTheme === "day");
      chatShellEl.classList.toggle("theme-chat-slate", state.chatTheme !== "day");
    }
    saveNavState();

    // FAQAT "BO'LIM -> FAQAT O'QILMAGANLAR" TANLANGANDA KO'RINADI
    const unreadBanner = document.getElementById("unreadChatsOnlyBanner");
    if (unreadBanner) {
      unreadBanner.style.display = state.chatUnreadOnly ? "flex" : "none";
    }

    const sortByPinAndTime = (a, b) => {
      const pinA = state.chatPinnedMap[a.id] ? 1 : 0;
      const pinB = state.chatPinnedMap[b.id] ? 1 : 0;
      if (pinA !== pinB) return pinB - pinA;
      return getChatMeta(b.id).lastMessageTime - getChatMeta(a.id).lastMessageTime;
    };

    const renderChatRowCard = ({ id, title, avatarUrl, fallbackTxt, online, lastTime, previewTxt, isMineLast }) => {
      const meta = getChatMeta(id);
      const isMuted = !!state.chatMutedMap[id];
      const isPinned = !!state.chatPinnedMap[id];
      const isActive = id === state.activeChatId;
      const doubleCheckRowSvg = `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="${isActive ? "#FFFFFF" : "#818CF8"}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:-2px;flex-shrink:0;" title="O'qilgan"><path d="M18 6 7 17l-5-5"/><path d="m22 10-7.5 7.5L13 16"/></svg>`;
      return `
        <div class="channel-item ${isActive ? "active" : ""}" data-cid="${id}">
          <div style="display:flex;align-items:center;gap:12px;min-width:0;flex:1;">
            <div class="chat-avatar-circle js-chat-row-avatar" data-cid="${id}">
              ${avatarUrl ? `<img src="${avatarUrl}" alt="${title}">` : `<span>${fallbackTxt || "BIS"}</span>`}
              ${online ? `<span class="chat-online-dot"></span>` : ""}
            </div>
            <div style="min-width:0;flex:1;">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
                <div style="display:flex;align-items:center;gap:5px;min-width:0;">
                  <strong style="font-size:14px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${title}</strong>
                  ${isMuted ? `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" style="opacity:0.65;flex-shrink:0;"><path d="M11 5L6 9H2v6h4l5 4V5z"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>` : ""}
                </div>
                <span style="font-size:11px;opacity:0.78;font-weight:700;display:inline-flex;align-items:center;gap:3px;flex-shrink:0;">
                  ${isMineLast || meta.unreadCount === 0 ? doubleCheckRowSvg : ""}
                  <span>${lastTime}</span>
                </span>
              </div>
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:3px;">
                <div style="font-size:12.5px;opacity:0.82;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex:1;">${previewTxt}</div>
                <div style="display:flex;align-items:center;gap:5px;flex-shrink:0;">
                  ${isPinned && meta.unreadCount === 0 ? `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" style="opacity:0.72;"><line x1="12" y1="17" x2="12" y2="22"/><path d="M5 17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1v4.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24Z"/></svg>` : ""}
                  ${meta.unreadCount > 0 ? `<span class="chat-unread-badge">${meta.unreadCount}</span>` : doubleCheckRowSvg}
                </div>
              </div>
            </div>
          </div>
        </div>
      `;
    };

    if (chList) {
      const fCfg = state.chatFolders[state.msgTabType] || { excluded: [], included: [] };
      if (state.msgTabType === "channels") {
        const sortedGroups = [...GROUPS]
          .filter(g => !fCfg.excluded.includes(g.id) && (!state.chatUnreadOnly || getChatMeta(g.id).unreadCount > 0))
          .sort(sortByPinAndTime);

        chList.innerHTML = sortedGroups.map(g => {
          const gPhoto = GROUP_PHOTOS_MAP[g.id];
          const msgs = (GROUP_CHAT_HISTORY[g.id] || []).filter(m => !m.isSystem);
          const lastMsg = msgs.length ? msgs[msgs.length - 1] : null;
          return renderChatRowCard({
            id: g.id,
            title: `${g.time.split("–")[0].trim()} • ${g.name}`,
            avatarUrl: gPhoto,
            fallbackTxt: g.name.slice(0, 3),
            online: true,
            lastTime: lastMsg ? lastMsg.time : "14:00",
            previewTxt: lastMsg ? `${lastMsg.sender.split(" ")[0]}: ${lastMsg.text}` : g.daysUz,
            isMineLast: !!(lastMsg && lastMsg.mine)
          });
        }).join("");
      } else if (state.msgTabType === "staff") {
        const sortedStaff = [...CENTER_STAFF_LIST]
          .filter(st => !fCfg.excluded.includes(st.id) && (!state.chatUnreadOnly || getChatMeta(st.id).unreadCount > 0))
          .sort(sortByPinAndTime);

        chList.innerHTML = sortedStaff.map(st => {
          const msgs = (GROUP_CHAT_HISTORY[st.id] || []).filter(m => !m.isSystem);
          const lastMsg = msgs.length ? msgs[msgs.length - 1] : null;
          const meta = getChatMeta(st.id);
          return renderChatRowCard({
            id: st.id,
            title: st.name,
            avatarUrl: st.avatar,
            online: st.online,
            lastTime: lastMsg ? lastMsg.time : "13:25",
            previewTxt: lastMsg ? lastMsg.text : (meta.lastText || st.role),
            isMineLast: !!(lastMsg && lastMsg.mine)
          });
        }).join("");
      } else {
        const allStus = getAllChatStudents()
          .filter(s => !fCfg.excluded.includes(s.id) && (!state.chatUnreadOnly || getChatMeta(s.id).unreadCount > 0))
          .sort(sortByPinAndTime);

        chList.innerHTML = allStus.map(s => {
          const msgs = (GROUP_CHAT_HISTORY[s.id] || []).filter(m => !m.isSystem);
          const lastMsg = msgs.length ? msgs[msgs.length - 1] : null;
          const meta = getChatMeta(s.id);
          return renderChatRowCard({
            id: s.id,
            title: s.name,
            avatarUrl: s.avatar,
            online: s.online,
            lastTime: lastMsg ? lastMsg.time : "13:50",
            previewTxt: lastMsg ? lastMsg.text : (meta.lastText || `${s.name.split(" ")[0]}: Assalomu alaykum ustoz!`),
            isMineLast: !!(lastMsg && lastMsg.mine)
          });
        }).join("");
      }

      const itemCtxMenu = document.getElementById("chatItemContextMenu");
      chList.querySelectorAll(".channel-item").forEach(el => {
        el.addEventListener("click", () => {
          state.activeChatId = el.dataset.cid;
          state.manualUnreadChatId = null;
          state.chatMembersOpen = false;
          getChatMeta(state.activeChatId).unreadCount = 0;
          document.getElementById("qimmatChatShell")?.classList.add("mobile-chat-open");
          renderMessagesScreen();
        });
        // 9-RASM: CHAT YOKI YUMALOQ AVATAR USTIDA O'NG TUGMA BOSILGANDA OCHILADIGAN MENYU
        el.addEventListener("contextmenu", ev => {
          ev.preventDefault();
          ev.stopPropagation();
          const cid = el.dataset.cid;
          state.contextChatId = cid;
          document.getElementById("chatMsgContextMenu")?.classList.remove("open");
          if (!itemCtxMenu) return;
          const pinLbl = document.getElementById("ctxPinChatLabel");
          const unrLbl = document.getElementById("ctxUnreadChatLabel");
          const mutLbl = document.getElementById("ctxMuteChatLabel");
          if (pinLbl) pinLbl.textContent = state.chatPinnedMap[cid] ? "Qadashni olib tashlash" : "Qadab qo'yish";
          if (unrLbl) unrLbl.textContent = getChatMeta(cid).unreadCount > 0 ? "O'qilgan deb belgilash" : "O'qilmagan deb belgilash";
          if (mutLbl) mutLbl.textContent = state.chatMutedMap[cid] ? "Ovozni yoqish" : "Ovozni o'chirish";
          itemCtxMenu.classList.add("open");
          itemCtxMenu.style.left = `${Math.min(window.innerWidth - 230, Math.max(10, ev.clientX))}px`;
          itemCtxMenu.style.top = `${Math.min(window.innerHeight - 250, Math.max(10, ev.clientY))}px`;
        });
      });
    }
    renderMessagesStreamAndRightPanel();
  }

  function renderMessagesStreamAndRightPanel() {
    const allStus = getAllChatStudents();
    const currGrp = GROUPS.find(g => g.id === state.activeChatId);
    const currStf = CENTER_STAFF_LIST.find(x => x.id === state.activeChatId);
    const currStu = allStus.find(x => x.id === state.activeChatId) || STUDENTS.find(x => x.id === state.activeChatId);

    const titleEl = document.getElementById("activeChatTitle");
    const subEl = document.getElementById("activeChatSub");
    const avBox = document.getElementById("activeChatAvatarBox");

    const roster = currGrp ? (GROUP_ROSTERS_BY_ID[currGrp.id] || []) : [];
    const onlineCnt = roster.filter(x => x.online).length;
    const totalCnt = currGrp ? (currGrp.paidCount + currGrp.unpaidCount) : 1;

    if (titleEl) {
      if (currGrp) {
        const gPhoto = GROUP_PHOTOS_MAP[currGrp.id];
        titleEl.textContent = `${currGrp.name}`;
        if (subEl) subEl.innerHTML = `<span>${totalCnt} a'zo</span> • <span style="color:#10B981;font-weight:700;">${onlineCnt} nafar onlayn</span>`;
        if (avBox) avBox.innerHTML = `<div class="chat-avatar-circle" style="width:38px;height:38px;">${gPhoto ? `<img src="${gPhoto}" alt="${currGrp.name}">` : `<span>BIS</span>`}<span class="chat-online-dot"></span></div>`;
      } else if (currStf) {
        titleEl.textContent = `${currStf.name}`;
        if (subEl) subEl.innerHTML = `<span style="color:${currStf.online ? "#10B981" : "#64748B"};font-weight:700;">${currStf.lastSeen}</span>`;
        if (avBox) avBox.innerHTML = `<div class="chat-avatar-circle" style="width:38px;height:38px;"><img src="${currStf.avatar}" alt="${currStf.name}">${currStf.online ? `<span class="chat-online-dot"></span>` : ""}</div>`;
      } else if (currStu) {
        titleEl.textContent = `${currStu.name}`;
        if (subEl) subEl.innerHTML = `<span style="color:${currStu.online ? "#10B981" : "#64748B"};font-weight:700;">${currStu.lastSeen || "Bugun 13:50 da kirgan"}</span>`;
        if (avBox) avBox.innerHTML = `<div class="chat-avatar-circle" style="width:38px;height:38px;"><img src="${currStu.avatar}" alt="${currStu.name}">${currStu.online ? `<span class="chat-online-dot"></span>` : ""}</div>`;
      }
    }

    const convWrap = document.getElementById("chatConversationWrap");
    const fullProf = document.getElementById("chatFullProfileView");
    if (convWrap) convWrap.style.display = state.chatMembersOpen ? "none" : "flex";
    if (fullProf) fullProf.classList.toggle("open", !!state.chatMembersOpen);

    const isMuted = !!state.chatMutedMap[state.activeChatId];
    const dotsMuteSvg = document.getElementById("dotsMenuMuteSvg");
    const dotsMuteTxt = document.getElementById("dotsMenuMuteText");
    if (dotsMuteSvg) {
      dotsMuteSvg.innerHTML = isMuted
        ? `<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>`
        : `<path d="M13.73 21a2 2 0 0 1-3.46 0"/><path d="M18.63 13A17.89 17.89 0 0 1 18 8"/><path d="M6.26 6.26A5.86 5.86 0 0 0 6 8c0 7-3 9-3 9h14"/><line x1="1" y1="1" x2="23" y2="23"/>`;
    }
    if (dotsMuteTxt) {
      dotsMuteTxt.textContent = isMuted ? "Ovozni yoqish" : "Ovozni o'chirish";
    }

    const autoDelBadge = document.getElementById("currentAutoDeleteBadge");
    if (autoDelBadge) autoDelBadge.textContent = `${state.autoDeleteMap[state.activeChatId] || "O'chirilgan"} ›`;

    const selBar = document.getElementById("chatSelectActionBar");
    const selCntTxt = document.getElementById("selectedMsgsCountText");
    if (selBar) {
      selBar.style.display = state.chatSelectMode ? "flex" : "none";
      if (selCntTxt) selCntTxt.textContent = `${state.selectedMsgIndices.length} ta xabar tanlandi`;
    }

    const stream = document.getElementById("chatMessagesStream");
    if (stream && !state.chatMembersOpen) {
      if (!GROUP_CHAT_HISTORY[state.activeChatId]) {
        if (currStf) {
          GROUP_CHAT_HISTORY[state.activeChatId] = [
            { sender: currStf.name, role: "Admin", roleCls: currStf.cls, avatar: currStf.avatar, mine: false, date: "Bugun, 24-Oktyabr", time: "13:20", text: `Assalomu alaykum Javohir ustoz! Bugungi guruhlar bo'yicha davomat va yordamchi ustozga yozilgan o'quvchilar ro'yxatini oldim.` },
            { sender: state.teacherName, role: "Ustoz", roleCls: "rt-main", avatar: state.teacherAvatar, mine: true, date: "Bugun, 24-Oktyabr", time: "13:25", text: "Va alaykum assalom! ENG-512 guruhidan Karimov Jasurni soat 15:30 dagi qo'shimcha darsga yo'naltirdim." }
          ];
        } else if (currStu) {
          GROUP_CHAT_HISTORY[state.activeChatId] = [
            { sender: currStu.name, senderId: currStu.id, role: "O'quvchi", roleCls: "rt-student", avatar: currStu.avatar, mine: false, date: "Bugun, 24-Oktyabr", time: "13:50", text: `Assalomu alaykum ustoz! Bugungi uy vazifasi va qoidalar bo'yicha mashqni qaytadan ko'rib chiqdim.` },
            { sender: state.teacherName, role: "Ustoz", roleCls: "rt-main", avatar: state.teacherAvatar, mine: true, date: "Bugun, 24-Oktyabr", time: "13:54", text: `Barakalla ${currStu.name.split(" ")[0]}! Darsda birgalikda tekshirib, +10 tanga qo'shib beraman.` }
          ];
        }
      }
      const msgs = GROUP_CHAT_HISTORY[state.activeChatId] || GROUP_CHAT_HISTORY["ENG-512"];
      const tgNamePalette = ["#38BDF8", "#34D399", "#F472B6", "#FBBF24", "#A78BFA", "#FB923C", "#2DD4BF"];
      const getSenderColor = (nameStr = "") => {
        let h = 0;
        for (let i = 0; i < nameStr.length; i++) h = (h * 31 + nameStr.charCodeAt(i)) >>> 0;
        return tgNamePalette[h % tgNamePalette.length];
      };
      const sendFormEl = document.getElementById("chatSendForm");
      if (sendFormEl) sendFormEl.style.visibility = state.chatSelectMode ? "hidden" : "visible";

      let lastRenderedDate = "";
      stream.innerHTML = msgs.map((m, idx) => {
        const msgDate = m.date || "Bugun, 24-Oktyabr";
        let dateDividerHtml = "";
        if (msgDate !== lastRenderedDate) {
          lastRenderedDate = msgDate;
          dateDividerHtml = `<div class="chat-date-pill-row"><span class="chat-date-pill">${msgDate}</span></div>`;
        }
        if (m.isSystem) {
          return `${dateDividerHtml}<div class="chat-date-pill-row"><span class="chat-system-pill">${m.text}</span></div>`;
        }
        const isSel = state.selectedMsgIndices.includes(idx);
        const sColor = getSenderColor(m.sender);
        const checkSvg = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:-2px;margin-left:2px;"><path d="M18 6 7 17l-5-5"/><path d="m22 10-7.5 7.5L13 16"/></svg>`;
        return `
          ${dateDividerHtml}
          <div class="chat-msg-row ${m.mine ? "mine" : ""} ${state.chatSelectMode ? "selectable-row" : ""} ${state.chatSelectMode && isSel ? "selected-row" : ""}" data-midx="${idx}">
            ${state.chatSelectMode ? `
              <span class="tg-select-circle ${isSel ? "checked" : ""}" data-midx="${idx}">
                <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
              </span>
            ` : ""}
            ${!m.mine ? `<img class="chat-msg-avatar js-bubble-avatar-click" data-sender="${m.sender}" src="${m.avatar || AVT[0]}" alt="${m.sender}" style="cursor:pointer;" title="${m.sender}">` : ""}
            <div class="chat-bubble-card js-msg-context-target ${m.mine ? "mine" : ""}" data-midx="${idx}" style="color:var(--custom-chat-text, inherit);cursor:${state.chatSelectMode ? "pointer" : "context-menu"};">
              ${m.replyTo ? `
              <div class="chat-bubble-reply-quote js-reply-quote-click" data-reply-sender="${m.replyTo.sender}" data-reply-text="${(m.replyTo.text || '').replace(/"/g, '&quot;')}" style="cursor:pointer;margin-bottom:5px;padding:3px 8px;border-left:2.5px solid #8774E1;font-size:12px;border-radius:3px;background:rgba(135,116,225,0.08);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;" title="Asl xabarga o'tish uchun bosing">
                <strong style="font-weight:700;color:#8774E1;display:block;">${m.replyTo.sender}</strong>
                <div style="opacity:0.85;overflow:hidden;text-overflow:ellipsis;">${m.replyTo.text}</div>
              </div>` : ""}
              ${!m.mine && currGrp ? `<div style="margin-bottom:2px;"><span style="font-size:13px;font-weight:600;color:${sColor};" class="bubble-sender-name">${m.sender}</span></div>` : ""}
              <div style="font-weight:400;">
                ${m.isVoice ? '<div class="chat-voice-msg"><button class="chat-voice-play-btn" type="button"><svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"/></svg></button><div class="chat-voice-waveform">' + Array.from({length:20},(_,i)=>'<div class="vw-bar'+(i<10?' played':'')+'" style="height:'+(4+Math.random()*18)+'px"></div>').join('') + '</div><div class="chat-voice-meta"><span class="chat-voice-duration">'+m.voiceDuration+' \u2022</span><button class="chat-voice-to-text-btn" type="button" title="Matnga aylantirish">\u2192A</button></div></div>' : m.isPhoto ? '<img class="chat-photo-msg" src="'+m.photoSrc+'" alt="Rasm" onclick="window.open(this.src)">' : m.isDoc ? '<div class="chat-doc-msg"><div class="chat-doc-icon">'+m.docExt+'</div><div class="chat-doc-meta"><div class="chat-doc-name">'+m.docName+'</div><div class="chat-doc-size">'+m.docSize+'</div></div></div>' : '<span>'+m.text+'</span>'}
                <span class="bubble-meta-float">${m.edited ? "tahrirlandi • " : ""}${m.time}${m.mine ? checkSvg : ""}</span>
              </div>
              ${m.reaction ? `
                <div class="chat-msg-reactions-wrap">
                  <div class="chat-msg-reaction-pill ${m.reaction.isMine ? "mine" : ""}" data-midx="${idx}" title="${m.reaction.user || 'Foydalanuvchi'}">
                    <span class="react-emoji">${m.reaction.emoji}</span>
                    <img class="react-avatar" src="${m.reaction.avatar || state.teacherAvatar}" alt="Reaksiya">
                  </div>
                </div>
              ` : ""}
            </div>
          </div>`;
      }).join("");
      stream.scrollTop = stream.scrollHeight;

      // 1 VA 2-RASM: TANLASH REJIMIDA QATORNING ISTALGAN JOYI YOKI XABAR BOSILGANDA TANLANADI / BEKOR QILINADI
      if (state.chatSelectMode) {
        stream.querySelectorAll(".chat-msg-row.selectable-row").forEach(rowEl => {
          rowEl.addEventListener("click", ev => {
            ev.preventDefault();
            ev.stopPropagation();
            const i = Number(rowEl.dataset.midx);
            if (state.selectedMsgIndices.includes(i)) {
              state.selectedMsgIndices = state.selectedMsgIndices.filter(x => x !== i);
            } else {
              state.selectedMsgIndices.push(i);
            }
            const nowSelected = state.selectedMsgIndices.includes(i);
            rowEl.classList.toggle("selected-row", nowSelected);
            const circ = rowEl.querySelector(".tg-select-circle");
            if (circ) circ.classList.toggle("checked", nowSelected);
            if (selCntTxt) selCntTxt.textContent = `${state.selectedMsgIndices.length} ta xabar tanlandi`;
          });
        });
      }

      const ctxMenu = document.getElementById("chatMsgContextMenu");
      const openCtxAt = (idx, cx, cy) => {
        state.contextMsgIndex = idx;
        window._bissContextMsgIndex = idx;
        document.getElementById("chatItemContextMenu")?.classList.remove("open");
        // Remove previous highlight
        document.querySelectorAll(".chat-msg-row.ctx-highlighted").forEach(r => r.classList.remove("ctx-highlighted"));
        // Add highlight to current message row
        const msgRow = document.querySelector('.chat-msg-row[data-midx="'+idx+'"]');
        if (msgRow) msgRow.classList.add("ctx-highlighted");
        if (!ctxMenu) return;
        ctxMenu.classList.add("open");
        ctxMenu.style.left = `${Math.min(window.innerWidth - 260, Math.max(16, cx - 40))}px`;
        ctxMenu.style.top = `${Math.min(window.innerHeight - 340, Math.max(20, cy - 80))}px`;
      };
      stream.querySelectorAll(".js-msg-context-target").forEach(bub => {
        const idx = Number(bub.dataset.midx);
        bub.addEventListener("contextmenu", ev => { ev.preventDefault(); ev.stopPropagation(); openCtxAt(idx, ev.clientX, ev.clientY); });
        let pressTimer = null;
        bub.addEventListener("touchstart", ev => { const t = ev.touches[0]; pressTimer = setTimeout(() => openCtxAt(idx, t.clientX, t.clientY), 500); });
        bub.addEventListener("touchend", () => clearTimeout(pressTimer));
      });

      stream.querySelectorAll(".js-bubble-avatar-click").forEach(img => {
        img.addEventListener("click", () => {
          const sName = img.dataset.sender;
          const foundStu = allStus.find(x => x.name === sName);
          if (foundStu) {
            state.msgTabType = "direct";
            state.activeChatId = foundStu.id;
            state.chatMembersOpen = false;
            document.querySelectorAll("#msgTypeSwitch .day-pill-btn").forEach(x => x.classList.toggle("active", x.dataset.mtype === "direct"));
            renderMessagesScreen();
          }
        });
      });
    }

    if (fullProf && state.chatMembersOpen) {
      const isGrp = !!currGrp;
      const pName = currGrp ? currGrp.name : (currStu ? currStu.name : (currStf ? currStf.name : state.activeChatId));
      const pSub = currGrp ? `${totalCnt} a'zo • ${onlineCnt} nafar onlayn` : (currStu ? currStu.lastSeen : (currStf ? currStf.lastSeen : "Hozir onlayn"));
      const pAv = currGrp ? (GROUP_PHOTOS_MAP[currGrp.id] || AVT[0]) : (currStu ? currStu.avatar : (currStf ? currStf.avatar : AVT[0]));
      if (!isGrp && state.chatProfileTab === "members") state.chatProfileTab = "media";

      const allMembers = isGrp ? [
        { id: "TEACHER-MAIN", name: state.teacherName, roleLabel: "Ustoz", online: true, lastSeen: "Hozir onlayn", avatar: state.teacherAvatar, isStaff: true },
        { id: "STF-2", name: "Sardorbek Nurmatov", roleLabel: "Admin", online: true, lastSeen: "Hozir onlayn", avatar: AVT[3], isStaff: true },
        ...roster.map(r => ({ ...r, roleLabel: "O'quvchi" }))
      ] : [];

      let tabBodyHtml = "";
      if (state.chatProfileTab === "members" && isGrp) {
        tabBodyHtml = `<div style="max-width:640px;margin:0 auto;padding:16px;">` + allMembers.map(m => `
          <div class="member-row-card js-fullprof-member" data-mid="${m.id}" data-isstaff="${m.isStaff ? "1" : "0"}" style="cursor:pointer;">
            <div style="display:flex;align-items:center;gap:12px;min-width:0;flex:1;">
              <div class="chat-avatar-circle" style="width:42px;height:42px;"><img src="${m.avatar}" alt="${m.name}">${m.online ? `<span class="chat-online-dot"></span>` : ""}</div>
              <div style="min-width:0;flex:1;">
                <div style="font-size:13.5px;font-weight:800;">${m.name}</div>
                <div style="font-size:11.5px;font-weight:600;color:${m.online ? "#10B981" : "#64748B"};">${m.lastSeen}</div>
              </div>
            </div>
            <span class="role-tag ${m.roleLabel === "O'quvchi" ? "rt-student" : "rt-main"}">${m.roleLabel}</span>
          </div>`).join("") + `</div>`;
      } else {
        const filterType = state.chatProfileTab === "media" ? "photo" : (state.chatProfileTab === "files" ? "file" : (state.chatProfileTab === "links" ? "link" : "voice"));
        const items = state.chatSharedMedia.filter(x => x.type === filterType);
        tabBodyHtml = `<div style="max-width:640px;margin:0 auto;padding:16px;">
          <div style="display:flex;justify-content:flex-end;margin-bottom:12px;">
            <button type="button" class="btn btn-indigo btn-sm" id="btnUploadSharedMediaTab">
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
              <span>Yangi rasm / fayl yuklash</span>
            </button>
          </div>
          ${filterType === "photo" ? `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:12px;">` + items.map(it => `
            <div class="member-row-card js-preview-square-img" data-img="${it.url}" data-title="${it.title}" style="flex-direction:column;padding:8px;cursor:pointer;">
              <img src="${it.url}" style="width:100%;height:120px;object-fit:cover;border-radius:10px;">
              <div style="font-size:11.5px;font-weight:700;margin-top:6px;width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${it.title}</div>
            </div>`).join("") + `</div>` : items.map(it => `
            <div class="member-row-card"><div><div style="font-weight:800;font-size:13px;">${it.title}</div><div style="font-size:11px;opacity:0.7;">${it.size || it.url || ""} • ${it.date}</div></div></div>`).join("")}
        </div>`;
      }

      fullProf.innerHTML = `
        <div style="padding:14px 20px;border-bottom:1px solid rgba(148,163,184,0.2);display:flex;align-items:center;justify-content:space-between;">
          <button type="button" class="chat-header-action-btn" id="btnBackFromFullProfile">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>
            <span>Orqaga qaytish</span>
          </button>
          <strong style="font-size:15px;">${isGrp ? "Guruh Ma'lumotlari" : "Profil Ma'lumotlari"}</strong>
          <div style="width:90px;"></div>
        </div>
        <div style="text-align:center;padding:22px 16px 14px;">
          <div class="chat-avatar-circle" id="fullProfileMainAvatarClick" style="width:90px;height:90px;margin:0 auto 10px;cursor:pointer;border:3px solid #4F46E5;" title="${isGrp ? "Rasm yuklash uchun bosing" : "Kattalashtirib ko'rish uchun bosing"}">
            <img src="${pAv}" alt="${pName}">
          </div>
          <div style="font-size:18px;font-weight:800;">${pName}</div>
          <div style="font-size:12.5px;color:#10B981;font-weight:700;margin-top:4px;">${pSub}</div>
        </div>
        <div class="profile-media-tabs" id="fullProfileTabsBar">
          ${isGrp ? `<button type="button" class="profile-tab-btn ${state.chatProfileTab === "members" ? "active" : ""}" data-ptab="members">A'zolar (${allMembers.length})</button>` : ""}
          <button type="button" class="profile-tab-btn ${state.chatProfileTab === "media" ? "active" : ""}" data-ptab="media">Media</button>
          <button type="button" class="profile-tab-btn ${state.chatProfileTab === "files" ? "active" : ""}" data-ptab="files">Fayllar</button>
          <button type="button" class="profile-tab-btn ${state.chatProfileTab === "links" ? "active" : ""}" data-ptab="links">Havolalar</button>
          <button type="button" class="profile-tab-btn ${state.chatProfileTab === "voice" ? "active" : ""}" data-ptab="voice">Ovozli va Saqlangan</button>
        </div>
        <div style="flex:1;overflow-y:auto;">${tabBodyHtml}</div>
      `;

      document.getElementById("btnBackFromFullProfile")?.addEventListener("click", () => {
        state.chatMembersOpen = false;
        renderMessagesStreamAndRightPanel();
      });

      document.getElementById("fullProfileMainAvatarClick")?.addEventListener("click", () => {
        if (isGrp) {
          document.getElementById("groupPhotoUploadInput")?.click();
        } else {
          openModal(`${pName} — Profil Rasmi`, `
            <div style="text-align:center;padding:10px;">
              <img src="${pAv}" alt="${pName}" style="width:320px;height:320px;max-width:100%;object-fit:cover;border-radius:18px;box-shadow:0 16px 38px rgba(15,23,42,0.22);margin:0 auto;">
              <div style="font-weight:800;font-size:16px;margin-top:12px;">${pName}</div>
              <div style="font-size:12.5px;color:#10B981;font-weight:700;margin-top:4px;">${pSub}</div>
            </div>
          `);
        }
      });

      fullProf.querySelectorAll(".profile-tab-btn").forEach(tb => {
        tb.addEventListener("click", () => {
          state.chatProfileTab = tb.dataset.ptab;
          renderMessagesStreamAndRightPanel();
        });
      });

      fullProf.querySelectorAll(".js-fullprof-member").forEach(row => {
        row.addEventListener("click", () => {
          const mid = row.dataset.mid;
          if (mid === "TEACHER-MAIN") return;
          state.chatMembersOpen = false;
          state.msgTabType = row.dataset.isstaff === "1" ? "staff" : "direct";
          state.activeChatId = mid;
          document.querySelectorAll("#msgTypeSwitch .day-pill-btn").forEach(x => x.classList.toggle("active", x.dataset.mtype === state.msgTabType));
          renderMessagesScreen();
        });
      });

      document.getElementById("btnUploadSharedMediaTab")?.addEventListener("click", () => {
        document.getElementById("chatShareMediaInput")?.click();
      });

      fullProf.querySelectorAll(".js-preview-square-img").forEach(card => {
        card.addEventListener("click", () => {
          openModal(card.dataset.title || "Media", `<div style="text-align:center;"><img src="${card.dataset.img}" style="max-width:100%;max-height:70vh;border-radius:16px;"></div>`);
        });
      });
    }
  }

  // CHAP PANEL ICHIDA SILLIQ OCHILADIGAN SOZLAMALAR BO'LIMI (TEPASIDA <- ORQAGA STRELKASI BILAN, EKRANDA MODAL CHIQMAYDI!)
  function openChatSettingsModal() {
    state.chatLeftPaneMode = "settings";
    const listWrap = document.getElementById("leftPanelListContainer");
    const subView = document.getElementById("leftPanelSubView");
    if (!subView) return;
    if (listWrap) listWrap.style.display = "none";
    subView.classList.add("open");

    subView.innerHTML = `
      <div class="left-subview-header">
        <button type="button" class="left-back-arrow-btn" id="btnBackFromLeftSettings" title="Chatlar ro'yxatiga qaytish">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>
        </button>
        <strong style="font-size:15px;font-weight:800;">Sozlamalar</strong>
      </div>
      <div style="padding:14px;display:flex;flex-direction:column;gap:14px;">
        <div style="padding:13px;border-radius:14px;background:rgba(15,23,42,0.45);border:1px solid rgba(148,163,184,0.18);">
          <div class="settings-card-label">Settings</div>
          <div style="margin-bottom:8px;">
            <div style="font-size:12.5px;font-weight:700;margin-bottom:6px;">Message Text Size</div>
            <div class="settings-slider-row">
              <span style="font-size:11px;opacity:0.6;">12</span>
              <input type="range" id="msgTextSizeSlider" min="12" max="20" value="16" step="1">
              <span class="size-val" id="msgTextSizeVal">16</span>
              <span style="font-size:11px;opacity:0.6;">20</span>
            </div>
          </div>
          <div class="settings-action-row" id="chatWallpaperRow">
            <div class="settings-action-icon" style="background:rgba(245,158,11,0.2);color:#F59E0B;">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/></svg>
            </div>
            <div class="settings-action-text"><div class="settings-action-title">Chat Wallpaper</div><div class="settings-action-sub">Orqa fon naqshini almashtirish</div></div>
          </div>
          <div class="settings-action-row" id="powerSavingRow">
            <div class="settings-action-icon" style="background:rgba(135,116,225,0.2);color:#8774E1;">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z"/></svg>
            </div>
            <div class="settings-action-text"><div class="settings-action-title">Power Saving Mode</div><div class="settings-action-sub">Animatsiyalarni o\u2019chirish</div></div>
            <div class="settings-toggle" id="powerSavingToggle"></div>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
            <button type="button" id="modalChatThemeSlate" style="padding:9px 10px;border-radius:10px;font-size:12px;font-weight:700;cursor:pointer;border:1px solid ${state.chatTheme === "slate" ? "#6366F1" : "rgba(148,163,184,0.22)"};background:${state.chatTheme === "slate" ? "#6366F1" : "transparent"};color:${state.chatTheme === "slate" ? "#FFFFFF" : "inherit"};">Tungi rejim</button>
            <button type="button" id="modalChatThemeDay" style="padding:9px 10px;border-radius:10px;font-size:12px;font-weight:700;cursor:pointer;border:1px solid ${state.chatTheme === "day" ? "#6366F1" : "rgba(148,163,184,0.22)"};background:${state.chatTheme === "day" ? "#6366F1" : "transparent"};color:${state.chatTheme === "day" ? "#FFFFFF" : "inherit"};">Yorug' rejim</button>
          </div>
        </div>
        <div style="padding:13px;border-radius:14px;background:rgba(15,23,42,0.45);border:1px solid rgba(148,163,184,0.18);">
          <div class="settings-card-label">Color Theme</div>
          <div class="theme-cards-scroll">
            <div class="theme-mini-card selected" data-theme-mode="night"><div class="theme-mini-card-bg" style="background:#0F0F0F;"><div class="theme-mini-bubble-in"></div><div class="theme-mini-bubble-out" style="background:#766AC8;"></div></div><div class="theme-mini-label">Tun</div></div>
            <div class="theme-mini-card" data-theme-mode="day"><div class="theme-mini-card-bg" style="background:#A7C8B8;"><div class="theme-mini-bubble-in"></div><div class="theme-mini-bubble-out" style="background:#CBEDCC;"></div></div><div class="theme-mini-label">Kun</div></div>
            <div class="theme-mini-card" data-theme-mode="classic"><div class="theme-mini-card-bg" style="background:#EEF2F7;"><div class="theme-mini-bubble-in"></div><div class="theme-mini-bubble-out" style="background:#3390EC;"></div></div><div class="theme-mini-label">Klassik</div></div>
            <div class="theme-mini-card" data-theme-mode="dark"><div class="theme-mini-card-bg" style="background:#1E293B;"><div class="theme-mini-bubble-in"></div><div class="theme-mini-bubble-out" style="background:#6366F1;"></div></div><div class="theme-mini-label">Qora</div></div>
          </div>
          <div class="theme-radio-group" style="margin-top:10px;">
            <button type="button" class="theme-radio-btn" data-theme-mode="classic">Classic</button>
            <button type="button" class="theme-radio-btn active" data-theme-mode="night">Night</button>
            <button type="button" class="theme-radio-btn" data-theme-mode="day">Day</button>
            <button type="button" class="theme-radio-btn" data-theme-mode="dark">Dark</button>
            <button type="button" class="theme-radio-btn" data-theme-mode="system">System</button>
          </div>
          <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:6px;">
            <button type="button" class="js-chat-fontsize" data-fsize="12px" style="padding:8px 0;border-radius:9px;font-size:12px;font-weight:700;border:1px solid rgba(148,163,184,0.25);background:transparent;color:inherit;cursor:pointer;">12px</button>
            <button type="button" class="js-chat-fontsize" data-fsize="13.5px" style="padding:8px 0;border-radius:9px;font-size:12px;font-weight:700;border:1px solid #6366F1;background:#6366F1;color:#FFFFFF;cursor:pointer;">14px</button>
            <button type="button" class="js-chat-fontsize" data-fsize="15.5px" style="padding:8px 0;border-radius:9px;font-size:12px;font-weight:700;border:1px solid rgba(148,163,184,0.25);background:transparent;color:inherit;cursor:pointer;">16px</button>
            <button type="button" class="js-chat-fontsize" data-fsize="17.5px" style="padding:8px 0;border-radius:9px;font-size:12px;font-weight:700;border:1px solid rgba(148,163,184,0.25);background:transparent;color:inherit;cursor:pointer;">18px</button>
          </div>
        </div>
        <div style="padding:13px;border-radius:14px;background:rgba(15,23,42,0.45);border:1px solid rgba(148,163,184,0.18);">
          <div style="font-size:12px;font-weight:800;color:#818CF8;margin-bottom:9px;">3. Ranglar palitrasi</div>
          <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:10px;">
            <label style="display:flex;flex-direction:column;gap:4px;font-size:11px;font-weight:700;cursor:pointer;"><span>Orqa fon</span><input type="color" id="modalChatBgColor" value="#0F131D" style="width:100%;height:32px;border-radius:8px;border:1px solid rgba(148,163,184,0.3);background:transparent;cursor:pointer;"></label>
            <label style="display:flex;flex-direction:column;gap:4px;font-size:11px;font-weight:700;cursor:pointer;"><span>Xabar qutisi</span><input type="color" id="modalChatBubbleColor" value="#6366F1" style="width:100%;height:32px;border-radius:8px;border:1px solid rgba(148,163,184,0.3);background:transparent;cursor:pointer;"></label>
            <label style="display:flex;flex-direction:column;gap:4px;font-size:11px;font-weight:700;cursor:pointer;"><span>Matn rangi</span><input type="color" id="modalChatTextColor" value="#F8FAFC" style="width:100%;height:32px;border-radius:8px;border:1px solid rgba(148,163,184,0.3);background:transparent;cursor:pointer;"></label>
          </div>
          <button type="button" id="modalResetChatStyle" style="width:100%;padding:9px;border-radius:10px;border:1px solid rgba(148,163,184,0.28);background:rgba(255,255,255,0.06);color:inherit;font-size:12px;font-weight:700;cursor:pointer;">Standart holatga qaytarish</button>
        </div>
      </div>
    `;
    document.getElementById("btnBackFromLeftSettings")?.addEventListener("click", closeLeftPanelSubView);
    const shell = document.getElementById("qimmatChatShell");
    const streamEl = document.getElementById("chatMessagesStream");
    document.getElementById("modalChatThemeDay")?.addEventListener("click", () => {
      state.chatTheme = "day";
      shell?.classList.add("theme-chat-day");
      shell?.classList.remove("theme-chat-slate");
      saveNavState();
      openChatSettingsModal();
    });
    document.getElementById("modalChatThemeSlate")?.addEventListener("click", () => {
      state.chatTheme = "slate";
      shell?.classList.remove("theme-chat-day");
      shell?.classList.add("theme-chat-slate");
      saveNavState();
      openChatSettingsModal();
    });
    document.querySelectorAll(".js-chat-fontsize").forEach(b => {
      b.addEventListener("click", () => {
        shell?.style.setProperty("--chat-font-size", b.dataset.fsize);
        showToast(`Yozuv kattaligi ${b.dataset.fsize} ga o'zgartirildi`);
      });
    });
    // MSG TEXT SIZE SLIDER (6-RASM)
    const sizeSlider = document.getElementById("msgTextSizeSlider");
    const sizeVal = document.getElementById("msgTextSizeVal");
    if (sizeSlider) {
      sizeSlider.addEventListener("input", () => {
        const px = sizeSlider.value + "px";
        shell?.style.setProperty("--chat-font-size", px);
        if (sizeVal) sizeVal.textContent = sizeSlider.value;
        renderMessagesStreamAndRightPanel();
      });
    }
    // POWER SAVING TOGGLE
    document.getElementById("powerSavingToggle")?.addEventListener("click", function() {
      this.classList.toggle("on");
      const isOn = this.classList.contains("on");
      document.body.classList.toggle("power-saving", isOn);
      showToast(isOn ? "Power Saving Mode yoqildi" : "Power Saving Mode o'chirildi");
    });
    document.getElementById("modalChatBgColor")?.addEventListener("input", e => {
      shell?.style.setProperty("--custom-chat-bg", e.target.value);
      if (streamEl) streamEl.style.backgroundColor = e.target.value;
    });
    document.getElementById("modalChatBubbleColor")?.addEventListener("input", e => {
      shell?.style.setProperty("--custom-chat-bubble", e.target.value);
      document.querySelectorAll(".chat-bubble-card.mine").forEach(el => { el.style.background = e.target.value; });
    });
    document.getElementById("modalChatTextColor")?.addEventListener("input", e => {
      shell?.style.setProperty("--custom-chat-text", e.target.value);
      renderMessagesStreamAndRightPanel();
    });
    document.getElementById("modalResetChatStyle")?.addEventListener("click", () => {
      shell?.style.removeProperty("--custom-chat-bg");
      shell?.style.removeProperty("--custom-chat-bubble");
      shell?.style.removeProperty("--custom-chat-text");
      shell?.style.setProperty("--chat-font-size", "13.5px");
      if (streamEl) streamEl.style.backgroundColor = "";
      renderMessagesStreamAndRightPanel();
      showToast("Chat ko'rinishi standart holatga qaytarildi");
    });
  }

  // 6-RASM TUZATISHI: BO'LIMNI TAHRIRLASH HAM CHAP PANEL ICHIDA SILLIQ OCHILADI (TEPASIDA <- ORQAGA TUGMASI BILAN)
  function openEditFolderModal() {
    state.chatLeftPaneMode = "edit_folder";
    const listWrap = document.getElementById("leftPanelListContainer");
    const subView = document.getElementById("leftPanelSubView");
    if (!subView) return;
    if (listWrap) listWrap.style.display = "none";
    subView.classList.add("open");

    const fKey = state.msgTabType;
    const fObj = state.chatFolders[fKey];
    const items = fKey === "channels"
      ? GROUPS.map(g => ({ id: g.id, name: g.name, sub: g.time, avatar: GROUP_PHOTOS_MAP[g.id] }))
      : (fKey === "staff"
        ? CENTER_STAFF_LIST.map(s => ({ id: s.id, name: s.name, sub: s.role, avatar: s.avatar }))
        : getAllChatStudents().map(s => ({ id: s.id, name: s.name, sub: s.group, avatar: s.avatar })));

    subView.innerHTML = `
      <div class="left-subview-header">
        <button type="button" class="left-back-arrow-btn" id="btnBackFromLeftEditFolder" title="Chatlar ro'yxatiga qaytish">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>
        </button>
        <strong style="font-size:16px;font-weight:700;">Bo'limni tahrirlash</strong>
      </div>
      <div style="padding:16px 14px;display:flex;flex-direction:column;gap:16px;">
        <div style="display:flex;justify-content:center;padding:6px 0;">
          <div style="width:68px;height:68px;border-radius:20px;background:rgba(135,116,225,0.16);display:flex;align-items:center;justify-content:center;color:#8774E1;">
            <svg viewBox="0 0 24 24" width="36" height="36" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/></svg>
          </div>
        </div>
        <div style="position:relative;">
          <label style="font-size:11.5px;font-weight:600;color:#8774E1;display:block;margin-bottom:6px;padding-left:4px;">Bo'lim nomi</label>
          <div style="position:relative;display:flex;align-items:center;">
            <input type="text" id="editFolderNameInput" value="${fObj.name}" style="width:100%;padding:11px 38px 11px 14px;border-radius:12px;background:rgba(15,23,42,0.55);border:1.5px solid rgba(135,116,225,0.45);color:inherit;font-size:14.5px;font-weight:500;outline:none;">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#94A3B8" stroke-width="2" style="position:absolute;right:12px;pointer-events:none;"><path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/></svg>
          </div>
        </div>
        <div>
          <div style="font-size:12px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:#8774E1;margin-bottom:8px;padding-left:4px;">Qo'shilgan chatlar</div>
          <input type="text" id="folderStudentsSearchInput" placeholder="Chat yoki o'quvchini qidiring..." style="width:100%;padding:9px 12px;margin-bottom:10px;border-radius:10px;background:rgba(15,23,42,0.5);border:1px solid rgba(148,163,184,0.22);color:inherit;font-size:13px;outline:none;">
          <div id="folderCheckboxListWrap" style="display:flex;flex-direction:column;gap:4px;max-height:320px;overflow-y:auto;">
            ${items.map(it => {
              const isEx = fObj.excluded.includes(it.id);
              return `
                <label class="js-folder-row-label" data-search="${it.name.toLowerCase()}" style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 10px;border-radius:12px;background:transparent;cursor:pointer;transition:background 0.14s ease;">
                  <div style="display:flex;align-items:center;gap:11px;min-width:0;flex:1;">
                    <img src="${it.avatar || AVT[0]}" style="width:38px;height:38px;border-radius:50%;object-fit:cover;flex-shrink:0;">
                    <div style="min-width:0;flex:1;">
                      <div style="font-size:14px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${it.name}</div>
                      <div style="font-size:12px;opacity:0.6;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${it.sub || ""}</div>
                    </div>
                  </div>
                  <input type="checkbox" class="js-folder-item-chk" value="${it.id}" ${!isEx ? "checked" : ""} style="width:17px;height:17px;accent-color:#8774E1;cursor:pointer;flex-shrink:0;">
                </label>
              `;
            }).join("")}
          </div>
        </div>
        <button type="button" id="btnSaveFolderConfig" style="width:100%;padding:11px;border-radius:12px;background:#8774E1;color:#FFFFFF;font-weight:600;font-size:14px;cursor:pointer;box-shadow:0 6px 16px rgba(135,116,225,0.3);">Saqlash</button>
      </div>
    `;

    document.getElementById("btnBackFromLeftEditFolder")?.addEventListener("click", closeLeftPanelSubView);
    document.getElementById("folderStudentsSearchInput")?.addEventListener("input", e => {
      const sq = e.target.value.trim().toLowerCase();
      subView.querySelectorAll(".js-folder-row-label").forEach(lbl => {
        lbl.style.display = (!sq || lbl.dataset.search.includes(sq)) ? "flex" : "none";
      });
    });
    document.getElementById("btnSaveFolderConfig")?.addEventListener("click", () => {
      const newName = document.getElementById("editFolderNameInput")?.value.trim();
      if (newName) fObj.name = newName;
      const excluded = [];
      subView.querySelectorAll(".js-folder-item-chk").forEach(chk => {
        if (!chk.checked) excluded.push(chk.value);
      });
      fObj.excluded = excluded;
      closeLeftPanelSubView();
      showToast(`«${fObj.name}» bo'limi yangilandi`);
    });
  }

  // --- SCREEN 7: USTOZLAR REYTINGI ---
  const RANK_LIST = [
    { rank: 1, name: "Dilshod Rakhimov", role: "IELTS 8.5 • Katta ustoz", students: 96, score: 98, avatar: "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=120&auto=format&fit=crop&q=80", m1: 98, m2: 99, m3: 97, m4: 98 },
    { rank: 2, name: "Javohir Abdurasulov", role: "IELTS 8.5 • CELTA • T-101", students: 92, score: 96, isMe: true, avatar: "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=120&auto=format&fit=crop&q=80", m1: 96, m2: 97, m3: 95, m4: 96 },
    { rank: 3, name: "Nodira Xoliqova", role: "IELTS 8.0 • General English", students: 88, score: 94, avatar: "https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?w=120&auto=format&fit=crop&q=80", m1: 94, m2: 95, m3: 93, m4: 94 },
    { rank: 4, name: "Sherzod Aliyev", role: "IELTS 8.0 • Academic Writing", students: 82, score: 91, avatar: "https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?w=120&auto=format&fit=crop&q=80", m1: 91, m2: 92, m3: 90, m4: 91 },
    { rank: 5, name: "Malika Ahmedova", role: "IELTS 7.5 • Yordamchi ustoz", students: 74, score: 89, avatar: "https://images.unsplash.com/photo-1544005313-94ddf0286df2?w=120&auto=format&fit=crop&q=80", m1: 89, m2: 90, m3: 88, m4: 89 }
  ];

  function renderRankingScreen() {
    const pod = document.getElementById("rankingPodiumContainer");
    if (pod) {
      const top3 = [RANK_LIST[1], RANK_LIST[0], RANK_LIST[2]];
      pod.innerHTML = top3.map(t => `
        <div class="podium-box ${t.rank === 1 ? "podium-1st" : ""}" data-rname="${t.name}" style="cursor:pointer;">
          <div style="font-size:12px;font-weight:800;color:#FBBF24;margin-bottom:6px;">${t.rank}-O'RIN</div>
          <img src="${t.isMe ? state.teacherAvatar : t.avatar}" alt="${t.name}">
          <div style="font-size:16px;font-weight:800;">${t.isMe ? state.teacherName + " (Siz)" : t.name}</div>
          <div style="font-size:12px;opacity:0.85;margin:4px 0 8px;">${t.role}</div>
          <span class="fin-capsule fin-paid" style="font-size:14px;padding:5px 14px;">Natija: ${t.score}%</span>
        </div>
      `).join("");
      pod.querySelectorAll(".podium-box").forEach(el => {
        el.addEventListener("click", () => openTeacherMetricsModal(el.dataset.rname));
      });
    }

    const tbody = document.getElementById("rankingTableBody");
    if (tbody) {
      tbody.innerHTML = RANK_LIST.map(t => `
        <tr style="cursor:pointer;${t.isMe ? "background:var(--indigo-50);" : ""}" class="js-rank-row" data-rname="${t.name}">
          <td><strong>#${t.rank}</strong></td>
          <td>
            <div style="display:flex;align-items:center;gap:10px;">
              <img src="${t.isMe ? state.teacherAvatar : t.avatar}" style="width:38px;height:38px;border-radius:10px;object-fit:cover;">
              <strong>${t.isMe ? state.teacherName + " (Siz)" : t.name}</strong>
            </div>
          </td>
          <td>${t.role}</td>
          <td>${t.students} nafar faol o'quvchi</td>
          <td><span class="fin-capsule fin-paid" style="font-size:13px;">${t.score}% ▲</span></td>
        </tr>
      `).join("");
      tbody.querySelectorAll(".js-rank-row").forEach(r => {
        r.addEventListener("click", () => openTeacherMetricsModal(r.dataset.rname));
      });
    }
  }

  function openTeacherMetricsModal(rname) {
    const t = RANK_LIST.find(x => x.name === rname) || RANK_LIST[1];
    openModal(`${t.name} — 4 ta Yo'nalish Ko'rsatkichi (${t.score}%)`, `
      <div class="skill-bars-list">
        <div><div class="skill-bar-top"><span>1. O'quvchilarning imtihon va o'zlashtirish o'sishi</span><strong>${t.m1}%</strong></div><div class="skill-bar-track"><div class="skill-bar-fill" style="width:${t.m1}%;background:#059669;"></div></div></div>
        <div><div class="skill-bar-top"><span>2. O'quvchilarni guruhda saqlab qolish ko'rsatkichi</span><strong>${t.m2}%</strong></div><div class="skill-bar-track"><div class="skill-bar-fill" style="width:${t.m2}%;background:#059669;"></div></div></div>
        <div><div class="skill-bar-top"><span>3. Uyga vazifalarning vaqtida bajarilishi</span><strong>${t.m3}%</strong></div><div class="skill-bar-track"><div class="skill-bar-fill" style="width:${t.m3}%;background:#3730A3;"></div></div></div>
        <div><div class="skill-bar-top"><span>4. Dars va davomat intizomi</span><strong>${t.m4}%</strong></div><div class="skill-bar-track"><div class="skill-bar-fill" style="width:${t.m4}%;background:#059669;"></div></div></div>
      </div>
    `);
  }

  // TO'LIQ SHAXSIY KABINET (ASOSIY EKRANDA 2 USTUNLI FULL-PAGE KO'RINISH + PREMIUM BANK KARTASI)
  function renderTeacherCabinetScreen() {
    const box = document.getElementById("teacherCabinetFullContent");
    if (!box) return;

    let totalPaid = 0;
    GROUPS.forEach(g => { totalPaid += g.paidCount * g.price; });
    const myShare = Math.round(totalPaid * (state.teacherSharePct / 100));

    box.innerHTML = `
      <div class="cabinet-grid-2">
        <div class="card-box" style="display:flex;flex-direction:column;gap:18px;">
          <div style="display:flex;align-items:center;gap:18px;">
            <div class="cabinet-avatar-wrap">
              <img src="${state.teacherAvatar}" id="cabinetPreviewAvatar" alt="${state.teacherName}">
              <button type="button" class="cabinet-cam-btn" id="btnTriggerFileUpload" title="Profil rasmini yangilash">
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>
              </button>
            </div>
            <div>
              <div style="font-size:20px;font-weight:800;color:#0F172A;">${state.teacherName}</div>
              <div class="page-subtitle" style="margin-top:2px;">${state.teacherRole}</div>
              <div style="font-size:12px;color:#4338CA;font-weight:700;margin-top:4px;">${state.teacherBranch} • ID: T-101</div>
            </div>
          </div>

          <div style="display:flex;flex-wrap:wrap;gap:8px;padding-top:4px;border-top:1px solid #E2E8F0;">
            <span class="fin-capsule" style="background:#EEF2FF !important;color:#4338CA !important;border:1px solid #C7D2FE !important;">IELTS Academic 8.5</span>
            <span class="fin-capsule" style="background:#ECFDF5 !important;color:#059669 !important;border:1px solid #A7F3D0 !important;">Cambridge CELTA Pass A</span>
            <span class="fin-capsule" style="background:#FFFBEB !important;color:#B45309 !important;border:1px solid #FDE68A !important;">A-Liga Katta Ustoz (#2)</span>
          </div>

          <div>
            <div style="font-weight:800;font-size:14px;color:#0F172A;margin-bottom:8px;">🔒 Markaz Ma'muriyati (Admin) Tomonidan Belgilangan Ma'lumotlar</div>
            <div class="page-subtitle" style="margin-bottom:10px;">Ushbu kasbiy va tarif ko'rsatkichlari faqat O'quv bo'limi hamda Moliya admini tomonidan o'zgartiriladi:</div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:16px;">
              <div style="padding:10px 12px;border-radius:10px;background:#F8FAFC;border:1px solid #E2E8F0;">
                <div class="page-subtitle">Daraja va Toifa 🔒</div>
                <div style="font-weight:800;color:#0F172A;margin-top:2px;">Katta Ustoz (Senior • A-Liga)</div>
              </div>
              <div style="padding:10px 12px;border-radius:10px;background:#F8FAFC;border:1px solid #E2E8F0;">
                <div class="page-subtitle">Tasdiqlangan Sertifikat 🔒</div>
                <div style="font-weight:800;color:#4338CA;margin-top:2px;">IELTS 8.5 • CELTA Pass A</div>
              </div>
              <div style="padding:10px 12px;border-radius:10px;background:#F8FAFC;border:1px solid #E2E8F0;">
                <div class="page-subtitle">Biriktirilgan Filial va Xona 🔒</div>
                <div style="font-weight:800;color:#0F172A;margin-top:2px;">${state.teacherBranch} (3-xona)</div>
              </div>
              <div style="padding:10px 12px;border-radius:10px;background:#F8FAFC;border:1px solid #E2E8F0;">
                <div class="page-subtitle">Oylik Ulush Tarifi 🔒</div>
                <div style="font-weight:800;color:#059669;margin-top:2px;">${formatSharePct()} (50% baza + 2% KPI)</div>
              </div>
              <div style="padding:10px 12px;border-radius:10px;background:#F8FAFC;border:1px solid #E2E8F0;">
                <div class="page-subtitle">Mehnat Shartnomasi va Staj 🔒</div>
                <div style="font-weight:800;color:#0F172A;margin-top:2px;">#BIS-101 • 3 yil 4 oy</div>
              </div>
              <div style="padding:10px 12px;border-radius:10px;background:#F8FAFC;border:1px solid #E2E8F0;">
                <div class="page-subtitle">Joriy KPI Reytingi 🔒</div>
                <div style="font-weight:800;color:#B45309;margin-top:2px;">96.4% (Markazda 2-o'rin)</div>
              </div>
            </div>

            <div style="font-weight:800;font-size:14px;color:#0F172A;margin-bottom:10px;">✏️ Ustoz O'zi Boshqaradigan Aloqa Ma'lumotlari</div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
              <div>
                <label class="page-subtitle">F.I.Sh.:</label>
                <input type="text" id="cabinetNameInput" value="${state.teacherName}" style="width:100%;padding:9px 12px;border:1px solid #E2E8F0;border-radius:10px;margin-top:4px;font-weight:600;">
              </div>
              <div>
                <label class="page-subtitle">Shaxsiy telefon raqam:</label>
                <input type="text" id="cabinetPhoneInput" value="${state.teacherPhone}" style="width:100%;padding:9px 12px;border:1px solid #E2E8F0;border-radius:10px;margin-top:4px;font-weight:600;">
              </div>
              <div>
                <label class="page-subtitle">Telegram / Qo'shimcha aloqa:</label>
                <input type="text" id="cabinetTelegramInput" value="@javohir_ielts_bis" style="width:100%;padding:9px 12px;border:1px solid #E2E8F0;border-radius:10px;margin-top:4px;font-weight:600;">
              </div>
              <div>
                <label class="page-subtitle">Dars uslubi va eslatma:</label>
                <input type="text" id="cabinetBioInput" value="Cambridge &amp; Interactive Smartboard" style="width:100%;padding:9px 12px;border:1px solid #E2E8F0;border-radius:10px;margin-top:4px;font-weight:600;">
              </div>
            </div>
            <button class="btn btn-indigo" id="btnSaveCabinetChanges" style="margin-top:16px;">Aloqa ma'lumotlarini saqlash</button>
          </div>
        </div>
        <div style="display:flex;flex-direction:column;gap:16px;">
          <div class="premium-bank-card">
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:18px;">
              <div>
                <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:rgba(255,255,255,0.78);">BIS TEACHER • CORPORATE PAYROLL</div>
                <div style="font-size:14px;font-weight:700;color:#FFFFFF;margin-top:2px;">Joriy Oylik Hisoblangan Ulush (${formatSharePct()})</div>
              </div>
              <svg viewBox="0 0 36 26" width="38" height="28" fill="none">
                <rect x="1" y="1" width="34" height="24" rx="5" fill="rgba(255,255,255,0.18)" stroke="rgba(255,255,255,0.45)" stroke-width="1.4"/>
                <line x1="1" y1="10" x2="35" y2="10" stroke="rgba(255,255,255,0.4)" stroke-width="1.2"/>
                <line x1="13" y1="10" x2="13" y2="25" stroke="rgba(255,255,255,0.4)" stroke-width="1.2"/>
              </svg>
            </div>
            <div style="font-size:32px;font-weight:900;color:#FFFFFF;letter-spacing:-0.02em;margin-bottom:8px;">${formatMoney(myShare)}</div>
            <div style="font-size:13px;color:rgba(255,255,255,0.86);font-weight:500;margin-bottom:18px;">
              Guruhlarning to'langan jami tushumi: <strong style="color:#FFFFFF;">${formatMoney(totalPaid)}</strong> (7 ta guruh)
            </div>
            <div style="display:flex;align-items:center;justify-content:space-between;padding-top:14px;border-top:1px solid rgba(255,255,255,0.18);font-size:12.5px;color:rgba(255,255,255,0.9);">
              <span>UZCARD • 8600 49** **** 3821</span>
              <span style="font-weight:800;color:#A5F3FC;">● Tasdiqlangan (${formatSharePct()})</span>
            </div>
          </div>

          <div class="card-box">
            <div style="font-weight:800;font-size:14.5px;color:#0F172A;margin-bottom:10px;">Guruhlar kesimida oylik ulush hisoboti</div>
            <div style="display:flex;flex-direction:column;gap:8px;">
              ${GROUPS.map(g => {
                const gPaid = g.paidCount * g.price;
                const gShare = Math.round(gPaid * (state.teacherSharePct / 100));
                return `<div style="display:flex;align-items:center;justify-content:space-between;padding:9px 12px;border-radius:10px;background:#F8FAFC;border:1px solid #E2E8F0;font-size:13px;"><div><strong style="color:#0F172A;">${g.time} • ${g.name}</strong> <span class="page-subtitle">(${g.paidCount} nafar)</span></div><div style="font-weight:800;color:#4338CA;">${formatMoney(gShare)}</div></div>`;
              }).join("")}
            </div>
          </div>
        </div>
      </div>
    `;

    document.getElementById("btnTriggerFileUpload")?.addEventListener("click", () => {
      document.getElementById("hiddenTeacherAvatarInput")?.click();
    });
    document.getElementById("btnSaveCabinetChanges")?.addEventListener("click", () => {
      const n = document.getElementById("cabinetNameInput")?.value.trim();
      const ph = document.getElementById("cabinetPhoneInput")?.value.trim();
      const rl = document.getElementById("cabinetRoleInput")?.value.trim();
      const br = document.getElementById("cabinetBranchInput")?.value.trim();
      if (n) state.teacherName = n;
      if (ph) state.teacherPhone = ph;
      if (rl) state.teacherRole = rl;
      if (br) state.teacherBranch = br;
      document.querySelectorAll(".js-teacher-name").forEach(el => { el.textContent = state.teacherName; });
      renderRankingScreen();
      renderTeacherCabinetScreen();
      showToast(`Shaxsiy kabinet ma'lumotlari saqlandi (${getNowTimeStr()})`);
    });
  }

  function openTeacherCabinetDrawer() {
    closeDrawer();
    switchScreen("cabinet");
    renderTeacherCabinetScreen();
  }

  function openSettingsModal() {
    openModal("Tizim Sozlamalari (Platform Settings)", `
      <div style="display:flex;flex-direction:column;gap:14px;">
        <div class="card-box">
          <div style="font-weight:800;font-size:14px;margin-bottom:8px;">Interfeys Mavzusi (Theme)</div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
            <button class="btn btn-outline" id="themeBtnLight" style="display:flex;gap:8px;border-color:var(--indigo-600);background:var(--indigo-50);">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/></svg>
              <span>Yorug' (Light)</span>
            </button>
            <button class="btn btn-outline" id="themeBtnDark" style="display:flex;gap:8px;">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>
              <span>Tungi (Dark)</span>
            </button>
          </div>
        </div>

        <div class="card-box">
          <div style="font-weight:800;font-size:14px;margin-bottom:8px;">Tizim Tili (Language)</div>
          <select id="selectAppLanguage" style="width:100%;padding:9px 12px;border:1.5px solid var(--border);border-radius:10px;font-size:13px;font-weight:600;">
            <option value="uz" selected>O'zbek tili (Lotin)</option>
            <option value="en">English (US)</option>
            <option value="ru">Русский язык</option>
          </select>
        </div>

        <div class="card-box">
          <div style="font-weight:800;font-size:14px;margin-bottom:8px;">Xavfsizlik: Yangi Parol O'rnatish</div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
            <input type="password" id="inputNewPassword" placeholder="Yangi parol..." style="padding:9px 12px;border:1.5px solid var(--border);border-radius:10px;">
            <button class="btn btn-indigo" id="btnSaveSettingsModal">Saqlash</button>
          </div>
        </div>
      </div>
    `);

    document.getElementById("themeBtnDark")?.addEventListener("click", () => {
      applyThemeMode("dark");
      showToast("Tungi rejim (Dark Mode) faollashtirildi (Chat o'z mavzusida qoldi)");
    });
    document.getElementById("themeBtnLight")?.addEventListener("click", () => {
      applyThemeMode("light");
      showToast("Yorug' rejim (Light Mode) faollashtirildi");
    });
    document.getElementById("btnSaveSettingsModal")?.addEventListener("click", () => {
      closeModal();
      showToast(`Sozlamalar muvaffaqiyatli saqlandi (${getNowTimeStr()})`);
    });
  }

  function init() {
    isRestoringNavState = true;
    restoreNavState();
    applyThemeMode(state.themeMode || "light");

    document.getElementById("btnHeaderThemeToggle")?.addEventListener("click", () => {
      const nextMode = state.themeMode === "dark" ? "light" : "dark";
      applyThemeMode(nextMode);
      showToast(nextMode === "dark" ? "Tun rejimi yoqildi (Chat o'z mavzusida qoldi)" : "Kun rejimi yoqildi");
    });

    // Live Clock & Automatic Weekday
    const updateClock = () => {
      const el = document.getElementById("liveDayAndTimeText");
      if (el) el.textContent = `Hozirgi dars: ENG-512 • 3-xona`;
      const todayBtn = document.getElementById("btnHomeFilterToday");
      if (todayBtn) todayBtn.textContent = `Bugungi darslar (${WEEKDAYS_UZ[new Date().getDay()]})`;
    };
    updateClock();
    setInterval(updateClock, 15000);

    // Restored sub-tab pills sync
    document.querySelectorAll("#marksScheduleDayFilter .day-pill-btn").forEach(x => x.classList.toggle("active", x.dataset.sched === state.marksSchedFilter));
    document.querySelectorAll("#studentsFinanceFilterPills .day-pill-btn").forEach(x => x.classList.toggle("active", x.dataset.sfilter === state.studentFinanceFilter));
    document.querySelectorAll("#lessonsMainSubTabs .day-pill-btn").forEach(x => x.classList.toggle("active", x.dataset.ltab === state.lessonsSubTab));
    document.querySelectorAll("#timetableModeSwitch .day-pill-btn").forEach(x => x.classList.toggle("active", x.dataset.tmode === state.timetableMode));
    document.querySelectorAll("#supportRoleModeToggle .day-pill-btn").forEach(x => x.classList.toggle("active", x.dataset.srole === state.supportRoleMode));

    renderHome8StatusCards();
    renderHomeChartsAndGroups();
    renderMarksScreen();
    renderStudentsFinanceScreen();
    renderLessonsAndLibrary();
    renderTimetableAndSupport();
    renderMessagesScreen();
    renderRankingScreen();
    renderTeacherCabinetScreen();

    isRestoringNavState = false;
    switchScreen(state.currentScreen || "home", { skipScroll: true });
    window.addEventListener("beforeunload", saveNavState);
    window.addEventListener("hashchange", () => {
      const h = (window.location.hash || "").replace(/^#/, "").trim();
      if (h && VALID_SCREENS.includes(h) && h !== state.currentScreen) {
        switchScreen(h);
      }
    });

    document.getElementById("btnToggleSidebar")?.addEventListener("click", () => {
      document.getElementById("sidebar")?.classList.toggle("collapsed");
    });

    document.getElementById("brandHomeBtn")?.addEventListener("click", () => switchScreen("home"));

    document.querySelectorAll("#mainNavList .nav-btn, .mobile-bottom-nav .mob-nav-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        const sc = btn.dataset.screen;
        if (sc) switchScreen(sc);
      });
    });

    document.getElementById("btnCloseUniversalModal")?.addEventListener("click", closeModal);
    document.getElementById("universalModalBackdrop")?.addEventListener("click", e => {
      if (e.target.id === "universalModalBackdrop") closeModal();
    });
    document.getElementById("btnCloseUniversalDrawer")?.addEventListener("click", closeDrawer);
    document.getElementById("universalDrawerBackdrop")?.addEventListener("click", e => {
      if (e.target.id === "universalDrawerBackdrop") closeDrawer();
    });

    // Dynamic Chart Group Selector
    document.getElementById("homeChartGroupFilter")?.addEventListener("change", e => {
      state.homeChartGroup = e.target.value;
      renderHomeChartsAndGroups();
      showToast(`Grafik va ko'nikmalar yangilandi: ${e.target.options[e.target.selectedIndex].text}`);
    });

    document.getElementById("hiddenTeacherAvatarInput")?.addEventListener("change", e => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = ev => {
        state.teacherAvatar = ev.target.result;
        document.querySelectorAll(".js-teacher-avatar").forEach(img => { img.src = state.teacherAvatar; });
        const prev = document.getElementById("cabinetPreviewAvatar");
        if (prev) prev.src = state.teacherAvatar;
        renderRankingScreen();
        showToast("Profil rasmingiz muvaffaqiyatli yangilandi!");
      };
      reader.readAsDataURL(file);
    });

    const searchInp = document.getElementById("globalSearchInput");
    const searchDrop = document.getElementById("globalSearchDropdown");
    if (searchInp && searchDrop) {
      searchInp.addEventListener("input", () => {
        const q = searchInp.value.trim().toLowerCase();
        if (!q) { searchDrop.classList.remove("open"); return; }
        const hits = STUDENTS.filter(s => s.id.toLowerCase().includes(q) || s.name.toLowerCase().includes(q) || s.group.toLowerCase().includes(q));
        searchDrop.innerHTML = hits.length ? hits.map(s => `
          <div class="search-result-item" data-sid="${s.id}">
            <div style="display:flex;align-items:center;gap:10px;">
              <img src="${s.avatar}" style="width:34px;height:34px;border-radius:8px;object-fit:cover;">
              <div>
                <div style="font-weight:800;font-size:13px;">${s.name} <span style="color:var(--indigo-700);">(${s.id})</span></div>
                <div class="page-subtitle">${s.group} • To'lov: ${formatMoney(s.price)}</div>
              </div>
            </div>
            <span class="fin-capsule fin-paid">${s.rating}%</span>
          </div>
        `).join("") : `<div style="padding:12px;text-align:center;color:var(--text-muted);">O'quvchi topilmadi</div>`;
        searchDrop.classList.add("open");
        searchDrop.querySelectorAll(".search-result-item").forEach(it => {
          it.addEventListener("click", () => {
            searchDrop.classList.remove("open");
            searchInp.value = "";
            openStudentProfileDrawer(it.dataset.sid);
          });
        });
      });
      document.addEventListener("click", e => {
        if (!e.target.closest(".header-search-wrap")) searchDrop.classList.remove("open");
      });
    }

    document.getElementById("btnGoFinanceFromHome")?.addEventListener("click", () => switchScreen("students"));
    document.getElementById("btnGoLiveJournalNow")?.addEventListener("click", () => switchScreen("marks"));
    document.getElementById("btnHeaderQuickJournal")?.addEventListener("click", () => switchScreen("marks"));
    document.getElementById("btnBackFromCabinet")?.addEventListener("click", () => switchScreen("home"));
    document.getElementById("btnHeaderProfileCabinet")?.addEventListener("click", openTeacherCabinetDrawer);
    document.getElementById("sidebarProfileCard")?.addEventListener("click", openTeacherCabinetDrawer);
    document.getElementById("btnSidebarSettings")?.addEventListener("click", openSettingsModal);
    document.getElementById("btnHeaderMessages")?.addEventListener("click", () => switchScreen("messages"));
    document.getElementById("cardGroupFinanceSummaryTrigger")?.addEventListener("click", () => switchScreen("students"));

    // MAXFIYLIK KO'ZCHASI (PRIVACY MODE — BARCHA SO'M VA ULUSH FOIZLARINI YASHIRISH)
    document.getElementById("btnHeaderPrivacyToggle")?.addEventListener("click", () => {
      state.privacyMode = !state.privacyMode;
      const btn = document.getElementById("btnHeaderPrivacyToggle");
      const svg = document.getElementById("privacyEyeSvg");
      btn?.classList.toggle("privacy-active", state.privacyMode);
      if (svg) {
        svg.innerHTML = state.privacyMode
          ? `<path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/>`
          : `<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>`;
      }
      renderHomeChartsAndGroups();
      renderMarksScreen();
      renderStudentsFinanceScreen();
      renderTeacherCabinetScreen();
      showToast(state.privacyMode ? "Maxfiylik rejimi yoqildi: Moliya raqamlari yashirildi (••• ••• so'm)" : "Maxfiylik rejimi o'chirildi: Moliya raqamlari ko'rsatilmoqda");
    });
  }

  function bindExtraControls() {
    document.getElementById("btnHeaderKpiPopover")?.addEventListener("click", () => switchScreen("ranking"));
    document.getElementById("btnHeaderTvBoard")?.addEventListener("click", () => openPresentationModeModal(state.unitIndex));
    document.getElementById("btnHeaderProfileCabinet")?.addEventListener("click", openTeacherCabinetDrawer);
    document.getElementById("btnSidebarLogout")?.addEventListener("click", openLogoutModal);
    document.getElementById("btnHeaderAppealsPopover")?.addEventListener("click", () => openScoreXrayModal("S-10024", 54));
    document.getElementById("btnOpenBoardFromHome")?.addEventListener("click", () => switchScreen("lessons"));
    document.getElementById("btnActivateNextHwHome")?.addEventListener("click", () => {
      showToast(`Keyingi dars uy vazifasi barcha o'quvchilar ilovasiga yuborildi (${getNowTimeStr()})`);
    });
    document.getElementById("btnHeaderCoinsPopover")?.addEventListener("click", () => {
      openModal("O'quvchilarga Berilgan Bonus Tangalar Tarixi", state.coinsLog.map(c => `
        <div class="card-box" style="margin-bottom:8px;display:flex;justify-content:space-between;align-items:center;">
          <div><strong>${c.name} (${c.group})</strong><div class="page-subtitle">${c.reason} • Soat ${c.time}</div></div>
          <span class="fin-capsule fin-paid">${c.amount} Tanga</span>
        </div>
      `).join(""));
    });

    document.getElementById("btnHeaderNotifications")?.addEventListener("click", () => {
      const catMeta = [
        { tag: "Apellyatsiya • ENG-512", bg: "#4338CA", icon: "✏️" },
        { tag: "Yordamchi ustoz • 15:30", bg: "#059669", icon: "🤝" },
        { tag: "Qabulxona • To'lov", bg: "#2563EB", icon: "💳" },
        { tag: "Intizom • Ogohlantirish", bg: "#E11D48", icon: "⚠️" }
      ];
      openDrawer("Bildirishnomalar va Murojaatlar Markazi", `
        <div class="notif-drawer-top-summary">
          <div>
            <strong style="font-size:13.5px;color:#1E1B4B;">Jami ${state.notifications.length} ta yangi xabarnoma</strong>
            <div style="font-size:11.5px;color:#4338CA;">O'quvchilar apellyatsiyasi va qabulxona ma'lumotlari</div>
          </div>
          <button type="button" class="notif-btn-mini primary" id="btnMarkAllNotifsRead">✓ Barchasini o'qish</button>
        </div>
        <div id="notifCardsListWrap">
          ${state.notifications.map((n, idx) => {
            const cm = catMeta[idx % catMeta.length];
            return `
              <div class="notif-modern-card ${n.read ? "" : "unread"}">
                <div class="notif-avatar-box">
                  <img src="${n.avatar}" alt="${n.name}">
                  <span class="notif-type-mini-icon" style="background:${cm.bg};">${cm.icon}</span>
                </div>
                <div style="flex:1;min-width:0;">
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
                    <strong style="font-size:13.5px;color:#0F172A;">${n.name}</strong>
                    <span class="notif-time-pill">🕒 ${n.time}</span>
                  </div>
                  <div style="margin:3px 0 5px;">
                    <span style="font-size:10.5px;font-weight:800;padding:2px 8px;border-radius:6px;background:rgba(67,56,202,0.08);color:${cm.bg};">${cm.tag}</span>
                  </div>
                  <div style="font-size:12.5px;color:#334155;line-height:1.45;">${n.text}</div>
                  <div class="notif-actions-row">
                    <button type="button" class="notif-btn-mini primary js-notif-view" data-sid="${n.studentId}">📋 Jurnalda ko'rish</button>
                    <button type="button" class="notif-btn-mini ghost js-notif-chat" data-sid="${n.studentId}">💬 Chatda yozish</button>
                  </div>
                </div>
              </div>
            `;
          }).join("")}
        </div>
      `);
      document.getElementById("btnMarkAllNotifsRead")?.addEventListener("click", () => {
        state.notifications.forEach(n => { n.read = true; });
        document.querySelectorAll(".notif-modern-card").forEach(c => c.classList.remove("unread"));
        showToast("Barcha bildirishnomalar o'qilgan deb belgilandi");
      });
      document.querySelectorAll(".js-notif-view").forEach(b => {
        b.addEventListener("click", () => {
          closeDrawer();
          switchScreen("marks");
          renderMarksScreen();
          highlightStudentRow(b.dataset.sid);
        });
      });
      document.querySelectorAll(".js-notif-chat").forEach(b => {
        b.addEventListener("click", () => {
          closeDrawer();
          state.msgTabType = "direct";
          state.activeChatId = b.dataset.sid;
          document.querySelectorAll("#msgTypeSwitch .day-pill-btn").forEach(x => x.classList.toggle("active", x.dataset.mtype === "direct"));
          switchScreen("messages");
          renderMessagesScreen();
        });
      });
    });

    document.querySelectorAll("#homeGroupsDayFilter .day-pill-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("#homeGroupsDayFilter .day-pill-btn").forEach(x => x.classList.remove("active"));
        btn.classList.add("active");
        state.homeDayFilter = btn.dataset.dayfilter;
        renderHomeSortedGroups();
      });
    });

    document.getElementById("srvExamCheckBtn")?.addEventListener("click", () => openModal("Imtihon Natijalarini Tasdiqlash", `<div class="card-box"><strong>14:00 • ENG-512 — Oylik Yakuniy Sinov (16 nafar o'quvchi)</strong><p class="page-subtitle" style="margin:6px 0 12px;">Barcha yozma va og'zaki ballarni tasdiqlash uchun bosing:</p><button class="btn btn-green btn-sm" onclick="alert('Imtihon natijalari tasdiqlandi!')">Barchasini tasdiqlash</button></div>`));
    document.getElementById("srvAppealsBtn")?.addEventListener("click", () => openScoreXrayModal("S-10024", 54));
    document.getElementById("srvMaterialsBtn")?.addEventListener("click", () => { switchScreen("lessons"); state.lessonsSubTab = "library"; renderLessonsAndLibrary(); });
    document.getElementById("srvAdminRequestBtn")?.addEventListener("click", () => openMiniChatDrawer("Sardorbek Nurmatov", "Sardorbek Nurmatov", "O'quv bo'limi Bosh Admini"));

    document.querySelectorAll("#marksScheduleDayFilter .day-pill-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("#marksScheduleDayFilter .day-pill-btn").forEach(x => x.classList.remove("active"));
        btn.classList.add("active");
        state.marksSchedFilter = btn.dataset.sched;
        renderMarksScreen();
      });
    });

    document.getElementById("btnPrevUnit")?.addEventListener("click", () => {
      state.mergedUnitsText = "";
      state.unitIndex = (state.unitIndex - 1 + UNITS_LIST.length) % UNITS_LIST.length;
      renderMarksScreen();
    });
    document.getElementById("btnNextUnit")?.addEventListener("click", () => {
      state.mergedUnitsText = "";
      state.unitIndex = (state.unitIndex + 1) % UNITS_LIST.length;
      renderMarksScreen();
    });

    document.getElementById("btnMergeUnitsModal")?.addEventListener("click", () => {
      state.mergedUnitsText = "Pre-Intermediate • Unit 12.3 + Unit 12.4 (Birlashtirilgan)";
      renderMarksScreen();
      showToast(`Unit 12.3 va Unit 12.4 birlashtirildi (${getNowTimeStr()})`);
    });

    document.getElementById("cardHwDoneTrigger")?.addEventListener("click", () => openStatusListModal("green_list"));
    document.getElementById("cardHwNotDoneTrigger")?.addEventListener("click", () => {
      openModal("4-Mashq Tahlili — Past Continuous So'roq Shakli", `
        <div class="card-box" style="font-size:15px;line-height:1.8;margin-bottom:14px;">
          <strong>Doskada tushuntirish uchun misol:</strong><br>
          Noto'g'ri: What <span style="color:var(--rose-600);text-decoration:line-through;">you were doing</span> when the teacher entered?<br>
          To'g'ri: What <span style="color:var(--emerald-600);font-weight:800;">were you doing</span> when the teacher entered?
        </div>
        <button class="btn btn-indigo" id="btnFilterJournalNotDone">Jurnalda faqat vazifa bajarmaganlarni ajratish</button>
      `);
      document.getElementById("btnFilterJournalNotDone")?.addEventListener("click", () => {
        state.journalOnlyNotDone = true;
        closeModal();
        renderMarksScreen();
      });
    });

    document.getElementById("btnClearJournalFilter")?.addEventListener("click", () => {
      state.journalOnlyNotDone = false;
      renderMarksScreen();
    });

    document.getElementById("btnMarkAllPresent")?.addEventListener("click", () => {
      STUDENTS.forEach(s => { if (s.finance !== "black") s.att = "present"; });
      renderMarksScreen();
      showToast(`Barcha faol o'quvchilarga «Keldi» belgilandi (${getNowTimeStr()})`);
    });

    document.getElementById("btnOpenGroupChannelFromMarks")?.addEventListener("click", () => {
      state.activeChatId = state.activeGroupId;
      switchScreen("messages");
      renderMessagesScreen();
    });

    document.getElementById("btnActivateNextHw")?.addEventListener("click", () => {
      showToast(`${state.activeGroupId} guruhi uchun keyingi dars vazifasi yuborildi (${getNowTimeStr()})`);
    });

    document.querySelectorAll("#studentsFinanceFilterPills .day-pill-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("#studentsFinanceFilterPills .day-pill-btn").forEach(x => x.classList.remove("active"));
        btn.classList.add("active");
        state.studentFinanceFilter = btn.dataset.sfilter;
        renderStudentsFinanceScreen();
      });
    });
    document.getElementById("localStudentTableSearch")?.addEventListener("input", e => {
      state.studentTableQuery = e.target.value;
      renderStudentsFinanceScreen();
    });
    document.getElementById("btnExportStudentsCsv")?.addEventListener("click", () => {
      const csv = "ID,F.I.Sh.,Guruh,Kurs narxi,O'zlashtirish,To'lov holati\n" + STUDENTS.map(s => `${s.id},"${s.name}",${s.group},${s.price},${s.rating}%,${s.finance}`).join("\n");
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "BIS_Oquvchilar_va_Moliya_Hisoboti.csv";
      a.click();
      showToast(`Moliya hisoboti yuklab olindi (${getNowTimeStr()})`);
    });

    document.querySelectorAll("#lessonsMainSubTabs .day-pill-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("#lessonsMainSubTabs .day-pill-btn").forEach(x => x.classList.remove("active"));
        btn.classList.add("active");
        state.lessonsSubTab = btn.dataset.ltab;
        renderLessonsAndLibrary();
      });
    });

    document.querySelectorAll("#timetableModeSwitch .day-pill-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("#timetableModeSwitch .day-pill-btn").forEach(x => x.classList.remove("active"));
        btn.classList.add("active");
        state.timetableMode = btn.dataset.tmode;
        renderTimetableAndSupport();
      });
    });
    document.querySelectorAll("#supportRoleModeToggle .day-pill-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("#supportRoleModeToggle .day-pill-btn").forEach(x => x.classList.remove("active"));
        btn.classList.add("active");
        state.supportRoleMode = btn.dataset.srole;
        renderTimetableAndSupport();
      });
    });

    const folderMenu = document.getElementById("folderPopupMenu");
    document.querySelectorAll("#msgTypeSwitch .day-pill-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("#msgTypeSwitch .day-pill-btn").forEach(x => x.classList.remove("active"));
        btn.classList.add("active");
        state.msgTabType = btn.dataset.mtype;
        state.manualUnreadChatId = null;
        if (state.msgTabType === "channels" && !GROUPS.some(g => g.id === state.activeChatId)) state.activeChatId = "ENG-512";
        if (state.msgTabType === "staff" && !CENTER_STAFF_LIST.some(s => s.id === state.activeChatId)) state.activeChatId = "STF-2";
        if (state.msgTabType === "direct" && (GROUPS.some(g => g.id === state.activeChatId) || CENTER_STAFF_LIST.some(s => s.id === state.activeChatId))) state.activeChatId = "S-10024";
        getChatMeta(state.activeChatId).unreadCount = 0;
        renderMessagesScreen();
      });
      // BO'LIM TABLARI (GURUHLAR / O'QUVCHILAR / ADMIN) USTIDA SICHQONCHANING O'NG TUGMASI BOSILGANDA OCHILADIGAN MENYU
      btn.addEventListener("contextmenu", ev => {
        ev.preventDefault();
        ev.stopPropagation();
        state.contextFolderTab = btn.dataset.mtype;
        document.getElementById("chatMsgContextMenu")?.classList.remove("open");
        document.getElementById("chatItemContextMenu")?.classList.remove("open");
        if (!folderMenu) return;
        folderMenu.classList.add("open");
        folderMenu.style.left = `${Math.min(window.innerWidth - 220, Math.max(10, ev.clientX))}px`;
        folderMenu.style.top = `${Math.min(window.innerHeight - 120, Math.max(10, ev.clientY + 6))}px`;
      });
    });

    // SIDEBAR LAYOUT ICON TOGGLE + TASHQARINI BOSGANDA AVTO-YOPILISH
    const sidebarEl = document.getElementById("sidebar");
    const layoutIconSvg = document.getElementById("sidebarLayoutIconSvg");
    const syncSidebarIcon = () => {
      const isExp = sidebarEl?.classList.contains("expanded");
      if (layoutIconSvg) {
        layoutIconSvg.innerHTML = isExp
          ? `<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/><path d="m16 15-3-3 3-3"/>`
          : `<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/><path d="m14 9 3 3-3 3"/>`;
      }
    };
    document.getElementById("btnToggleSidebarHamburger")?.addEventListener("click", e => {
      e.stopPropagation();
      sidebarEl?.classList.toggle("expanded");
      syncSidebarIcon();
    });
    // SIDEBARNING BO'SH JOYI BOSILGANDA OCHILADI VA YANA BO'SH JOYI BOSILGANDA YOPILADI (TOGGLE)
    sidebarEl?.addEventListener("click", e => {
      if (!e.target.closest(".nav-btn, #btnToggleSidebarHamburger, #brandHomeBtn, #sidebarProfileCard, button, a")) {
        e.stopPropagation();
        sidebarEl.classList.toggle("expanded");
        syncSidebarIcon();
      }
    });

    // TELEGRAM USLUBIDA TEPA SARLAVHA BOSILGANDA TO'LIQ OYNADA GURUH/PROFIL MA'LUMOTLARINI OCHISH
    document.getElementById("chatTopHeaderClickable")?.addEventListener("click", () => {
      state.chatMembersOpen = !state.chatMembersOpen;
      state.chatProfileTab = GROUPS.some(g => g.id === state.activeChatId) ? "members" : "media";
      renderMessagesStreamAndRightPanel();
    });

    document.getElementById("btnMobileBackToChatList")?.addEventListener("click", () => {
      document.getElementById("qimmatChatShell")?.classList.remove("mobile-chat-open");
    });

    document.getElementById("btnOpenChatSettingsModal")?.addEventListener("click", e => { e.stopPropagation(); openChatSettingsModal(); });

    // CHAT SARLAVHASIDAGI QO'NG'IROQCHA OVOZNI O'CHIRISH / YOQISHNI BAJARADI
    document.getElementById("btnChatHeaderNotifs")?.addEventListener("click", e => {
      e.stopPropagation();
      state.chatMutedMap[state.activeChatId] = !state.chatMutedMap[state.activeChatId];
      renderMessagesScreen();
      showToast(state.chatMutedMap[state.activeChatId] ? "Chat ovozi o'chirildi" : "Chat ovozi yoqildi");
    });

    // FAQAT O'QILMAGANLAR BANNERIDAGI "X" TUGMASI
    document.getElementById("btnCancelUnreadFilter")?.addEventListener("click", () => {
      state.chatUnreadOnly = false;
      const txtEl = document.getElementById("txtShowUnreadOnly");
      if (txtEl) txtEl.textContent = "Faqat o'qilmaganlar";
      renderMessagesScreen();
    });

    document.getElementById("btnPopupEditFolder")?.addEventListener("click", () => {
      folderMenu?.classList.remove("open");
      if (state.contextFolderTab) {
        state.msgTabType = state.contextFolderTab;
        document.querySelectorAll("#msgTypeSwitch .day-pill-btn").forEach(x => x.classList.toggle("active", x.dataset.mtype === state.msgTabType));
      }
      openEditFolderModal();
    });
    document.getElementById("btnPopupShowUnreadOnly")?.addEventListener("click", () => {
      folderMenu?.classList.remove("open");
      state.chatUnreadOnly = !state.chatUnreadOnly;
      const txtEl = document.getElementById("txtShowUnreadOnly");
      if (txtEl) txtEl.textContent = state.chatUnreadOnly ? "Barcha chatlarni ko'rsatish" : "Faqat o'qilmaganlar";
      renderMessagesScreen();
    });

    // 4-RASM: TARIXNI TOZALASH VA CHATNI O'CHIRISH UCHUN TELEGRAM TASDIQLASH MODALI
    const tgConfirmBackdrop = document.getElementById("tgConfirmDialogBackdrop");
    const tgConfirmAvatar = document.getElementById("tgConfirmAvatar");
    const tgConfirmTitle = document.getElementById("tgConfirmTitle");
    const tgConfirmDesc = document.getElementById("tgConfirmDesc");
    const tgConfirmCheckLabel = document.getElementById("tgConfirmCheckLabel");
    const tgConfirmSubmit = document.getElementById("btnTgConfirmSubmit");
    let pendingConfirmChatId = null;
    let pendingConfirmAction = null;

    const getChatDisplayInfo = (cid) => {
      const grp = GROUPS.find(g => g.id === cid);
      if (grp) return { name: grp.name, avatar: GROUP_PHOTOS_MAP[grp.id] || AVT[0], isGroup: true };
      const stf = CENTER_STAFF_LIST.find(s => s.id === cid);
      if (stf) return { name: stf.name, avatar: stf.avatar || AVT[0], isGroup: false };
      const stu = getAllChatStudents().find(s => s.id === cid) || STUDENTS.find(s => s.id === cid);
      if (stu) return { name: stu.name, avatar: stu.avatar || AVT[0], isGroup: false };
      return { name: cid, avatar: AVT[0], isGroup: false };
    };

    const openChatConfirmDialog = (cid, actionType) => {
      pendingConfirmChatId = cid;
      pendingConfirmAction = actionType;
      const info = getChatDisplayInfo(cid);
      if (tgConfirmAvatar) tgConfirmAvatar.src = info.avatar;
      if (actionType === "clear") {
        if (tgConfirmTitle) tgConfirmTitle.textContent = "Tarixni tozalash";
        if (tgConfirmDesc) tgConfirmDesc.innerHTML = `Haqiqatan ham <strong>${info.name}</strong> bilan barcha yozishmalar tarixini tozalamoqchimisiz?`;
        if (tgConfirmCheckLabel) tgConfirmCheckLabel.textContent = info.isGroup ? "Barcha guruh a'zolari uchun ham tozalansin" : `${info.name} uchun ham o'chirilsin`;
        if (tgConfirmSubmit) tgConfirmSubmit.textContent = "TARIXNI TOZALASH";
      } else {
        if (tgConfirmTitle) tgConfirmTitle.textContent = "Chatni o'chirish";
        if (tgConfirmDesc) tgConfirmDesc.innerHTML = `Haqiqatan ham <strong>${info.name}</strong> bilan yozishmalar tarixini o'chirib tashlamoqchimisiz?`;
        if (tgConfirmCheckLabel) tgConfirmCheckLabel.textContent = info.isGroup ? "Guruhdan chiqish va barchasini o'chirish" : `${info.name} uchun ham o'chirilsin`;
        if (tgConfirmSubmit) tgConfirmSubmit.textContent = "CHATNI O'CHIRISH";
      }
      if (tgConfirmBackdrop) tgConfirmBackdrop.style.display = "flex";
    };

    document.getElementById("btnTgConfirmCancel")?.addEventListener("click", () => {
      if (tgConfirmBackdrop) tgConfirmBackdrop.style.display = "none";
      pendingConfirmChatId = null;
      pendingConfirmAction = null;
    });
    tgConfirmBackdrop?.addEventListener("click", e => {
      if (e.target === tgConfirmBackdrop) {
        tgConfirmBackdrop.style.display = "none";
      }
    });
    tgConfirmSubmit?.addEventListener("click", () => {
      if (!pendingConfirmChatId) return;
      const cid = pendingConfirmChatId;
      if (pendingConfirmAction === "clear") {
        GROUP_CHAT_HISTORY[cid] = [];
        getChatMeta(cid).lastText = "Tarix tozalandi";
        renderMessagesScreen();
        showToast("Yozishmalar tarixi tozalandi");
      } else if (pendingConfirmAction === "delete") {
        GROUP_CHAT_HISTORY[cid] = [];
        if (!state.chatFolders[state.msgTabType].excluded.includes(cid)) {
          state.chatFolders[state.msgTabType].excluded.push(cid);
        }
        renderMessagesScreen();
        showToast("Chat o'chirildi");
      }
      if (tgConfirmBackdrop) tgConfirmBackdrop.style.display = "none";
      pendingConfirmChatId = null;
      pendingConfirmAction = null;
    });

    // 5-RASM: 3-NUQTA (⋮) MENYUSI — BOSGANDA OCHILADI, SICHQONCHA OLIB KETILGANDA AVTO-YOPILADI, AVTO-O'CHIRISH HOVER BILAN OCHILADI
    const dotsMenu = document.getElementById("chatDotsDropdownMenu");
    const autoDelSub = document.getElementById("autoDeleteSubMenu");
    const autoDelWrap = document.getElementById("autoDeleteMenuWrap");

    document.getElementById("btnChatHeaderDots")?.addEventListener("click", e => {
      e.stopPropagation();
      dotsMenu?.classList.toggle("open");
      autoDelSub?.classList.remove("open");
    });

    // SICHQONCHA 3-NUQTA MENYUSIDAN CHIQIB KETGANDA AVTOMATIK YOPILADI
    dotsMenu?.addEventListener("mouseleave", () => {
      dotsMenu.classList.remove("open");
      autoDelSub?.classList.remove("open");
    });

    // "AVTO-O'CHIRISH" USTIGA SICHQONCHA BORGANDA BOSMASDAN TURIB VAQTLAR OCHILADI
    autoDelWrap?.addEventListener("mouseenter", () => {
      autoDelSub?.classList.add("open");
    });
    autoDelWrap?.addEventListener("mouseleave", () => {
      autoDelSub?.classList.remove("open");
    });
    document.getElementById("btnToggleAutoDeleteSub")?.addEventListener("click", e => {
      e.stopPropagation();
      autoDelSub?.classList.add("open");
    });

    document.querySelectorAll(".js-autodel-opt").forEach(opt => {
      opt.addEventListener("click", e => {
        e.stopPropagation();
        const val = opt.dataset.val;
        state.autoDeleteMap[state.activeChatId] = val;
        autoDelSub?.classList.remove("open");
        dotsMenu?.classList.remove("open");
        if (!GROUP_CHAT_HISTORY[state.activeChatId]) GROUP_CHAT_HISTORY[state.activeChatId] = [];
        GROUP_CHAT_HISTORY[state.activeChatId].push({
          isSystem: true,
          date: "Bugun, 24-Oktyabr",
          text: val === "O'chirilgan"
            ? "Siz avto-o'chirish taymerini o'chirdingiz"
            : `Siz xabarlarni avto-o'chirishni ${val}ga sozladingiz`
        });
        renderMessagesStreamAndRightPanel();
        showToast(`Avto-o'chirish: ${val}`);
      });
    });

    dotsMenu?.querySelectorAll(".chat-dots-item[data-dotact]").forEach(item => {
      item.addEventListener("mouseenter", () => {
        autoDelSub?.classList.remove("open");
      });
      item.addEventListener("click", e => {
        e.stopPropagation();
        dotsMenu.classList.remove("open");
        autoDelSub?.classList.remove("open");
        const act = item.dataset.dotact;
        if (act === "mute") {
          state.chatMutedMap[state.activeChatId] = !state.chatMutedMap[state.activeChatId];
          renderMessagesScreen();
          showToast(state.chatMutedMap[state.activeChatId] ? "Chat ovozi o'chirildi" : "Chat ovozi yoqildi");
        } else if (act === "select") {
          state.chatSelectMode = !state.chatSelectMode;
          state.selectedMsgIndices = [];
          renderMessagesStreamAndRightPanel();
        } else if (act === "clear") {
          openChatConfirmDialog(state.activeChatId, "clear");
        } else if (act === "delete") {
          openChatConfirmDialog(state.activeChatId, "delete");
        }
      });
    });

    // 9-RASM: CHAP RO'YXATDAGI CHAT USTIDA O'NG TUGMA KONTEKST MENYUSI AMALLARI
    const itemCtxMenu = document.getElementById("chatItemContextMenu");
    itemCtxMenu?.querySelectorAll(".chat-dots-item[data-chctx]").forEach(btn => {
      btn.addEventListener("click", e => {
        e.stopPropagation();
        itemCtxMenu.classList.remove("open");
        const cid = state.contextChatId || state.activeChatId;
        const act = btn.dataset.chctx;
        if (act === "pin") {
          state.chatPinnedMap[cid] = !state.chatPinnedMap[cid];
          renderMessagesScreen();
          showToast(state.chatPinnedMap[cid] ? "Chat yuqoriga qadab qo'yildi" : "Qadash olib tashlandi");
        } else if (act === "unread") {
          const meta = getChatMeta(cid);
          if (meta.unreadCount > 0) {
            meta.unreadCount = 0;
            if (state.manualUnreadChatId === cid) state.manualUnreadChatId = null;
          } else {
            meta.unreadCount = 1;
            state.manualUnreadChatId = cid;
          }
          renderMessagesScreen();
        } else if (act === "mute") {
          state.chatMutedMap[cid] = !state.chatMutedMap[cid];
          renderMessagesScreen();
          showToast(state.chatMutedMap[cid] ? "Chat ovozi o'chirildi" : "Chat ovozi yoqildi");
        } else if (act === "folder") {
          openEditFolderModal();
        } else if (act === "clear") {
          openChatConfirmDialog(cid, "clear");
        } else if (act === "delete") {
          openChatConfirmDialog(cid, "delete");
        }
      });
    });

    document.getElementById("btnCancelSelectMode")?.addEventListener("click", () => {
      state.chatSelectMode = false;
      state.selectedMsgIndices = [];
      renderMessagesStreamAndRightPanel();
    });
    document.getElementById("btnDeleteSelectedMsgs")?.addEventListener("click", () => {
      const list = GROUP_CHAT_HISTORY[state.activeChatId] || [];
      GROUP_CHAT_HISTORY[state.activeChatId] = list.filter((_, i) => !state.selectedMsgIndices.includes(i));
      state.chatSelectMode = false;
      state.selectedMsgIndices = [];
      renderMessagesScreen();
      showToast("Tanlangan xabarlar o'chirildi");
    });
    document.getElementById("btnCopySelectedMsgs")?.addEventListener("click", () => {
      const list = GROUP_CHAT_HISTORY[state.activeChatId] || [];
      const txt = state.selectedMsgIndices.map(i => list[i]?.text).filter(Boolean).join("\n");
      navigator.clipboard?.writeText(txt);
      state.chatSelectMode = false;
      state.selectedMsgIndices = [];
      renderMessagesStreamAndRightPanel();
      showToast("Tanlangan xabarlar nusxalandi");
    });

    // EKRANNING BO'SH JOYI BOSILGANDA SIDEBAR, KONTEKST MENYU VA POPUPLARNI AVTOMATIK YOPISH
    const attachPopup = document.getElementById("chatAttachPopupMenu");
    document.addEventListener("click", e => {
      if (sidebarEl?.classList.contains("expanded") && !e.target.closest("#sidebar")) {
        sidebarEl.classList.remove("expanded");
        syncSidebarIcon();
      }
      if (!e.target.closest("#folderPopupMenu") && !e.target.closest("#btnOpenFolderPopupMenu")) {
        folderMenu?.classList.remove("open");
      }
      if (!e.target.closest("#chatDotsDropdownMenu") && !e.target.closest("#btnChatHeaderDots")) {
        dotsMenu?.classList.remove("open");
        autoDelSub?.classList.remove("open");
      }
      if (!e.target.closest("#chatAttachPopupMenu") && !e.target.closest("#btnAttachMediaChat")) {
        attachPopup?.classList.remove("open");
      }
      document.getElementById("chatMsgContextMenu")?.classList.remove("open");
      document.getElementById("chatItemContextMenu")?.classList.remove("open");
    });

    document.getElementById("groupPhotoUploadInput")?.addEventListener("change", e => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = ev => {
        const targetGrpId = GROUPS.some(g => g.id === state.activeChatId) ? state.activeChatId : state.activeGroupId;
        GROUP_PHOTOS_MAP[targetGrpId] = ev.target.result;
        renderMessagesScreen();
        showToast(`${targetGrpId} guruhi uchun yangi rasm o'rnatildi!`);
      };
      reader.readAsDataURL(file);
    });

    // 8-RASM: SKREPKA BOSILGANDA FOTO/VIDEO YOKI HUJJAT TANLASH MENYUSI
    document.getElementById("btnAttachMediaChat")?.addEventListener("click", e => {
      e.stopPropagation();
      attachPopup?.classList.toggle("open");
    });
    document.getElementById("btnAttachPhotoOrVideo")?.addEventListener("click", e => {
      e.stopPropagation();
      attachPopup?.classList.remove("open");
      document.getElementById("chatShareMediaInput")?.click();
    });
    document.getElementById("btnAttachDocumentFile")?.addEventListener("click", e => {
      e.stopPropagation();
      attachPopup?.classList.remove("open");
      document.getElementById("chatShareDocInput")?.click();
    });

    const handleUploadedChatFiles = (files, forceDoc) => {
      files.forEach(file => {
        const isImg = !forceDoc && file.type.startsWith("image/");
        const isVid = !forceDoc && file.type.startsWith("video/");
        const reader = new FileReader();
        reader.onload = ev => {
          state.chatSharedMedia.unshift({
            type: isImg ? "photo" : "file",
            title: file.name,
            url: isImg ? ev.target.result : "",
            size: `${Math.max(1, Math.round(file.size / 1024))} KB`,
            date: `Bugun, ${getNowTimeStr()}`
          });
          RealtimeChatSocket.emitMessage(state.activeChatId, {
            sender: state.teacherName,
            role: "Ustoz",
            roleCls: "rt-main",
            avatar: state.teacherAvatar,
            mine: true,
            date: "Bugun, 24-Oktyabr",
            time: getNowTimeStr(),
            text: isImg ? `📷 Foto: ${file.name}` : (isVid ? `🎬 Video: ${file.name}` : `📄 Hujjat: ${file.name} (${Math.max(1, Math.round(file.size / 1024))} KB)`)
          });
          renderMessagesScreen();
          showToast(`${file.name} muvaffaqiyatli yuklandi`);
        };
        reader.readAsDataURL(file);
      });
    };

    document.getElementById("chatShareMediaInput")?.addEventListener("change", e => {
      handleUploadedChatFiles(Array.from(e.target.files || []), false);
    });
    document.getElementById("chatShareDocInput")?.addEventListener("change", e => {
      handleUploadedChatFiles(Array.from(e.target.files || []), true);
    });

    // CHAT USTUNLARINI KICHIK/KATTA QILIB TORTIB O'ZGARTIRISH (RESIZER)
    const setupResizer = (resizerId, panelId, isRight) => {
      const resizer = document.getElementById(resizerId);
      const panel = document.getElementById(panelId);
      if (!resizer || !panel) return;
      let startX = 0, startW = 0;
      const onMove = ev => {
        const dx = ev.clientX - startX;
        const newW = isRight ? Math.min(460, Math.max(260, startW - dx)) : Math.min(480, Math.max(240, startW + dx));
        panel.style.width = `${newW}px`;
      };
      const onUp = () => {
        resizer.classList.remove("dragging");
        document.removeEventListener("mousemove", onMove);
        document.removeEventListener("mouseup", onUp);
      };
      resizer.addEventListener("mousedown", ev => {
        ev.preventDefault();
        startX = ev.clientX;
        startW = panel.getBoundingClientRect().width;
        resizer.classList.add("dragging");
        document.addEventListener("mousemove", onMove);
        document.addEventListener("mouseup", onUp);
      });
    };
    setupResizer("chatLeftResizer", "msgColLeft", false);

    // XABAR USTIDAGI O'NG TUGMA KONTEKST MENYUSI AMALLARI (JAVOB YOZISH, TAHRIRLASH, NUSXALASH, TANLASH, O'CHIRISH)
    const composeBanner = document.getElementById("chatComposeStateBanner");
    const composeTitle = document.getElementById("composeStateTitle");
    const composePrev = document.getElementById("composeStatePreview");
    const sendBtnTxt = document.getElementById("chatSendBtnText");

    const chatMsgInpEl = document.getElementById("chatMessageInput");
    const syncChatTextareaHeight = (el) => {
      if (!el) return;
      el.style.height = "auto";
      el.style.height = `${Math.min(120, Math.max(22, el.scrollHeight))}px`;
    };

    const updateMainSendOrMicBtn = () => {
      if (window._bissSyncSendOrMicIcon) { window._bissSyncSendOrMicIcon(); return; }
      const inp = document.getElementById("chatMessageInput");
      const btn = document.getElementById("btnMainSendOrMic");
      const micSvg = document.getElementById("iconMicSvg");
      const planeSvg = document.getElementById("iconSendPlaneSvg");
      if (!btn || !micSvg || !planeSvg) return;

      const hasText = inp && inp.value.trim().length > 0;
      if (hasText) {
        micSvg.style.display = "none";
        planeSvg.style.display = "block";
        btn.title = "Yuborish";
        btn.classList.add("mode-send");
        btn.classList.remove("mode-mic");
      } else {
        micSvg.style.display = "block";
        planeSvg.style.display = "none";
        btn.title = "Ovozli xabar yozish";
        btn.classList.add("mode-mic");
        btn.classList.remove("mode-send");
      }
    };
    window._bissUpdateSendOrMicBtn = updateMainSendOrMicBtn;

    chatMsgInpEl?.addEventListener("input", () => {
      syncChatTextareaHeight(chatMsgInpEl);
      updateMainSendOrMicBtn();
    });
    chatMsgInpEl?.addEventListener("keyup", updateMainSendOrMicBtn);
    chatMsgInpEl?.addEventListener("change", updateMainSendOrMicBtn);

    chatMsgInpEl?.addEventListener("keydown", e => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        document.getElementById("chatSendForm")?.requestSubmit();
      }
    });

    // Tugma bosilganda matn bo'lsa formani yuborish, bo'sh bo'lsa ovozli yozishni ochish
    document.getElementById("btnMainSendOrMic")?.addEventListener("click", e => {
      e.preventDefault();
      const inp = document.getElementById("chatMessageInput");
      if (inp && inp.value.trim().length > 0) {
        document.getElementById("chatSendForm")?.requestSubmit();
      } else {
        const sendForm = document.getElementById("chatSendForm");
        const voiceBar = document.getElementById("chatVoiceRecorderBar");
        if (voiceBar && sendForm) {
          sendForm.style.display = "none";
          voiceBar.style.display = "flex";
        }
      }
    });

    document.getElementById("btnCancelVoiceRec")?.addEventListener("click", () => {
      const sendForm = document.getElementById("chatSendForm");
      const voiceBar = document.getElementById("chatVoiceRecorderBar");
      if (voiceBar) voiceBar.style.display = "none";
      if (sendForm) sendForm.style.display = "flex";
      updateMainSendOrMicBtn();
    });

    document.getElementById("btnSendVoiceRec")?.addEventListener("click", () => {
      const sendForm = document.getElementById("chatSendForm");
      const voiceBar = document.getElementById("chatVoiceRecorderBar");
      if (voiceBar) voiceBar.style.display = "none";
      if (sendForm) sendForm.style.display = "flex";
      RealtimeChatSocket.emitMessage(state.activeChatId, {
        sender: state.teacherName,
        role: "Ustoz",
        roleCls: "rt-main",
        avatar: state.teacherAvatar,
        mine: true,
        date: "Bugun, 24-Oktyabr",
        time: getNowTimeStr(),
        text: "",
        isVoice: true,
        voiceDuration: "00:15"
      });
      showToast("Ovozli xabar yuborildi");
      updateMainSendOrMicBtn();
    });

    // Boshlang'ich holatda tekshirish
    updateMainSendOrMicBtn();

    const clearComposeState = () => {
      state.editingMsgIndex = null;
      state.replyingToMsg = null;
      window._bissReplyTarget = null;
      if (composeBanner) {
        composeBanner.classList.remove("active");
        composeBanner.style.setProperty("display", "none", "important");
      }
      if (sendBtnTxt) sendBtnTxt.textContent = "Yuborish";
      syncChatTextareaHeight(chatMsgInpEl);
    };
    document.getElementById("btnCancelComposeState")?.addEventListener("click", clearComposeState);

    document.querySelectorAll("#chatMsgContextMenu .chat-dots-item").forEach(btn => {
      btn.addEventListener("click", e => {
        e.stopPropagation();
        document.getElementById("chatMsgContextMenu")?.classList.remove("open");
        const act = btn.dataset.ctx;
        const list = GROUP_CHAT_HISTORY[state.activeChatId] || [];
        const msg = list[state.contextMsgIndex];
        const inp = document.getElementById("chatMessageInput");
        if (!msg) return;

        if (act === "edit") {
          state.editingMsgIndex = state.contextMsgIndex;
          state.replyingToMsg = null;
          if (composeBanner) composeBanner.style.display = "flex";
          if (composeTitle) composeTitle.textContent = "Xabarni tahrirlash";
          if (composePrev) composePrev.textContent = msg.text;
          if (sendBtnTxt) sendBtnTxt.textContent = "Saqlash";
          if (inp) { inp.value = msg.text; syncChatTextareaHeight(inp); inp.focus(); }
        } else if (act === "reply") {
          const sName = msg.mine ? "Siz" : msg.sender;
          const sTxt = msg.text || (msg.isVoice ? "Ovozli xabar" : (msg.isPhoto ? "Foto" : (msg.docName || "Hujjat")));
          state.replyingToMsg = { sender: sName, text: sTxt, midx: state.contextMsgIndex };
          window._bissReplyTarget = { sender: sName, text: sTxt, midx: state.contextMsgIndex };
          state.editingMsgIndex = null;
          if (composeBanner) {
            composeBanner.dataset.targetMidx = state.contextMsgIndex;
            composeBanner.dataset.targetText = sTxt;
            composeBanner.classList.add("active");
            composeBanner.style.setProperty("display", "flex", "important");
          }
          if (composeTitle) composeTitle.textContent = sName;
          if (composePrev) composePrev.textContent = sTxt;
          if (sendBtnTxt) sendBtnTxt.textContent = "Yuborish";
          inp?.focus();
        } else if (act === "copy") {
          navigator.clipboard?.writeText(msg.text);
          showToast("Xabar matni nusxalandi");
        } else if (act === "forward") {
          if (window._bissOpenForwardModal) {
            window._bissOpenForwardModal(msg);
          }
        } else if (act === "select") {
          state.chatSelectMode = true;
          state.selectedMsgIndices = [state.contextMsgIndex];
          renderMessagesStreamAndRightPanel();
        } else if (act === "delete") {
          list.splice(state.contextMsgIndex, 1);
          renderMessagesScreen();
          showToast("Xabar o'chirildi");
        }
      });
    });

    // REAL-TIME SOCKET ORQALI XABAR YUBORISH YOKI TAHRIRLANGAN XABARNI SAQLASH
    RealtimeChatSocket.onMessage(() => {
      renderMessagesScreen();
    });

    document.getElementById("chatSendForm")?.addEventListener("submit", e => {
      e.preventDefault();
      const inp = document.getElementById("chatMessageInput");
      if (!inp || !inp.value.trim()) return;
      const val = inp.value.trim();

      if (state.editingMsgIndex !== null) {
        const list = GROUP_CHAT_HISTORY[state.activeChatId] || [];
        if (list[state.editingMsgIndex]) {
          list[state.editingMsgIndex].text = val;
          list[state.editingMsgIndex].edited = true;
          getChatMeta(state.activeChatId).lastText = val;
        }
        inp.value = "";
        clearComposeState();
        renderMessagesScreen();
        showToast("Xabar muvaffaqiyatli tahrirlandi");
        return;
      }

      RealtimeChatSocket.emitMessage(state.activeChatId, {
        sender: state.teacherName,
        role: "Ustoz",
        roleCls: "rt-main",
        avatar: state.teacherAvatar,
        mine: true,
        date: "Bugun, 24-Oktyabr",
        time: getNowTimeStr(),
        text: val,
        replyTo: (window._bissReplyTarget || state.replyingToMsg) || null
      });
      inp.value = "";
      syncChatTextareaHeight(inp);
      updateMainSendOrMicBtn();
      clearComposeState();
      window._bissReplyTarget = null;
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => { init(); bindExtraControls(); });
  } else {
    init();
    bindExtraControls();

    // GLOBAL EXPOSE for extra_features.js
    window._bissState = state;
    window.GROUP_CHAT_HISTORY = GROUP_CHAT_HISTORY;
    window._bissRenderMessages = renderMessagesScreen;
    window._bissTeacherName = state.teacherName;
  }
})();

