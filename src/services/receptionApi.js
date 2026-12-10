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
    throw new Error("Server bilan aloqa o'rnatilmadi. Internetni tekshirib qayta urinib ko'ring.");
  }

  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok || data?.ok === false) {
    throw new Error(data?.error || data?.message || "So'rovni bajarishda xatolik yuz berdi.");
  }
  return data;
}

export const receptionApi = {
  getOverview() {
    return request('/api/reception/overview');
  },

  getAttendanceCalls(params = {}) {
    const qs = new URLSearchParams();
    if (params.date) qs.set('date', params.date);
    if (params.filter) qs.set('filter', params.filter);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request(`/api/reception/attendance-calls${suffix}`);
  },

  logCall(payload) {
    return request('/api/reception/calls', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getStudents(params = {}) {
    const qs = new URLSearchParams();
    if (params.status) qs.set('status', params.status);
    if (params.groupId) qs.set('groupId', params.groupId);
    if (params.q) qs.set('q', params.q);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request(`/api/reception/students${suffix}`);
  },

  createStudent(payload) {
    return request('/api/reception/students', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateStudent(id, payload) {
    return request(`/api/reception/students/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  transferStudent(id, payload) {
    return request(`/api/reception/students/${encodeURIComponent(id)}/transfer`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  resendCredentials(userId, payload = {}) {
    return request(`/api/reception/users/${encodeURIComponent(userId)}/resend-credentials`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getTeachers() {
    return request('/api/reception/teachers');
  },

  createTeacher(payload) {
    return request('/api/reception/teachers', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateTeacher(id, payload) {
    return request(`/api/reception/teachers/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  getGroups() {
    return request('/api/reception/groups');
  },

  createGroup(payload) {
    return request('/api/reception/groups', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateGroup(id, payload) {
    return request(`/api/reception/groups/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  getComplaintsAndSupport() {
    return request('/api/reception/complaints-and-support');
  },

  updateComplaint(id, payload) {
    return request(`/api/reception/complaints/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  createSupportSlot(payload) {
    return request('/api/reception/support-slots', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateSupportSlot(id, payload) {
    return request(`/api/reception/support-slots/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  getSmsLogs() {
    return request('/api/reception/sms-logs');
  },

  sendSms(payload) {
    return request('/api/reception/sms/send', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  retrySms(id) {
    return request(`/api/reception/sms/${encodeURIComponent(id)}/retry`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },

  chatAi(payload) {
    return request('/api/reception/ai/chat', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  executeActionCard(endpoint, method, payload) {
    return request(endpoint, {
      method: method || 'POST',
      body: JSON.stringify(payload || {}),
    });
  },
};

export default receptionApi;
