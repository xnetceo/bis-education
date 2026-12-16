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
    const err = new Error(data?.error || data?.message || "So'rovni bajarishda xatolik yuz berdi.");
    err.status = res.status;
    throw err;
  }
  return data;
}

export const studentBattleApi = {
  getLobby() {
    return request('/api/student/battle/lobby');
  },

  createRoom({ mode = 'ai', lobbyType = 'mixed', targetStudentId = null } = {}) {
    return request('/api/student/battle/rooms', {
      method: 'POST',
      body: JSON.stringify({
        mode,
        lobbyType,
        ...(targetStudentId ? { targetStudentId } : {}),
      }),
    });
  },

  joinRoom(roomId) {
    return request(`/api/student/battle/rooms/${encodeURIComponent(roomId)}/join`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },

  markReady(roomId, { ready = true, startNow = false } = {}) {
    return request(`/api/student/battle/rooms/${encodeURIComponent(roomId)}/ready`, {
      method: 'POST',
      body: JSON.stringify({ ready, startNow }),
    });
  },

  getRoom(roomId) {
    return request(`/api/student/battle/rooms/${encodeURIComponent(roomId)}`);
  },

  submitAnswer(roomId, { questionIndex, answer, timeMs }) {
    return request(`/api/student/battle/rooms/${encodeURIComponent(roomId)}/answer`, {
      method: 'POST',
      body: JSON.stringify({ questionIndex, answer, timeMs }),
    });
  },

  finishRoom(roomId) {
    return request(`/api/student/battle/rooms/${encodeURIComponent(roomId)}/finish`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },

  getCertificates() {
    return request('/api/student/certificates');
  },

  issueCertificate({ levelName, scorePct = 96, teacherName } = {}) {
    return request('/api/student/certificates/issue', {
      method: 'POST',
      body: JSON.stringify({ levelName, scorePct, teacherName }),
    });
  },
};
