/**
 * Persistent Full-Book PDF Cache (RAM L1 + IndexedDB L2 with 250 MB LRU + Cache API fallback).
 *
 * Downloads each textbook ONCE and serves subsequent opens instantaneously (< 0.5s),
 * surviving page reloads, browser restarts, and app re-entries up to a strict 250 MB LRU budget.
 */

const PERSISTENT_DB_NAME = 'bis-pdf-books-v1';
const PERSISTENT_DB_VERSION = 1;
const PERSISTENT_STORE_NAME = 'books';
const PERSISTENT_CACHE_API_NAME = 'bis-pdf-books-v1';
const LEGACY_SESSION_CACHE_NAME = 'bis-session-books-v1';

export const MAX_PERSISTENT_PDF_CACHE_BYTES = 250 * 1024 * 1024; // 250 MB LRU cap
const MAX_RAM_BOOKS = 6;
const MAX_RAM_BYTES = 140 * 1024 * 1024; // 140 MB RAM L1 cap
const MIN_VALID_PDF_BYTES = 64;

export interface PdfCacheEntryMeta {
  key: string;
  sizeBytes: number;
  lastAccessedAt: number;
  updatedAt?: number;
}

interface StoredPdfRecord extends PdfCacheEntryMeta {
  bytes: ArrayBuffer;
}

const ramPdfCache = new Map<string, Uint8Array>();
let ramPdfTotalBytes = 0;
let dbPromise: Promise<IDBDatabase | null> | null = null;

/**
 * Pure LRU eviction selector (unit-testable):
 * Given existing cached entries, incoming byte size, and a max byte budget,
 * returns the ordered list of keys to evict (least-recently-accessed first)
 * so that remaining bytes + incomingBytes <= maxBytes.
 */
export function selectLruEntriesToEvict(
  entries: PdfCacheEntryMeta[],
  incomingKey: string,
  incomingBytes: number,
  maxBytes: number = MAX_PERSISTENT_PDF_CACHE_BYTES
): string[] {
  const safeMax = Math.max(0, Math.floor(Number(maxBytes) || 0));
  const safeIncoming = Math.max(0, Math.floor(Number(incomingBytes) || 0));
  if (safeIncoming > safeMax) {
    // Incoming file alone exceeds the entire budget — evict everything or skip writing
    return entries.filter((e) => e.key !== incomingKey).map((e) => e.key);
  }

  const others = entries
    .filter((e) => e.key && e.key !== incomingKey)
    .sort((a, b) => (a.lastAccessedAt || 0) - (b.lastAccessedAt || 0));

  let total = others.reduce((sum, e) => sum + Math.max(0, Number(e.sizeBytes) || 0), 0);
  const toEvict: string[] = [];

  for (const entry of others) {
    if (total + safeIncoming <= safeMax) break;
    toEvict.push(entry.key);
    total -= Math.max(0, Number(entry.sizeBytes) || 0);
  }

  return toEvict;
}

function normalizeCacheKey(cacheKey: string): string {
  return String(cacheKey || '').trim();
}

function buildCacheUrl(cacheKey: string): string {
  const safeKey = encodeURIComponent(normalizeCacheKey(cacheKey));
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://bis.local';
  return `${origin}/__bis_persistent_pdf_cache__/${safeKey}`;
}

function openPersistentPdfDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = indexedDB.open(PERSISTENT_DB_NAME, PERSISTENT_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(PERSISTENT_STORE_NAME)) {
          const store = db.createObjectStore(PERSISTENT_STORE_NAME, { keyPath: 'key' });
          store.createIndex('by_lastAccessedAt', 'lastAccessedAt', { unique: false });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onclose = () => {
          dbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        dbPromise = null;
        resolve(null);
      };
      req.onblocked = () => {
        resolve(null);
      };
    } catch {
      dbPromise = null;
      resolve(null);
    }
  });

  return dbPromise;
}

async function readFromIndexedDb(key: string): Promise<Uint8Array | null> {
  const db = await openPersistentPdfDb();
  if (!db) return null;

  return new Promise<Uint8Array | null>((resolve) => {
    try {
      const tx = db.transaction(PERSISTENT_STORE_NAME, 'readwrite');
      const store = tx.objectStore(PERSISTENT_STORE_NAME);
      const getReq = store.get(key);

      getReq.onsuccess = () => {
        const record = getReq.result as StoredPdfRecord | undefined;
        if (!record || !record.bytes) {
          resolve(null);
          return;
        }
        const rawBytes =
          record.bytes instanceof Uint8Array
            ? record.bytes
            : new Uint8Array(record.bytes);
        if (rawBytes.byteLength < MIN_VALID_PDF_BYTES) {
          resolve(null);
          return;
        }

        // Refresh LRU recency in IndexedDB (non-blocking)
        try {
          store.put({
            ...record,
            lastAccessedAt: Date.now(),
          });
        } catch {
          // ignore recency write error
        }

        resolve(rawBytes.slice(0));
      };
      getReq.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function listIndexedDbMeta(db: IDBDatabase): Promise<PdfCacheEntryMeta[]> {
  return new Promise<PdfCacheEntryMeta[]>((resolve) => {
    try {
      const tx = db.transaction(PERSISTENT_STORE_NAME, 'readonly');
      const store = tx.objectStore(PERSISTENT_STORE_NAME);
      const metas: PdfCacheEntryMeta[] = [];
      const cursorReq = store.openCursor();

      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (!cursor) {
          resolve(metas);
          return;
        }
        const val = cursor.value as StoredPdfRecord;
        metas.push({
          key: String(val?.key || cursor.key || ''),
          sizeBytes: Number(val?.sizeBytes || (val?.bytes ? val.bytes.byteLength : 0) || 0),
          lastAccessedAt: Number(val?.lastAccessedAt || val?.updatedAt || 0),
          updatedAt: Number(val?.updatedAt || 0),
        });
        cursor.continue();
      };
      cursorReq.onerror = () => resolve(metas);
    } catch {
      resolve([]);
    }
  });
}

async function writeToIndexedDb(key: string, bytes: Uint8Array): Promise<boolean> {
  if (bytes.byteLength < MIN_VALID_PDF_BYTES || bytes.byteLength > MAX_PERSISTENT_PDF_CACHE_BYTES) {
    return false;
  }
  const db = await openPersistentPdfDb();
  if (!db) return false;

  try {
    const existingMeta = await listIndexedDbMeta(db);
    const evictKeys = selectLruEntriesToEvict(
      existingMeta,
      key,
      bytes.byteLength,
      MAX_PERSISTENT_PDF_CACHE_BYTES
    );

    const now = Date.now();
    // Create an exact standalone ArrayBuffer copy for structured clone storage
    const standaloneBuffer = bytes.slice(0).buffer;
    const record: StoredPdfRecord = {
      key,
      bytes: standaloneBuffer,
      sizeBytes: bytes.byteLength,
      updatedAt: now,
      lastAccessedAt: now,
    };

    return await new Promise<boolean>((resolve) => {
      try {
        const tx = db.transaction(PERSISTENT_STORE_NAME, 'readwrite');
        const store = tx.objectStore(PERSISTENT_STORE_NAME);
        for (const evictKey of evictKeys) {
          store.delete(evictKey);
        }
        store.put(record);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  } catch {
    return false;
  }
}

async function readFromCacheApi(key: string): Promise<Uint8Array | null> {
  if (typeof window === 'undefined' || !('caches' in window)) return null;
  try {
    const cache = await window.caches.open(PERSISTENT_CACHE_API_NAME);
    const matched = await cache.match(buildCacheUrl(key));
    if (!matched) return null;
    const buf = await matched.arrayBuffer();
    if (!buf || buf.byteLength < MIN_VALID_PDF_BYTES) return null;
    return new Uint8Array(buf);
  } catch {
    return null;
  }
}

async function writeToCacheApi(key: string, bytes: Uint8Array): Promise<void> {
  if (typeof window === 'undefined' || !('caches' in window)) return;
  if (bytes.byteLength < MIN_VALID_PDF_BYTES || bytes.byteLength > MAX_PERSISTENT_PDF_CACHE_BYTES) {
    return;
  }
  try {
    const cache = await window.caches.open(PERSISTENT_CACHE_API_NAME);
    const standalone = bytes.slice(0).buffer;
    const resp = new Response(standalone, {
      headers: {
        'Content-Type': 'application/pdf',
        'X-BIS-Cached-At': String(Date.now()),
        'X-BIS-Size-Bytes': String(bytes.byteLength),
      },
    });
    await cache.put(buildCacheUrl(key), resp);
  } catch {
    // Quota or private-browsing refusal is non-fatal
  }
}

export function readRamCachedPdfBytes(cacheKey: string): Uint8Array | null {
  const key = normalizeCacheKey(cacheKey);
  if (!key || !ramPdfCache.has(key)) return null;
  const hit = ramPdfCache.get(key)!;
  // Refresh LRU recency
  ramPdfCache.delete(key);
  ramPdfCache.set(key, hit);
  // Copy so pdf.js worker transfer never detaches our cached buffer
  return hit.slice(0);
}

export function writeRamCachedPdfBytes(cacheKey: string, data: ArrayBuffer | Uint8Array): void {
  const key = normalizeCacheKey(cacheKey);
  if (!key || !data) return;
  try {
    const copy =
      data instanceof Uint8Array ? data.slice(0) : new Uint8Array(data).slice(0);
    if (copy.byteLength < MIN_VALID_PDF_BYTES) return;
    if (ramPdfCache.has(key)) {
      const prev = ramPdfCache.get(key)!;
      ramPdfTotalBytes = Math.max(0, ramPdfTotalBytes - prev.byteLength);
      ramPdfCache.delete(key);
    }
    if (copy.byteLength > MAX_RAM_BYTES) {
      // Too large for RAM L1; IndexedDB L2 will still cache it persistently
      return;
    }
    ramPdfCache.set(key, copy);
    ramPdfTotalBytes += copy.byteLength;
    while (ramPdfCache.size > MAX_RAM_BOOKS || ramPdfTotalBytes > MAX_RAM_BYTES) {
      const oldest = ramPdfCache.keys().next().value;
      if (!oldest || oldest === key) break;
      const oldestBuf = ramPdfCache.get(oldest);
      ramPdfCache.delete(oldest);
      if (oldestBuf) {
        ramPdfTotalBytes = Math.max(0, ramPdfTotalBytes - oldestBuf.byteLength);
      }
    }
  } catch {
    // Ignore memory allocation failures on extremely large PDFs
  }
}

export async function readSessionCachedPdfBytes(cacheKey: string): Promise<Uint8Array | null> {
  const key = normalizeCacheKey(cacheKey);
  if (!key) return null;

  // L1: RAM cache (0ms)
  const ramHit = readRamCachedPdfBytes(key);
  if (ramHit) return ramHit;

  // L2: Persistent IndexedDB cache (survives page reloads & app restarts, < 0.5s)
  const idbHit = await readFromIndexedDb(key);
  if (idbHit) {
    writeRamCachedPdfBytes(key, idbHit);
    return idbHit.slice(0);
  }

  // L3: Cache API fallback (for environments where IndexedDB is unavailable)
  const cacheApiHit = await readFromCacheApi(key);
  if (cacheApiHit) {
    writeRamCachedPdfBytes(key, cacheApiHit);
    // Opportunistically promote to IndexedDB
    void writeToIndexedDb(key, cacheApiHit);
    return cacheApiHit.slice(0);
  }

  return null;
}

export async function writeSessionCachedPdfBytes(
  cacheKey: string,
  data: ArrayBuffer | Uint8Array
): Promise<void> {
  const key = normalizeCacheKey(cacheKey);
  if (!key || !data) return;
  const bytes = data instanceof Uint8Array ? data.slice(0) : new Uint8Array(data).slice(0);
  if (bytes.byteLength < MIN_VALID_PDF_BYTES) return;

  writeRamCachedPdfBytes(key, bytes);

  const savedToIdb = await writeToIndexedDb(key, bytes);
  if (!savedToIdb) {
    await writeToCacheApi(key, bytes);
  }
}

export async function readPersistentPdfCacheStats(): Promise<{
  ramCount: number;
  ramBytes: number;
  persistentCount: number;
  persistentBytes: number;
  maxBytes: number;
}> {
  let persistentCount = 0;
  let persistentBytes = 0;
  const db = await openPersistentPdfDb();
  if (db) {
    const metas = await listIndexedDbMeta(db);
    persistentCount = metas.length;
    persistentBytes = metas.reduce((sum, m) => sum + (m.sizeBytes || 0), 0);
  }
  return {
    ramCount: ramPdfCache.size,
    ramBytes: ramPdfTotalBytes,
    persistentCount,
    persistentBytes,
    maxBytes: MAX_PERSISTENT_PDF_CACHE_BYTES,
  };
}

/**
 * Clears in-memory RAM cache (and legacy session Cache API).
 * By default, preserves the persistent IndexedDB book cache (`bis-pdf-books-v1`)
 * so teachers who exit and reopen the app still get instant (< 0.5s) textbook opens.
 * Pass `{ includePersistent: true }` to wipe the persistent IndexedDB store as well.
 */
export async function clearAllSessionCachedPdfs(
  options?: { includePersistent?: boolean }
): Promise<void> {
  ramPdfCache.clear();
  ramPdfTotalBytes = 0;

  if (typeof window !== 'undefined' && 'caches' in window) {
    try {
      await window.caches.delete(LEGACY_SESSION_CACHE_NAME);
      if (options?.includePersistent) {
        await window.caches.delete(PERSISTENT_CACHE_API_NAME);
      }
    } catch {
      // ignore
    }
  }

  if (options?.includePersistent) {
    const db = await openPersistentPdfDb();
    if (db) {
      await new Promise<void>((resolve) => {
        try {
          const tx = db.transaction(PERSISTENT_STORE_NAME, 'readwrite');
          tx.objectStore(PERSISTENT_STORE_NAME).clear();
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
        } catch {
          resolve();
        }
      });
    }
  }
}

export function getSessionCachedPdfCount(): number {
  return ramPdfCache.size;
}
