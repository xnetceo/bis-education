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
    throw new Error("Server bilan aloqa o'rnatilmadi. Qayta urinib ko'ring.");
  }

  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok || data?.ok === false) {
    throw new Error(data?.error || data?.message || "Support ma'lumotlarini yuklashda xatolik.");
  }
  return data;
}

export const supportApi = {
  getWorkspace() {
    return request('/api/support/workspace');
  },

  createSlot(payload) {
    return request('/api/support/slots', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  completeSlot(slotId, payload) {
    return request(`/api/support/slots/${encodeURIComponent(slotId)}/complete`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },
};

export default supportApi;
