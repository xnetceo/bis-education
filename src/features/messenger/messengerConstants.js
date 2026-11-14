export const CHAT_SETTINGS_STORAGE_KEY = 'bis_chat_settings_v1';

export const DEFAULT_CHAT_SETTINGS = {
  fontSize: 15,
  powerSaving: false,
  animations: true,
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

