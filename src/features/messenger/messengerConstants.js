export const CHAT_SETTINGS_STORAGE_KEY = 'bis_chat_settings_v2';

export const COLOR_THEMES = [
  {
    id: 'classic_dark',
    name: 'Tun (Klassik)',
    emoji: '🏠',
    mode: 'dark',
    radioGroup: 'dark',
    wallpaper:
      'radial-gradient(circle at 20% 20%, rgba(135, 116, 225, 0.18), transparent 55%), radial-gradient(circle at 80% 75%, rgba(99, 102, 241, 0.14), transparent 55%), linear-gradient(135deg, #0f0f14 0%, #171524 100%)',
    previewBg: 'linear-gradient(135deg, #141320 0%, #1f1b36 100%)',
    bubbleMine: '#766AC8',
    bubbleMineText: '#FFFFFF',
    bubbleTheirs: '#212126',
    bubbleTheirsText: '#F8FAFC',
    accent: '#8774E1',
    headerBg: 'rgba(33, 33, 38, 0.92)',
    inputBg: 'rgba(33, 33, 38, 0.94)',
  },
  {
    id: 'duck_dark',
    name: 'Zumrad tun',
    emoji: '🐥',
    mode: 'dark',
    radioGroup: 'tun',
    wallpaper:
      'radial-gradient(circle at 25% 25%, rgba(16, 185, 129, 0.16), transparent 55%), linear-gradient(135deg, #0b1311 0%, #12211c 100%)',
    previewBg: 'linear-gradient(135deg, #0f1c18 0%, #183028 100%)',
    bubbleMine: '#3B7A57',
    bubbleMineText: '#FFFFFF',
    bubbleTheirs: '#1E2824',
    bubbleTheirsText: '#F8FAFC',
    accent: '#34D399',
    headerBg: 'rgba(22, 33, 29, 0.92)',
    inputBg: 'rgba(22, 33, 29, 0.94)',
  },
  {
    id: 'snow_dark',
    name: 'Moviy tun',
    emoji: '⛄',
    mode: 'dark',
    radioGroup: 'tun',
    wallpaper:
      'radial-gradient(circle at 80% 20%, rgba(56, 189, 248, 0.16), transparent 55%), linear-gradient(135deg, #0b111e 0%, #132038 100%)',
    previewBg: 'linear-gradient(135deg, #10192b 0%, #1b2d48 100%)',
    bubbleMine: '#3D6CB9',
    bubbleMineText: '#FFFFFF',
    bubbleTheirs: '#1B2434',
    bubbleTheirsText: '#F8FAFC',
    accent: '#60A5FA',
    headerBg: 'rgba(21, 31, 48, 0.92)',
    inputBg: 'rgba(21, 31, 48, 0.94)',
  },
  {
    id: 'sky_day',
    name: 'Moviy osmon',
    emoji: '⛄',
    mode: 'day',
    radioGroup: 'day',
    wallpaper: 'linear-gradient(160deg, #9CC2E3 0%, #B8D6EE 52%, #92BBE0 100%)',
    previewBg: 'linear-gradient(145deg, #8AB8E1 0%, #BADEF7 100%)',
    bubbleMine: '#E3F2FD',
    bubbleMineText: '#0F172A',
    bubbleTheirs: '#FFFFFF',
    bubbleTheirsText: '#0F172A',
    accent: '#2481CC',
    headerBg: 'rgba(255, 255, 255, 0.94)',
    inputBg: 'rgba(255, 255, 255, 0.96)',
  },
  {
    id: 'diamond_day',
    name: 'Olmos kun',
    emoji: '💎',
    mode: 'day',
    radioGroup: 'kun',
    wallpaper: 'linear-gradient(135deg, #DFBFF8 0%, #C6DAF8 48%, #B4EFE3 100%)',
    previewBg: 'linear-gradient(135deg, #DFBFF8 0%, #B4EFE3 100%)',
    bubbleMine: '#D5F3FE',
    bubbleMineText: '#0F172A',
    bubbleTheirs: '#FFFFFF',
    bubbleTheirsText: '#0F172A',
    accent: '#A855F7',
    headerBg: 'rgba(255, 255, 255, 0.94)',
    inputBg: 'rgba(255, 255, 255, 0.96)',
  },
  {
    id: 'teacher_mint',
    name: 'Ustoz yashil',
    emoji: '👨‍🏫',
    mode: 'day',
    radioGroup: 'kun',
    wallpaper: 'linear-gradient(135deg, #8FD3C4 0%, #B8E1A5 52%, #9AD5B2 100%)',
    previewBg: 'linear-gradient(135deg, #7BC8B6 0%, #B8E1A5 100%)',
    bubbleMine: '#E1F7CB',
    bubbleMineText: '#0F172A',
    bubbleTheirs: '#FFFFFF',
    bubbleTheirsText: '#0F172A',
    accent: '#2E9E6B',
    headerBg: 'rgba(255, 255, 255, 0.94)',
    inputBg: 'rgba(255, 255, 255, 0.96)',
  },
  {
    id: 'tulip_sunset',
    name: 'Lola shafaq',
    emoji: '🌷',
    mode: 'day',
    radioGroup: 'day',
    wallpaper: 'linear-gradient(145deg, #D5A7E6 0%, #E7B6C6 48%, #F3C494 100%)',
    previewBg: 'linear-gradient(145deg, #D5A7E6 0%, #F3C494 100%)',
    bubbleMine: '#E58D7E',
    bubbleMineText: '#2A120F',
    bubbleTheirs: '#FFFFFF',
    bubbleTheirsText: '#1E293B',
    accent: '#C95B7C',
    headerBg: 'rgba(255, 255, 255, 0.94)',
    inputBg: 'rgba(255, 255, 255, 0.96)',
  },
  {
    id: 'purple_heart',
    name: 'Binafsha',
    emoji: '💜',
    mode: 'day',
    radioGroup: 'kun',
    wallpaper: 'linear-gradient(135deg, #C7B3F5 0%, #ECA8D6 55%, #F5B8B8 100%)',
    previewBg: 'linear-gradient(135deg, #C7B3F5 0%, #F5B8B8 100%)',
    bubbleMine: '#F3D1F4',
    bubbleMineText: '#1E1B4B',
    bubbleTheirs: '#FFFFFF',
    bubbleTheirsText: '#0F172A',
    accent: '#9333EA',
    headerBg: 'rgba(255, 255, 255, 0.94)',
    inputBg: 'rgba(255, 255, 255, 0.96)',
  },
  {
    id: 'winter_gold',
    name: 'Oltin kuz',
    emoji: '🎄',
    mode: 'day',
    radioGroup: 'day',
    wallpaper: 'linear-gradient(135deg, #F5C384 0%, #DFCF89 55%, #F2B579 100%)',
    previewBg: 'linear-gradient(135deg, #F5C384 0%, #DFCF89 100%)',
    bubbleMine: '#FCE3C3',
    bubbleMineText: '#271709',
    bubbleTheirs: '#FFFFFF',
    bubbleTheirsText: '#1E293B',
    accent: '#D97706',
    headerBg: 'rgba(255, 255, 255, 0.94)',
    inputBg: 'rgba(255, 255, 255, 0.96)',
  },
];

export const WALLPAPER_PRESETS = [
  {
    id: 'wp_1',
    label: 'Tabiat yashil',
    css: 'linear-gradient(135deg, #D4E09B 0%, #95B87A 50%, #B5C99A 100%)',
  },
  {
    id: 'wp_2',
    label: 'Mevalar shafaqi',
    css: 'linear-gradient(135deg, #F48FB1 0%, #DCE775 50%, #4FC3F7 100%)',
  },
  {
    id: 'wp_3',
    label: 'Shirin shaftoli',
    css: 'linear-gradient(135deg, #F8A5C2 0%, #FFE082 55%, #FFAB91 100%)',
  },
  {
    id: 'wp_4',
    label: 'Musaffo osmon',
    css: 'linear-gradient(135deg, #E1BEE7 0%, #BBDEFB 55%, #90CAF9 100%)',
  },
  {
    id: 'wp_5',
    label: 'Bahoriy limon',
    css: 'linear-gradient(135deg, #DCE775 0%, #AED581 55%, #81C784 100%)',
  },
  {
    id: 'wp_6',
    label: 'Koinot moviy',
    css: 'linear-gradient(135deg, #64B5F6 0%, #9575CD 55%, #CE93D8 100%)',
  },
  {
    id: 'wp_7',
    label: 'Quyoshli marjon',
    css: 'linear-gradient(135deg, #FF8A80 0%, #FFD54F 55%, #FFB74D 100%)',
  },
  {
    id: 'wp_8',
    label: 'Matematika zumrad',
    css: 'linear-gradient(135deg, #64B5F6 0%, #81C784 55%, #AED581 100%)',
  },
  {
    id: 'wp_9',
    label: 'Binafsha kecha',
    css: 'linear-gradient(135deg, #BA68C8 0%, #7E57C2 55%, #5C6BC0 100%)',
  },
];

export const SOLID_COLOR_PRESETS = [
  '#DEE2E6',
  '#A5C4D4',
  '#0088CC',
  '#CBEAD0',
  '#C6DC93',
  '#5FB469',
  '#F5C6D6',
  '#D6B8F8',
  '#F7D794',
  '#18191D',
  '#1E293B',
  '#2B2245',
];

export const DEFAULT_CHAT_SETTINGS = {
  fontSize: 15,
  powerSaving: false,
  animations: true,
  colorThemeId: 'classic_dark',
  themeRadioMode: 'system', // 'kun' | 'tun' | 'day' | 'dark' | 'system'
  wallpaperType: 'theme', // 'theme' | 'preset' | 'solid' | 'custom'
  wallpaperValue: '',
  blurWallpaper: false,
  customHex: '#b1e0fa',
  bubbleMine: '',
  bubbleTheirs: '',
  headerBg: '',
  inputBg: '',
};

export const QUICK_REACTIONS = ['❤️', '👍', '👎', '🔥', '🥰', '👏', '😁'];

export const AUTO_DELETE_OPTIONS = ["O'chirilgan", '24 soat', '7 kun', '30 kun'];

export const EMOJI_CATEGORIES = {
  popular: [
    '👍', '❤️', '🔥', '🎉', '👏', '😂', '🥰',
    '😊', '🙏', '💯', '✅', '⚡', '🌟', '📚',
    '✍️', '🎓', '🏆', '💡', '🤩', '🤝', '💪',
  ],
  smileys: [
    '😀', '😃', '😄', '😁', '😆', '😅', '🤣',
    '😂', '🙂', '😉', '😊', '😇', '🥰', '😍',
    '🤩', '😘', '😋', '😜', '🤪', '🤨', '🧐',
    '🤓', '😎', '🥳', '😌', '😔', '😢', '😭',
  ],
  gestures: [
    '👍', '👎', '👏', '🙌', '👐', '🤝', '🙏',
    '✍️', '💪', '✌️', '🤞', '🤟', '🤘', '👌',
    '🤌', '🤏', '👈', '👉', '👆', '👇', '☝️',
  ],
  hearts: [
    '❤️', '🧡', '💛', '💚', '💙', '💜', '🖤',
    '🤍', '🤎', '💔', '❣️', '💕', '💞', '💓',
    '💗', '💖', '💘', '💝', '⭐', '🌟', '✨',
  ],
};

export function loadChatSettings() {
  try {
    const raw = localStorage.getItem(CHAT_SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_CHAT_SETTINGS;
    return { ...DEFAULT_CHAT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_CHAT_SETTINGS;
  }
}

export function saveChatSettings(next) {
  try {
    localStorage.setItem(CHAT_SETTINGS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function getInitials(name = '') {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'BS';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase();
}

export function formatVoiceClock(totalSeconds) {
  const safe = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}
