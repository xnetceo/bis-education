function getAuthHeaders(extra = {}) {
  const token =
    typeof window !== 'undefined' ? localStorage.getItem('bis_access_token') : null;
  return {
    Accept: 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...extra,
  };
}

export async function askNvidiaAI({ prompt, messages, conversationId, mode = 'chat' }) {
  const response = await fetch('/api/ai/chat', {
    method: 'POST',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      prompt,
      messages,
      conversationId: conversationId || '',
      mode,
    }),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.ok === false) {
    throw new Error(data?.error || data?.message || `AI javob bermadi (${response.status})`);
  }

  return {
    reply: (data?.reply || data?.content || '').trim(),
    conversationId: data?.conversationId || conversationId || '',
    model: data?.model || '',
  };
}

export async function gradeTestWithNemotron(payload) {
  const response = await fetch('/api/ai/grade-test', {
    method: 'POST',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload || {}),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.ok === false) {
    throw new Error(data?.error || data?.message || 'Test tahlilini olib bo‘lmadi');
  }
  return {
    feedback: (data?.feedback || '').trim(),
    model: data?.model || '',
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

export async function renameAIConversation(id, title) {
  const response = await fetch(`/api/ai/conversations/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ title }),
  });
  return response.ok;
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

export async function uploadPlatformFile(fileOrOptions, extraOptions = {}) {
  const isOptionsObj =
    fileOrOptions &&
    typeof fileOrOptions === 'object' &&
    !(typeof File !== 'undefined' && fileOrOptions instanceof File) &&
    !(typeof Blob !== 'undefined' && fileOrOptions instanceof Blob);

  const opts = isOptionsObj
    ? fileOrOptions
    : {
        ...extraOptions,
        file: typeof fileOrOptions === 'string' ? undefined : fileOrOptions,
        dataUrl: typeof fileOrOptions === 'string' ? fileOrOptions : extraOptions?.dataUrl,
      };

  const { file, dataUrl, fileName, mimeType, bucket, onProgress, signal } = opts || {};
  if (signal?.aborted) {
    throw new DOMException('Yuklash bekor qilindi', 'AbortError');
  }

  const resolvedDataUrl = dataUrl || (file ? await readFileAsDataUrl(file) : '');
  if (!resolvedDataUrl) {
    throw new Error('Yuklanadigan fayl topilmadi');
  }

  const payload = JSON.stringify({
    dataUrl: resolvedDataUrl,
    fileName: fileName || file?.name || 'file',
    mimeType: mimeType || file?.type || '',
    bucket: bucket || 'bis-chat-media',
  });

  if (typeof XMLHttpRequest !== 'undefined' && (typeof onProgress === 'function' || signal)) {
    return await new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      const totalOriginalBytes = file?.size || Math.round((resolvedDataUrl.length * 3) / 4);

      const handleAbort = () => {
        try {
          xhr.abort();
        } catch {
          // ignore
        }
        reject(new DOMException('Yuklash bekor qilindi', 'AbortError'));
      };

      if (signal) {
        if (signal.aborted) {
          handleAbort();
          return;
        }
        signal.addEventListener('abort', handleAbort, { once: true });
      }

      xhr.open('POST', '/api/uploads', true);
      const headers = getAuthHeaders({ 'Content-Type': 'application/json' });
      Object.entries(headers).forEach(([k, v]) => xhr.setRequestHeader(k, v));

      xhr.upload.onprogress = (ev) => {
        if (typeof onProgress !== 'function') return;
        const ratio = ev.lengthComputable && ev.total > 0 ? Math.min(0.98, ev.loaded / ev.total) : 0.35;
        onProgress({
          loaded: Math.round(totalOriginalBytes * ratio),
          total: totalOriginalBytes,
          percent: Math.round(ratio * 100),
        });
      };

      xhr.onload = () => {
        if (signal) signal.removeEventListener('abort', handleAbort);
        let data = {};
        try {
          data = JSON.parse(xhr.responseText || '{}');
        } catch {
          data = {};
        }
        if (xhr.status >= 200 && xhr.status < 300 && data?.ok !== false && data?.url) {
          if (typeof onProgress === 'function') {
            onProgress({ loaded: totalOriginalBytes, total: totalOriginalBytes, percent: 100 });
          }
          resolve(data);
        } else {
          reject(new Error(data?.error || data?.message || 'Yuklab bo‘lmadi'));
        }
      };

      xhr.onerror = () => {
        if (signal) signal.removeEventListener('abort', handleAbort);
        reject(new Error('Tarmoq xatoligi'));
      };

      xhr.send(payload);
    });
  }

  const response = await fetch('/api/uploads', {
    method: 'POST',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: payload,
    signal,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.ok === false || !data?.url) {
    throw new Error(data?.error || data?.message || 'Yuklab bo‘lmadi');
  }
  return data;
}
