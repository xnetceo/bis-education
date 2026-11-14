// ============================================================================
// BIS Staff — Asosiy konstantalar
// ============================================================================

export const WEEKDAYS_UZ = [
  'Yakshanba', 'Dushanba', 'Seshanba', 'Chorshanba',
  'Payshanba', 'Juma', 'Shanba',
];

export const WEEKDAYS_SHORT = [
  'Yak', 'Dush', 'Sesh', 'Chor', 'Pay', 'Jum', 'Shan',
];

export const MONTHS_UZ = [
  'Yanvar', 'Fevral', 'Mart', 'Aprel', 'May', 'Iyun',
  'Iyul', 'Avgust', 'Sentyabr', 'Oktyabr', 'Noyabr', 'Dekabr',
];

export const NAV_ITEMS = [
  { id: 'home',     label: 'Bosh sahifa', path: '/app/home',     icon: 'LayoutDashboard' },
  { id: 'journal',  label: 'Jurnal',      path: '/app/journal',  icon: 'ClipboardCheck' },
  { id: 'students', label: 'Talabalar',   path: '/app/students', icon: 'Users' },
  { id: 'finance',  label: 'Moliya',      path: '/app/finance',  icon: 'Wallet' },
  { id: 'lessons',  label: 'Darslik',     path: '/app/lessons',  icon: 'BookOpen' },
  { id: 'messages', label: 'Messenger',   path: '/app/messages', icon: 'MessageSquare' },
  { id: 'stats',    label: 'Statistika',  path: '/app/stats',    icon: 'BarChart3' },
];

export const THEME_OPTIONS = [
  { id: 'brand',    label: 'BIS Brand',   icon: '\U0001f393', description: "Rasmiy ko'rinish" },
  { id: 'everyday', label: 'Kundalik',    icon: '\u2600\ufe0f', description: 'Qulay ishlash' },
  { id: 'dark',     label: 'Tungi rejim', icon: '\U0001f319', description: 'Kechasi ishlash' },
];

export const PAYMENT_STATUS = {
  paid:    { label: "To'lagan",   color: 'success' },
  pending: { label: 'Kutilmoqda', color: 'warning' },
  unpaid:  { label: 'Qarzdor',    color: 'error'   },
};

export const ATTENDANCE_STATUS = {
  present: { label: 'Keldi',    color: 'success', emoji: '\u2705' },
  absent:  { label: 'Kelmadi',  color: 'error',   emoji: '\u274c' },
  late:    { label: 'Kechikdi', color: 'warning', emoji: '\u23f0' },
  excused: { label: 'Sababli',  color: 'info',    emoji: '\U0001f4cb' },
};

export const STORAGE_KEYS = {
  THEME:        'bis_theme_mode',
  NAV_STATE:    'bis_nav_state_v6',
  PRIVACY:      'bis_privacy_mode',
  SIDEBAR:      'bis_sidebar_expanded',
  AUTH_USER:    'user',
  AUTH_TOKEN:   'accessToken',
  AUTH_REFRESH: 'refreshToken',
};

export const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:4000';
export const SOCKET_URL   = import.meta.env.VITE_SOCKET_URL || 'http://localhost:4000';
