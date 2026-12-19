/**
 * BIS Chat Media Local Cache & Progress Transfer Engine
 *
 * 4-step Telegram-grade media lifecycle:
 * 1. Sender uploads file to backend/Supabase Storage with live XHR progress (0..100%)
 *    and immediately caches the uploaded Blob locally under the returned public URL.
 * 2. Message metadata (mediaUrl, fileName, fileSize, mimeType) is saved to DB and broadcast via WebSocket.
 * 3. Receiver gets the message WITHOUT auto-downloading:
 *    - Photos/videos render blurred with a centered circular Download button until tapped.
 *    - Documents show file badge + name + size; clicking downloads directly to device & caches locally.
 * 4. Once downloaded, the Blob is persisted in Cache API (`bis-chat-media-v1`) so subsequent views/clicks
 *    serve instantaneously from device cache without redundant network downloads.
 */

export const CHAT_MEDIA_CACHE_NAME = 'bis-chat-media-v1';

const memoryBlobCache = new Map<string, Blob>();
const activeObjectUrls = new Map<string, string>();

export interface MediaTransferProgress {
  loaded: number;
  total: number;
  percent: number;
}

export interface DownloadMediaOptions {
  signal?: AbortSignal;
  onProgress?: (progress: MediaTransferProgress) => void;
}

export interface DownloadMediaResult {
  blob: Blob;
  objectUrl: string;
  fromCache: boolean;
}

/**
 * Computes SVG stroke-dasharray / stroke-dashoffset for a smooth circular progress arc
 * that fills monotonically from 0% to 100% (never a frantic spinning wheel).
 */
export function computeProgressRingMetrics(progressPct: number, radius: number): {
  circumference: number;
  dashOffset: number;
  clampedPct: number;
} {
  const safeRadius = Math.max(1, Number(radius) || 18);
  const circumference = 2 * Math.PI * safeRadius;
  const clampedPct = Math.max(0, Math.min(100, Number.isFinite(progressPct) ? progressPct : 0));
  // Show a subtle initial arc (6%) once transfer begins so the user sees immediate feedback
  const visualPct = clampedPct <= 0 ? 6 : clampedPct;
  const dashOffset = circumference * (1 - visualPct / 100);
  return { circumference, dashOffset, clampedPct };
}

/**
 * Formats byte count into compact human-readable size (e.g. "0 B", "420 KB", "1.7 MB").
 */
export function formatMediaBytes(bytes: number): string {
  const n = Math.max(0, Number(bytes) || 0);
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  if (n >= 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${Math.round(n)} B`;
}

export function normalizeCacheKey(url: string): string {
  const raw = String(url || '').trim();
  if (!raw) return '';
  if (raw.startsWith('blob:') || raw.startsWith('data:')) return raw;
  const extracted = extractStoragePath(raw);
  if (extracted) {
    return `https://bis-media.local/path/${encodeURIComponent(extracted.replace(/^\/+/, ''))}`;
  }
  try {
    const parsed =
      typeof window !== 'undefined' && raw.startsWith('/')
        ? new URL(raw, window.location.origin)
        : new URL(raw);
    // Strip transient auth token on /api/media/stream so cache entries survive token refreshes
    if (parsed.pathname.includes('/api/media/stream') && parsed.searchParams.has('path')) {
      const sp = parsed.searchParams.get('path') || '';
      return `https://bis-media.local/path/${encodeURIComponent(sp.replace(/^\/+/, ''))}`;
    }
    return parsed.toString();
  } catch {
    return raw;
  }
}

/**
 * Resolves a permanent, authenticated `/api/media/stream?path=...&token=...` URL whenever
 * a canonical `storagePath` exists (or can be extracted from a `/api/media/stream` / Supabase URL).
 * Never lets 1-hour expiring signed URLs break images, voice messages, videos, or documents.
 */
export function resolveAuthenticatedMediaUrl(
  url?: string | null,
  storagePath?: string | null,
  options: { apiBase?: string; token?: string } = {}
): string {
  const rawUrl = String(url || '').trim();
  if (rawUrl && isTemporaryLocalUrl(rawUrl)) {
    return rawUrl;
  }

  if (rawUrl.startsWith('/uploads/')) {
    const base = String(options.apiBase || '').replace(/\/$/, '');
    return `${base}${rawUrl}`;
  }

  const cleanStoragePath = String(storagePath || '').trim().replace(/^\/+/, '') || extractStoragePath(rawUrl);
  const token =
    options.token !== undefined
      ? String(options.token || '').trim()
      : typeof window !== 'undefined'
        ? String(window.localStorage.getItem('bis_access_token') || window.sessionStorage.getItem('bis_access_token') || '').trim()
        : '';
  const base = String(options.apiBase || '').replace(/\/$/, '');

  if (cleanStoragePath) {
    const qs = new URLSearchParams({ path: cleanStoragePath });
    if (token) qs.set('token', token);
    return `${base}/api/media/stream?${qs.toString()}`;
  }

  if (rawUrl.includes('/api/media/stream')) {
    try {
      const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
      const parsed = new URL(rawUrl, origin);
      if (token && !parsed.searchParams.get('token')) {
        parsed.searchParams.set('token', token);
      }
      return rawUrl.startsWith('/') ? `${parsed.pathname}${parsed.search}` : parsed.toString();
    } catch {
      return rawUrl;
    }
  }

  return rawUrl;
}

function supportsCacheApi(): boolean {
  return typeof window !== 'undefined' && typeof window.caches !== 'undefined';
}

function getOrCreateObjectUrl(cacheKey: string, blob: Blob): string {
  const existing = activeObjectUrls.get(cacheKey);
  if (existing) return existing;
  const objUrl = URL.createObjectURL(blob);
  activeObjectUrls.set(cacheKey, objUrl);
  return objUrl;
}

/**
 * Saves a Blob into browser Cache API (and memory cache fallback) under its canonical URL.
 */
export async function putMediaInCache(url: string, blob: Blob, contentType?: string): Promise<void> {
  const key = normalizeCacheKey(url);
  if (!key || !blob) return;
  memoryBlobCache.set(key, blob);
  if (supportsCacheApi()) {
    try {
      const cache = await window.caches.open(CHAT_MEDIA_CACHE_NAME);
      const headers = new Headers();
      const mime = contentType || blob.type || 'application/octet-stream';
      headers.set('Content-Type', mime);
      headers.set('X-BIS-Cached-At', String(Date.now()));
      await cache.put(key, new Response(blob, { status: 200, headers }));
    } catch {
      // Memory fallback already populated
    }
  }
}

/**
 * Checks whether a media URL is already cached on this device.
 */
export async function isMediaCached(url: string): Promise<boolean> {
  const key = normalizeCacheKey(url);
  if (!key) return false;
  if (key.startsWith('blob:') || key.startsWith('data:')) return true;
  if (memoryBlobCache.has(key)) return true;
  if (supportsCacheApi()) {
    try {
      const cache = await window.caches.open(CHAT_MEDIA_CACHE_NAME);
      const match = await cache.match(key);
      return Boolean(match);
    } catch {
      return false;
    }
  }
  return false;
}

/**
 * Retrieves a cached Blob and returns an object URL without performing any network request.
 */
export async function getCachedMediaObjectUrl(url: string): Promise<{ blob: Blob; objectUrl: string } | null> {
  const key = normalizeCacheKey(url);
  if (!key) return null;

  const memBlob = memoryBlobCache.get(key);
  if (memBlob) {
    return { blob: memBlob, objectUrl: getOrCreateObjectUrl(key, memBlob) };
  }

  if (supportsCacheApi()) {
    try {
      const cache = await window.caches.open(CHAT_MEDIA_CACHE_NAME);
      const match = await cache.match(key);
      if (match) {
        const blob = await match.blob();
        memoryBlobCache.set(key, blob);
        return { blob, objectUrl: getOrCreateObjectUrl(key, blob) };
      }
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Downloads media lazily with real XHR byte progress (0..100%), abort support,
 * and automatic persistence into Cache API so future opens never re-download.
 */
export async function downloadMediaWithProgress(
  url: string,
  options: DownloadMediaOptions = {}
): Promise<DownloadMediaResult> {
  const rawTrim = String(url || '').trim();
  if (rawTrim.startsWith('blob:') || rawTrim.startsWith('data:')) {
    const resp = await fetch(rawTrim);
    const b = await resp.blob();
    return { blob: b, objectUrl: rawTrim.startsWith('blob:') ? rawTrim : URL.createObjectURL(b), fromCache: true };
  }
  const key = normalizeCacheKey(url);
  if (!key) throw new Error("Fayl manzili topilmadi");

  const cached = await getCachedMediaObjectUrl(key);
  if (cached) {
    options.onProgress?.({ loaded: cached.blob.size, total: cached.blob.size, percent: 100 });
    return { ...cached, fromCache: true };
  }

  // Always send the authenticated URL + Bearer header so any chat member can fetch `/api/media/stream`
  const token =
    typeof window !== 'undefined'
      ? String(window.localStorage.getItem('bis_access_token') || window.sessionStorage.getItem('bis_access_token') || '').trim()
      : '';
  const requestUrl = resolveAuthenticatedMediaUrl(url) || url || key;

  const blob = await new Promise<Blob>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('GET', requestUrl, true);
    xhr.responseType = 'blob';
    if (token && (requestUrl.includes('/api/media/') || requestUrl.startsWith('/'))) {
      try {
        xhr.setRequestHeader('Authorization', `Bearer ${token}`);
      } catch {
        // ignore cross-origin header restrictions
      }
    }

    const onAbort = () => {
      try {
        xhr.abort();
      } catch {
        // ignore
      }
      const err = new Error('Yuklab olish bekor qilindi');
      err.name = 'AbortError';
      reject(err);
    };

    if (options.signal) {
      if (options.signal.aborted) {
        onAbort();
        return;
      }
      options.signal.addEventListener('abort', onAbort, { once: true });
    }

    const cleanup = () => {
      if (options.signal) {
        options.signal.removeEventListener('abort', onAbort);
      }
    };

    xhr.onprogress = (ev) => {
      const loaded = ev.loaded || 0;
      const total = ev.lengthComputable && ev.total > 0 ? ev.total : Math.max(loaded, 1);
      const percent = ev.lengthComputable && ev.total > 0
        ? Math.min(99, Math.round((loaded / ev.total) * 100))
        : Math.min(92, Math.round((loaded / (loaded + 65536)) * 100));
      options.onProgress?.({ loaded, total, percent });
    };

    xhr.onload = () => {
      cleanup();
      if (xhr.status >= 200 && xhr.status < 300 && xhr.response instanceof Blob) {
        const respType = String(xhr.response.type || '').toLowerCase();
        if (xhr.response.size === 0 || respType.includes('text/html')) {
          reject(new Error('Yaroqsiz fayl javobi'));
          return;
        }
        options.onProgress?.({
          loaded: xhr.response.size,
          total: xhr.response.size,
          percent: 100,
        });
        resolve(xhr.response);
      } else {
        reject(new Error(`Yuklab olishda xato (${xhr.status})`));
      }
    };

    xhr.onerror = () => {
      cleanup();
      reject(new Error('Internet aloqasi uzildi'));
    };

    xhr.onabort = () => {
      cleanup();
      const err = new Error('Yuklab olish bekor qilindi');
      err.name = 'AbortError';
      reject(err);
    };

    xhr.send();
  });

  await putMediaInCache(key, blob, blob.type);
  const objectUrl = getOrCreateObjectUrl(key, blob);
  return { blob, objectUrl, fromCache: false };
}

/**
 * Saves a Blob (or cached Object URL) directly to the user's device via native browser download.
 */
export function triggerDeviceFileDownload(blobOrUrl: Blob | string, fileName: string): void {
  if (typeof document === 'undefined') return;
  let href = '';
  let shouldRevoke = false;
  if (blobOrUrl instanceof Blob) {
    href = URL.createObjectURL(blobOrUrl);
    shouldRevoke = true;
  } else {
    href = String(blobOrUrl || '');
  }
  if (!href) return;

  const link = document.createElement('a');
  link.href = href;
  link.download = fileName || 'hujjat';
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  if (shouldRevoke) {
    setTimeout(() => URL.revokeObjectURL(href), 3000);
  }
}

const SIGNED_URL_TTL_MS = 10 * 60 * 1000;
const signedUrlCache = new Map<string, { url: string; expiresAt: number }>();
const pendingSignedUrlRequests = new Map<string, Promise<string>>();

/**
 * Returns true if the URL is a temporary browser-local URL (`blob:` or `data:`)
 * that must NEVER be persisted as a permanent message image/media URL.
 */
export function isTemporaryLocalUrl(url?: string | null): boolean {
  const s = String(url || '').trim().toLowerCase();
  return s.startsWith('blob:') || s.startsWith('data:');
}

/**
 * Extracts a canonical Supabase Storage object path from a message object, metadata,
 * or a signed/public Supabase Storage URL.
 */
export function extractStoragePath(
  source:
    | string
    | {
        storagePath?: string;
        storage_path?: string;
        mediaMeta?: { storagePath?: string; storage_path?: string };
        photoUrl?: string;
        videoUrl?: string;
        docUrl?: string;
        voiceSrc?: string;
        audioUrl?: string;
        mediaUrl?: string;
        fileUrl?: string;
        url?: string;
      }
    | null
    | undefined
): string {
  if (!source) return '';

  if (typeof source === 'object') {
    const direct =
      source.storagePath ||
      source.storage_path ||
      source.mediaMeta?.storagePath ||
      source.mediaMeta?.storage_path ||
      '';
    if (String(direct).trim()) return String(direct).trim();

    const candidateUrl =
      source.photoUrl ||
      source.videoUrl ||
      source.docUrl ||
      source.voiceSrc ||
      source.audioUrl ||
      source.mediaUrl ||
      source.fileUrl ||
      source.url ||
      '';
    return extractStoragePath(candidateUrl);
  }

  const raw = String(source).trim();
  if (!raw || isTemporaryLocalUrl(raw)) return '';

  // Direct local upload path or static asset is not a private R2 storagePath
  if (raw.startsWith('/uploads/') || raw.startsWith('/assets/') || raw.startsWith('/avatars/')) {
    return '';
  }

  // Already a relative storage path (not http/https and not /api/...)
  if (!/^https?:\/\//i.test(raw) && !raw.startsWith('/api/')) {
    return raw.replace(/^\/+/, '');
  }

  // Extract path from Supabase Storage URLs:
  // /storage/v1/object/sign/<bucket>/<path>?token=...
  // /storage/v1/object/public/<bucket>/<path>
  // /storage/v1/object/authenticated/<bucket>/<path>
  try {
    const parsed = new URL(raw, typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000');
    const pathQuery = parsed.searchParams.get('path');
    if (
      (parsed.pathname.includes('/api/media/url') || parsed.pathname.includes('/api/media/stream')) &&
      pathQuery
    ) {
      return decodeURIComponent(pathQuery).replace(/^\/+/, '');
    }
    if (/\.r2\.cloudflarestorage\.com$/i.test(parsed.hostname)) {
      const segs = parsed.pathname.split('/').filter(Boolean);
      const knownBuckets = new Set([
        'chat-media',
        'bis-chat-media',
        'bis-avatars',
        'avatars',
        'library-books',
        'course-books',
        'catalog-books',
        'bis-library',
        'homework-uploads',
      ]);
      if (segs.length >= 2) {
        const rel = knownBuckets.has(segs[0]) ? segs.join('/') : segs.slice(1).join('/');
        return decodeURIComponent(rel).replace(/^\/+/, '');
      }
    }
    const match = parsed.pathname.match(
      /\/storage\/v1\/object\/(?:sign|public|authenticated)\/([^/]+)\/(.+)$/i
    );
    if (match && match[2]) {
      return `${decodeURIComponent(match[1])}/${decodeURIComponent(match[2])}`;
    }
  } catch {
    // ignore malformed URL
  }

  return '';
}

export function clearSignedUrlCache(): void {
  signedUrlCache.clear();
  pendingSignedUrlRequests.clear();
}

/**
 * Fetches a fresh signed URL from `GET /api/media/url?path=...` with in-flight deduplication
 * and short-term cache so expired chat/homework images recover automatically.
 */
export async function refreshSignedMediaUrl(
  storagePath: string,
  options: { force?: boolean; apiBase?: string } = {}
): Promise<string> {
  const cleanPath = String(storagePath || '').trim().replace(/^\/+/, '');
  if (!cleanPath) return '';

  const now = Date.now();
  if (!options.force) {
    const cached = signedUrlCache.get(cleanPath);
    if (cached && cached.expiresAt > now && cached.url) {
      return cached.url;
    }
  }

  const inflight = pendingSignedUrlRequests.get(cleanPath);
  if (inflight) return inflight;

  const promise = (async () => {
    try {
      const token =
        typeof window !== 'undefined' ? window.localStorage.getItem('bis_access_token') : null;
      const base = (options.apiBase || '').replace(/\/$/, '');
      const endpoint = `${base}/api/media/url?path=${encodeURIComponent(cleanPath)}`;
      const res = await fetch(endpoint, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      const data = await res.json().catch(() => ({}));
      const freshUrl = String(data?.url || data?.signedUrl || data?.signed_url || '').trim();
      if (res.ok && freshUrl && !isTemporaryLocalUrl(freshUrl)) {
        signedUrlCache.set(cleanPath, { url: freshUrl, expiresAt: Date.now() + SIGNED_URL_TTL_MS });
        return freshUrl;
      }
      return '';
    } catch {
      return '';
    } finally {
      pendingSignedUrlRequests.delete(cleanPath);
    }
  })();

  pendingSignedUrlRequests.set(cleanPath, promise);
  return promise;
}

