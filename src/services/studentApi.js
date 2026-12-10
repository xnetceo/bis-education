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
    throw new Error(data?.error || data?.message || "Ma'lumotlarni yuklashda xatolik yuz berdi.");
  }
  return data;
}

export const studentApi = {
  getBootstrap() {
    return request('/api/student/bootstrap');
  },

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
};

export default studentApi;
