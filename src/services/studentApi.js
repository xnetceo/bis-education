import { resolveApiUrl } from '../shared/utils/apiBase';

function getAuthHeaders(extra = {}) {
  const token = typeof window !== 'undefined' ? localStorage.getItem('bis_access_token') : null;
  const headers = {
    'Content-Type': 'application/json',
    ...extra,
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

async function request(path, options = {}) {
  let res;
  try {
    res = await fetch(resolveApiUrl(path), {
      ...options,
      headers: getAuthHeaders(options.headers || {}),
    });
  } catch {
    throw new Error("Internet aloqasi uzildi. Qayta urinib ko'ring.");
  }

  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok || data?.ok === false) {
    const err = new Error(data?.error || data?.message || "Ma'lumotlarni yuklashda xatolik yuz berdi.");
    err.status = res.status;
    throw err;
  }
  return data;
}

function buildQuery(params = {}) {
  const sp = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && String(v).trim() !== '') {
      sp.set(k, String(v));
    }
  });
  const q = sp.toString();
  return q ? `?${q}` : '';
}

export const studentApi = {
  // Core bootstrap & profile
  getBootstrap() {
    return request('/api/student/bootstrap');
  },

  // 1. Learning Path & Exercises
  getLearningPath() {
    return request('/api/student/learning-path');
  },

  getUnitExercises(unitKey) {
    return request(`/api/student/units/${encodeURIComponent(unitKey)}/exercises`);
  },

  submitUnitAttempt(unitKey, payload) {
    return request(`/api/student/units/${encodeURIComponent(unitKey)}/attempt`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  completeUnit(unitKey, payload) {
    return request(`/api/student/units/${encodeURIComponent(unitKey)}/complete`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  // 2. Vocabulary SRS Trainer
  getVocabSession(params = {}) {
    return request(`/api/student/vocab/session${buildQuery(params)}`);
  },

  verifyVocab(payload) {
    return request('/api/student/vocab/verify', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  // 3. Media Lab (Movies, Reading, PDF Books, Podcasts)
  getMediaLab() {
    return request('/api/student/media-lab');
  },

  getMovieDictation(movieId) {
    return request(`/api/student/media-lab/movie/${encodeURIComponent(movieId)}`);
  },

  checkMovieSegment(movieId, payload) {
    return request(`/api/student/media-lab/movie/${encodeURIComponent(movieId)}/check-segment`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  submitReadingLab(readingId, payload) {
    return request(`/api/student/media-lab/reading/${encodeURIComponent(readingId)}/submit`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  // 4. AI Whiteboard Tutor & Speaking Studio (Unlimited Time)
  explainOnWhiteboard(payload) {
    return request('/api/student/ai/whiteboard', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  explainFiveStageWhiteboard(payload) {
    return request('/api/student/ai/whiteboard', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getSpeakingModes() {
    return request('/api/student/ai/speaking/modes');
  },

  sendSpeakingStudioTurn(payload) {
    return request('/api/student/ai/speaking/turn', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getPronunciationDeck() {
    return request('/api/student/ai/pronunciation/deck');
  },

  checkPronunciationWord(payload) {
    return request('/api/student/ai/pronunciation/check', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getCalendar(params = {}) {
    return request(`/api/student/calendar${buildQuery(params)}`);
  },

  checkMediaDialogue(mediaId, payload) {
    return request(`/api/student/media-lab/${encodeURIComponent(mediaId)}/check-dialogue`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getSpeakerPersonas() {
    return request('/api/student/ai/speaker/personas');
  },

  sendSpeakerTurn(payload) {
    return request('/api/student/ai/speaker/turn', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  // 5. Ecosystem: Home feed, Events, Ranking, Shop, Referrals, Payment
  getHomeFeed() {
    return request('/api/student/home-feed');
  },

  rsvpEvent(eventId, payload = { going: true }) {
    return request(`/api/student/events/${encodeURIComponent(eventId)}/rsvp`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getRanking(params = {}) {
    return request(`/api/student/ranking${buildQuery(params)}`);
  },

  getShop() {
    return request('/api/student/shop');
  },

  redeemShopItem(itemId, payload = {}) {
    return request(`/api/student/shop/${encodeURIComponent(itemId)}/redeem`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getReferrals() {
    return request('/api/student/referrals');
  },

  createPaymentIntent(payload) {
    return request('/api/student/payment-intent', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  // 6. Existing Student Portal APIs (Homework, Schedule, Progress, Books, Support, Chat)
  getHomework() {
    return request('/api/student/homework');
  },

  submitHomework(assignmentId, payload) {
    return request(`/api/student/homework/${encodeURIComponent(assignmentId)}/submit`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getSchedule() {
    return request('/api/student/schedule');
  },

  getProgress() {
    return request('/api/student/progress');
  },

  getBooks() {
    return request('/api/student/books');
  },

  getSupport() {
    return request('/api/student/support');
  },

  bookSupport(payload) {
    return request('/api/student/support/book', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  cancelSupport(bookingId) {
    return request(`/api/student/support/${encodeURIComponent(bookingId)}/cancel`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },

  getChats() {
    return request('/api/student/chats');
  },

  getChatMessages(chatKey) {
    return request(`/api/chat/${encodeURIComponent(chatKey)}/messages`);
  },

  sendChatMessage(chatKey, text) {
    return request(`/api/chat/${encodeURIComponent(chatKey)}/messages`, {
      method: 'POST',
      body: JSON.stringify({ text, content: text }),
    });
  },

  // 7. Teacher Activity Audit Drawer endpoint
  getStudentActivityAudit(studentId) {
    return request(`/api/teacher/students/${encodeURIComponent(studentId)}/activity-audit`);
  },

  // 8. Bilingual UZ/EN Real Voice AI (Groq Whisper STT + Multi-Provider LLM + TTS)
  transcribeVoice(payload) {
    return request('/api/student/voice/transcribe', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  speakVoice(payload) {
    return request('/api/student/voice/speak', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  sendVoiceTurn(payload) {
    return request('/api/student/voice/turn', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
};

export default studentApi;
