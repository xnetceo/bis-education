/**
 * Permanent Device-Local Book Storage (Telegram-style 1-time download -> 0ms offline open).
 *
 * Architecture:
 *   - L1: RAM LRU cache (0ms reopen in current session)
 *   - L2: Persistent IndexedDB (`blue-books-device-storage-v2`, store `books`) with automatic
 *         one-time migration from legacy `bis-pdf-books-v1`, `navigator.storage.persist()`,
 *         and 2 GB (or 65% of browser quota, min 500 MB) storage budget.
 *   - L3: Cache API fallback when IndexedDB is restricted.
 *   - Module-level singleton download queue (`activeBookDownloads`): navigating away or
 *     unmounting a reader NEVER aborts an in-flight textbook download!
 */

export const PERSISTENT_DB_NAME = 'blue-books-device-storage-v2';
const LEGACY_PERSISTENT_DB_NAME = 'bis-pdf-books-v1';
const PERSISTENT_DB_VERSION = 1;
const PERSISTENT_STORE_NAME = 'books';
const PERSISTENT_CACHE_API_NAME = 'blue-books-device-storage-v2';
const LEGACY_CACHE_API_NAME = 'bis-pdf-books-v1';
const LEGACY_SESSION_CACHE_NAME = 'bis-session-books-v1';
export const DEVICE_BOOKS_CHANGED_EVENT = 'blue:device-books-changed';

export const MAX_PERSISTENT_PDF_CACHE_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB permanent cap
const MIN_DYNAMIC_BUDGET_BYTES = 500 * 1024 * 1024; // 500 MB floor
const MAX_RAM_BOOKS = 6;
const MAX_RAM_BYTES = 180 * 1024 * 1024; // 180 MB RAM L1 cap
const MIN_VALID_PDF_BYTES = 64;

export interface PdfCacheEntryMeta {
  key: string;
  sizeBytes: number;
  lastAccessedAt: number;
  updatedAt?: number;
}

export interface SavedDeviceBookInfo {
  key: string;
  aliases: string[];
  title: string;
  sizeBytes: number;
  savedAt: number;
  lastAccessedAt: number;
  versionTag?: string;
}

interface StoredPdfRecord extends SavedDeviceBookInfo {
  updatedAt: number;
  bytes: ArrayBuffer;
}

export interface CanonicalBookKeyInput {
  slug?: string | null;
  r2Key?: string | null;
  storagePath?: string | null;
  bookId?: string | null;
  rawUrl?: string | null;
}

export interface BookDownloadProgress {
  key: string;
  title?: string;
  loadedBytes: number;
  totalBytes: number;
  percent: number;
  status: 'idle' | 'downloading' | 'saving' | 'saved' | 'error';
  error?: string;
}

export interface DownloadBookToDeviceOptions {
  key: string;
  aliases?: string[];
  title?: string;
  url: string;
  authToken?: string | null;
  versionTag?: string;
  onProgress?: (progress: BookDownloadProgress) => void;
}

interface ActiveDownloadEntry {
  promise: Promise<Uint8Array | null>;
  progress: BookDownloadProgress;
  listeners: Set<(progress: BookDownloadProgress) => void>;
}

const ramPdfCache = new Map<string, Uint8Array>();
const ramAliasToPrimary = new Map<string, string>();
let ramPdfTotalBytes = 0;

let dbPromise: Promise<IDBDatabase | null> | null = null;
let legacyMigrationAttempted = false;
let storagePersistRequested = false;

const activeBookDownloads = new Map<string, ActiveDownloadEntry>();

function notifyDeviceBooksChanged(): void {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    try {
      window.dispatchEvent(new CustomEvent(DEVICE_BOOKS_CHANGED_EVENT));
    } catch {
      // ignore
    }
  }
}

function normalizeCacheKey(cacheKey: string): string {
  return String(cacheKey || '').trim();
}

function extractSlugFromUrl(rawUrl: string): string {
  const s = String(rawUrl || '').trim();
  if (!s) return '';
  const match = s.match(/\/api\/catalog\/books\/([^/?#]+)\/pdf-stream/i);
  if (match && match[1]) {
    try {
      return decodeURIComponent(match[1]).trim().toLowerCase();
    } catch {
      return match[1].trim().toLowerCase();
    }
  }
  return '';
}

function extractPathFromUrl(rawUrl: string): string {
  const s = String(rawUrl || '').trim();
  if (!s) return '';
  try {
    const parsed = new URL(s, 'https://blue.local');
    const pathParam = parsed.searchParams.get('path');
    if (pathParam && pathParam.trim()) {
      return pathParam.trim().replace(/^\/+/, '');
    }
    const cleanPathname = parsed.pathname.replace(/^\/+/, '');
    if (cleanPathname) return cleanPathname;
  } catch {
    const noQuery = s.split('?')[0].split('#')[0].replace(/^\/+/, '').trim();
    if (noQuery) return noQuery;
  }
  return '';
}

function normalizeStoragePath(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/^r2:\/\//i, '')
    .replace(/^\/+/, '')
    .replace(/\/{2,}/g, '/');
}

/**
 * Resolves a single canonical device-storage key for any textbook so signed URLs,
 * `/api/catalog/books/:slug/pdf-stream`, `/api/library/books/:id/pdf-stream`, and
 * raw R2 keys ALWAYS hit the exact same local IndexedDB entry.
 */
export function resolveCanonicalBookCacheKey(input: CanonicalBookKeyInput | string): string {
  if (typeof input === 'string') {
    const raw = normalizeCacheKey(input);
    if (!raw) return '';
    if (
      raw.startsWith('catalog:') ||
      raw.startsWith('r2:') ||
      raw.startsWith('path:') ||
      raw.startsWith('book:')
    ) {
      return raw;
    }
    const slugFromUrl = extractSlugFromUrl(raw);
    if (slugFromUrl) return `catalog:${slugFromUrl}`;
    const pathFromUrl = extractPathFromUrl(raw);
    if (pathFromUrl && /^(catalog-books|library-books|course-books)\//i.test(pathFromUrl)) {
      return `r2:${normalizeStoragePath(pathFromUrl)}`;
    }
    return raw;
  }

  const slug = String(input?.slug || extractSlugFromUrl(String(input?.rawUrl || '')))
    .trim()
    .toLowerCase();
  if (slug) return `catalog:${slug}`;

  const r2Key = normalizeStoragePath(String(input?.r2Key || ''));
  if (r2Key) return `r2:${r2Key}`;

  const storagePath = normalizeStoragePath(String(input?.storagePath || ''));
  if (storagePath) {
    if (/^(catalog-books|library-books|course-books)\//i.test(storagePath)) {
      return `r2:${storagePath}`;
    }
    return `path:${storagePath}`;
  }

  const bookId = String(input?.bookId || '').trim();
  if (bookId) return `book:${bookId}`;

  const rawUrl = String(input?.rawUrl || '').trim();
  if (rawUrl) {
    const urlPath = extractPathFromUrl(rawUrl);
    if (urlPath) return `url:${urlPath}`;
    return `url:${rawUrl.split('?')[0].split('#')[0]}`;
  }

  return '';
}

export function collectBookCacheAliases(input: CanonicalBookKeyInput): string[] {
  const primary = resolveCanonicalBookCacheKey(input);
  const aliases = new Set<string>();
  const add = (val: string) => {
    const clean = normalizeCacheKey(val);
    if (clean && clean !== primary) aliases.add(clean);
  };

  const slug = String(input?.slug || extractSlugFromUrl(String(input?.rawUrl || '')))
    .trim()
    .toLowerCase();
  if (slug) {
    add(`catalog:${slug}`);
    add(`catalog-${slug}`);
    add(`/api/catalog/books/${encodeURIComponent(slug)}/pdf-stream`);
  }

  const r2Key = normalizeStoragePath(String(input?.r2Key || ''));
  if (r2Key) {
    add(`r2:${r2Key}`);
    add(r2Key);
  }

  const storagePath = normalizeStoragePath(String(input?.storagePath || ''));
  if (storagePath) {
    add(`path:${storagePath}`);
    add(`r2:${storagePath}`);
    add(storagePath);
  }

  const bookId = String(input?.bookId || '').trim();
  if (bookId) {
    add(`book:${bookId}`);
    add(bookId);
    add(`book-${bookId}`);
  }

  const rawUrl = String(input?.rawUrl || '').trim();
  if (rawUrl) {
    const cleanUrl = rawUrl.split('?')[0].split('#')[0];
    if (cleanUrl) add(cleanUrl);
    const urlPath = extractPathFromUrl(rawUrl);
    if (urlPath) add(`url:${urlPath}`);
  }

  return Array.from(aliases);
}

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

async function resolveEffectiveStorageBudgetBytes(): Promise<number> {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      const quota = Number(est?.quota || 0);
      if (Number.isFinite(quota) && quota > 0) {
        const sixtyFivePct = Math.floor(quota * 0.65);
        return Math.max(MIN_DYNAMIC_BUDGET_BYTES, Math.min(MAX_PERSISTENT_PDF_CACHE_BYTES, sixtyFivePct));
      }
    }
  } catch {
    // ignore estimate failures
  }
  return MAX_PERSISTENT_PDF_CACHE_BYTES;
}

async function requestPersistentStorageOnce(): Promise<void> {
  if (storagePersistRequested) return;
  storagePersistRequested = true;
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.storage?.persist === 'function') {
      await navigator.storage.persist();
    }
  } catch {
    // non-fatal
  }
}

function buildCacheUrl(cacheKey: string): string {
  const safeKey = encodeURIComponent(normalizeCacheKey(cacheKey));
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://bis.local';
  return `${origin}/__blue_device_book_cache__/${safeKey}`;
}

function migrateLegacyBooksIfNeeded(targetDb: IDBDatabase): void {
  if (legacyMigrationAttempted || typeof indexedDB === 'undefined') return;
  legacyMigrationAttempted = true;
  try {
    const legacyReq = indexedDB.open(LEGACY_PERSISTENT_DB_NAME, 1);
    legacyReq.onupgradeneeded = () => {
      // Legacy DB didn't exist before — abort creation so we don't leave an empty legacy DB
      try {
        legacyReq.transaction?.abort();
      } catch {
        // ignore
      }
    };
    legacyReq.onsuccess = () => {
      const legacyDb = legacyReq.result;
      if (!legacyDb.objectStoreNames.contains(PERSISTENT_STORE_NAME)) {
        legacyDb.close();
        return;
      }
      try {
        const readTx = legacyDb.transaction(PERSISTENT_STORE_NAME, 'readonly');
        const readStore = readTx.objectStore(PERSISTENT_STORE_NAME);
        const allReq = readStore.getAll();
        allReq.onsuccess = () => {
          const rows = Array.isArray(allReq.result) ? allReq.result : [];
          legacyDb.close();
          if (rows.length === 0) return;
          try {
            const writeTx = targetDb.transaction(PERSISTENT_STORE_NAME, 'readwrite');
            const writeStore = writeTx.objectStore(PERSISTENT_STORE_NAME);
            for (const row of rows) {
              if (!row?.key || !row?.bytes) continue;
              const rawKey = String(row.key);
              const canonicalKey = resolveCanonicalBookCacheKey(rawKey) || rawKey;
              const aliases = canonicalKey !== rawKey ? [rawKey] : [];
              const bytesBuf =
                row.bytes instanceof Uint8Array ? row.bytes.slice(0).buffer : row.bytes;
              const now = Date.now();
              const migrated: StoredPdfRecord = {
                key: canonicalKey,
                aliases,
                title: String(row.title || canonicalKey),
                sizeBytes: Number(row.sizeBytes || (bytesBuf?.byteLength ?? 0)),
                savedAt: Number(row.savedAt || row.updatedAt || now),
                lastAccessedAt: Number(row.lastAccessedAt || row.updatedAt || now),
                updatedAt: Number(row.updatedAt || now),
                versionTag: row.versionTag ? String(row.versionTag) : undefined,
                bytes: bytesBuf,
              };
              writeStore.put(migrated);
            }
            writeTx.oncomplete = () => notifyDeviceBooksChanged();
          } catch {
            // ignore migration write error
          }
        };
        allReq.onerror = () => legacyDb.close();
      } catch {
        legacyDb.close();
      }
    };
    legacyReq.onerror = () => {
      // legacy DB doesn't exist or aborted; ignore
    };
  } catch {
    // ignore
  }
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
        migrateLegacyBooksIfNeeded(db);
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

async function readRecordFromIndexedDb(
  candidateKeys: string[]
): Promise<{ record: StoredPdfRecord; bytes: Uint8Array } | null> {
  const db = await openPersistentPdfDb();
  if (!db) return null;
  const normalizedSet = new Set(candidateKeys.map(normalizeCacheKey).filter(Boolean));
  if (normalizedSet.size === 0) return null;

  return new Promise<{ record: StoredPdfRecord; bytes: Uint8Array } | null>((resolve) => {
    try {
      const tx = db.transaction(PERSISTENT_STORE_NAME, 'readwrite');
      const store = tx.objectStore(PERSISTENT_STORE_NAME);
      const keysArr = Array.from(normalizedSet);

      const finishHit = (record: StoredPdfRecord) => {
        const rawBytes =
          record.bytes instanceof Uint8Array
            ? record.bytes
            : new Uint8Array(record.bytes);
        if (rawBytes.byteLength < MIN_VALID_PDF_BYTES) {
          resolve(null);
          return;
        }
        try {
          store.put({
            ...record,
            lastAccessedAt: Date.now(),
          });
        } catch {
          // ignore recency refresh failure
        }
        resolve({ record, bytes: rawBytes.slice(0) });
      };

      // Fast path: direct lookup by primary key(s)
      let idx = 0;
      const tryDirectKey = () => {
        if (idx >= keysArr.length) {
          // Slow path: scan aliases[] across stored books (usually < 20 books)
          const cursorReq = store.openCursor();
          cursorReq.onsuccess = () => {
            const cursor = cursorReq.result;
            if (!cursor) {
              resolve(null);
              return;
            }
            const val = cursor.value as StoredPdfRecord | undefined;
            const aliasList = Array.isArray(val?.aliases) ? val.aliases : [];
            const matched =
              val &&
              (normalizedSet.has(String(val.key || '')) ||
                aliasList.some((a) => normalizedSet.has(String(a || ''))));
            if (matched && val?.bytes) {
              finishHit(val);
              return;
            }
            cursor.continue();
          };
          cursorReq.onerror = () => resolve(null);
          return;
        }
        const k = keysArr[idx++];
        const getReq = store.get(k);
        getReq.onsuccess = () => {
          const rec = getReq.result as StoredPdfRecord | undefined;
          if (rec && rec.bytes) {
            finishHit(rec);
          } else {
            tryDirectKey();
          }
        };
        getReq.onerror = () => tryDirectKey();
      };

      tryDirectKey();
    } catch {
      resolve(null);
    }
  });
}

async function listIndexedDbRecordsMeta(db: IDBDatabase): Promise<SavedDeviceBookInfo[]> {
  return new Promise<SavedDeviceBookInfo[]>((resolve) => {
    try {
      const tx = db.transaction(PERSISTENT_STORE_NAME, 'readonly');
      const store = tx.objectStore(PERSISTENT_STORE_NAME);
      const metas: SavedDeviceBookInfo[] = [];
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
          aliases: Array.isArray(val?.aliases) ? val.aliases.map(String) : [],
          title: String(val?.title || val?.key || 'Darslik'),
          sizeBytes: Number(val?.sizeBytes || (val?.bytes ? val.bytes.byteLength : 0) || 0),
          savedAt: Number(val?.savedAt || val?.updatedAt || 0),
          lastAccessedAt: Number(val?.lastAccessedAt || val?.updatedAt || 0),
          versionTag: val?.versionTag ? String(val.versionTag) : undefined,
        });
        cursor.continue();
      };
      cursorReq.onerror = () => resolve(metas);
    } catch {
      resolve([]);
    }
  });
}

async function writeToIndexedDb(
  key: string,
  bytes: Uint8Array,
  meta?: { aliases?: string[]; title?: string; versionTag?: string }
): Promise<boolean> {
  const budgetBytes = await resolveEffectiveStorageBudgetBytes();
  if (bytes.byteLength < MIN_VALID_PDF_BYTES || bytes.byteLength > budgetBytes) {
    return false;
  }
  await requestPersistentStorageOnce();

  const db = await openPersistentPdfDb();
  if (!db) return false;

  try {
    const existingMeta = await listIndexedDbRecordsMeta(db);
    const existingEntry = existingMeta.find((m) => m.key === key);
    const evictKeys = selectLruEntriesToEvict(
      existingMeta,
      key,
      bytes.byteLength,
      budgetBytes
    );

    const now = Date.now();
    const mergedAliases = Array.from(
      new Set([...(existingEntry?.aliases || []), ...(meta?.aliases || [])].map(normalizeCacheKey).filter((a) => a && a !== key))
    );
    const standaloneBuffer = bytes.slice(0).buffer;
    const record: StoredPdfRecord = {
      key,
      aliases: mergedAliases,
      title: String(meta?.title || existingEntry?.title || key),
      bytes: standaloneBuffer,
      sizeBytes: bytes.byteLength,
      savedAt: existingEntry?.savedAt || now,
      updatedAt: now,
      lastAccessedAt: now,
      versionTag: meta?.versionTag || existingEntry?.versionTag,
    };

    const ok = await new Promise<boolean>((resolve) => {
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
    if (ok) {
      for (const alias of mergedAliases) {
        ramAliasToPrimary.set(alias, key);
      }
      notifyDeviceBooksChanged();
    }
    return ok;
  } catch {
    return false;
  }
}

async function readFromCacheApi(key: string): Promise<Uint8Array | null> {
  if (typeof window === 'undefined' || !('caches' in window)) return null;
  try {
    for (const cacheName of [PERSISTENT_CACHE_API_NAME, LEGACY_CACHE_API_NAME]) {
      const cache = await window.caches.open(cacheName);
      const matched = await cache.match(buildCacheUrl(key));
      if (!matched) continue;
      const buf = await matched.arrayBuffer();
      if (buf && buf.byteLength >= MIN_VALID_PDF_BYTES) {
        return new Uint8Array(buf);
      }
    }
    return null;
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

export function readRamCachedPdfBytes(cacheKey: string, aliases: string[] = []): Uint8Array | null {
  const candidates = [cacheKey, ...aliases].map(normalizeCacheKey).filter(Boolean);
  for (const cand of candidates) {
    const resolvedKey = ramPdfCache.has(cand) ? cand : ramAliasToPrimary.get(cand);
    if (resolvedKey && ramPdfCache.has(resolvedKey)) {
      const hit = ramPdfCache.get(resolvedKey)!;
      ramPdfCache.delete(resolvedKey);
      ramPdfCache.set(resolvedKey, hit);
      return hit.slice(0);
    }
  }
  return null;
}

export function writeRamCachedPdfBytes(
  cacheKey: string,
  data: ArrayBuffer | Uint8Array,
  aliases: string[] = []
): void {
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
    for (const a of aliases) {
      const cleanA = normalizeCacheKey(a);
      if (cleanA && cleanA !== key) ramAliasToPrimary.set(cleanA, key);
    }
    if (copy.byteLength > MAX_RAM_BYTES) {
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

export async function readSessionCachedPdfBytes(
  cacheKey: string,
  aliases: string[] = []
): Promise<Uint8Array | null> {
  const primary = normalizeCacheKey(cacheKey);
  const candidates = Array.from(new Set([primary, ...aliases].map(normalizeCacheKey).filter(Boolean)));
  if (candidates.length === 0) return null;

  // L1: RAM cache (0ms)
  const ramHit = readRamCachedPdfBytes(primary, aliases);
  if (ramHit) return ramHit;

  // L2: Permanent IndexedDB device storage (0-network offline open)
  const idbHit = await readRecordFromIndexedDb(candidates);
  if (idbHit) {
    writeRamCachedPdfBytes(idbHit.record.key, idbHit.bytes, [
      ...candidates,
      ...(idbHit.record.aliases || []),
    ]);
    return idbHit.bytes.slice(0);
  }

  // L3: Cache API fallback
  for (const cand of candidates) {
    const cacheApiHit = await readFromCacheApi(cand);
    if (cacheApiHit) {
      writeRamCachedPdfBytes(primary || cand, cacheApiHit, candidates);
      void writeToIndexedDb(primary || cand, cacheApiHit, { aliases: candidates });
      return cacheApiHit.slice(0);
    }
  }

  return null;
}

export async function writeSessionCachedPdfBytes(
  cacheKey: string,
  data: ArrayBuffer | Uint8Array,
  meta?: { aliases?: string[]; title?: string; versionTag?: string }
): Promise<void> {
  const key = normalizeCacheKey(cacheKey);
  if (!key || !data) return;
  const bytes = data instanceof Uint8Array ? data.slice(0) : new Uint8Array(data).slice(0);
  if (bytes.byteLength < MIN_VALID_PDF_BYTES) return;

  writeRamCachedPdfBytes(key, bytes, meta?.aliases || []);

  const savedToIdb = await writeToIndexedDb(key, bytes, meta);
  if (!savedToIdb) {
    await writeToCacheApi(key, bytes);
  }
}

/**
 * Checks whether a book is already permanently saved on this device (0-network check).
 */
export async function hasBookInDeviceStorage(
  keyOrInput: string | CanonicalBookKeyInput,
  extraAliases: string[] = []
): Promise<boolean> {
  const primary = resolveCanonicalBookCacheKey(keyOrInput);
  const aliases =
    typeof keyOrInput === 'string'
      ? extraAliases
      : [...collectBookCacheAliases(keyOrInput), ...extraAliases];
  const candidates = Array.from(new Set([primary, ...aliases].map(normalizeCacheKey).filter(Boolean)));
  if (candidates.length === 0) return false;

  for (const cand of candidates) {
    if (ramPdfCache.has(cand) || ramAliasToPrimary.has(cand)) {
      const target = ramPdfCache.has(cand) ? cand : ramAliasToPrimary.get(cand)!;
      if (ramPdfCache.has(target)) return true;
    }
  }

  const db = await openPersistentPdfDb();
  if (db) {
    const metas = await listIndexedDbRecordsMeta(db);
    const set = new Set(candidates);
    for (const m of metas) {
      if (set.has(m.key) || m.aliases.some((a) => set.has(a))) {
        return true;
      }
    }
  }

  return false;
}

export async function listSavedDeviceBooks(): Promise<SavedDeviceBookInfo[]> {
  const db = await openPersistentPdfDb();
  if (!db) return [];
  const metas = await listIndexedDbRecordsMeta(db);
  return metas.sort((a, b) => (b.savedAt || b.lastAccessedAt || 0) - (a.savedAt || a.lastAccessedAt || 0));
}

export async function removeBookFromDeviceStorage(cacheKey: string): Promise<boolean> {
  const key = normalizeCacheKey(cacheKey);
  if (!key) return false;

  const existingRam = ramPdfCache.get(key);
  if (existingRam) {
    ramPdfTotalBytes = Math.max(0, ramPdfTotalBytes - existingRam.byteLength);
    ramPdfCache.delete(key);
  }
  for (const [alias, target] of Array.from(ramAliasToPrimary.entries())) {
    if (alias === key || target === key) {
      ramAliasToPrimary.delete(alias);
    }
  }

  let removed = false;
  const db = await openPersistentPdfDb();
  if (db) {
    removed = await new Promise<boolean>((resolve) => {
      try {
        const tx = db.transaction(PERSISTENT_STORE_NAME, 'readwrite');
        const store = tx.objectStore(PERSISTENT_STORE_NAME);
        store.delete(key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  }

  if (typeof window !== 'undefined' && 'caches' in window) {
    try {
      const cache = await window.caches.open(PERSISTENT_CACHE_API_NAME);
      await cache.delete(buildCacheUrl(key));
    } catch {
      // ignore
    }
  }

  notifyDeviceBooksChanged();
  return removed;
}

export function getActiveBookDownloadProgress(cacheKey: string): BookDownloadProgress | null {
  const key = normalizeCacheKey(cacheKey);
  const entry = activeBookDownloads.get(key);
  return entry ? { ...entry.progress } : null;
}

export function subscribeBookDownloadProgress(
  cacheKey: string,
  listener: (progress: BookDownloadProgress) => void
): () => void {
  const key = normalizeCacheKey(cacheKey);
  const entry = activeBookDownloads.get(key);
  if (entry) {
    entry.listeners.add(listener);
    try {
      listener({ ...entry.progress });
    } catch {
      // ignore
    }
    return () => {
      entry.listeners.delete(listener);
    };
  }
  return () => {};
}

function emitDownloadProgress(entry: ActiveDownloadEntry, patch: Partial<BookDownloadProgress>): void {
  entry.progress = { ...entry.progress, ...patch };
  for (const fn of Array.from(entry.listeners)) {
    try {
      fn({ ...entry.progress });
    } catch {
      // ignore listener errors
    }
  }
}

/**
 * Module-level singleton book downloader:
 * - Deduplicates concurrent downloads for the same canonical key
 * - NEVER aborts when a React component unmounts or user navigates to another page
 * - Streams real byte progress and permanently saves to IndexedDB
 */
export async function downloadAndSaveBookToDevice(
  options: DownloadBookToDeviceOptions
): Promise<Uint8Array | null> {
  const key = normalizeCacheKey(options.key);
  const aliases = Array.isArray(options.aliases) ? options.aliases : [];
  if (!key || !options.url) return null;

  // 1. Instant 0-network check first
  const cached = await readSessionCachedPdfBytes(key, aliases);
  if (cached) {
    options.onProgress?.({
      key,
      title: options.title,
      loadedBytes: cached.byteLength,
      totalBytes: cached.byteLength,
      percent: 100,
      status: 'saved',
    });
    return cached;
  }

  // 2. Join already in-flight singleton download for this canonical key
  const existing = activeBookDownloads.get(key);
  if (existing) {
    if (options.onProgress) {
      existing.listeners.add(options.onProgress);
      try {
        options.onProgress({ ...existing.progress });
      } catch {
        // ignore
      }
    }
    return existing.promise;
  }

  const entry: ActiveDownloadEntry = {
    promise: Promise.resolve(null),
    progress: {
      key,
      title: options.title,
      loadedBytes: 0,
      totalBytes: 0,
      percent: 0,
      status: 'downloading',
    },
    listeners: new Set(),
  };
  if (options.onProgress) {
    entry.listeners.add(options.onProgress);
  }

  const runPromise = (async (): Promise<Uint8Array | null> => {
    try {
      emitDownloadProgress(entry, { status: 'downloading', percent: 0 });
      const headers: Record<string, string> = {};
      if (options.authToken && options.url.startsWith('/')) {
        headers.Authorization = `Bearer ${options.authToken}`;
      }
      const resp = await fetch(options.url, { headers });
      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status}`);
      }

      const contentLengthHeader = Number(resp.headers.get('content-length') || 0);
      const totalBytes = Number.isFinite(contentLengthHeader) && contentLengthHeader > 0 ? contentLengthHeader : 0;
      let bytes: Uint8Array;

      if (resp.body && typeof resp.body.getReader === 'function') {
        const reader = resp.body.getReader();
        const chunks: Uint8Array[] = [];
        let loadedBytes = 0;
        let lastEmitTs = 0;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value && value.byteLength > 0) {
            chunks.push(value);
            loadedBytes += value.byteLength;
            const now = Date.now();
            if (now - lastEmitTs >= 80 || (totalBytes > 0 && loadedBytes >= totalBytes)) {
              lastEmitTs = now;
              const pct = totalBytes > 0 ? Math.min(99, Math.round((loadedBytes / totalBytes) * 100)) : 0;
              emitDownloadProgress(entry, {
                loadedBytes,
                totalBytes,
                percent: pct,
                status: 'downloading',
              });
            }
          }
        }
        bytes = new Uint8Array(loadedBytes);
        let offset = 0;
        for (const c of chunks) {
          bytes.set(c, offset);
          offset += c.byteLength;
        }
      } else {
        const ab = await resp.arrayBuffer();
        bytes = new Uint8Array(ab);
      }

      if (bytes.byteLength < MIN_VALID_PDF_BYTES) {
        throw new Error("PDF fayli bo'sh yoki shikastlangan");
      }

      // Verify PDF header (%PDF)
      const head = String.fromCharCode(
        bytes[0] || 0,
        bytes[1] || 0,
        bytes[2] || 0,
        bytes[3] || 0
      );
      if (head !== '%PDF') {
        throw new Error("Yuklangan fayl haqiqiy PDF emas");
      }

      emitDownloadProgress(entry, {
        loadedBytes: bytes.byteLength,
        totalBytes: bytes.byteLength,
        percent: 99,
        status: 'saving',
      });

      await writeSessionCachedPdfBytes(key, bytes, {
        aliases,
        title: options.title,
        versionTag: options.versionTag,
      });

      emitDownloadProgress(entry, {
        loadedBytes: bytes.byteLength,
        totalBytes: bytes.byteLength,
        percent: 100,
        status: 'saved',
      });

      return bytes.slice(0);
    } catch (err: any) {
      emitDownloadProgress(entry, {
        status: 'error',
        error: String(err?.message || err || 'Yuklab olishda xatolik'),
      });
      return null;
    } finally {
      activeBookDownloads.delete(key);
    }
  })();

  entry.promise = runPromise;
  activeBookDownloads.set(key, entry);
  return runPromise;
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
    const metas = await listIndexedDbRecordsMeta(db);
    persistentCount = metas.length;
    persistentBytes = metas.reduce((sum, m) => sum + (m.sizeBytes || 0), 0);
  }
  const maxBytes = await resolveEffectiveStorageBudgetBytes();
  return {
    ramCount: ramPdfCache.size,
    ramBytes: ramPdfTotalBytes,
    persistentCount,
    persistentBytes,
    maxBytes,
  };
}

/**
 * Clears in-memory RAM cache ONLY by default.
 * Permanently saved device books in IndexedDB (`blue-books-device-storage-v2`)
 * are NEVER deleted on logout or session clear unless `{ includePersistent: true }`
 * is explicitly requested by the user.
 */
export async function clearAllSessionCachedPdfs(
  options?: { includePersistent?: boolean }
): Promise<void> {
  ramPdfCache.clear();
  ramAliasToPrimary.clear();
  ramPdfTotalBytes = 0;

  if (typeof window !== 'undefined' && 'caches' in window) {
    try {
      await window.caches.delete(LEGACY_SESSION_CACHE_NAME);
      if (options?.includePersistent) {
        await window.caches.delete(PERSISTENT_CACHE_API_NAME);
        await window.caches.delete(LEGACY_CACHE_API_NAME);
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
      notifyDeviceBooksChanged();
    }
  }
}

export function getSessionCachedPdfCount(): number {
  return ramPdfCache.size;
}
