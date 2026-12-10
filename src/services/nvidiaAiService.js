import { resolveApiUrl } from '../shared/utils/apiBase';

function getAuthHeaders(extra = {}) {
  const token =
    typeof window !== 'undefined' ? localStorage.getItem('bis_access_token') : null;
  return {
    Accept: 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...extra,
  };
}

export async function askNvidiaAI({
  prompt,
  messages,
  conversationId,
  mode = 'chat',
  agentMode = 'auto',
  currentRoute = '',
  requireApprovalForExternal = true,
  imageDataUrl = '',
  imageUrl = '',
  groupId = '',
  bookId = '',
  unit = '',
  signal,
}) {
  const numericUnit =
    unit !== '' && unit != null && Number.isFinite(Number(String(unit).replace(/\D+/g, '')))
      ? Number(String(unit).replace(/\D+/g, ''))
      : undefined;

  const response = await fetch(resolveApiUrl('/api/ai/chat'), {
    method: 'POST',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    signal,
    body: JSON.stringify({
      prompt,
      messages,
      conversationId: conversationId || '',
      mode,
      agentMode,
      currentRoute: currentRoute || '',
      requireApprovalForExternal: Boolean(requireApprovalForExternal),
      imageDataUrl: imageDataUrl || '',
      ...(imageUrl ? { imageUrl } : {}),
      ...(groupId ? { groupId } : {}),
      ...(bookId ? { bookId } : {}),
      ...(unit ? { unit } : {}),
      ...(numericUnit ? { activeUnit: numericUnit } : {}),
    }),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.ok === false) {
    throw new Error(data?.error || data?.message || `AI javob bermadi (${response.status})`);
  }

  const rawActions = Array.isArray(data?.actionsExecuted)
    ? data.actionsExecuted
    : Array.isArray(data?.actions)
      ? data.actions
      : [];

  const rawSources = Array.isArray(data?.sources)
    ? data.sources
    : Array.isArray(data?.ragSources)
      ? data.ragSources
      : Array.isArray(data?.citations)
        ? data.citations
        : [];

  return {
    reply: (data?.reply || data?.content || '').trim(),
    conversationId: data?.conversationId || conversationId || '',
    resolvedMode: data?.resolvedMode || 'chat',
    resolvedIntent: data?.resolvedIntent || '',
    actionsExecuted: rawActions,
    clientActions: Array.isArray(data?.clientActions) ? data.clientActions : [],
    pendingApprovals: Array.isArray(data?.pendingApprovals) ? data.pendingApprovals : [],
    suggestedFollowUps: Array.isArray(data?.suggestedFollowUps) ? data.suggestedFollowUps : [],
    sources: rawSources,
    citations: rawSources,
    thinkingSteps: Array.isArray(data?.thinkingSteps) ? data.thinkingSteps : [],
    durationSec: typeof data?.durationSec === 'number' ? data.durationSec : undefined,
    routeTier: data?.routeTier || 'chat',
  };
}

export async function confirmAgentAction({ toolName, arguments: args, groupId = '' }) {
  const response = await fetch(resolveApiUrl('/api/ai/agent/confirm'), {
    method: 'POST',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      toolName,
      arguments: args || {},
      groupId: groupId || '',
    }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.ok === false) {
    throw new Error(data?.error || data?.message || 'Amalni tasdiqlab bo‘lmadi');
  }
  return data;
}

export async function submitAiFeedback({
  messageKey,
  modelUsed,
  userPrompt,
  aiResponse,
  rating,
  issueCategory = '',
  comment = '',
}) {
  const response = await fetch(resolveApiUrl('/api/ai/feedback'), {
    method: 'POST',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      messageKey: messageKey || '',
      modelUsed: modelUsed || 'unknown',
      userPrompt: userPrompt || '',
      aiResponse: aiResponse || '',
      rating,
      issueCategory: issueCategory || '',
      comment: comment || '',
    }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.ok === false) {
    throw new Error(data?.error || "Fikrni saqlab bo'lmadi");
  }
  return data;
}

export async function fetchAiFeedbackList({ rating = 'issues', limit = 80 } = {}) {
  const qs = new URLSearchParams();
  if (rating) qs.set('rating', rating);
  if (limit) qs.set('limit', String(limit));
  const response = await fetch(resolveApiUrl(`/api/ai/feedback?${qs.toString()}`), {
    method: 'GET',
    headers: getAuthHeaders(),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.ok === false) {
    return { items: [], summary: { total: 0, likes: 0, dislikes: 0, reports: 0, byModel: {} }, isAdmin: false };
  }
  return data;
}

export async function getMaterialAccessUrl(materialId, mode = 'read') {
  if (!materialId) return '';
  try {
    const response = await fetch(
      resolveApiUrl(`/api/materials/${encodeURIComponent(materialId)}/access?mode=${encodeURIComponent(mode)}`),
      {
        method: 'GET',
        headers: getAuthHeaders(),
      }
    );
    const data = await response.json().catch(() => ({}));
    if (response.ok && data?.ok && data?.url) {
      return data.url;
    }
  } catch {
    // fallback handled by caller
  }
  return '';
}

export async function gradeTestWithNemotron(payload) {
  const response = await fetch(resolveApiUrl('/api/ai/grade-test'), {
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
  const response = await fetch(resolveApiUrl('/api/ai/conversations'), {
    method: 'GET',
    headers: getAuthHeaders(),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.ok === false) return [];
  return Array.isArray(data?.conversations) ? data.conversations : [];
}

export async function renameAIConversation(id, title) {
  const response = await fetch(resolveApiUrl(`/api/ai/conversations/${encodeURIComponent(id)}`), {
    method: 'PATCH',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ title }),
  });
  return response.ok;
}

export async function deleteAIConversation(id) {
  const response = await fetch(resolveApiUrl(`/api/ai/conversations/${encodeURIComponent(id)}`), {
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

function sendXhrUpload({ url, headers, body, totalBytes, onProgress, signal }) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();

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

    xhr.open('POST', url, true);
    Object.entries(headers).forEach(([k, v]) => xhr.setRequestHeader(k, v));

    xhr.upload.onprogress = (ev) => {
      if (typeof onProgress !== 'function') return;
      const ratio = ev.lengthComputable && ev.total > 0 ? Math.min(0.98, ev.loaded / ev.total) : 0.35;
      onProgress({
        loaded: Math.round(totalBytes * ratio),
        total: totalBytes,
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
          onProgress({ loaded: totalBytes, total: totalBytes, percent: 100 });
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

    xhr.send(body);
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

  const targetBucket = bucket || 'bis-chat-media';

  // Fast Path: Stream raw File/Blob directly via /api/uploads/binary (zero Base64 bloat)
  if (file && !dataUrl) {
    const resolvedName = fileName || file.name || 'file';
    const resolvedMime = mimeType || file.type || 'application/octet-stream';
    const binaryUrl = resolveApiUrl('/api/uploads/binary');
    const binaryHeaders = getAuthHeaders({
      'Content-Type': resolvedMime,
      'X-File-Name': encodeURIComponent(resolvedName),
      'X-File-Mime': resolvedMime,
      'X-Storage-Bucket': targetBucket,
    });

    if (typeof XMLHttpRequest !== 'undefined' && (typeof onProgress === 'function' || signal)) {
      return await sendXhrUpload({
        url: binaryUrl,
        headers: binaryHeaders,
        body: file,
        totalBytes: file.size || 1,
        onProgress,
        signal,
      });
    }

    const response = await fetch(binaryUrl, {
      method: 'POST',
      headers: binaryHeaders,
      body: file,
      signal,
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data?.ok === false || !data?.url) {
      throw new Error(data?.error || data?.message || 'Yuklab bo‘lmadi');
    }
    return data;
  }

  // Fallback for raw dataUrl strings
  const resolvedDataUrl = dataUrl || '';
  if (!resolvedDataUrl) {
    throw new Error('Yuklanadigan fayl topilmadi');
  }

  const payload = JSON.stringify({
    dataUrl: resolvedDataUrl,
    fileName: fileName || 'file',
    mimeType: mimeType || '',
    bucket: targetBucket,
  });

  const jsonUrl = resolveApiUrl('/api/uploads');
  const jsonHeaders = getAuthHeaders({ 'Content-Type': 'application/json' });

  if (typeof XMLHttpRequest !== 'undefined' && (typeof onProgress === 'function' || signal)) {
    return await sendXhrUpload({
      url: jsonUrl,
      headers: jsonHeaders,
      body: payload,
      totalBytes: Math.round((resolvedDataUrl.length * 3) / 4),
      onProgress,
      signal,
    });
  }

  const response = await fetch(jsonUrl, {
    method: 'POST',
    headers: jsonHeaders,
    body: payload,
    signal,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.ok === false || !data?.url) {
    throw new Error(data?.error || data?.message || 'Yuklab bo‘lmadi');
  }
  return data;
}

/**
 * Uploads chat or homework media with client-side SHA-256 deduplication pre-check
 * (`POST /api/media/check-hash`) followed by `POST /api/media/upload`,
 * returning permanent `/api/media/stream?path=...` URLs and falling back to `/api/uploads/binary`.
 */
export async function uploadMediaToStorage(file, extraOptions = {}) {
  if (!file) throw new Error('Yuklanadigan fayl topilmadi');
  const { bucket = 'bis-chat-media', fileName, mimeType, onProgress, signal } = extraOptions || {};
  const resolvedName = fileName || file.name || 'media';
  const resolvedMime = mimeType || file.type || 'application/octet-stream';
  const token =
    typeof window !== 'undefined' ? localStorage.getItem('bis_access_token') : null;

  // 1) Instant 0-byte SHA-256 deduplication pre-check
  if (typeof Blob !== 'undefined' && file instanceof Blob && file.size > 0) {
    try {
      const sha256 = await computeFileSha256Hex(file);
      if (sha256) {
        if (signal?.aborted) {
          throw new DOMException('Yuklash bekor qilindi', 'AbortError');
        }
        const checkRes = await fetch(resolveApiUrl('/api/media/check-hash'), {
          method: 'POST',
          headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            sha256,
            bucket,
            fileName: resolvedName,
            mimeType: resolvedMime,
          }),
          signal,
        });
        if (checkRes.ok) {
          const hit = await checkRes.json().catch(() => null);
          if (hit?.ok && hit?.exists && (hit?.storagePath || hit?.storage_path)) {
            const sp = hit.storagePath || hit.storage_path;
            const streamUrl = hit.url || hit.signedUrl || `/api/media/stream?path=${encodeURIComponent(sp)}`;
            if (typeof onProgress === 'function') {
              onProgress({ loaded: file.size || 1, total: file.size || 1, percent: 100 });
            }
            return {
              ...hit,
              deduplicated: true,
              sha256,
              url: streamUrl,
              signedUrl: streamUrl,
              storagePath: sp,
              storage_path: sp,
              fileName: hit.fileName || resolvedName,
              mimeType: hit.mimeType || resolvedMime,
              sizeBytes: hit.sizeBytes || file.size,
            };
          }
        }
      }
    } catch (preErr) {
      if (preErr?.name === 'AbortError') throw preErr;
      // Non-blocking: fall through to standard upload if pre-check fails
    }
  }

  try {
    const formData = new FormData();
    formData.append('file', file, resolvedName);
    formData.append('bucket', bucket);
    formData.append('fileName', resolvedName);
    formData.append('mimeType', resolvedMime);

    const mediaUploadUrl = resolveApiUrl('/api/media/upload');

    const result = await new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      const onAbort = () => {
        try {
          xhr.abort();
        } catch {
          // ignore
        }
        reject(new DOMException('Yuklash bekor qilindi', 'AbortError'));
      };
      if (signal) {
        if (signal.aborted) {
          onAbort();
          return;
        }
        signal.addEventListener('abort', onAbort, { once: true });
      }
      xhr.open('POST', mediaUploadUrl, true);
      if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
      xhr.setRequestHeader('Accept', 'application/json');

      xhr.upload.onprogress = (ev) => {
        if (typeof onProgress !== 'function') return;
        const total = file.size || ev.total || 1;
        const ratio = ev.lengthComputable && ev.total > 0 ? Math.min(0.96, ev.loaded / ev.total) : 0.4;
        onProgress({
          loaded: Math.round(total * ratio),
          total,
          percent: Math.round(ratio * 100),
        });
      };

      xhr.onload = () => {
        if (signal) signal.removeEventListener('abort', onAbort);
        let parsed = {};
        try {
          parsed = JSON.parse(xhr.responseText || '{}');
        } catch {
          parsed = {};
        }
        const resolvedUrl = parsed?.signedUrl || parsed?.signed_url || parsed?.url || '';
        const storagePath = parsed?.storagePath || parsed?.storage_path || parsed?.path || '';
        if (xhr.status >= 200 && xhr.status < 300 && parsed?.ok !== false && (resolvedUrl || storagePath)) {
          if (typeof onProgress === 'function') {
            onProgress({ loaded: file.size || 1, total: file.size || 1, percent: 100 });
          }
          resolve({
            ...parsed,
            url: resolvedUrl,
            signedUrl: resolvedUrl,
            storagePath,
            storage_path: storagePath,
            fileName: parsed?.fileName || resolvedName,
            mimeType: parsed?.mimeType || resolvedMime,
          });
        } else {
          const err = new Error(parsed?.error || parsed?.message || `HTTP ${xhr.status}`);
          err.status = xhr.status;
          reject(err);
        }
      };
      xhr.onerror = () => {
        if (signal) signal.removeEventListener('abort', onAbort);
        reject(new Error('Tarmoq xatoligi'));
      };
      xhr.send(formData);
    });

    return result;
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    // Graceful fallback to /api/uploads/binary if /api/media/upload is not yet active
    const fallback = await uploadPlatformFile(file, {
      bucket,
      fileName: resolvedName,
      mimeType: resolvedMime,
      onProgress,
      signal,
    });
    const storagePath = fallback?.storagePath || fallback?.storage_path || fallback?.path || '';
    const resolvedUrl = fallback?.signedUrl || fallback?.url || '';
    return {
      ...fallback,
      url: resolvedUrl,
      signedUrl: resolvedUrl,
      storagePath,
      storage_path: storagePath,
      fileName: fallback?.fileName || resolvedName,
      mimeType: fallback?.mimeType || resolvedMime,
    };
  }
}

export async function fetchFreshMediaUrl(storagePath) {
  const clean = String(storagePath || '').trim();
  if (!clean) return '';
  const response = await fetch(
    resolveApiUrl(`/api/media/url?path=${encodeURIComponent(clean)}`),
    {
      method: 'GET',
      headers: getAuthHeaders(),
    }
  );
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.ok === false) return '';
  return String(data?.url || data?.signedUrl || data?.signed_url || '').trim();
}

export async function fetchGroupLibraryBooks(groupId = '', scope = '') {
  const qs = new URLSearchParams();
  if (groupId) qs.set('groupId', groupId);
  if (scope) qs.set('scope', scope);
  const query = qs.toString() ? `?${qs.toString()}` : '';
  const response = await fetch(resolveApiUrl(`/api/library/books${query}`), {
    method: 'GET',
    headers: getAuthHeaders(),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.ok === false) {
    return [];
  }
  return Array.isArray(data?.books)
    ? data.books
    : Array.isArray(data?.items)
      ? data.items
      : Array.isArray(data?.data)
        ? data.data
        : [];
}

export async function uploadLibraryBook(payload) {
  const response = await fetch(resolveApiUrl('/api/library/books'), {
    method: 'POST',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload || {}),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.ok === false) {
    throw new Error(data?.error || data?.message || 'Kitobni saqlab bo‘lmadi');
  }
  return data;
}

export async function saveLibraryBookPlan(payload) {
  const response = await fetch(resolveApiUrl('/api/library/plan'), {
    method: 'POST',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload || {}),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.ok === false) {
    throw new Error(data?.error || data?.message || 'Unit rejasini saqlab bo‘lmadi');
  }
  return data;
}

export async function generateLibraryContent(payload) {
  const response = await fetch(resolveApiUrl('/api/library/generate'), {
    method: 'POST',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload || {}),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.ok === false) {
    throw new Error(data?.error || data?.message || 'AI material yaratib bo‘lmadi');
  }
  return data;
}

export async function fetchHomeworkAssignments(groupId = '') {
  const qs = groupId ? `?groupId=${encodeURIComponent(groupId)}` : '';
  const response = await fetch(resolveApiUrl(`/api/homework/assignments${qs}`), {
    method: 'GET',
    headers: getAuthHeaders(),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.ok === false) {
    throw new Error(data?.error || data?.message || 'Vazifalarni yuklab bo‘lmadi');
  }
  return Array.isArray(data?.assignments)
    ? data.assignments
    : Array.isArray(data?.items)
      ? data.items
      : Array.isArray(data?.data)
        ? data.data
        : [];
}

export async function createHomeworkAssignment(payload) {
  const response = await fetch(resolveApiUrl('/api/homework/assignments'), {
    method: 'POST',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload || {}),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.ok === false) {
    throw new Error(data?.error || data?.message || 'Vazifa yaratib bo‘lmadi');
  }
  return data;
}

export async function requestHomeworkSubmissionAiReview(submissionId, payload = {}) {
  const response = await fetch(
    resolveApiUrl(`/api/homework/submissions/${encodeURIComponent(submissionId)}/ai-review`),
    {
      method: 'POST',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload || {}),
    }
  );
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.ok === false) {
    throw new Error(data?.error || data?.message || 'AI tahlilini olib bo‘lmadi');
  }
  return data;
}

export async function submitHomeworkEntry(payload) {
  const response = await fetch(resolveApiUrl('/api/homework/submissions'), {
    method: 'POST',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload || {}),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.ok === false) {
    throw new Error(data?.error || data?.message || 'Uyga vazifani topshirib bo‘lmadi');
  }
  return data;
}

export async function fetchHomeworkHub(groupId = '') {
  return fetchHomeworkAssignments(groupId);
}

export async function fetchGroupUnitProgress(groupId = '') {
  const cleanId = String(groupId || '').trim();
  if (!cleanId) return null;
  const response = await fetch(
    resolveApiUrl(`/api/groups/${encodeURIComponent(cleanId)}/unit-progress`),
    {
      method: 'GET',
      headers: getAuthHeaders(),
    }
  );
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.ok === false) return null;
  return data?.progress || null;
}

export async function saveGroupUnitProgress(groupId, payload = {}) {
  const cleanId = String(groupId || '').trim();
  if (!cleanId) throw new Error('Guruh tanlanmagan');
  const response = await fetch(
    resolveApiUrl(`/api/groups/${encodeURIComponent(cleanId)}/unit-progress`),
    {
      method: 'POST',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload || {}),
    }
  );
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.ok === false) {
    throw new Error(data?.error || data?.message || "Unit holatini saqlab bo'lmadi");
  }
  return data?.progress || null;
}

export async function requestTtsAudio(text, options = {}) {
  const cleanText = String(text || '').trim();
  if (!cleanText) return { ok: false, fallbackWebSpeech: true, audioDataUrl: '' };
  try {
    const response = await fetch(resolveApiUrl('/api/library/tts'), {
      method: 'POST',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        text: cleanText,
        voice: options.voice || 'English-US.Female-1',
        language: options.language || 'en-US',
      }),
    });
    const data = await response.json().catch(() => ({}));
    if (response.ok && data?.ok && data?.audioDataUrl) {
      return {
        ok: true,
        fallbackWebSpeech: false,
        audioDataUrl: data.audioDataUrl,
        mimeType: data.mimeType || 'audio/wav',
      };
    }
    return { ok: false, fallbackWebSpeech: true, audioDataUrl: '' };
  } catch {
    return { ok: false, fallbackWebSpeech: true, audioDataUrl: '' };
  }
}

export async function fetchMediaStreamBuffer(storagePath, materialId = '') {
  const cleanPath = String(storagePath || '').trim();
  const cleanId = String(materialId || '').trim();
  if (!cleanPath && !cleanId) throw new Error("Fayl yo'li ko'rsatilmagan");
  const endpoint = cleanId
    ? `/api/media/stream/${encodeURIComponent(cleanId)}${cleanPath ? `?path=${encodeURIComponent(cleanPath)}` : ''}`
    : `/api/media/stream?path=${encodeURIComponent(cleanPath)}`;
  const response = await fetch(resolveApiUrl(endpoint), {
    method: 'GET',
    headers: getAuthHeaders({ Accept: '*/*' }),
  });
  if (!response.ok) {
    let errBody = {};
    try {
      const ct = response.headers.get('content-type') || '';
      if (ct.includes('application/json')) {
        errBody = await response.json();
      }
    } catch {
      errBody = {};
    }
    const err = new Error(
      errBody?.error || `Faylni yuklab bo'lmadi (${response.status})`
    );
    err.status = response.status;
    if (errBody?.code) err.code = errBody.code;
    if (errBody?.r2Key) err.r2Key = errBody.r2Key;
    throw err;
  }
  return await response.arrayBuffer();
}

export async function validateYouTubeUrl(url) {
  const response = await fetch(resolveApiUrl('/api/library/validate-youtube'), {
    method: 'POST',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ url: String(url || '').trim() }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data?.valid) {
    return {
      valid: false,
      error: data?.error || "Faqat haqiqiy YouTube havolasini kiriting.",
    };
  }
  return data;
}

export async function analyzeLibraryBook(bookId, payload = {}) {
  const response = await fetch(
    resolveApiUrl(`/api/library/books/${encodeURIComponent(String(bookId || 'book'))}/analyze`),
    {
      method: 'POST',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload || {}),
    }
  );
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.ok === false) {
    throw new Error(data?.error || "Kitob tahlilini olib bo'lmadi");
  }
  return data;
}

export async function generateBookPacingPlan(bookId, payload = {}) {
  const response = await fetch(
    resolveApiUrl(`/api/library/books/${encodeURIComponent(String(bookId || 'book'))}/pacing-plan`),
    {
      method: 'POST',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload || {}),
    }
  );
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.ok === false) {
    throw new Error(data?.error || "Kurs taqvimini tuzib bo'lmadi");
  }
  return data;
}

export async function fetchMaterialComments(materialId) {
  if (!materialId) return [];
  const response = await fetch(
    resolveApiUrl(`/api/library/materials/${encodeURIComponent(String(materialId))}/comments`),
    { method: 'GET', headers: getAuthHeaders() }
  );
  const data = await response.json().catch(() => ({}));
  return response.ok && Array.isArray(data?.comments) ? data.comments : [];
}

export async function postMaterialComment(materialId, bodyText) {
  const response = await fetch(
    resolveApiUrl(`/api/library/materials/${encodeURIComponent(String(materialId))}/comments`),
    {
      method: 'POST',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ bodyText }),
    }
  );
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.ok === false) {
    throw new Error(data?.error || "Izohni saqlab bo'lmadi");
  }
  return data.comment;
}

export async function deleteMediaObject(storagePath) {
  const clean = String(storagePath || '').trim();
  if (!clean) return false;
  try {
    const response = await fetch(resolveApiUrl('/api/media/object'), {
      method: 'DELETE',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ storagePath: clean }),
    });
    const data = await response.json().catch(() => ({}));
    return Boolean(response.ok && data?.ok);
  } catch {
    return false;
  }
}

export async function deleteLibraryBook(bookId) {
  const clean = String(bookId || '').trim();
  if (!clean) return false;
  try {
    const response = await fetch(
      resolveApiUrl(`/api/library/books/${encodeURIComponent(clean)}`),
      {
        method: 'DELETE',
        headers: getAuthHeaders(),
      }
    );
    const data = await response.json().catch(() => ({}));
    return Boolean(response.ok && data?.ok);
  } catch {
    return false;
  }
}

export async function fetchBookDetail(bookId) {
  const clean = String(bookId || '').trim();
  if (!clean) return null;
  const response = await fetch(
    resolveApiUrl(`/api/library/books/${encodeURIComponent(clean)}`),
    {
      method: 'GET',
      headers: getAuthHeaders(),
    }
  );
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.ok === false) {
    throw new Error(data?.error || "Kitob ma'lumotlarini yuklab bo'lmadi");
  }
  return data;
}

export async function fetchBookUnitKits(bookId) {
  const clean = String(bookId || '').trim();
  if (!clean) return { ok: true, bookId: '', totalUnits: 0, kits: [] };
  const response = await fetch(
    resolveApiUrl(`/api/library/books/${encodeURIComponent(clean)}/kits`),
    {
      method: 'GET',
      headers: getAuthHeaders(),
    }
  );
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.ok === false) {
    throw new Error(data?.error || "Unit materiallarini yuklab bo'lmadi");
  }
  return {
    ok: true,
    bookId: clean,
    bookTitle: data?.bookTitle || '',
    totalUnits: Number(data?.totalUnits) || (Array.isArray(data?.kits) ? data.kits.length : 0),
    kits: Array.isArray(data?.kits) ? data.kits : [],
  };
}

/**
 * 1-Hop Direct Presigned PUT Step 1: Request signed PUT URL & storage_key from backend.
 */
export async function requestPresignedUpload({
  fileName,
  contentType,
  fileSize,
  prefix = 'course-books',
  signal,
} = {}) {
  const response = await fetch(resolveApiUrl('/api/media/presign-upload'), {
    method: 'POST',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      fileName: String(fileName || 'textbook.pdf'),
      contentType: String(contentType || 'application/pdf'),
      fileSize: Number(fileSize) || 0,
      prefix: String(prefix || 'course-books'),
    }),
    signal,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.ok === false || !data?.uploadUrl || !data?.storageKey) {
    const err = new Error(
      data?.error || 'Yuklashni boshlab bo‘lmadi — qayta urinib ko‘ring'
    );
    err.code = data?.code || 'R2_CONFIG_ERROR';
    err.status = response.status;
    throw err;
  }
  return data;
}

/**
 * 1-Hop Direct Presigned PUT Step 2: Upload raw file directly from browser to Cloudflare R2 via XMLHttpRequest.
 * Never proxies twice through the Node backend!
 */
export function uploadFileDirectToR2({
  uploadUrl,
  file,
  contentType,
  onProgress,
  signal,
} = {}) {
  return new Promise((resolve, reject) => {
    if (!uploadUrl || !file) {
      reject(new Error('Yuklash fayli topilmadi'));
      return;
    }
    if (signal?.aborted) {
      reject(new DOMException('Yuklash bekor qilindi', 'AbortError'));
      return;
    }

    const xhr = new XMLHttpRequest();
    const totalBytes = Number(file.size) || 1;

    const handleAbort = () => {
      try {
        xhr.abort();
      } catch {
        // ignore
      }
      reject(new DOMException('Yuklash bekor qilindi', 'AbortError'));
    };

    if (signal) {
      signal.addEventListener('abort', handleAbort, { once: true });
    }

    xhr.open('PUT', uploadUrl, true);
    const resolvedMime = String(contentType || file.type || 'application/octet-stream').trim();
    if (resolvedMime) {
      xhr.setRequestHeader('Content-Type', resolvedMime);
    }

    xhr.upload.onprogress = (ev) => {
      if (typeof onProgress !== 'function') return;
      const loaded = ev.lengthComputable ? ev.loaded : 0;
      const total = ev.lengthComputable && ev.total > 0 ? ev.total : totalBytes;
      const pct = Math.min(99, Math.max(1, Math.round((loaded / total) * 100)));
      onProgress({
        loaded,
        total,
        percent: pct,
      });
    };

    xhr.onload = () => {
      if (signal) signal.removeEventListener('abort', handleAbort);
      if (xhr.status >= 200 && xhr.status < 300) {
        if (typeof onProgress === 'function') {
          onProgress({ loaded: totalBytes, total: totalBytes, percent: 100 });
        }
        resolve({
          ok: true,
          status: xhr.status,
          etag: xhr.getResponseHeader('ETag') || '',
        });
      } else {
        const rawXml = String(xhr.responseText || '');
        const xmlCodeMatch = rawXml.match(/<Code>([^<]+)<\/Code>/i);
        const xmlMsgMatch = rawXml.match(/<Message>([^<]+)<\/Message>/i);
        const r2Code = xmlCodeMatch ? xmlCodeMatch[1].trim() : 'R2_PUT_HTTP_ERROR';
        const r2Detail = xmlMsgMatch ? ` — ${xmlMsgMatch[1].trim().slice(0, 120)}` : '';
        const err = new Error(
          `Faylni yuklab bo‘lmadi (HTTP ${xhr.status})${r2Detail}`
        );
        err.code = r2Code;
        err.status = xhr.status;
        reject(err);
      }
    };

    xhr.onerror = () => {
      if (signal) signal.removeEventListener('abort', handleAbort);
      const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
      const err = new Error(
        isOffline
          ? 'Internet aloqasini tekshiring'
          : 'Yuklashda tarmoq xatosi yuz berdi, qayta urinib ko‘ring'
      );
      err.code = isOffline ? 'NETWORK_OFFLINE' : 'UPLOAD_NETWORK_ERROR';
      reject(err);
    };

    xhr.send(file);
  });
}

/**
 * Computes a fast browser-side SHA-256 hex fingerprint of a File/Blob for instant deduplication.
 */
export async function computeFileSha256Hex(file) {
  try {
    if (
      !file ||
      typeof file.arrayBuffer !== 'function' ||
      typeof crypto === 'undefined' ||
      !crypto.subtle
    ) {
      return '';
    }
    // Only hash up to 80MB files to keep browser memory safe
    if (Number(file.size || 0) > 80 * 1024 * 1024) return '';
    const buf = await file.arrayBuffer();
    const digest = await crypto.subtle.digest('SHA-256', buf);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return '';
  }
}

/**
 * Checks if an identical file (by SHA-256 + size) already exists in storage; if so,
 * instantly attaches it and clones its already-extracted Units without re-uploading!
 */
export async function checkDuplicateLibraryBook(payload = {}, { signal } = {}) {
  try {
    const response = await fetch(resolveApiUrl('/api/library/books/check-duplicate'), {
      method: 'POST',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload || {}),
      signal,
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data?.ok === false) return { deduplicated: false };
    return data;
  } catch {
    return { deduplicated: false };
  }
}

/**
 * 1-Hop Direct Presigned PUT Step 3: Confirm uploaded file and persist metadata to DB.
 */
export async function confirmLibraryBookUpload(payload = {}, { signal } = {}) {
  const response = await fetch(resolveApiUrl('/api/library/books/confirm'), {
    method: 'POST',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload || {}),
    signal,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.ok === false) {
    const err = new Error(
      data?.error || data?.message || 'Kitobni saqlab bo‘lmadi, qayta urinib ko‘ring'
    );
    err.code = data?.code || 'UPLOAD_CONFIRM_FAILED';
    err.status = response.status;
    throw err;
  }
  return data;
}

/**
 * Updates unit count, titles, and exact page_start..page_end ranges for a book.
 */
export async function saveBookUnitKits(bookId, kits = [], bookTitle = '') {
  const cleanId = String(bookId || '').trim();
  if (!cleanId) throw new Error('Kitob tanlanmagan');
  const response = await fetch(
    resolveApiUrl(`/api/library/books/${encodeURIComponent(cleanId)}/kits`),
    {
      method: 'PUT',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ kits, bookTitle }),
    }
  );
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.ok === false) {
    throw new Error(data?.error || "Unitlar va betlar oralig'ini saqlab bo'lmadi");
  }
  return {
    ok: true,
    bookId: cleanId,
    totalUnits: Number(data?.totalUnits) || kits.length,
    kits: Array.isArray(data?.kits) ? data.kits : [],
  };
}

/**
 * Fetches all group_unit_progress records for the authenticated teacher (Single Source of Truth).
 */
export async function fetchAllGroupsUnitProgress() {
  try {
    const response = await fetch(resolveApiUrl('/api/groups/unit-progress-all'), {
      method: 'GET',
      headers: getAuthHeaders(),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data?.ok === false) return {};
    return data?.byGroup && typeof data.byGroup === 'object' ? data.byGroup : {};
  } catch {
    return {};
  }
}

/**
 * Runs a live Cloudflare R2 diagnostics check (Put -> Head -> Get -> PresignPut -> Delete).
 */
export async function fetchR2StorageDiagnostics() {
  const response = await fetch(resolveApiUrl('/api/media/r2-status'), {
    method: 'GET',
    headers: getAuthHeaders(),
  });
  const data = await response.json().catch(() => ({}));
  return {
    httpStatus: response.status,
    ...data,
  };
}

/**
 * Starts a 90-minute (3 days/week) or 60-minute (daily) live lesson countdown session.
 */
export async function startLiveLessonSession(groupId, extra = {}) {
  const cleanId = String(groupId || '').trim();
  if (!cleanId) throw new Error('Guruh tanlanmagan');
  const response = await fetch(resolveApiUrl('/api/live-lessons/start'), {
    method: 'POST',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ groupId: cleanId, ...extra }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.ok === false) {
    throw new Error(data?.error || 'Jonli darsni boshlab bo‘lmadi');
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('bis:live-lesson-changed', { detail: data.session }));
  }
  return data;
}

/**
 * Fetches the authenticated teacher's active LIVE lesson session and exact remaining seconds.
 */
export async function fetchActiveLiveLesson() {
  try {
    const response = await fetch(resolveApiUrl('/api/live-lessons/active'), {
      method: 'GET',
      headers: getAuthHeaders(),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data?.ok === false) {
      return { ok: false, session: null, remainingSeconds: 0 };
    }
    return data;
  } catch {
    return { ok: false, session: null, remainingSeconds: 0 };
  }
}

/**
 * Lists deduplicated books already uploaded by the authenticated teacher across all groups
 * so they can be reused in another group with 1 click without re-uploading to R2.
 */
export async function fetchTeacherReusableBooks() {
  try {
    const response = await fetch(resolveApiUrl('/api/library/books?scope=teacher_all'), {
      method: 'GET',
      headers: getAuthHeaders(),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data?.ok === false) return [];
    return Array.isArray(data?.books) ? data.books : [];
  } catch {
    return [];
  }
}

/**
 * Attaches an already-uploaded library book to another group (reusing the same R2 object
 * and cloning frozen unit kits + lesson schedule without re-uploading).
 */
export async function attachExistingBookToGroup(
  bookId,
  { groupId, bookType = 'main_textbook', startingUnit = 1 } = {}
) {
  const cleanBookId = String(bookId || '').trim();
  const cleanGroupId = String(groupId || '').trim();
  if (!cleanBookId || !cleanGroupId) {
    throw new Error('Kitob va guruh tanlanishi shart');
  }
  const response = await fetch(
    resolveApiUrl(`/api/library/books/${encodeURIComponent(cleanBookId)}/attach-group`),
    {
      method: 'POST',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        groupId: cleanGroupId,
        bookType,
        startingUnit: Math.max(1, Number(startingUnit) || 1),
      }),
    }
  );
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.ok === false) {
    throw new Error(data?.error || "Kitobni guruhga biriktirib bo'lmadi");
  }
  return data;
}

/**
 * Marks a live lesson session completed (early or scheduled), logs exact duration,
 * optionally confirms completed units to advance group progress, and emits curriculum sync.
 */
export async function finishLiveLessonSession(sessionId, options = {}) {
  const cleanId = String(sessionId || '').trim();
  if (!cleanId) throw new Error('Sessiya identifikatori topilmadi');
  const payload = {
    endedEarly: Boolean(options?.endedEarly),
    confirmedUnits: Array.isArray(options?.confirmedUnits)
      ? options.confirmedUnits.map((n) => Number(n)).filter((n) => Number.isFinite(n) && n > 0)
      : undefined,
    advanceToNextUnit: options?.advanceToNextUnit !== false,
    notes: options?.notes ? String(options.notes).trim().slice(0, 400) : undefined,
  };
  const response = await fetch(
    resolveApiUrl(`/api/live-lessons/${encodeURIComponent(cleanId)}/finish`),
    {
      method: 'POST',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload),
    }
  );
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.ok === false) {
    throw new Error(data?.error || 'Darsni yakunlab bo‘lmadi');
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('bis:live-lesson-changed', { detail: null }));
    window.dispatchEvent(
      new CustomEvent('bis:curriculum-synced', {
        detail: {
          groupId: data?.session?.groupId || null,
          confirmedUnits: data?.session?.confirmedUnits || payload.confirmedUnits || [],
          nextUnit: data?.nextUnit || null,
          reason: 'live-lesson-finished',
        },
      })
    );
  }
  return data;
}

// ============================================================================
// CENTRALIZED 10-BOOK TEXTBOOK CATALOG & R2 PDF MANAGER API
// ============================================================================

/**
 * Fetches all 10 ready catalog books with persisted page_offset & live R2 HeadObject status.
 */
export async function fetchCatalogBooks({ refresh = false } = {}) {
  const qs = refresh ? '?refresh=1' : '';
  const response = await fetch(resolveApiUrl(`/api/catalog/books${qs}`), {
    method: 'GET',
    headers: getAuthHeaders(),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.ok === false) {
    throw new Error(data?.error || 'Tayyor kitoblar katalogini yuklab bo‘lmadi');
  }
  return data;
}

/**
 * Attaches a catalog textbook directly to a group in <1s without uploading any file.
 */
export async function attachCatalogBookToGroup(
  slug,
  { groupId, startingUnit = 1 } = {}
) {
  const cleanSlug = String(slug || '').trim();
  const cleanGroupId = String(groupId || '').trim();
  if (!cleanSlug || !cleanGroupId) {
    throw new Error('Kitob va guruh tanlanishi shart');
  }
  const response = await fetch(
    resolveApiUrl(`/api/catalog/books/${encodeURIComponent(cleanSlug)}/attach`),
    {
      method: 'POST',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        groupId: cleanGroupId,
        startingUnit: Math.max(1, Number(startingUnit) || 1),
      }),
    }
  );
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.ok === false) {
    throw new Error(data?.error || 'Katalog kitobini guruhga qo‘shib bo‘lmadi');
  }
  return data;
}

/**
 * Saves printed-page to PDF-page calibration offset (-100..200) for a catalog book.
 */
export async function updateCatalogBookOffset(slug, pageOffset) {
  const cleanSlug = String(slug || '').trim();
  if (!cleanSlug) throw new Error('Kitob identifikatori topilmadi');
  const response = await fetch(
    resolveApiUrl(`/api/catalog/books/${encodeURIComponent(cleanSlug)}/offset`),
    {
      method: 'PATCH',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ pageOffset: Math.round(Number(pageOffset) || 0) }),
    }
  );
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.ok === false) {
    throw new Error(data?.error || 'Bet ofsetini saqlab bo‘lmadi');
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('bis:catalog-offset-updated', {
        detail: { slug: cleanSlug, pageOffset: data.pageOffset },
      })
    );
  }
  return data;
}

/**
 * Uploads an official PDF file to its exact canonical R2 key (`catalog-books/<slug>.pdf`)
 * with real XHR progress tracking.
 */
export function uploadCatalogBookPdf(slug, file, { onProgress } = {}) {
  return new Promise((resolve, reject) => {
    const cleanSlug = String(slug || '').trim();
    if (!cleanSlug || !file) {
      reject(new Error('Kitob va PDF fayl tanlanishi shart'));
      return;
    }
    const xhr = new XMLHttpRequest();
    xhr.open('POST', resolveApiUrl(`/api/catalog/books/${encodeURIComponent(cleanSlug)}/upload-pdf`));
    const headers = getAuthHeaders({ 'Content-Type': 'application/pdf' });
    Object.entries(headers).forEach(([k, v]) => {
      if (v) xhr.setRequestHeader(k, v);
    });
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && typeof onProgress === 'function') {
        onProgress(Math.min(99, Math.round((ev.loaded / ev.total) * 100)));
      }
    };
    xhr.onload = () => {
      let data = {};
      try {
        data = JSON.parse(xhr.responseText || '{}');
      } catch {
        data = {};
      }
      if (xhr.status >= 200 && xhr.status < 300 && data?.ok !== false) {
        if (typeof onProgress === 'function') onProgress(100);
        resolve(data);
      } else {
        reject(new Error(data?.error || `R2 ga yuklashda xatolik (${xhr.status})`));
      }
    };
    xhr.onerror = () => {
      reject(new Error('Tarmoq xatosi: PDF faylini R2 ga yuklab bo‘lmadi'));
    };
    xhr.send(file);
  });
}







