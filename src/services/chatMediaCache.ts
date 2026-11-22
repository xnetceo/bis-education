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
  try {
    if (typeof window !== 'undefined' && raw.startsWith('/')) {
      return new URL(raw, window.location.origin).toString();
    }
    return new URL(raw).toString();
  } catch {
    return raw;
  }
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
  const key = normalizeCacheKey(url);
  if (!key) throw new Error("Fayl manzili topilmadi");

  const cached = await getCachedMediaObjectUrl(key);
  if (cached) {
    options.onProgress?.({ loaded: cached.blob.size, total: cached.blob.size, percent: 100 });
    return { ...cached, fromCache: true };
  }

  const blob = await new Promise<Blob>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('GET', key, true);
    xhr.responseType = 'blob';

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
