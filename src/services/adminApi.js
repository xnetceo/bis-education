import { resolveApiUrl } from '../shared/utils/apiBase';

function authHeaders(extra = {}) {
  const token = typeof window !== 'undefined' ? localStorage.getItem('bis_access_token') : null;
  const h = { 'Content-Type': 'application/json', ...extra };
  if (token) h.Authorization = `Bearer ${token}`;
  return h;
}

async function req(path, options = {}) {
  const res = await fetch(resolveApiUrl(path), {
    ...options,
    headers: authHeaders(options.headers || {}),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || data?.ok === false) {
    const err = new Error(data?.error || data?.message || "So'rovni bajarishda xatolik.");
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export const adminApi = {
  getOverview() {
    return req('/api/admin/overview');
  },
  getAiUsage(month) {
    const qs = month ? `?month=${encodeURIComponent(month)}` : '';
    return req(`/api/admin/ai-usage${qs}`);
  },
  async downloadAiUsageCsv(month) {
    const token = typeof window !== 'undefined' ? localStorage.getItem('bis_access_token') : null;
    const url = resolveApiUrl(`/api/admin/ai-usage/export.csv${month ? `?month=${encodeURIComponent(month)}` : ''}`);
    const res = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!res.ok) throw new Error("CSV faylini yuklab bo'lmadi.");
    const blob = await res.blob();
    const a = document.createElement('a');
    const objUrl = URL.createObjectURL(blob);
    a.href = objUrl;
    a.download = `blue-ai-usage-${month || 'current'}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(objUrl), 2000);
  },
  getAiLimits() {
    return req('/api/admin/ai-limits');
  },
  saveAiSettings(payload) {
    return req('/api/admin/ai-settings', { method: 'PUT', body: JSON.stringify(payload) });
  },
  saveAiLimit(payload) {
    return req('/api/admin/ai-limits', { method: 'PUT', body: JSON.stringify(payload) });
  },
  deleteAiLimit(id) {
    return req(`/api/admin/ai-limits/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },
  getUsers() {
    return req('/api/admin/users');
  },
  toggleUserActive(id, isActive) {
    return req(`/api/admin/users/${encodeURIComponent(id)}/toggle-active`, {
      method: 'POST',
      body: JSON.stringify({ isActive }),
    });
  },
  resetUserPassword(id, password) {
    return req(`/api/admin/users/${encodeURIComponent(id)}/reset-password`, {
      method: 'POST',
      body: JSON.stringify({ password }),
    });
  },
  getSystem() {
    return req('/api/admin/system');
  },
  getApiKeys() {
    return req('/api/admin/api-keys');
  },
  createApiKey(payload) {
    return req('/api/admin/api-keys', { method: 'POST', body: JSON.stringify(payload) });
  },
  updateApiKey(id, payload) {
    return req(`/api/admin/api-keys/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(payload) });
  },
  deleteApiKey(id) {
    return req(`/api/admin/api-keys/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },
  testApiKey(id) {
    return req(`/api/admin/api-keys/${encodeURIComponent(id)}/test`, { method: 'POST' });
  },
  getSettings() {
    return req('/api/admin/settings');
  },
  saveSettings(payload) {
    return req('/api/admin/settings', { method: 'PUT', body: JSON.stringify(payload) });
  },
  createUser(payload) {
    return req('/api/admin/users', { method: 'POST', body: JSON.stringify(payload) });
  },
  deleteUser(id) {
    return req(`/api/admin/users/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },
  async uploadInstaller(platform, file) {
    const token = typeof window !== 'undefined' ? localStorage.getItem('bis_access_token') : null;
    const url = resolveApiUrl(
      `/api/admin/upload-installer?platform=${encodeURIComponent(platform)}&filename=${encodeURIComponent(file.name)}`
    );
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: file,
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || data?.ok === false) {
      throw new Error(data?.error || "Installer faylini yuklab bo'lmadi.");
    }
    return data;
  },
  deleteInstaller(platform) {
    return req(`/api/admin/installers/${encodeURIComponent(platform)}`, { method: 'DELETE' });
  },
};

export default adminApi;

