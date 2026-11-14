export const AVT = [
  'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=100&auto=format&fit=crop&q=80',
  'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=100&auto=format&fit=crop&q=80',
  'https://images.unsplash.com/photo-1544005313-94ddf0286df2?w=100&auto=format&fit=crop&q=80',
  'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=100&auto=format&fit=crop&q=80',
  'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=100&auto=format&fit=crop&q=80',
  'https://images.unsplash.com/photo-1519085360753-af0119f7cbe7?w=100&auto=format&fit=crop&q=80',
  'https://images.unsplash.com/photo-1522075469751-3a6694fb2f61?w=100&auto=format&fit=crop&q=80',
  'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=100&auto=format&fit=crop&q=80',
];

export const DEFAULT_TEACHER_PROFILE = {
  name: 'Javohir Abdurasulov',
  phone: '+998 90 123 45 67',
  role: 'Katta ustoz (IELTS 8.5 • CELTA)',
  branch: 'Chilonzor Bosh Filiali',
  telegram: '@javohir_ielts_bis',
  bio: 'Cambridge & Interactive Smartboard',
  sharePct: 52,
  avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=160&auto=format&fit=crop&q=80',
};

export const INITIAL_GROUPS = [
  { id: 'ENG-253', sortMin: 540, name: 'ENG-253', level: 'Pre-Intermediate', room: '2-xona', sched: 'odd', daysList: ['Dushanba', 'Chorshanba', 'Juma'], daysUz: 'Dushanba – Chorshanba – Juma', time: '09:00 – 10:30', price: 500000, paidCount: 13, unpaidCount: 1, rating: 88, attPct: 92, hwPct: 86, chartPts: [76, 81, 85, 88], skills: [90, 85, 82, 74, 72] },
  { id: 'GEN-210', sortMin: 630, name: 'GEN-210', level: 'Elementary', room: '4-xona', sched: 'even', daysList: ['Seshanba', 'Payshanba', 'Shanba'], daysUz: 'Seshanba – Payshanba – Shanba', time: '10:30 – 12:00', price: 500000, paidCount: 13, unpaidCount: 1, rating: 85, attPct: 89, hwPct: 82, chartPts: [72, 77, 81, 85], skills: [84, 80, 78, 70, 65] },
  { id: 'ENG-512', sortMin: 840, name: 'ENG-512', level: 'Pre-Intermediate', room: '3-xona', sched: 'odd', daysList: ['Dushanba', 'Chorshanba', 'Payshanba', 'Juma'], daysUz: 'Dushanba – Chorshanba – Juma', time: '14:00 – 15:30', isLive: true, price: 500000, paidCount: 14, unpaidCount: 2, rating: 91, attPct: 90, hwPct: 78, chartPts: [78, 83, 88, 91], skills: [88, 82, 76, 64, 54] },
  { id: 'ENG-754', sortMin: 930, name: 'ENG-754', level: 'Intermediate', room: '5-xona', sched: 'odd', daysList: ['Dushanba', 'Chorshanba', 'Juma'], daysUz: 'Dushanba – Chorshanba – Juma', time: '15:30 – 17:00', price: 550000, paidCount: 12, unpaidCount: 2, rating: 79, attPct: 82, hwPct: 74, chartPts: [70, 73, 76, 79], skills: [80, 76, 72, 62, 58] },
  { id: 'KIDS-105', sortMin: 960, name: 'KIDS-105', level: 'Kids English', room: '6-xona', sched: 'daily', daysList: ['Dushanba', 'Seshanba', 'Chorshanba', 'Payshanba', 'Juma'], daysUz: 'Har kuni: Dushanba – Juma', time: '16:00 – 17:00', price: 450000, paidCount: 14, unpaidCount: 0, rating: 93, attPct: 96, hwPct: 91, chartPts: [82, 86, 90, 93], skills: [92, 94, 88, 80, 86] },
  { id: 'IELTS-104', sortMin: 1020, name: 'IELTS-104', level: 'IELTS Academic', room: '1-xona', sched: 'odd', daysList: ['Dushanba', 'Chorshanba', 'Juma'], daysUz: 'Dushanba – Chorshanba – Juma', time: '17:00 – 18:30', price: 650000, paidCount: 15, unpaidCount: 0, rating: 95, attPct: 97, hwPct: 94, chartPts: [85, 89, 92, 95], skills: [95, 92, 94, 88, 86] },
  { id: 'GEN-104', sortMin: 1110, name: "GEN-104 (O'rindosh)", level: 'Pre-Intermediate', room: '3-xona', sched: 'even', daysList: ['Seshanba', 'Payshanba', 'Shanba'], daysUz: 'Seshanba – Payshanba – Shanba', time: '18:30 – 20:00', isZamena: true, price: 500000, paidCount: 11, unpaidCount: 0, rating: 83, attPct: 86, hwPct: 80, chartPts: [74, 78, 81, 83], skills: [82, 79, 75, 68, 62] },
];

export const UNITS_LIST = [
  { code: 'Unit 1.1', title: 'Pre-Intermediate • Unit 1.1', topic: "So'roq gaplar va Present Simple", level: 'Pre-Intermediate', pages: 'Kitob 12–13-betlar' },
  { code: 'Unit 1.2', title: 'Pre-Intermediate • Unit 1.2', topic: "Sifatlar va Old ko'makchilar (Prepositions)", level: 'Pre-Intermediate', pages: 'Kitob 14–15-betlar' },
  { code: 'Unit 12.3', title: 'Pre-Intermediate • Unit 12.3', topic: "Past Continuous va Past Simple bog'lanishi", level: 'Pre-Intermediate', pages: 'Kitob 42–43-betlar' },
  { code: 'Unit 12.4', title: 'Pre-Intermediate • Unit 12.4', topic: "Modal fe'llar (Must / Have to / Should)", level: 'Pre-Intermediate', pages: 'Kitob 44–45-betlar' },
];

export const INITIAL_STUDENTS = [
  { id: 'S-1042', name: 'Baxtiyorov Sardor', group: 'ENG-512', phone: '+998 90 123 45 67', avatar: AVT[7], status: 'green_list', finance: 'paid', price: 500000, lastPaid: '04.10.2026', nextPaid: '04.11.2026', rating: 92, weak: "Mavzuni to'liq o'zlashtirgan", hwDone: true, att: 'present', act: 5, coins: 45, appeal: false, history: [{ date: '14-Okt', unit: 'Unit 11.2', score: 88 }, { date: '19-Okt', unit: 'Unit 12.1', score: 90 }, { date: '22-Okt', unit: 'Unit 12.3', score: 92 }] },
  { id: 'S-10024', name: 'Aliyev Sardor', group: 'ENG-512', phone: '+998 90 456 78 90', avatar: AVT[3], status: 'red_list', finance: 'pending', price: 500000, lastPaid: '25.09.2026', nextPaid: '25.10.2026 (3 kun qoldi)', rating: 54, weak: "4-mashq: Past Continuous so'roq shakli", hwDone: false, att: 'present', act: 3, coins: 15, appeal: true, history: [{ date: '14-Okt', unit: 'Unit 11.2', score: 62 }, { date: '19-Okt', unit: 'Unit 12.1', score: 48 }, { date: '22-Okt', unit: 'Unit 12.3', score: 54 }] },
  { id: 'S-1018', name: 'Mirsaid Komilov', group: 'ENG-512', phone: '+998 93 222 33 44', avatar: AVT[1], status: 'green_list', finance: 'paid', price: 500000, lastPaid: '02.10.2026', nextPaid: '02.11.2026', rating: 96, weak: 'Barcha mashqlarni 1-urinishda 95%+ bajargan', hwDone: true, att: 'present', act: 5, coins: 80, appeal: false, history: [{ date: '14-Okt', unit: 'Unit 11.2', score: 94 }, { date: '19-Okt', unit: 'Unit 12.1', score: 95 }, { date: '22-Okt', unit: 'Unit 12.3', score: 96 }] },
  { id: 'S-1055', name: 'Karimov Jasur', group: 'ENG-512', phone: '+998 94 555 66 77', avatar: AVT[6], status: 'red_list', finance: 'paid', price: 500000, lastPaid: '08.10.2026', nextPaid: '08.11.2026', rating: 45, weak: "Noto'g'ri fe'llar (Irregular Verbs) yodlanmagan", hwDone: false, att: 'late', act: 2, coins: 10, supportBooked: 'Bugun 15:30', history: [{ date: '14-Okt', unit: 'Unit 11.2', score: 52 }, { date: '19-Okt', unit: 'Unit 12.1', score: 42 }, { date: '22-Okt', unit: 'Unit 12.3', score: 45 }] },
  { id: 'S-1061', name: 'Nilufar Toshmatova', group: 'ENG-512', phone: '+998 97 888 99 11', avatar: AVT[2], status: 'new_trial', isNew: true, finance: 'pending', price: 500000, lastPaid: '1-bepul sinov darsi', nextPaid: '24.10.2026', rating: 85, weak: "Sinov darsidagi yangi o'quvchi", hwDone: true, att: 'present', act: 4, coins: 10, history: [{ date: '22-Okt', unit: 'Unit 12.3 (Sinov)', score: 85 }] },
  { id: 'S-1073', name: 'Diyora Saidova', group: 'ENG-512', phone: '+998 91 333 44 55', avatar: AVT[4], status: 'potential_fail', finance: 'shield', price: 500000, lastPaid: 'Qabulxona tasdiqlagan', nextPaid: '28.10.2026', rating: 72, weak: 'Yordamchi ustoz bilan 4-mashqni yopdi', hwDone: true, supportFixed: true, att: 'present', act: 4, coins: 25, history: [{ date: '14-Okt', unit: 'Unit 11.2', score: 68 }, { date: '19-Okt', unit: 'Unit 12.1', score: 70 }, { date: '22-Okt', unit: 'Unit 12.3', score: 72 }] },
  { id: 'S-1089', name: "Bekzod O'ktamov", group: 'ENG-512', phone: '+998 99 777 11 22', avatar: AVT[5], status: 'black_list', finance: 'black', price: 500000, lastPaid: "2-dars to'lov qilinmagan", nextPaid: "Qarzdor (500,000 so'm)", rating: 38, weak: "To'lov kechikkani sababli bloklangan", hwDone: false, att: 'absent', act: 1, coins: 0, history: [{ date: '14-Okt', unit: 'Unit 11.2', score: 50 }, { date: '19-Okt', unit: 'Unit 12.1', score: 38 }] },
  { id: 'S-1094', name: 'Aziza Mahmudova', group: 'ENG-253', phone: '+998 90 999 00 11', avatar: AVT[0], status: 'green_list', finance: 'paid', price: 500000, lastPaid: '05.10.2026', nextPaid: '05.11.2026', rating: 94, weak: "Grammatika va nutq ko'nikmasi a'lo", hwDone: true, att: 'present', act: 5, coins: 65, history: [{ date: '19-Okt', unit: 'Unit 12.1', score: 94 }, { date: '22-Okt', unit: 'Unit 12.3', score: 94 }] },
  { id: 'S-1102', name: 'Akhmad Rakhimov', group: 'ENG-754', phone: '+998 93 654 32 10', avatar: 'https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?w=100&auto=format&fit=crop&q=80', status: 'potential_fail', finance: 'paid', price: 550000, lastPaid: '10.10.2026', nextPaid: '10.11.2026', rating: 68, weak: "Og'zaki nutqda ravonlik ustida ishlash kerak", hwDone: false, att: 'absent', act: 3, coins: 20, history: [{ date: '19-Okt', unit: 'Unit 12.1', score: 66 }, { date: '22-Okt', unit: 'Unit 12.3', score: 68 }] },
  { id: 'S-1115', name: 'Diyorbek Nurmatov', group: 'IELTS-104', phone: '+998 90 321 65 47', avatar: 'https://images.unsplash.com/photo-1501196354995-cbb51c65aaea?w=100&auto=format&fit=crop&q=80', status: 'green_list', finance: 'paid', price: 650000, lastPaid: '01.10.2026', nextPaid: '01.11.2026', rating: 95, weak: 'IELTS Writing Task 2 — Band 7.5', hwDone: true, att: 'present', act: 5, coins: 90, history: [{ date: '19-Okt', unit: 'IELTS Writing', score: 94 }, { date: '22-Okt', unit: 'IELTS Reading', score: 95 }] },
];

export const STATUS_CARDS_META = [
  { key: 'active', label: "Faol o'quvchilar", sub: "To'lov qilgan va darsda faol", count: 92, pct: 94, color: '#059669', bg: '#D1FAE5', tabs: ['Barchasi', '09:00 • ENG-253', '14:00 • ENG-512', '17:00 • IELTS-104'] },
  { key: 'new_trial', label: 'Sinov darsidagilar', sub: '1-bepul sinov darsidagi yangilar', count: 4, pct: 100, color: '#2563EB', bg: '#DBEAFE', tabs: ['Bugun 1-darsda', 'Xulosa kutilmoqda', 'Guruhga qabul qilingan'] },
  { key: 'green_list', label: "A'lochilar (80%+)", sub: "Yuqori o'zlashtirayotganlar", count: 64, pct: 78, color: '#059669', bg: '#ECFDF5', tabs: ['Barchasi', '90%+ natijalilar', "Guruhlar bo'yicha"] },
  { key: 'potential_fail', label: 'Xavf guruhi (60–79%)', sub: "Qo'shimcha e'tibor kerak", count: 14, pct: 68, color: '#D97706', bg: '#FEF3C7', tabs: ['Barchasi', 'Uy vazifasi past', "Og'zaki nutqi past"] },
  { key: 'red_list', label: 'Qoloqlar (<60%)', sub: 'Yordamchi ustozga biriktirilgan', count: 6, pct: 48, color: '#E11D48', bg: '#FFE4E6', tabs: ["Ko'mak darsi kerak", 'Yordamchi ustozga yozilgan', 'Topshirib yopganlar'] },
  { key: 'absent', label: 'Bugun kelmaganlar', sub: 'Sababli va sababsiz dars qoldirgan', count: 5, pct: 35, color: '#EA580C', bg: '#FFEDD5', tabs: ['Sababsiz kelmagan', 'Qabulxona ogohlantirgan', 'Kechikib kelganlar'] },
  { key: 'black_list', label: "To'lovi qarzdorlar", sub: "2-dars to'lovsiz (Bloklangan)", count: 6, pct: 25, color: '#0F172A', bg: '#E2E8F0', tabs: ["Bloklangan o'quvchilar", 'Muddati 3 kun qolganlar'] },
  { key: 'lost', label: 'Guruhdan ketganlar', sub: "Shu oyda o'qishni to'xtatgan", count: 1, pct: 12, color: '#64748B', bg: '#F1F5F9', tabs: ["Uzrli sabab (Ko'chish/Salomatlik)", 'Uzrsiz ketganlar'] },
];

export const SKILL_NAMES_UZ = [
  { label: 'Grammatika (Qoidalar va zamonlar)', status: 'green_list' },
  { label: "So'z boyligi (Yangi lug'atlar)", status: 'green_list' },
  { label: "O'qib tushunish (Matn tahlili)", status: 'potential_fail' },
  { label: 'Yozma nutq (Insho va xulosa)', status: 'potential_fail' },
  { label: "Og'zaki nutq (Talaffuz va ravonlik)", status: 'red_list' },
];

export const GROUP_SYLLABUS_MAP = {
  'ENG-253': { bookId: 'bk-ef-b1', unitCode: 'Unit 12.1', topic: 'Present Perfect va Past Simple farqi', pages: '38–39-betlar', hwText: 'Workbook 28-bet (1–4 mashqlar) + Audio Track 2.11', grammarNote: "have/has + V3 (natija muhim) vs V2/ed (aniq o'tgan zamon vaqti bilan)." },
  'GEN-210': { bookId: 'bk-ef-a2', unitCode: 'Unit 6.2', topic: 'Object Pronouns va Like + V-ing', pages: '24–25-betlar', hwText: 'Workbook 16-bet + Audio Track 1.42 eshitish', grammarNote: 'me, you, him, her, it, us, them + Verb-ing shakllari.' },
  'ENG-512': { bookId: 'bk-ef-b1', unitCode: 'Unit 12.3', topic: "Past Continuous va Past Simple bog'lanishi", pages: '42–43-betlar', hwText: 'Workbook 31-bet (Past Continuous) + Audio Track 2.14', grammarNote: 'was / were + V-ing (uzoq davom etgan harakat) + when/while + Past Simple.' },
  'ENG-754': { bookId: 'bk-out-b2', unitCode: 'Unit 8.2', topic: 'First & Second Conditionals (Real va Unreal)', pages: '54–55-betlar', hwText: 'Workbook 40-bet + Essay Outline yozish', grammarNote: 'If + Present Simple, will + V1 / If + Past Simple, would + V1.' },
  'KIDS-105': { bookId: 'bk-ef-a1', unitCode: 'Unit 4.1', topic: 'At the Market — Countable & Uncountable Nouns', pages: '32–33-betlar', hwText: "Activity Book 22-bet (rasmli lug'at) + Track 1.14", grammarNote: "How much / How many, some / any olmoslari va meva-sabzavot lug'ati." },
  'IELTS-104': { bookId: 'bk-ielts-19', unitCode: 'Test 2 • Passage 2', topic: 'Academic Reading: Matching Headings & Writing Task 2', pages: '48–52-betlar', hwText: "Cambridge 19 Test 2 Reading Passage 3 + 250 so'zlik Essay", grammarNote: 'Paragraph main idea tahlili va Opinion Essay kirish paragrafi.' },
  'GEN-104': { bookId: 'bk-murphy-b1', unitCode: 'Unit 12.3', topic: "Past Continuous va Old ko'makchilar (Prepositions)", pages: '42–43-betlar', hwText: 'Murphy Grammar 14-unit mashqlari + Audio Track 2.14', grammarNote: "was/were + V-ing hamda at / in / on vaqt va joy old ko'makchilari." },
};

export const LIBRARY_BOOKS_CATALOG = [
  {
    id: 'bk-ef-a1',
    title: "English File Beginner (4th Edition) — Student's Book",
    author: 'Christina Latham-Koenig, Clive Oxenden (Oxford)',
    level: 'Beginner',
    levelBadge: 'Beginner (A1)',
    category: 'books',
    pagesCount: 152,
    likes: 42,
    views: 618,
    isNew: false,
    assignedGroups: ['KIDS-105'],
    cover: 'https://images.unsplash.com/photo-1544716278-ca5e3f4abd8c?w=480&auto=format&fit=crop&q=80',
    desc: "Noldan boshlovchilar uchun kundalik muloqot, asosiy grammatika, talaffuz jadvallari va interaktiv eshitish mashqlari jamlangan darslik.",
    teachersGuide: {
      duration: '80 daqiqa',
      steps: [
        "1. Warm-up (10 daqiqa): O'tgan darsdagi 12 ta asosiy so'zni tezkor savol-javob orqali tekshirish.",
        "2. Grammar Presentation (20 daqiqa): TV doskada 'To be (am/is/are)' jadvalini misollar bilan tushuntirish.",
        '3. Listening & Pronunciation (20 daqiqa): Track 1.14 ni qo\'yib berish va juftlikda dialogni mashq qilish.',
        '4. Controlled Practice (20 daqiqa): 12–13-betdagi 3- va 4-mashqlarni bajarish va javoblarni ekranda tekshirish.',
      ],
      answers: "1-mashq: 1) am  2) is  3) are  4) isn't  5) Are you  |  2-mashq: 1-B, 2-A, 3-C, 4-A",
    },
    tracks: [
      { code: 'Track 1.14', title: 'Unit 1 — Introducing Yourself & Countries', dur: '02:18', script: "A: Hello, I'm Marco. What's your name? B: Hi Marco, I'm Sofia from Spain." },
      { code: 'Track 1.15', title: 'Pronunciation — Vowel Sounds & Numbers 1–20', dur: '01:45', script: 'Listen and repeat: one, two, three, four, five, six, seven, eight...' },
    ],
    worksheets: [
      { title: "Worksheet 1.1 — Verb 'To Be' & Possessive Adjectives", pages: '2 bet • PDF (Chop etishga tayyor)' },
      { title: 'Vocabulary Flashcards — Countries & Nationalities', pages: '4 bet • Rasmli tarqatma' },
    ],
  },
  {
    id: 'bk-story-a1',
    title: 'A Promised Land — Graded Reader (Starter Level)',
    author: 'Oxford Bookworms • Adapted Edition',
    level: 'Beginner',
    levelBadge: 'Beginner (A1)',
    category: 'books',
    pagesCount: 64,
    likes: 34,
    views: 563,
    isNew: true,
    assignedGroups: [],
    cover: 'https://images.unsplash.com/photo-1512820790803-83ca734da794?w=480&auto=format&fit=crop&q=80',
    desc: "Boshlang'ich darajadagi o'quvchilar uyda o'qishi va so'z boyligini oshirishi uchun soddalashtirilgan badiiy-biografik kitob va audio to'plam.",
    teachersGuide: {
      duration: "Mustaqil o'qish + 15 daq muhokama",
      steps: [
        "1. Pre-reading: Kitob muqovasi va 1-bobdagi 10 ta kalit so'zni tushuntirish.",
        "2. Reading Task: Uyda 1–12-betlarni o'qib kelish va audio yozuvni eshitish.",
        "3. Post-reading Quiz: Dars boshida 5 ta savollik qisqa og'zaki retelling o'tkazish.",
      ],
      answers: 'Chapter 1 Quiz: 1) True  2) False  3) Honolulu  4) To study law  5) True',
    },
    tracks: [
      { code: 'Chapter 1 Audio', title: 'Early Years & Dreams (Full Narration)', dur: '04:32', script: 'Every big journey begins with a small step and a curious mind...' },
    ],
    worksheets: [{ title: 'Reading Comprehension Questions (Chapters 1–3)', pages: '2 bet • PDF' }],
  },
  {
    id: 'bk-ef-a2',
    title: "English File Elementary — Student's Book & Workbook",
    author: 'Clive Oxenden, Paul Seligson (Oxford)',
    level: 'Elementary',
    levelBadge: 'Elementary (A2)',
    category: 'books',
    pagesCount: 164,
    likes: 58,
    views: 740,
    isNew: false,
    assignedGroups: ['GEN-210'],
    cover: 'https://images.unsplash.com/photo-1497633762265-9d179a990aa6?w=480&auto=format&fit=crop&q=80',
    desc: "Elementary (A2) guruhlari uchun asosiy darslik. Grammatika qoidalari, lug'at banki va kommunikativ mashqlar to'plami.",
    teachersGuide: {
      duration: '90 daqiqa',
      steps: [
        '1. Homework Check (12 daqiqa): Workbook 15-betdagi mashqlarni tezkor tekshirish.',
        '2. Grammar Focus (25 daqiqa): Object Pronouns (me, him, her, us, them) va Like/Love/Hate + V-ing.',
        "3. Listening Drill (20 daqiqa): Track 1.42 dialogini eshitish va bo'sh joylarni to'ldirish.",
        "4. Speaking Activity (25 daqiqa): 'Find someone who...' jadvali bilan guruhda suhbat.",
      ],
      answers: '3A-mashq: 1) it  2) him  3) them  4) us  5) her  |  3B-mashq: 1) cooking  2) cycling  3) reading',
    },
    tracks: [
      { code: 'Track 1.42', title: 'Unit 6.2 — What do you think of it?', dur: '02:50', script: "Do you like classical music? Yes, I love it! What about heavy metal? I can't stand it." },
      { code: 'Track 1.43', title: 'Sentence Stress & Intonation Practice', dur: '01:55', script: 'Listen to the stressed words in each sentence and repeat.' },
    ],
    worksheets: [
      { title: 'Grammar Handout 6.2 — Object Pronouns vs Subject Pronouns', pages: '2 bet • PDF' },
      { title: 'Extra Speaking Cards — Free Time Activities', pages: '1 bet • PDF' },
    ],
  },
  {
    id: 'bk-alibaba-a2',
    title: 'Alibaba: The House That Jack Ma Built (Reader A2)',
    author: 'Duncan Clark • Graded Business Reader',
    level: 'Elementary',
    levelBadge: 'Elementary (A2)',
    category: 'books',
    pagesCount: 86,
    likes: 39,
    views: 590,
    isNew: true,
    assignedGroups: [],
    cover: 'https://images.unsplash.com/photo-1589829085413-56de8ae18c73?w=480&auto=format&fit=crop&q=80',
    desc: "Ingliz tili o'qituvchisi bo'lgan Jek Maning dunyodagi eng yirik kompaniyalardan birini qanday qurgani haqida motivatsion o'quv kitobi.",
    teachersGuide: {
      duration: 'Uyga vazifa (Extended Reading)',
      steps: [
        "1. Haftalik vazifa sifatida 10 betdan o'qish va yangi 15 ta biznes/kundalik iborani yozib olish.",
        '2. Juma kungi darsda 3 daqiqalik summary taqdimot qilish.',
      ],
      answers: 'Vocabulary Key: 1) entrepreneur  2) customer  3) persist  4) global  5) teaching',
    },
    tracks: [
      { code: 'Audio Part 1', title: 'From English Teacher to Tech Founder', dur: '05:14', script: 'In Hangzhou, young Jack rode his bicycle every morning to practice English with tourists...' },
    ],
    worksheets: [{ title: 'Book Summary & New Words Template', pages: '1 bet • PDF' }],
  },
  {
    id: 'bk-ef-b1',
    title: "English File Pre-Intermediate (B1) — Student's Book",
    author: 'Christina Latham-Koenig, Clive Oxenden (Oxford)',
    level: 'Pre-Intermediate',
    levelBadge: 'Pre-Intermediate (B1)',
    category: 'books',
    pagesCount: 168,
    likes: 84,
    views: 1240,
    isNew: true,
    assignedGroups: ['ENG-512', 'ENG-253', 'GEN-104'],
    cover: 'https://images.unsplash.com/photo-1532012197267-da84d127e765?w=480&auto=format&fit=crop&q=80',
    desc: "ENG-512, ENG-253 va GEN-104 guruhlarining asosiy darsligi. Unit 12.3 (Past Continuous & Past Simple) to'liq sahifalari, audio treklari va metodik qo'llanmasi bilan.",
    teachersGuide: {
      duration: '90 daqiqa',
      steps: [
        "1. Lead-in (10 daqiqa): 'Kecha soat 20:00 da nima qilayotgan edingiz?' savoli bilan Past Continuous-ga kirish.",
        "2. Grammar Explanation (25 daqiqa): 42-betdagi jadval asosida uzoq harakat (was/were + V-ing) va uni kesib o'tgan qisqa harakat (Past Simple) formulasini TV doskada chizib ko'rsatish.",
        '3. Listening Comprehension (20 daqiqa): Track 2.14 va Track 2.15 ni eshitib, 43-betdagi mashqni bajarish.',
        "4. Production & Homework (15 daqiqa): O'quvchilar juftlikda hikoya tuzadi; yakunda 1-klikda Workbook 31-bet uyga vazifa qilib yuboriladi.",
      ],
      answers: "4-mashq javoblari (43-bet): 1) were you doing  2) was watching  3) did you see  4) was driving  5) called  6) weren't listening",
    },
    tracks: [
      { code: 'Track 2.14', title: 'Unit 12.3 — Past Continuous Dialogues (p. 42)', dur: '03:12', script: '1. I was studying in the library when my friend called me. 2. What were you doing at 8:00 PM yesterday evening? 3. While they were playing football in the park, it suddenly started to rain.' },
      { code: 'Track 2.15', title: 'Grammar Bank 12C — Weak Forms of Was / Were', dur: '02:05', script: "Notice how 'was' and 'were' are pronounced in affirmative sentences vs short answers." },
      { code: 'Track 2.16', title: 'Listening Story — A Mysterious Evening in London', dur: '04:18', script: 'Inspector Morton arrived at 9:30 PM. Everyone in the house was doing something different...' },
    ],
    worksheets: [
      { title: 'Worksheet 12.3 — Past Continuous vs Past Simple (Grammar Drill)', pages: '2 bet • PDF (Chop etish va guruhga yuborish uchun)' },
      { title: 'Speaking Board Game — What were you doing when...?', pages: '1 bet • A4 Tarqatma' },
    ],
  },
  {
    id: 'bk-murphy-b1',
    title: 'English Grammar in Use (Blue Murphy — B1/B2)',
    author: 'Raymond Murphy (Cambridge University Press)',
    level: 'Pre-Intermediate',
    levelBadge: 'Pre-Intermediate (B1)',
    category: 'books',
    pagesCount: 380,
    likes: 112,
    views: 1890,
    isNew: false,
    assignedGroups: ['GEN-104', 'ENG-512'],
    cover: 'https://images.unsplash.com/photo-1456513080510-7bf3a84b82f8?w=480&auto=format&fit=crop&q=80',
    desc: "Grammatika qoidalarini televizor ekranida o'quvchilarga sodda misollar bilan tushuntirish va uyga qo'shimcha grammatik mashq berish uchun oltin standart kitob.",
    teachersGuide: {
      duration: 'Grammatika bloki (30 daqiqa)',
      steps: [
        '1. Chap sahifa (Unit 6 & Unit 14): Qoida va 3 ta hayotiy vaziyat rasmini TV ekranda tahlil qilish.',
        "2. O'ng sahifa (Exercises): 6.1, 6.2 va 6.3 mashqlarni doskada birgalikda yechish.",
        '3. Uyga vazifa: Unit 14.1 – 14.4 mashqlarini daftarga yozib kelish uchun guruhga yuborish.',
      ],
      answers: "Unit 6.1: 1) was reading  2) were carrying  3) wasn't looking  |  Unit 6.3: 1) broke / was playing  2) arrived / was waiting",
    },
    tracks: [
      { code: 'Audio Guide 6', title: 'Unit 6 — Past Continuous Examples & Pronunciation', dur: '02:34', script: 'Yesterday Karen and Jim played tennis. They began at 10 o\'clock and finished at 11:30. So, at 10:30 they were playing tennis.' },
    ],
    worksheets: [{ title: 'Murphy Unit 6 & 14 — Extra Practice Sheet with Answer Key', pages: '2 bet • PDF' }],
  },
  {
    id: 'bk-out-b2',
    title: "Outcomes Intermediate (B1+/B2) — Student's Book",
    author: 'Hugh Dellar, Andrew Walkley (National Geographic)',
    level: 'Intermediate',
    levelBadge: 'Intermediate (B2)',
    category: 'books',
    pagesCount: 210,
    likes: 47,
    views: 680,
    isNew: true,
    assignedGroups: ['ENG-754'],
    cover: 'https://images.unsplash.com/photo-1524995997946-a1c2e315a42f?w=480&auto=format&fit=crop&q=80',
    desc: "ENG-754 guruhi uchun jonli tabiiy ingliz tili, akademik collocation'lar va chuqurlashtirilgan grammatika darsligi.",
    teachersGuide: {
      duration: '90 daqiqa',
      steps: [
        "1. Collocations Quiz (15 daqiqa): Unit 8 so'z birikmalarini eslash.",
        "2. Grammar Presentation (25 daqiqa): First & Second Conditionals farqini real vaziyatlarda ko'rsatish.",
        "3. Debate & Speaking (30 daqiqa): Kichik guruhlarda munozara o'tkazish.",
      ],
      answers: "Ex 2 (p. 54): 1) If it rains, we'll stay in  2) If I had more time, I'd learn Spanish  3) unless you hurry",
    },
    tracks: [
      { code: 'Track 3.08', title: 'Unit 8.2 — Real & Hypothetical Situations', dur: '03:40', script: "If we don't leave now, we're going to miss the last train..." },
    ],
    worksheets: [{ title: 'Conditionals Comparison & Collocations Worksheet', pages: '2 bet • PDF' }],
  },
  {
    id: 'bk-ielts-19',
    title: 'Cambridge IELTS 19 Academic — Authentic Practice Tests',
    author: 'Cambridge Assessment English',
    level: 'IELTS',
    levelBadge: 'IELTS Academic',
    category: 'books',
    pagesCount: 144,
    likes: 96,
    views: 1540,
    isNew: true,
    assignedGroups: ['IELTS-104'],
    cover: 'https://images.unsplash.com/photo-1434030216411-0b793f4b4173?w=480&auto=format&fit=crop&q=80',
    desc: "IELTS-104 guruhi uchun 4 ta to'liq haqiqiy imtihon testlari, Listening audiolari, Reading matnlari va Band 8.0+ Writing namunalar kitobi.",
    teachersGuide: {
      duration: '90 daqiqa (IELTS Intensive)',
      steps: [
        '1. Reading Passage 2 Tahlili (30 daqiqa): Matching Headings strategiyasi va sinonimlar jadvali.',
        "2. Listening Section 3 (25 daqiqa): Track 2.03 ni qo'yib, chalg'ituvchi (distractor) javoblarni TV doskada belgilash.",
        '3. Writing Task 2 Strukturasi (35 daqiqa): Band 8.5 namunaviy inshoni ekranda paragrafma-paragraf tahlil qilish.',
      ],
      answers: 'Test 2 Reading Passage 2: 14) iv  15) vii  16) ii  17) v  18) i  19) TRUE  20) NOT GIVEN  21) FALSE',
    },
    tracks: [
      { code: 'Track 2.03', title: 'Test 2 — Listening Section 3 (Academic Discussion)', dur: '06:45', script: "Tutor: So, Liam and Kiara, let's review your research project on urban green spaces..." },
      { code: 'Track 2.04', title: 'Test 2 — Listening Section 4 (University Lecture)', dur: '07:12', script: "Today I'm going to talk about the history of ancient navigation techniques..." },
    ],
    worksheets: [
      { title: 'IELTS Reading Synonym Table & Answer Sheet (Test 2)', pages: '2 bet • PDF' },
      { title: 'Band 8.5 Writing Task 2 Model Essays & Lexical Resource List', pages: '3 bet • PDF' },
    ],
  },
];

export const GROUP_PHOTOS_MAP = {
  'ENG-253': 'https://images.unsplash.com/photo-1523240795612-9a054b0db644?w=160&auto=format&fit=crop&q=80',
  'GEN-210': 'https://images.unsplash.com/photo-1522202176988-66273c2fd55f?w=160&auto=format&fit=crop&q=80',
  'ENG-512': 'https://images.unsplash.com/photo-1517486808906-6ca8b3f04846?w=160&auto=format&fit=crop&q=80',
  'ENG-754': 'https://images.unsplash.com/photo-1529156069898-49953e39b3ac?w=160&auto=format&fit=crop&q=80',
  'KIDS-105': 'https://images.unsplash.com/photo-1503676260728-1c00da094a0b?w=160&auto=format&fit=crop&q=80',
  'IELTS-104': 'https://images.unsplash.com/photo-1434030216411-0b793f4b4173?w=160&auto=format&fit=crop&q=80',
  'GEN-104': 'https://images.unsplash.com/photo-1531482615713-2afd69097998?w=160&auto=format&fit=crop&q=80',
};

export const GROUP_ROSTERS_BY_ID = {
  'ENG-253': [
    { id: 'S-1094', name: 'Aziza Mahmudova', level: 'Pre-Intermediate B1 (94%)', origin: 'Asosiy guruh', online: true, lastSeen: 'Hozir onlayn', avatar: AVT[0] },
    { id: 'S-2011', name: 'Javlonbek Oripov', level: 'Pre-Intermediate B1 (89%)', origin: 'Asosiy guruh', online: true, lastSeen: 'Hozir onlayn', avatar: AVT[1] },
    { id: 'S-2015', name: 'Madina Zufarova', level: 'Elementary A2+ (84%)', origin: 'Mehmon: GEN-210 dan', online: false, lastSeen: '5 daqiqa oldin onlayn edi', avatar: AVT[2] },
    { id: 'S-2019', name: "Ulug'bek Qodirov", level: 'Pre-Intermediate B1 (78%)', origin: 'Asosiy guruh', online: false, lastSeen: 'Bugun 11:20 da kirgan', avatar: AVT[3] },
  ],
  'GEN-210': [
    { id: 'S-3010', name: 'Shoxrux Ismoilov', level: 'Elementary A2 (87%)', origin: 'Asosiy guruh', online: true, lastSeen: 'Hozir onlayn', avatar: AVT[5] },
    { id: 'S-3014', name: 'Zarina Umarova', level: 'Elementary A2 (91%)', origin: 'Asosiy guruh', online: false, lastSeen: '12 daqiqa oldin onlayn edi', avatar: AVT[0] },
    { id: 'S-3018', name: 'Temur Bekmurodov', level: 'Beginner A1+ (75%)', origin: 'Yunusobod filialidan', online: true, lastSeen: 'Hozir onlayn', avatar: AVT[6] },
  ],
  'ENG-512': [
    { id: 'S-1042', name: 'Baxtiyorov Sardor', level: 'Pre-Intermediate B1 (92%)', origin: 'Asosiy guruh', online: true, lastSeen: 'Hozir onlayn', avatar: AVT[7] },
    { id: 'S-10024', name: 'Aliyev Sardor', level: 'Pre-Intermediate B1 (54%)', origin: 'Asosiy guruh', online: true, lastSeen: 'Hozir onlayn', avatar: AVT[3] },
    { id: 'S-1018', name: 'Mirsaid Komilov', level: 'Intermediate B1+ (96%)', origin: 'Guruh sardori', online: true, lastSeen: 'Hozir onlayn', avatar: AVT[1] },
    { id: 'S-1055', name: 'Karimov Jasur', level: 'Elementary A2+ (45%)', origin: 'Boshqa guruhdan: ENG-253', online: false, lastSeen: '8 daqiqa oldin onlayn edi', avatar: AVT[6] },
    { id: 'S-1061', name: 'Nilufar Toshmatova', level: 'Pre-Intermediate B1 (85%)', origin: '1-sinov darsi (Yangi)', online: true, lastSeen: 'Hozir onlayn', avatar: AVT[2] },
    { id: 'S-1073', name: 'Diyora Saidova', level: 'Pre-Intermediate B1 (72%)', origin: 'Asosiy guruh', online: false, lastSeen: 'Bugun 13:50 da kirgan', avatar: AVT[4] },
    { id: 'S-1089', name: "Bekzod O'ktamov", level: 'Elementary A2 (38%)', origin: 'Asosiy guruh', online: false, lastSeen: 'Kecha 21:30 da kirgan', avatar: AVT[5] },
  ],
  'ENG-754': [
    { id: 'S-1102', name: 'Akhmad Rakhimov', level: 'Intermediate B1+ (68%)', origin: 'Asosiy guruh', online: true, lastSeen: 'Hozir onlayn', avatar: AVT[3] },
    { id: 'S-4012', name: 'Kamola Yusupova', level: 'Intermediate B1+ (90%)', origin: 'Asosiy guruh', online: true, lastSeen: 'Hozir onlayn', avatar: AVT[0] },
    { id: 'S-4019', name: 'Sanjar Tursunov', level: 'Pre-Intermediate B1 (76%)', origin: 'Mehmon: ENG-512 dan', online: false, lastSeen: '18 daqiqa oldin onlayn edi', avatar: AVT[1] },
  ],
  'KIDS-105': [
    { id: 'S-5011', name: 'Amirxon Alimov', level: 'Kids Level 3 (95%)', origin: 'Asosiy guruh', online: true, lastSeen: 'Hozir onlayn', avatar: AVT[7] },
    { id: 'S-5015', name: 'Yasmina Rustamova', level: 'Kids Level 3 (93%)', origin: 'Asosiy guruh', online: true, lastSeen: 'Hozir onlayn', avatar: AVT[2] },
    { id: 'S-5021', name: 'Biloliddin Normatov', level: 'Kids Level 2 (86%)', origin: 'Mehmon: KIDS-102 dan', online: false, lastSeen: '35 daqiqa oldin onlayn edi', avatar: AVT[3] },
  ],
  'IELTS-104': [
    { id: 'S-1115', name: 'Diyorbek Nurmatov', level: 'IELTS Band 7.5 (95%)', origin: 'Asosiy guruh', online: true, lastSeen: 'Hozir onlayn', avatar: AVT[1] },
    { id: 'S-6012', name: 'Sevara Abdullayeva', level: 'IELTS Band 7.0 (92%)', origin: 'Asosiy guruh', online: true, lastSeen: 'Hozir onlayn', avatar: AVT[0] },
    { id: 'S-6018', name: 'Boburjon Ergashev', level: 'Upper-Int B2 (87%)', origin: 'Boshqa ustoz guruhidan', online: true, lastSeen: 'Hozir onlayn', avatar: AVT[5] },
    { id: 'S-6023', name: 'Nigina Murodova', level: 'IELTS Band 6.5 (89%)', origin: 'Asosiy guruh', online: false, lastSeen: '7 daqiqa oldin onlayn edi', avatar: AVT[4] },
  ],
  'GEN-104': [
    { id: 'S-7011', name: 'Otabek Xolmatov', level: 'Pre-Intermediate B1 (84%)', origin: "O'rindosh (Shoxrux ustoz)", online: true, lastSeen: 'Hozir onlayn', avatar: AVT[5] },
    { id: 'S-7016', name: 'Maftuna Jalilova', level: 'Pre-Intermediate B1 (88%)', origin: "O'rindosh guruh", online: false, lastSeen: '15 daqiqa oldin onlayn edi', avatar: AVT[2] },
    { id: 'S-7022', name: 'Sardor Qosimov', level: 'Elementary A2+ (74%)', origin: "Mehmon o'quvchi", online: false, lastSeen: 'Bugun 12:40 da kirgan', avatar: AVT[6] },
  ],
};

export const CENTER_STAFF_LIST = [
  { id: 'STF-1', name: 'Malika Ahmedova', role: 'Yordamchi Ustoz (Support)', cls: 'rt-support', online: true, lastSeen: 'Hozir onlayn', avatar: AVT[2] },
  { id: 'STF-2', name: 'Sardorbek Nurmatov', role: "O'quv bo'limi Bosh Admini", cls: 'rt-admin', online: true, lastSeen: 'Hozir onlayn', avatar: AVT[3] },
  { id: 'STF-3', name: 'Dilnoza Karimova', role: "Qabulxona va To'lov Admini", cls: 'rt-admin', online: true, lastSeen: 'Hozir onlayn', avatar: AVT[4] },
  { id: 'STF-4', name: 'Bosh Direktor', role: 'Markaz Rahbariyati', cls: 'rt-admin', online: false, lastSeen: '15 daqiqa oldin onlayn edi', avatar: AVT[1] },
  { id: 'STF-5', name: 'BIS AI Yordamchi', role: "24/7 Qoida va Lug'at Tizimi", cls: 'rt-support', online: true, lastSeen: 'Doim onlayn (24/7)', avatar: AVT[7] },
];

export const INITIAL_CHAT_HISTORY = {
  'ENG-253': [
    { sender: 'Javohir Abdurasulov', role: 'Asosiy Ustoz', roleCls: 'rt-main', mine: true, date: 'Bugun, 24-Oktyabr', time: '08:45', text: 'Xayrli tong ENG-253 guruhi! Bugun soat 09:00 da 2-xonada Present Perfect mavzusini boshlaymiz.' },
    { sender: 'Aziza Mahmudova', role: 'Pre-Intermediate B1 • Asosiy guruh', roleCls: 'rt-student', avatar: AVT[0], mine: false, date: 'Bugun, 24-Oktyabr', time: '08:50', text: "Assalomu alaykum ustoz! Lug'at daftarimdagi 30 ta yangi so'zni yodlab keldim." },
    { sender: 'Madina Zufarova', role: 'Elementary A2+ • Mehmon (GEN-210 dan)', roleCls: 'rt-support', avatar: AVT[2], mine: false, date: 'Bugun, 24-Oktyabr', time: '08:53', text: 'Ustoz, men bugun GEN-210 guruhidan sizning darsingizga mehmon o\'quvchi bo\'lib qatnashsam bo\'ladimi?' },
    { sender: 'Javohir Abdurasulov', role: 'Asosiy Ustoz', roleCls: 'rt-main', mine: true, date: 'Bugun, 24-Oktyabr', time: '08:55', text: 'Albatta Madina, 2-xonaga bemalol kiravering, sizga alohida tarqatma material tayyorlab qo\'ydim.' },
  ],
  'GEN-210': [
    { sender: 'Javohir Abdurasulov', role: 'Asosiy Ustoz', roleCls: 'rt-main', mine: true, date: 'Bugun, 24-Oktyabr', time: '10:15', text: "Hurmatli GEN-210 (Elementary) guruhi! Bugungi darsimizda Past Simple irregular fe'llarni o'yin shaklida mustahkamlaymiz." },
    { sender: 'Temur Bekmurodov', role: 'Beginner A1+ • Yunusobod filialidan', roleCls: 'rt-support', avatar: AVT[6], mine: false, date: 'Bugun, 24-Oktyabr', time: '10:20', text: "Ustoz, men Yunusobod filialidan ko'chib o'tgan edim, kitobning 28-betidagi mashqni bajardim!" },
    { sender: 'Shoxrux Ismoilov', role: 'Elementary A2 • Asosiy guruh', roleCls: 'rt-student', avatar: AVT[5], mine: false, date: 'Bugun, 24-Oktyabr', time: '10:24', text: 'Ustoz, audio faylni ham guruhga tashlab bera olasizmi?' },
  ],
  'ENG-512': [
    { sender: 'Javohir Abdurasulov', role: 'Asosiy Ustoz', roleCls: 'rt-main', mine: true, date: '22-Oktyabr', time: '13:40', text: 'Hurmatli ENG-512 guruhi! Bugungi Unit 12.3 darsimiz soat 14:00 da 3-xonada boshlanadi. Kitobning 42-betini ochib tayyor turinglar.' },
    { sender: 'Aliyev Sardor', role: 'Pre-Intermediate B1 • S-10024', roleCls: 'rt-student', avatar: AVT[3], mine: false, date: '22-Oktyabr', time: '13:44', text: "Ustoz, 42-betdagi 4-mashqda 'was/were' qachon gap boshiga chiqishini tushuntirib bera olasizmi?", reaction: { emoji: '👍', user: 'Aliyev Sardor', avatar: AVT[3], isMine: false } },
    { sender: 'Javohir Abdurasulov', role: 'Asosiy Ustoz', roleCls: 'rt-main', mine: true, date: 'Bugun, 24-Oktyabr', time: '13:47', text: "Sardor, so'roq gaplarda doim so'roq so'zdan keyin 'was' yoki 'were' keladi: 'What WERE you doing?' (sen nima qilayotgan eding?). Darsda hozir doskada yana 3 ta misol bilan ko'rsataman!", reaction: { emoji: '❤️', user: 'Javohir Abdurasulov', avatar: AVT[0], isMine: true } },
    { sender: 'Karimov Jasur', role: 'Elementary A2+ • Boshqa guruhdan: ENG-253', roleCls: 'rt-support', avatar: AVT[6], mine: false, date: 'Bugun, 24-Oktyabr', time: '13:52', text: "Ustoz, men bugun soat 15:30 da Malika ustoz bilan qo'shimcha darsga yozildim." },
  ],
  'ENG-754': [
    { sender: 'Kamola Yusupova', role: 'Intermediate B1+ • Asosiy guruh', roleCls: 'rt-student', avatar: AVT[0], mine: false, date: 'Bugun, 24-Oktyabr', time: '15:10', text: "Ustoz, bugungi Speaking Club bahsimiz mavzusi 'Artificial Intelligence in Education' bo'ladimi?" },
    { sender: 'Javohir Abdurasulov', role: 'Asosiy Ustoz', roleCls: 'rt-main', mine: true, date: 'Bugun, 24-Oktyabr', time: '15:14', text: 'Ha Kamola! Har biringiz 3 tadan kuchli argument va B1+ linking words tayyorlab kelinglar.' },
  ],
  'KIDS-105': [
    { sender: 'Javohir Abdurasulov', role: 'Asosiy Ustoz', roleCls: 'rt-main', mine: true, date: 'Bugun, 24-Oktyabr', time: '15:45', text: "Aziz KIDS-105 o'quvchilari va ota-onalar! Bugun rangli kartochkalar bilan 'Animals & Nature' mavzusini o'tamiz." },
    { sender: 'Amirxon Alimov', role: "Kids Level 3 • 95% A'lochi", roleCls: 'rt-student', avatar: AVT[7], mine: false, date: 'Bugun, 24-Oktyabr', time: '15:50', text: "Ustoz, men bugun barcha rasmli vazifalarni bo'yab, +10 tanga yig'ishga tayyorman!" },
  ],
  'IELTS-104': [
    { sender: 'Diyorbek Nurmatov', role: 'IELTS Band 7.5 • S-1115', roleCls: 'rt-student', avatar: AVT[1], mine: false, date: 'Bugun, 24-Oktyabr', time: '16:40', text: 'Javohir ustoz, Writing Task 2 essayimni tekshirib berganingiz uchun rahmat! Cohesion & Coherence bo\'yicha 7.5 chiqibdi.' },
    { sender: 'Boburjon Ergashev', role: 'Upper-Int B2 • Boshqa ustoz guruhidan', roleCls: 'rt-support', avatar: AVT[5], mine: false, date: 'Bugun, 24-Oktyabr', time: '16:45', text: 'Ustoz, men Sherzod ustozning B2 guruhidanman, bugungi Reading Passage 3 tahlilingizga qatnashsam maylimi?' },
    { sender: 'Javohir Abdurasulov', role: 'Asosiy Ustoz', roleCls: 'rt-main', mine: true, date: 'Bugun, 24-Oktyabr', time: '16:48', text: 'Marhamat Boburjon! Bugun Cambridge 19 Test 2 Reading tahlilini birga ko\'rib chiqamiz.' },
  ],
  'GEN-104': [
    { sender: 'Javohir Abdurasulov', role: "Asosiy Ustoz (O'rindosh)", roleCls: 'rt-main', mine: true, date: 'Bugun, 24-Oktyabr', time: '18:10', text: "Hurmatli GEN-104 guruhi! Bugun Shoxrux ustoz o'rniga darsni men o'taman. Unit 8 mavzusini davom ettiramiz." },
    { sender: 'Otabek Xolmatov', role: 'Pre-Intermediate B1 • Shoxrux ustoz guruhi', roleCls: 'rt-student', avatar: AVT[5], mine: false, date: 'Bugun, 24-Oktyabr', time: '18:15', text: "Xush kelibsiz Javohir ustoz! Biz 3-xonada to'liq yig'ildik." },
  ],
};

export const INITIAL_CHAT_META = {
  'ENG-512': { lastMessageTime: 1729778100000, unreadCount: 3 },
  'IELTS-104': { lastMessageTime: 1729777800000, unreadCount: 2 },
  'ENG-253': { lastMessageTime: 1729777200000, unreadCount: 1 },
  'GEN-104': { lastMessageTime: 1729776500000, unreadCount: 0 },
  'KIDS-105': { lastMessageTime: 1729775900000, unreadCount: 4 },
  'ENG-754': { lastMessageTime: 1729775100000, unreadCount: 0 },
  'GEN-210': { lastMessageTime: 1729774200000, unreadCount: 2 },
  'S-10024': { lastMessageTime: 1729778200000, unreadCount: 2, lastText: "Ustoz, 42-betdagi 4-mashqni qaytadan yozdim, ko'rib berasizmi?" },
  'S-1042': { lastMessageTime: 1729777900000, unreadCount: 1, lastText: 'Assalomu alaykum ustoz! Bugungi darsga 5 daqiqa oldin keldim.' },
  'S-2011': { lastMessageTime: 1729777500000, unreadCount: 0, lastText: "Barakalla Javlonbek! Darsda birgalikda tekshirib, +10 tanga qo'shib beraman." },
  'S-1094': { lastMessageTime: 1729777100000, unreadCount: 3, lastText: "Ustoz, yangi 30 ta so'z bo'yicha quizni 100% ishladim!" },
  'STF-2': { lastMessageTime: 1729778000000, unreadCount: 1, lastText: 'Juma kuni soat 14:00 da oylik oraliq test materiallari 3-xonaga tayyorlanadi.' },
  'STF-1': { lastMessageTime: 1729777400000, unreadCount: 2, lastText: "ENG-512 guruhidan 3 nafar o'quvchi qo'shimcha darsni muvaffaqiyatli topshirdi." },
};

export const INITIAL_SHARED_MEDIA = [
  { type: 'photo', title: 'Unit 12.3 Doska sxemasi.jpg', url: 'https://images.unsplash.com/photo-1517486808906-6ca8b3f04846?w=400&auto=format&fit=crop&q=80', date: 'Bugun, 14:02' },
  { type: 'photo', title: "O'quvchilar guruh jamoasi.jpg", url: 'https://images.unsplash.com/photo-1523240795612-9a054b0db644?w=400&auto=format&fit=crop&q=80', date: '21-Okt, 15:20' },
  { type: 'file', title: 'Pre_Intermediate_Unit_12_3_Workbook.pdf', size: '2.4 MB', date: 'Bugun, 13:40' },
  { type: 'file', title: 'Irregular_Verbs_Top_100_Audio_List.docx', size: '840 KB', date: '20-Okt, 16:10' },
  { type: 'link', title: 'Cambridge Dictionary — Past Continuous Grammar', url: 'https://dictionary.cambridge.org', date: 'Bugun, 13:48' },
  { type: 'voice', title: 'Javohir ustoz — Talaffuz bo\'yicha ovozli izoh (01:24)', size: '1.1 MB', date: 'Bugun, 13:55' },
];

export const RANK_LIST = [
  { rank: 1, league: 'A', name: 'Dilshod Rakhimov', role: 'IELTS 8.5 • Katta ustoz', students: 96, score: 98, avatar: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=120&auto=format&fit=crop&q=80', m1: 98, m2: 99, m3: 97, m4: 98 },
  { rank: 2, league: 'A', name: 'Javohir Abdurasulov', role: 'IELTS 8.5 • CELTA • T-101', students: 92, score: 96, isMe: true, avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=120&auto=format&fit=crop&q=80', m1: 96, m2: 97, m3: 95, m4: 96 },
  { rank: 3, league: 'A', name: 'Nodira Xoliqova', role: 'IELTS 8.0 • General English', students: 88, score: 94, avatar: 'https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?w=120&auto=format&fit=crop&q=80', m1: 94, m2: 95, m3: 93, m4: 94 },
  { rank: 4, league: 'B', name: 'Sherzod Aliyev', role: 'IELTS 8.0 • Academic Writing', students: 82, score: 91, avatar: 'https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?w=120&auto=format&fit=crop&q=80', m1: 91, m2: 92, m3: 90, m4: 91 },
  { rank: 5, league: 'S', name: 'Malika Ahmedova', role: 'IELTS 7.5 • Yordamchi ustoz', students: 74, score: 89, avatar: 'https://images.unsplash.com/photo-1544005313-94ddf0286df2?w=120&auto=format&fit=crop&q=80', m1: 89, m2: 90, m3: 88, m4: 89 },
];

export const INITIAL_COINS_LOG = [
  { name: 'Mirsaid Komilov', group: 'ENG-512', amount: '+10', reason: 'Uy vazifasini 96% bajargani va darsda 5 faollik olgani uchun', time: '14:08' },
  { name: 'Baxtiyorov Sardor', group: 'ENG-512', amount: '+5', reason: 'Darsda savollarga aniq javob bergani uchun', time: '14:05' },
  { name: 'Aziza Mahmudova', group: 'ENG-253', amount: '+10', reason: "Lug'at sinovidan 10/10 natija olgani uchun", time: '10:15' },
];

export const INITIAL_NOTIFICATIONS = [
  { id: 'n1', studentId: 'S-10024', name: 'Aliyev Sardor', avatar: AVT[3], text: "Unit 12.3 daftar rasmini qayta yukladi — apellyatsiyani ko'rib chiqing", time: '14:04', tag: 'Apellyatsiya • ENG-512', tagColor: '#4338CA', icon: '✏️', read: false },
  { id: 'n2', studentId: 'S-1055', name: 'Karimov Jasur', avatar: AVT[6], text: "Yordamchi ustoz xonasiga yo'naltirildi (soat 15:30 ga yozildi)", time: '13:52', tag: 'Yordamchi ustoz • 15:30', tagColor: '#059669', icon: '🤝', read: false },
  { id: 'n3', studentId: 'S-1073', name: 'Diyora Saidova', avatar: AVT[4], text: "Qabulxona tasdiqladi: to'lov kvitansiyasi kiritildi", time: '13:30', tag: "Qabulxona • To'lov", tagColor: '#2563EB', icon: '💳', read: false },
  { id: 'n4', studentId: 'S-1089', name: "Bekzod O'ktamov", avatar: AVT[5], text: "2-dars to'lov qilinmagani sababli darsga kirishi vaqtincha cheklandi", time: '12:15', tag: 'Intizom • Ogohlantirish', tagColor: '#E11D48', icon: '⚠️', read: false },
];

export const INITIAL_SUPPORT_SLOTS = [
  { id: 'slot-1', time: '14:00 – 14:30', type: 'corridor', text: "Karimov Jasur (ENG-512 — Noto'g'ri fe'llar va Past Simple mashqi)", student: 'Karimov Jasur' },
  { id: 'slot-2', time: '14:30 – 15:00', type: 'free', text: "Bo'sh vaqt — 5 ta joy mavjud (O'quvchi biriktirish uchun bosing)" },
  { id: 'slot-3', time: '15:00 – 15:30', type: 'active', text: "Shug'ullanmoqda (2/5): Akhmad Rakhimov (ENG-754), Diyora Saidova (ENG-512)", student: 'Akhmad Rakhimov' },
  { id: 'slot-4', time: '15:30 – 16:00', type: 'free', text: "Bo'sh vaqt — 4 ta joy mavjud (O'quvchi biriktirish uchun bosing)" },
  { id: 'slot-5', time: '17:00 – 18:00', type: 'exam', text: 'Yakuniy sinov (Main Exam) — IELTS-104 guruhi (1-xona)' },
];

export function getAllChatStudents() {
  const all = [];
  const seen = new Set();
  Object.keys(GROUP_ROSTERS_BY_ID).forEach((gid) => {
    GROUP_ROSTERS_BY_ID[gid].forEach((st) => {
      if (!seen.has(st.id)) {
        seen.add(st.id);
        all.push({ ...st, group: gid });
      }
    });
  });
  return all;
}

