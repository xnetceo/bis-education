function getAuthHeaders(extra = {}) {
  const token =
    typeof window !== 'undefined' ? localStorage.getItem('bis_access_token') : null;
  return {
    Accept: 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...extra,
  };
}

export async function askNvidiaAI({ prompt, messages, conversationId }) {
  const response = await fetch('/api/ai/chat', {
    method: 'POST',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      prompt,
      messages,
      conversationId: conversationId || '',
    }),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.ok === false) {
    throw new Error(data?.error || data?.message || `AI javob bermadi (${response.status})`);
  }

  return {
    reply: (data?.reply || data?.content || '').trim(),
    conversationId: data?.conversationId || conversationId || '',
  };
}

export async function fetchAIConversations() {
  const response = await fetch('/api/ai/conversations', {
    method: 'GET',
    headers: getAuthHeaders(),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.ok === false) return [];
  return Array.isArray(data?.conversations) ? data.conversations : [];
}

export async function deleteAIConversation(id) {
  const response = await fetch(`/api/ai/conversations/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: getAuthHeaders(),
  });
  return response.ok;
}

export function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Faylni o‘qib bo‘lmadi'));
    };
    reader.onerror = () => reject(new Error('Faylni o‘qishda xatolik'));
    reader.readAsDataURL(file);
  });
}

export async function uploadPlatformFile({ file, dataUrl, fileName, mimeType }) {
  const resolvedDataUrl = dataUrl || (file ? await readFileAsDataUrl(file) : '');
  if (!resolvedDataUrl) {
    throw new Error('Yuklanadigan fayl topilmadi');
  }
  const response = await fetch('/api/uploads', {
    method: 'POST',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      dataUrl: resolvedDataUrl,
      fileName: fileName || file?.name || 'file',
      mimeType: mimeType || file?.type || '',
    }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.ok === false || !data?.url) {
    throw new Error(data?.error || data?.message || 'Yuklab bo‘lmadi');
  }
  return data;
}
