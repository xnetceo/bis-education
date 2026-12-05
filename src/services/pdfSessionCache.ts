/**
 * Session-scoped Full-Book PDF Cache (RAM + Browser Cache API).
 * Downloads each book ONCE and serves subsequent opens instantaneously (0ms)
 * until the teacher explicitly logs out of the application.
 */

const SESSION_CACHE_NAME = 'bis-session-books-v1';
const MAX_RAM_BOOKS = 12;
const ramPdfCache = new Map<string, Uint8Array>();

function buildCacheUrl(cacheKey: string): string {
  const safeKey = encodeURIComponent(String(cacheKey || '').trim());
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://bis.local';
  return `${origin}/__bis_session_pdf_cache__/${safeKey}`;
}

export function readRamCachedPdfBytes(cacheKey: string): Uint8Array | null {
  const key = String(cacheKey || '').trim();
  if (!key || !ramPdfCache.has(key)) return null;
  const hit = ramPdfCache.get(key)!;
  // Refresh LRU recency
  ramPdfCache.delete(key);
  ramPdfCache.set(key, hit);
  // Copy so pdf.js worker transfer never detaches our cached buffer
  return hit.slice(0);
}

export function writeRamCachedPdfBytes(cacheKey: string, data: ArrayBuffer | Uint8Array): void {
  const key = String(cacheKey || '').trim();
  if (!key || !data) return;
  try {
    const copy =
      data instanceof Uint8Array ? data.slice(0) : new Uint8Array(data).slice(0);
    if (copy.byteLength < 64) return;
    if (ramPdfCache.has(key)) {
      ramPdfCache.delete(key);
    }
    ramPdfCache.set(key, copy);
    while (ramPdfCache.size > MAX_RAM_BOOKS) {
      const oldest = ramPdfCache.keys().next().value;
      if (oldest) ramPdfCache.delete(oldest);
      else break;
    }
  } catch {
    // Ignore memory allocation failures on extremely large PDFs
  }
}

export async function readSessionCachedPdfBytes(cacheKey: string): Promise<Uint8Array | null> {
  const ramHit = readRamCachedPdfBytes(cacheKey);
  if (ramHit) return ramHit;

  const key = String(cacheKey || '').trim();
  if (!key || typeof window === 'undefined' || !('caches' in window)) return null;

  try {
    const cache = await window.caches.open(SESSION_CACHE_NAME);
    const matched = await cache.match(buildCacheUrl(key));
    if (!matched) return null;
    const buf = await matched.arrayBuffer();
    if (!buf || buf.byteLength < 64) return null;
    const bytes = new Uint8Array(buf);
    writeRamCachedPdfBytes(key, bytes);
    return bytes.slice(0);
  } catch {
    return null;
  }
}

export async function writeSessionCachedPdfBytes(
  cacheKey: string,
  data: ArrayBuffer | Uint8Array
): Promise<void> {
  const key = String(cacheKey || '').trim();
  if (!key || !data) return;
  const bytes = data instanceof Uint8Array ? data.slice(0) : new Uint8Array(data).slice(0);
  if (bytes.byteLength < 64) return;

  writeRamCachedPdfBytes(key, bytes);

  if (typeof window === 'undefined' || !('caches' in window)) return;
  try {
    const cache = await window.caches.open(SESSION_CACHE_NAME);
    const resp = new Response(bytes.buffer, {
      headers: {
        'Content-Type': 'application/pdf',
        'X-BIS-Cached-At': String(Date.now()),
      },
    });
    await cache.put(buildCacheUrl(key), resp);
  } catch {
    // Quota or private-browsing cache refusal is non-fatal (RAM cache still holds it)
  }
}

export async function clearAllSessionCachedPdfs(): Promise<void> {
  ramPdfCache.clear();
  if (typeof window === 'undefined' || !('caches' in window)) return;
  try {
    await window.caches.delete(SESSION_CACHE_NAME);
  } catch {
    // ignore
  }
}

export function getSessionCachedPdfCount(): number {
  return ramPdfCache.size;
}
