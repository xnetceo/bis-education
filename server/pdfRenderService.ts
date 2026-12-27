/**
 * BIS Education — Hybrid HD PDF Page Rendering Service
 *
 * Implements Google Drive / Kami architecture for crisp, zero-artifact rendering
 * of scanned MRC / JBIG2 textbooks (like Round-Up):
 *
 * 1. Original PDFs are NEVER lossy-compressed — R2 keeps the untouched original.
 * 2. `GET /api/books/:bookId/pages/:pageNum/render?dpi=200&enhance=0|1`
 *    renders the exact requested page at 200-220 DPI HD WebP/PNG using
 *    `ai-engine/python/pdf_page_renderer.py` (pypdfium2 -> PyMuPDF -> Ghostscript),
 *    caches it in Cloudflare R2 under `book-pages-cache/{bookId}/p{pageNum}[_enh].webp|png`
 *    (plus bounded local disk cache), and serves it with `Cache-Control: public, max-age=86400`.
 * 3. `GET /api/pdfjs-assets/:dir/:file` serves `pdfjs-dist` WASM (`jbig2.wasm`,
 *    `openjpeg.wasm`, `qcms_bg.wasm`), `cmaps`, and `standard_fonts` cleanly for
 *    the client-side HiDPI fallback path.
 * 4. Exports `renderBookPageBuffer()` and `extractBookPagesText()` for
 *    `server/bookPageAiRoutes.ts` (live open-page context + scanned OCR fallback).
 */

import { hasServerDatabaseWriteAccess as __bisHasDb } from './supabaseFallbackHelpers.ts';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { Readable } from 'node:stream';
import { promisify } from 'node:util';
import type { Express, Request, Response } from 'express';
import { GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import {
  buildR2ClientOptions,
  getObjectBufferFromR2,
  getR2Config,
  isR2Configured,
} from './r2Storage.ts';
import {
  buildSupabaseAuthHeaders,
  hasServerDatabaseWriteAccess,
  sbRest,
} from './supabaseFallbackHelpers.ts';
import { readLocalJsonStore } from './localStoreGuard.ts';

const execFileAsync = promisify(execFile);

export interface PdfRenderRouteDeps {
  uploadsDir: string;
  resolveSupabaseConfig: () => { url: string; serviceKey: string };
  verifyBearerWithGo: (authHeader: string) => Promise<any | null>;
}

export interface RenderedPageResult {
  ok: boolean;
  buffer?: Buffer;
  mimeType?: string;
  engine?: string;
  page: number;
  totalPages?: number;
  dpi: number;
  enhanced: boolean;
  cacheHit?: 'r2' | 'disk' | 'none';
  r2CacheKey?: string;
  fallbackToClientPdfJs?: boolean;
  error?: string;
}

export interface ServerPdfRenderCapability {
  checked: boolean;
  available: boolean;
  engine: 'pypdfium2' | 'pymupdf' | 'ghostscript' | 'none';
  reason?: string;
}

export type ParsedByteRange =
  | { status: 'none' }
  | { status: 'unsatisfiable' }
  | { status: 'ok'; start: number; end: number; chunkLength: number };

export interface ExtractedBookPageText {
  page: number;
  text: string;
}

const PDF_RENDER_SCRIPT = path.resolve(process.cwd(), 'ai-engine/python/pdf_page_renderer.py');
const LOCAL_RENDER_CACHE_DIR = path.resolve(os.tmpdir(), 'bis-pdf-render-cache');
const LOCAL_PDF_CACHE_DIR = path.resolve(LOCAL_RENDER_CACHE_DIR, 'source-pdfs');
const LOCAL_PAGE_CACHE_DIR = path.resolve(LOCAL_RENDER_CACHE_DIR, 'rendered-pages');
const PDFJS_DIST_ROOT = path.resolve(process.cwd(), 'node_modules/pdfjs-dist');
const ALLOWED_PDFJS_ASSET_DIRS = new Set(['wasm', 'cmaps', 'standard_fonts']);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// Deduplicate concurrent identical renders so prefetching doesn't double-spawn processes
const inflightRenders = new Map<string, Promise<RenderedPageResult>>();
let cachedPageS3ClientKey = '';
let cachedPageS3Client: S3Client | null = null;
let cachedRenderCapability: ServerPdfRenderCapability | null = null;
let capabilityProbePromise: Promise<ServerPdfRenderCapability> | null = null;
const r2HeadSizeCache = new Map<string, { size: number; contentType: string; checkedAt: number }>();
const R2_HEAD_CACHE_TTL_MS = 60_000;

/**
 * Pure RFC 7233 HTTP byte-range parser (unit-testable).
 * Supports `bytes=start-end`, `bytes=start-`, and `bytes=-suffix`.
 */
export function parseHttpByteRange(
  rangeHeader: string | undefined | null,
  totalSize: number
): ParsedByteRange {
  const safeTotal = Math.floor(Number(totalSize) || 0);
  const raw = String(rangeHeader || '').trim();
  if (!raw) return { status: 'none' };
  if (safeTotal <= 0) return { status: 'unsatisfiable' };

  const match = raw.match(/^bytes=(\d*)-(\d*)$/i);
  if (!match) return { status: 'unsatisfiable' };

  const startStr = match[1];
  const endStr = match[2];
  if (!startStr && !endStr) return { status: 'unsatisfiable' };

  let start = 0;
  let end = safeTotal - 1;

  if (!startStr && endStr) {
    // Suffix byte range: bytes=-500 (last 500 bytes)
    const suffixLen = Number(endStr);
    if (!Number.isFinite(suffixLen) || suffixLen <= 0) {
      return { status: 'unsatisfiable' };
    }
    start = Math.max(0, safeTotal - suffixLen);
    end = safeTotal - 1;
  } else {
    start = Number(startStr);
    end = endStr ? Number(endStr) : safeTotal - 1;
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= safeTotal) {
      return { status: 'unsatisfiable' };
    }
    end = Math.min(safeTotal - 1, end);
    if (end < start) {
      return { status: 'unsatisfiable' };
    }
  }

  return {
    status: 'ok',
    start,
    end,
    chunkLength: end - start + 1,
  };
}

/**
 * Fast once-per-process check to detect whether Python `pypdfium2`, PyMuPDF (`fitz`),
 * or Ghostscript (`gs`) is installed on this host. When absent (e.g. cloud Node runtime),
 * `/render` fails fast in <5ms with `fallbackToClientPdfJs: true` instead of stalling.
 */
export async function checkServerPdfRenderCapability(): Promise<ServerPdfRenderCapability> {
  if (cachedRenderCapability) return cachedRenderCapability;
  if (capabilityProbePromise) return capabilityProbePromise;

  capabilityProbePromise = (async (): Promise<ServerPdfRenderCapability> => {
    if (!fs.existsSync(PDF_RENDER_SCRIPT)) {
      cachedRenderCapability = {
        checked: true,
        available: false,
        engine: 'none',
        reason: 'pdf_page_renderer.py not found',
      };
      return cachedRenderCapability;
    }

    try {
      const { stdout } = await execFileAsync(
        'python3',
        [
          '-c',
          "import importlib.util, shutil, json; print(json.dumps({'pypdfium2': bool(importlib.util.find_spec('pypdfium2')), 'fitz': bool(importlib.util.find_spec('fitz')), 'gs': bool(shutil.which('gs'))}))",
        ],
        { timeout: 3000, maxBuffer: 64 * 1024 }
      );
      const parsed = JSON.parse(String(stdout || '{}').trim() || '{}');
      if (parsed.pypdfium2) {
        cachedRenderCapability = { checked: true, available: true, engine: 'pypdfium2' };
      } else if (parsed.fitz) {
        cachedRenderCapability = { checked: true, available: true, engine: 'pymupdf' };
      } else if (parsed.gs) {
        cachedRenderCapability = { checked: true, available: true, engine: 'ghostscript' };
      } else {
        cachedRenderCapability = {
          checked: true,
          available: false,
          engine: 'none',
          reason: 'Neither pypdfium2, PyMuPDF, nor Ghostscript is installed',
        };
      }
      return cachedRenderCapability;
    } catch {
      cachedRenderCapability = {
        checked: true,
        available: false,
        engine: 'none',
        reason: 'python3 runtime unavailable',
      };
      return cachedRenderCapability;
    } finally {
      capabilityProbePromise = null;
    }
  })();

  return capabilityProbePromise;
}

export async function isServerPdfRenderAvailable(): Promise<boolean> {
  const cap = await checkServerPdfRenderCapability();
  return cap.available;
}

export function setServerPdfRenderCapabilityForTest(
  override: ServerPdfRenderCapability | null
): void {
  cachedRenderCapability = override;
  capabilityProbePromise = null;
}

// Bounded priority render queue so rapid page turns NEVER saturate Ghostscript / Python workers.
// Foreground (user-clicked) pages jump ahead of background prefetches, and stale prefetches are evicted.
const MAX_CONCURRENT_RENDERS = 2;
const MAX_QUEUED_PREFETCH_JOBS = 4;

interface QueuedRenderJob<T> {
  priority: 'foreground' | 'prefetch';
  run: () => Promise<T>;
  resolve: (value: T) => void;
  reject: (err: unknown) => void;
}

let activeRenderJobs = 0;
const foregroundRenderQueue: QueuedRenderJob<any>[] = [];
const prefetchRenderQueue: QueuedRenderJob<any>[] = [];

function pumpRenderQueue(): void {
  while (activeRenderJobs < MAX_CONCURRENT_RENDERS) {
    // LIFO for foreground so when a user clicks rapidly 5 -> 6 -> 7 -> 8, page 8 runs first!
    const nextJob =
      foregroundRenderQueue.length > 0
        ? foregroundRenderQueue.pop()
        : prefetchRenderQueue.shift();
    if (!nextJob) break;
    activeRenderJobs += 1;
    Promise.resolve()
      .then(() => nextJob.run())
      .then((res) => nextJob.resolve(res))
      .catch((err) => nextJob.reject(err))
      .finally(() => {
        activeRenderJobs = Math.max(0, activeRenderJobs - 1);
        pumpRenderQueue();
      });
  }
}

export function enqueuePdfRenderTask<T>(
  priority: 'foreground' | 'prefetch',
  run: () => Promise<T>,
  fallbackOnEvict?: T
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const job: QueuedRenderJob<T> = { priority, run, resolve, reject };
    if (priority === 'foreground') {
      foregroundRenderQueue.push(job);
    } else {
      while (prefetchRenderQueue.length >= MAX_QUEUED_PREFETCH_JOBS) {
        const dropped = prefetchRenderQueue.shift();
        if (dropped) {
          if (fallbackOnEvict !== undefined) {
            dropped.resolve(fallbackOnEvict);
          } else {
            dropped.reject(new Error('Prefetch evicted'));
          }
        }
      }
      prefetchRenderQueue.push(job);
    }
    pumpRenderQueue();
  });
}

export function getPdfRenderQueueStats(): {
  active: number;
  foregroundQueued: number;
  prefetchQueued: number;
  maxConcurrent: number;
} {
  return {
    active: activeRenderJobs,
    foregroundQueued: foregroundRenderQueue.length,
    prefetchQueued: prefetchRenderQueue.length,
    maxConcurrent: MAX_CONCURRENT_RENDERS,
  };
}

function ensureDir(dirPath: string): void {
  try {
    if (!fs.existsSync(dirPath)) fs.mkdirSync(dirPath, { recursive: true });
  } catch {
    // non-fatal
  }
}

export function sanitizeBookIdSegment(raw: unknown): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 80);
  return cleaned;
}

export function clampRenderDpi(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return 200;
  return Math.max(120, Math.min(260, Math.round(n)));
}

export function parseEnhanceFlag(raw: unknown): boolean {
  const s = String(raw ?? '').trim().toLowerCase();
  return s === '1' || s === 'true' || s === 'yes';
}

export function buildR2PageCacheKey(params: {
  bookId: string;
  pageNum: number;
  dpi?: number;
  enhance?: boolean;
  ext?: 'webp' | 'png';
}): string {
  const safeBookId = sanitizeBookIdSegment(params.bookId) || 'book';
  const safePage = Math.max(1, Math.floor(Number(params.pageNum) || 1));
  const safeDpi = clampRenderDpi(params.dpi ?? 200);
  const ext = params.ext === 'png' ? 'png' : 'webp';
  const enhTag = params.enhance ? '_enh' : '';
  const dpiTag = safeDpi === 200 ? '' : `_d${safeDpi}`;
  return `book-pages-cache/${safeBookId}/p${safePage}${dpiTag}${enhTag}.${ext}`;
}

export function resolveSafePdfJsAssetPath(
  dirName: string,
  fileName: string,
  distRoot = PDFJS_DIST_ROOT
): { valid: boolean; fullPath?: string; contentType?: string } {
  const cleanDir = String(dirName || '').trim();
  const cleanFile = String(fileName || '').trim();
  if (!ALLOWED_PDFJS_ASSET_DIRS.has(cleanDir)) return { valid: false };
  if (
    !cleanFile ||
    cleanFile.includes('..') ||
    cleanFile.includes('/') ||
    cleanFile.includes('\\') ||
    /[\x00-\x1f\x7f]/.test(cleanFile)
  ) {
    return { valid: false };
  }

  const baseDir = path.resolve(distRoot, cleanDir);
  const resolved = path.resolve(baseDir, cleanFile);
  if (!resolved.startsWith(baseDir + path.sep)) {
    return { valid: false };
  }

  const ext = path.extname(cleanFile).toLowerCase();
  const contentType =
    ext === '.wasm'
      ? 'application/wasm'
      : ext === '.js' || ext === '.mjs'
        ? 'application/javascript; charset=utf-8'
        : ext === '.bcmap'
          ? 'application/octet-stream'
          : ext === '.ttf'
            ? 'font/ttf'
            : ext === '.pfb'
              ? 'application/octet-stream'
              : 'application/octet-stream';

  return { valid: true, fullPath: resolved, contentType };
}

function getDirectR2Client(): { client: S3Client; bucket: string } | null {
  const cfg = getR2Config();
  if (!cfg.configured) return null;
  const key = `${cfg.endpoint}|${cfg.accessKeyId}|${cfg.bucketName}`;
  if (!cachedPageS3Client || cachedPageS3ClientKey !== key) {
    cachedPageS3Client = new S3Client(buildR2ClientOptions(cfg));
    cachedPageS3ClientKey = key;
  }
  return { client: cachedPageS3Client, bucket: cfg.bucketName };
}

async function getCachedPageFromR2(
  r2Key: string
): Promise<{ buffer: Buffer; mimeType: string } | null> {
  const r2 = getDirectR2Client();
  if (!r2) return null;
  try {
    const out = await r2.client.send(
      new GetObjectCommand({ Bucket: r2.bucket, Key: r2Key })
    );
    if (!out.Body) return null;
    const bytes = await out.Body.transformToByteArray();
    if (!bytes || bytes.length < 64) return null;
    return {
      buffer: Buffer.from(bytes),
      mimeType: String(out.ContentType || (r2Key.endsWith('.webp') ? 'image/webp' : 'image/png')),
    };
  } catch {
    return null;
  }
}

async function putCachedPageToR2(
  r2Key: string,
  buffer: Buffer,
  mimeType: string
): Promise<boolean> {
  const r2 = getDirectR2Client();
  if (!r2 || buffer.length < 64) return false;
  try {
    await r2.client.send(
      new PutObjectCommand({
        Bucket: r2.bucket,
        Key: r2Key,
        Body: buffer,
        ContentType: mimeType,
        CacheControl: 'public, max-age=86400',
      })
    );
    return true;
  } catch {
    return false;
  }
}

async function sbRestGet(
  cfg: { url: string; serviceKey: string },
  endpoint: string
): Promise<any[]> {
  if (!hasServerDatabaseWriteAccess() && (!cfg.url || !cfg.serviceKey)) return [];
  try {
    const res = await sbRest<any[]>('GET', endpoint.replace(/^\/+/, ''));
    return res.ok && Array.isArray(res.data) ? res.data : [];
  } catch {
    return [];
  }
}

function isAllowedRemoteStorageUrl(rawUrl: string, supabaseUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    if (host.endsWith('.r2.cloudflarestorage.com') || host.endsWith('.r2.dev')) return true;
    if (supabaseUrl) {
      try {
        const sbHost = new URL(supabaseUrl).hostname.toLowerCase();
        if (host === sbHost) return true;
      } catch {
        // ignore
      }
    }
    return false;
  } catch {
    return false;
  }
}

function readLocalRagStoreBooks(): any[] {
  const p = path.resolve(process.cwd(), '.bis-rag-fallback-store.json');
  const parsed = readLocalJsonStore<{ books?: any[] } | null>(p, null);
  return Array.isArray(parsed?.books) ? parsed.books : [];
}

/**
 * Resolves a book's original untouched PDF binary from R2 / Supabase Storage / local uploads
 * and caches a local temp copy (TTL 20 min) so consecutive page renders are ultra-fast.
 */
export async function resolveBookPdfLocalFile(params: {
  bookId: string;
  storagePathHint?: string;
  deps: PdfRenderRouteDeps;
}): Promise<{ filePath: string; bookTitle: string; totalPagesHint?: number } | null> {
  const safeBookId = sanitizeBookIdSegment(params.bookId);
  if (!safeBookId) return null;

  ensureDir(LOCAL_PDF_CACHE_DIR);
  const cachedPdfPath = path.resolve(LOCAL_PDF_CACHE_DIR, `${safeBookId}.pdf`);
  if (
    cachedPdfPath.startsWith(LOCAL_PDF_CACHE_DIR + path.sep) &&
    fs.existsSync(cachedPdfPath)
  ) {
    const stat = fs.statSync(cachedPdfPath);
    if (stat.size > 128 && Date.now() - stat.mtimeMs < 20 * 60 * 1000) {
      return { filePath: cachedPdfPath, bookTitle: safeBookId };
    }
  }

  const cfg = params.deps.resolveSupabaseConfig();
  let storagePath = String(params.storagePathHint || '').trim().replace(/^\/+/, '');
  let directRemoteUrl = '';
  let localUploadRelative = '';
  let bookTitle = safeBookId;
  let totalPagesHint: number | undefined;

  if (UUID_RE.test(safeBookId) && (__bisHasDb() || (cfg.url && cfg.serviceKey))) {
    const [matRows, bookRows] = await Promise.all([
      sbRestGet(cfg, `library_materials?material_id=eq.${encodeURIComponent(safeBookId)}&limit=1`),
      sbRestGet(cfg, `library_books?id=eq.${encodeURIComponent(safeBookId)}&limit=1`),
    ]);
    const mat = matRows[0] || null;
    const bk = bookRows[0] || null;

    if (mat) {
      bookTitle = String(mat.title || bookTitle);
      const metaPath = String(
        mat?.metadata_json?.storagePath || mat?.metadata_json?.storage_path || ''
      ).trim();
      const fUrl = String(mat?.file_url || '').trim();
      if (!storagePath && metaPath) storagePath = metaPath;
      if (fUrl.startsWith('/uploads/')) {
        localUploadRelative = fUrl;
      } else if (/^https?:\/\//i.test(fUrl)) {
        directRemoteUrl = fUrl;
        if (!storagePath) {
          const sbPubIdx = fUrl.indexOf('/storage/v1/object/public/');
          if (sbPubIdx !== -1) {
            storagePath = decodeURIComponent(
              fUrl.slice(sbPubIdx + '/storage/v1/object/public/'.length).split('?')[0]
            );
          }
        }
      }
    }
    if (bk) {
      bookTitle = String(bk.title || bookTitle);
      if (Number(bk.page_count) > 0) totalPagesHint = Number(bk.page_count);
      if (!storagePath && bk.file_path) storagePath = String(bk.file_path).trim();
      if (!directRemoteUrl && typeof bk.file_url === 'string' && /^https?:\/\//i.test(bk.file_url)) {
        directRemoteUrl = bk.file_url.trim();
      }
    }
  }

  if (!storagePath && !directRemoteUrl && !localUploadRelative) {
    const localBook = readLocalRagStoreBooks().find((b) => String(b?.id || '') === safeBookId);
    if (localBook) {
      bookTitle = String(localBook.title || bookTitle);
      if (localBook.file_path) storagePath = String(localBook.file_path).trim();
    }
  }

  let pdfBuffer: Buffer | null = null;

  // 1) Local uploads directory (strict basename confinement)
  if (localUploadRelative) {
    const safeBase = path.basename(localUploadRelative);
    const localFull = path.resolve(params.deps.uploadsDir, safeBase);
    if (
      localFull.startsWith(path.resolve(params.deps.uploadsDir) + path.sep) &&
      fs.existsSync(localFull)
    ) {
      pdfBuffer = fs.readFileSync(localFull);
    }
  }

  // 2) Cloudflare R2 primary fetch (untouched original PDF — check both raw path and bis-library -> library-books alias)
  if (!pdfBuffer && storagePath && isR2Configured()) {
    const r2Candidates = [storagePath];
    if (storagePath.startsWith('bis-library/')) {
      r2Candidates.push(storagePath.replace(/^bis-library\//, 'library-books/'));
    }
    for (const candidateKey of r2Candidates) {
      const r2Obj = await getObjectBufferFromR2(candidateKey);
      if (r2Obj?.buffer && r2Obj.buffer.length > 128) {
        pdfBuffer = r2Obj.buffer;
        break;
      }
    }
  }

  // 3) Supabase Storage fallback (authenticated + public bucket endpoints)
  if (!pdfBuffer && storagePath && cfg.url && cfg.serviceKey) {
    const slashIdx = storagePath.indexOf('/');
    if (slashIdx > 0 && slashIdx < storagePath.length - 1) {
      const bucket = storagePath.slice(0, slashIdx);
      const objPath = storagePath
        .slice(slashIdx + 1)
        .split('/')
        .map(encodeURIComponent)
        .join('/');
      const sbCandidates = [
        `${cfg.url}/storage/v1/object/authenticated/${encodeURIComponent(bucket)}/${objPath}`,
        `${cfg.url}/storage/v1/object/public/${encodeURIComponent(bucket)}/${objPath}`,
      ];
      for (const sbUrl of sbCandidates) {
        try {
          const resp = await fetch(sbUrl, {
            method: 'GET',
            headers: buildSupabaseAuthHeaders(cfg.serviceKey),
            signal: AbortSignal.timeout(20000),
          });
          if (resp.ok) {
            const buf = Buffer.from(await resp.arrayBuffer());
            if (buf.length > 128) {
              pdfBuffer = buf;
              break;
            }
          }
        } catch {
          // try next candidate
        }
      }
    }
  }

  // 4) Direct allowed storage URL fallback (e.g. Supabase Storage or R2 public/signed file_url from DB)
  if (!pdfBuffer && directRemoteUrl && isAllowedRemoteStorageUrl(directRemoteUrl, cfg.url)) {
    try {
      const resp = await fetch(directRemoteUrl, { signal: AbortSignal.timeout(20000) });
      if (resp.ok) {
        const buf = Buffer.from(await resp.arrayBuffer());
        if (buf.length > 128) pdfBuffer = buf;
      }
    } catch {
      // fall through
    }
  }

  // 5) Tertiary local uploads fallback by filename
  if (!pdfBuffer && storagePath) {
    const safeBase = path.basename(storagePath);
    const localFull = path.resolve(params.deps.uploadsDir, safeBase);
    if (
      localFull.startsWith(path.resolve(params.deps.uploadsDir) + path.sep) &&
      fs.existsSync(localFull)
    ) {
      pdfBuffer = fs.readFileSync(localFull);
    }
  }

  if (!pdfBuffer || pdfBuffer.length < 128) {
    return null;
  }

  // Atomic write to local temp cache so concurrent reads never see a partial PDF
  const tmpWrite = `${cachedPdfPath}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmpWrite, pdfBuffer);
  fs.renameSync(tmpWrite, cachedPdfPath);

  return { filePath: cachedPdfPath, bookTitle, totalPagesHint };
}

/**
 * Renders a single PDF page from a local PDF file path using `pdf_page_renderer.py`.
 * Safe against command injection (uses `execFile` with explicit arg array).
 */
export async function renderLocalPdfPage(params: {
  pdfFilePath: string;
  pageNum: number;
  dpi?: number;
  enhance?: boolean;
  preferredFormat?: 'webp' | 'png';
}): Promise<RenderedPageResult> {
  const safePage = Math.max(1, Math.floor(Number(params.pageNum) || 1));
  const safeDpi = clampRenderDpi(params.dpi ?? 200);
  const enhance = Boolean(params.enhance);
  const preferredExt = params.preferredFormat === 'png' ? 'png' : 'webp';

  const capability = await checkServerPdfRenderCapability();
  if (!capability.available) {
    return {
      ok: false,
      page: safePage,
      dpi: safeDpi,
      enhanced: enhance,
      fallbackToClientPdfJs: true,
      error: capability.reason || 'Server PDF renderer unavailable — use client PDF.js streaming',
    };
  }

  ensureDir(LOCAL_PAGE_CACHE_DIR);
  const outFile = path.resolve(
    LOCAL_PAGE_CACHE_DIR,
    `render_${Date.now()}_${crypto.randomBytes(5).toString('hex')}.${preferredExt}`
  );
  if (!outFile.startsWith(LOCAL_PAGE_CACHE_DIR + path.sep)) {
    return { ok: false, page: safePage, dpi: safeDpi, enhanced: enhance, error: 'Invalid output path' };
  }

  try {
    const { stdout } = await execFileAsync(
      'python3',
      [
        PDF_RENDER_SCRIPT,
        'render',
        '--input',
        params.pdfFilePath,
        '--output',
        outFile,
        '--page',
        String(safePage),
        '--dpi',
        String(safeDpi),
        '--enhance',
        enhance ? '1' : '0',
        '--format',
        preferredExt,
      ],
      { timeout: 35_000, maxBuffer: 4 * 1024 * 1024 }
    );

    const meta = JSON.parse(String(stdout || '{}').trim() || '{}');
    if (!meta?.ok || !fs.existsSync(outFile)) {
      return {
        ok: false,
        page: safePage,
        dpi: safeDpi,
        enhanced: enhance,
        error: String(meta?.error || 'PDF render failed'),
      };
    }

    const buffer = fs.readFileSync(outFile);
    return {
      ok: true,
      buffer,
      mimeType: String(meta.mimeType || (preferredExt === 'webp' ? 'image/webp' : 'image/png')),
      engine: String(meta.engine || 'unknown'),
      page: Number(meta.page) || safePage,
      totalPages: Number(meta.totalPages) || undefined,
      dpi: safeDpi,
      enhanced: Boolean(meta.enhanced),
      cacheHit: 'none',
    };
  } catch (err: any) {
    return {
      ok: false,
      page: safePage,
      dpi: safeDpi,
      enhanced: enhance,
      error: String(err?.stderr || err?.message || 'PDF render execution error').slice(0, 240),
    };
  } finally {
    if (fs.existsSync(outFile)) {
      try {
        fs.unlinkSync(outFile);
      } catch {
        // ignore
      }
    }
  }
}

/**
 * Full hybrid HD render pipeline with R2 cache (`book-pages-cache/{bookId}/p{pageNum}.webp|png`)
 * + local disk cache + in-flight deduplication.
 */
export async function renderBookPageBuffer(params: {
  bookId: string;
  pageNum: number;
  dpi?: number;
  enhance?: boolean;
  priority?: 'foreground' | 'prefetch';
  storagePathHint?: string;
  deps: PdfRenderRouteDeps;
}): Promise<RenderedPageResult> {
  const safeBookId = sanitizeBookIdSegment(params.bookId);
  const safePage = Math.max(1, Math.floor(Number(params.pageNum) || 1));
  const safeDpi = clampRenderDpi(params.dpi ?? 200);
  const enhance = Boolean(params.enhance);
  const priority: 'foreground' | 'prefetch' = params.priority === 'prefetch' ? 'prefetch' : 'foreground';

  if (!safeBookId) {
    return { ok: false, page: safePage, dpi: safeDpi, enhanced: enhance, error: 'Invalid bookId' };
  }

  const dedupeKey = `${safeBookId}:${safePage}:${safeDpi}:${enhance ? 1 : 0}`;
  const existing = inflightRenders.get(dedupeKey);
  if (existing) return existing;

  const task = (async (): Promise<RenderedPageResult> => {
    const r2WebpKey = buildR2PageCacheKey({
      bookId: safeBookId,
      pageNum: safePage,
      dpi: safeDpi,
      enhance,
      ext: 'webp',
    });
    const r2PngKey = buildR2PageCacheKey({
      bookId: safeBookId,
      pageNum: safePage,
      dpi: safeDpi,
      enhance,
      ext: 'png',
    });

    // 1) Local disk cache hit (fastest, ~1ms)
    ensureDir(LOCAL_PAGE_CACHE_DIR);
    for (const candidate of [
      { file: `${safeBookId}_p${safePage}_d${safeDpi}_e${enhance ? 1 : 0}.webp`, mime: 'image/webp', key: r2WebpKey },
      { file: `${safeBookId}_p${safePage}_d${safeDpi}_e${enhance ? 1 : 0}.png`, mime: 'image/png', key: r2PngKey },
    ]) {
      const diskPath = path.resolve(LOCAL_PAGE_CACHE_DIR, candidate.file);
      if (diskPath.startsWith(LOCAL_PAGE_CACHE_DIR + path.sep) && fs.existsSync(diskPath)) {
        const buf = fs.readFileSync(diskPath);
        if (buf.length > 64) {
          return {
            ok: true,
            buffer: buf,
            mimeType: candidate.mime,
            engine: 'cache',
            page: safePage,
            dpi: safeDpi,
            enhanced: enhance,
            cacheHit: 'disk',
            r2CacheKey: candidate.key,
          };
        }
      }
    }

    // 2) Cloudflare R2 cache hit (`book-pages-cache/{bookId}/p{pageNum}.webp|png`)
    if (isR2Configured()) {
      const r2Hit =
        (await getCachedPageFromR2(r2WebpKey)) || (await getCachedPageFromR2(r2PngKey));
      if (r2Hit && r2Hit.buffer.length > 64) {
        const ext = r2Hit.mimeType.includes('webp') ? 'webp' : 'png';
        const diskPath = path.resolve(
          LOCAL_PAGE_CACHE_DIR,
          `${safeBookId}_p${safePage}_d${safeDpi}_e${enhance ? 1 : 0}.${ext}`
        );
        try {
          fs.writeFileSync(diskPath, r2Hit.buffer);
        } catch {
          // non-fatal
        }
        return {
          ok: true,
          buffer: r2Hit.buffer,
          mimeType: r2Hit.mimeType,
          engine: 'r2-cache',
          page: safePage,
          dpi: safeDpi,
          enhanced: enhance,
          cacheHit: 'r2',
          r2CacheKey: ext === 'webp' ? r2WebpKey : r2PngKey,
        };
      }
    }

    // 2.5) Fast-fail immediately if Python pypdfium2/PyMuPDF/Ghostscript is not installed
    //      (avoids downloading a 40 MB PDF to disk only to fail with a timeout/500!)
    const capability = await checkServerPdfRenderCapability();
    if (!capability.available) {
      return {
        ok: false,
        page: safePage,
        dpi: safeDpi,
        enhanced: enhance,
        fallbackToClientPdfJs: true,
        error: capability.reason || 'Server PDF renderer unavailable — use client PDF.js streaming',
      };
    }

    // 3) Resolve original untouched PDF and render requested page at HD DPI
    const resolved = await resolveBookPdfLocalFile({
      bookId: safeBookId,
      storagePathHint: params.storagePathHint,
      deps: params.deps,
    });
    if (!resolved) {
      return {
        ok: false,
        page: safePage,
        dpi: safeDpi,
        enhanced: enhance,
        error: 'Kitob PDF fayli topilmadi',
      };
    }

    const rendered = await enqueuePdfRenderTask(
      priority,
      () =>
        renderLocalPdfPage({
          pdfFilePath: resolved.filePath,
          pageNum: safePage,
          dpi: safeDpi,
          enhance,
          preferredFormat: 'webp',
        }),
      {
        ok: false,
        page: safePage,
        dpi: safeDpi,
        enhanced: enhance,
        error: 'Prefetch skipped while newer page is loading',
      }
    );

    if (!rendered.ok || !rendered.buffer) {
      return rendered;
    }

    const actualExt: 'webp' | 'png' = rendered.mimeType?.includes('webp') ? 'webp' : 'png';
    const finalR2Key = actualExt === 'webp' ? r2WebpKey : r2PngKey;
    const diskPath = path.resolve(
      LOCAL_PAGE_CACHE_DIR,
      `${safeBookId}_p${safePage}_d${safeDpi}_e${enhance ? 1 : 0}.${actualExt}`
    );
    try {
      if (diskPath.startsWith(LOCAL_PAGE_CACHE_DIR + path.sep)) {
        fs.writeFileSync(diskPath, rendered.buffer);
      }
    } catch {
      // non-fatal
    }

    // Populate Cloudflare R2 cache asynchronously so first-byte latency stays minimal
    if (isR2Configured()) {
      void putCachedPageToR2(finalR2Key, rendered.buffer, rendered.mimeType || 'image/png');
    }

    return {
      ...rendered,
      r2CacheKey: finalR2Key,
    };
  })();

  inflightRenders.set(dedupeKey, task);
  try {
    return await task;
  } finally {
    inflightRenders.delete(dedupeKey);
  }
}

async function getPdfPageCountWithPdfinfo(filePath: string): Promise<number> {
  try {
    const { stdout } = await execFileAsync('pdfinfo', [filePath], { timeout: 10_000 });
    const m = String(stdout || '').match(/^Pages:\s*(\d+)/im);
    return m ? Math.max(0, parseInt(m[1], 10) || 0) : 0;
  } catch {
    return 0;
  }
}

async function runTesseractOcrOnPdfPage(
  filePath: string,
  pageNum: number,
  lang = 'eng'
): Promise<string> {
  const tmpPrefix = path.join(
    '/tmp',
    `bis_ocr_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`
  );
  const imgPath = `${tmpPrefix}.png`;
  try {
    await execFileAsync(
      'pdftoppm',
      ['-png', '-r', '180', '-f', String(pageNum), '-l', String(pageNum), '-singlefile', filePath, tmpPrefix],
      { timeout: 25_000 }
    );
    if (!fs.existsSync(imgPath)) return '';
    const { stdout } = await execFileAsync(
      'tesseract',
      [imgPath, 'stdout', '-l', lang, '--psm', '6'],
      { timeout: 25_000, maxBuffer: 4 * 1024 * 1024 }
    );
    return String(stdout || '').replace(/\r/g, '').trim();
  } catch {
    return '';
  } finally {
    try {
      if (fs.existsSync(imgPath)) fs.unlinkSync(imgPath);
    } catch {
      // ignore cleanup error
    }
  }
}

/**
 * Extracts text for a specific [pageStart..pageEnd] range directly from a book's PDF.
 * Primary: native Poppler (`pdftotext` + `pdfinfo`) + offline `tesseract` OCR for scanned pages.
 * Fallback: `pdf_page_renderer.py` (when python3 is present).
 */
export async function extractBookPagesText(params: {
  bookId: string;
  pageStart: number;
  pageEnd: number;
  storagePathHint?: string;
  deps: PdfRenderRouteDeps;
}): Promise<{ ok: boolean; pages: ExtractedBookPageText[]; totalPages?: number; engine?: string }> {
  const safeStart = Math.max(1, Math.floor(Number(params.pageStart) || 1));
  const safeEnd = Math.min(safeStart + 7, Math.max(safeStart, Math.floor(Number(params.pageEnd) || safeStart)));

  const resolved = await resolveBookPdfLocalFile({
    bookId: params.bookId,
    storagePathHint: params.storagePathHint,
    deps: params.deps,
  });
  if (!resolved) {
    return { ok: false, pages: [] };
  }

  const isRussianBook = /golit|rus|sbornik/i.test(`${params.bookId} ${params.storagePathHint || ''}`);
  const ocrLang = isRussianBook ? 'eng+rus' : 'eng';

  // 1) Fast native Poppler (`pdftotext`) + offline `tesseract` for scanned pages
  try {
    const totalPages = (await getPdfPageCountWithPdfinfo(resolved.filePath)) || resolved.totalPagesHint || undefined;
    const pages: ExtractedBookPageText[] = [];
    let usedOcr = false;

    for (let p = safeStart; p <= safeEnd; p++) {
      if (totalPages && p > totalPages) break;
      let text = '';
      try {
        const { stdout } = await execFileAsync(
          'pdftotext',
          ['-layout', '-f', String(p), '-l', String(p), resolved.filePath, '-'],
          { timeout: 15_000, maxBuffer: 4 * 1024 * 1024 }
        );
        text = String(stdout || '').replace(/\f/g, '').trim();
      } catch {
        text = '';
      }

      const alnumCount = (text.match(/[A-Za-zА-Яа-яЁё0-9]/g) || []).length;
      if (alnumCount < 80) {
        const ocrText = await runTesseractOcrOnPdfPage(resolved.filePath, p, ocrLang);
        const ocrAlnum = (ocrText.match(/[A-Za-zА-Яа-яЁё0-9]/g) || []).length;
        if (ocrAlnum > alnumCount) {
          text = ocrText;
          usedOcr = true;
        }
      }

      if (text.length > 0) {
        pages.push({ page: p, text: text.slice(0, 8000) });
      }
    }

    if (pages.length > 0) {
      return {
        ok: true,
        pages,
        totalPages,
        engine: usedOcr ? 'poppler+tesseract' : 'pdftotext',
      };
    }
  } catch {
    // continue to python3 fallback if available
  }

  // 2) Fallback: Python renderer script (when installed on host)
  try {
    const { stdout } = await execFileAsync(
      'python3',
      [
        PDF_RENDER_SCRIPT,
        'extract-text',
        '--input',
        resolved.filePath,
        '--page-start',
        String(safeStart),
        '--page-end',
        String(safeEnd),
      ],
      { timeout: 20_000, maxBuffer: 4 * 1024 * 1024 }
    );
    const parsed = JSON.parse(String(stdout || '{}').trim() || '{}');
    if (parsed?.ok && Array.isArray(parsed.pages)) {
      return {
        ok: true,
        pages: parsed.pages.map((p: any) => ({
          page: Math.max(1, Number(p?.page) || safeStart),
          text: String(p?.text || '').trim(),
        })),
        totalPages: Number(parsed.totalPages) || undefined,
        engine: String(parsed.engine || ''),
      };
    }
  } catch {
    // non-fatal
  }
  return { ok: false, pages: [] };
}

export async function getBookPdfMeta(params: {
  bookId: string;
  storagePathHint?: string;
  deps: PdfRenderRouteDeps;
}): Promise<{ ok: boolean; totalPages: number; engine?: string }> {
  const resolved = await resolveBookPdfLocalFile({
    bookId: params.bookId,
    storagePathHint: params.storagePathHint,
    deps: params.deps,
  });
  if (!resolved) return { ok: false, totalPages: 0 };

  const pdfinfoPages = await getPdfPageCountWithPdfinfo(resolved.filePath);
  if (pdfinfoPages > 0) {
    return { ok: true, totalPages: pdfinfoPages, engine: 'pdfinfo' };
  }

  try {
    const { stdout } = await execFileAsync(
      'python3',
      [PDF_RENDER_SCRIPT, 'meta', '--input', resolved.filePath],
      { timeout: 15_000 }
    );
    const parsed = JSON.parse(String(stdout || '{}').trim() || '{}');
    if (parsed?.ok && Number(parsed.totalPages) > 0) {
      return {
        ok: true,
        totalPages: Number(parsed.totalPages),
        engine: String(parsed.engine || ''),
      };
    }
  } catch {
    // ignore
  }
  return { ok: false, totalPages: resolved.totalPagesHint || 0 };
}

// ============================================================================
// RFC 7233 HTTP Byte-Range Streaming (Accept-Ranges: bytes & 206 Partial Content)
// ============================================================================

async function resolvePdfStreamSource(params: {
  bookId: string;
  storagePathHint?: string;
  forceR2Key?: string;
  deps: PdfRenderRouteDeps;
}): Promise<{
  localFilePath?: string;
  r2Key?: string;
  storagePath?: string;
  directRemoteUrl?: string;
}> {
  const safeBookId = sanitizeBookIdSegment(params.bookId);
  const cfg = params.deps.resolveSupabaseConfig();
  let storagePath = String(params.forceR2Key || params.storagePathHint || '')
    .trim()
    .replace(/^\/+/, '');
  let directRemoteUrl = '';
  let localUploadRelative = '';

  // 1) Check already-cached source PDF on local tmp disk
  if (safeBookId) {
    const cachedPdfPath = path.resolve(LOCAL_PDF_CACHE_DIR, `${safeBookId}.pdf`);
    if (
      cachedPdfPath.startsWith(LOCAL_PDF_CACHE_DIR + path.sep) &&
      fs.existsSync(cachedPdfPath)
    ) {
      try {
        const stat = fs.statSync(cachedPdfPath);
        if (stat.size > 128 && Date.now() - stat.mtimeMs < 20 * 60 * 1000) {
          return { localFilePath: cachedPdfPath, storagePath };
        }
      } catch {
        // ignore
      }
    }
  }

  // 2) Lookup DB / local store metadata if no explicit storagePath was provided
  if (!storagePath && safeBookId) {
    if (UUID_RE.test(safeBookId) && (__bisHasDb() || (cfg.url && cfg.serviceKey))) {
      const [matRows, bookRows] = await Promise.all([
        sbRestGet(cfg, `library_materials?material_id=eq.${encodeURIComponent(safeBookId)}&limit=1`),
        sbRestGet(cfg, `library_books?id=eq.${encodeURIComponent(safeBookId)}&limit=1`),
      ]);
      const mat = matRows[0] || null;
      const bk = bookRows[0] || null;

      if (mat) {
        const metaPath = String(
          mat?.metadata_json?.storagePath || mat?.metadata_json?.storage_path || ''
        ).trim();
        const fUrl = String(mat?.file_url || '').trim();
        if (!storagePath && metaPath) storagePath = metaPath;
        if (fUrl.startsWith('/uploads/')) {
          localUploadRelative = fUrl;
        } else if (/^https?:\/\//i.test(fUrl)) {
          directRemoteUrl = fUrl;
          if (!storagePath) {
            const sbPubIdx = fUrl.indexOf('/storage/v1/object/public/');
            if (sbPubIdx !== -1) {
              storagePath = decodeURIComponent(
                fUrl.slice(sbPubIdx + '/storage/v1/object/public/'.length).split('?')[0]
              );
            }
          }
        }
      }
      if (bk) {
        if (!storagePath && bk.file_path) storagePath = String(bk.file_path).trim();
        if (!directRemoteUrl && typeof bk.file_url === 'string' && /^https?:\/\//i.test(bk.file_url)) {
          directRemoteUrl = bk.file_url.trim();
        }
      }
    }

    if (!storagePath && !directRemoteUrl && !localUploadRelative) {
      const localBook = readLocalRagStoreBooks().find((b) => String(b?.id || '') === safeBookId);
      if (localBook?.file_path) {
        storagePath = String(localBook.file_path).trim();
      }
    }
  }

  // 3) Local uploads file (strict basename confinement)
  const localCandidates = [localUploadRelative, storagePath].filter(Boolean);
  for (const candidate of localCandidates) {
    const safeBase = path.basename(candidate);
    if (!safeBase || safeBase === '.' || safeBase === '..') continue;
    const localFull = path.resolve(params.deps.uploadsDir, safeBase);
    if (
      localFull.startsWith(path.resolve(params.deps.uploadsDir) + path.sep) &&
      fs.existsSync(localFull)
    ) {
      return { localFilePath: localFull, storagePath };
    }
  }

  return {
    r2Key: storagePath || undefined,
    storagePath: storagePath || undefined,
    directRemoteUrl: directRemoteUrl || undefined,
  };
}

function sendCommonRangePdfHeaders(res: Response, contentType = 'application/pdf'): void {
  res.setHeader('Content-Type', contentType || 'application/pdf');
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Access-Control-Expose-Headers', 'Accept-Ranges, Content-Range, Content-Length');
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.setHeader('X-Content-Type-Options', 'nosniff');
}

function serveLocalPdfFileWithRange(req: Request, res: Response, filePath: string): void {
  const stat = fs.statSync(filePath);
  const totalSize = stat.size;
  sendCommonRangePdfHeaders(res, 'application/pdf');

  if (req.method === 'HEAD') {
    res.setHeader('Content-Length', String(totalSize));
    res.status(200).end();
    return;
  }

  const parsedRange = parseHttpByteRange(
    typeof req.headers.range === 'string' ? req.headers.range : undefined,
    totalSize
  );

  if (parsedRange.status === 'unsatisfiable') {
    res.setHeader('Content-Range', `bytes */${totalSize}`);
    res.status(416).end();
    return;
  }

  if (parsedRange.status === 'ok') {
    res.setHeader('Content-Range', `bytes ${parsedRange.start}-${parsedRange.end}/${totalSize}`);
    res.setHeader('Content-Length', String(parsedRange.chunkLength));
    res.status(206);
    const stream = fs.createReadStream(filePath, {
      start: parsedRange.start,
      end: parsedRange.end,
    });
    stream.on('error', () => {
      if (!res.headersSent) res.status(500).end();
      else res.end();
    });
    stream.pipe(res);
    return;
  }

  res.setHeader('Content-Length', String(totalSize));
  res.status(200);
  const stream = fs.createReadStream(filePath);
  stream.on('error', () => {
    if (!res.headersSent) res.status(500).end();
    else res.end();
  });
  stream.pipe(res);
}

async function headR2ObjectCached(
  r2: { client: S3Client; bucket: string },
  key: string
): Promise<{ size: number; contentType: string } | null> {
  const cacheKey = `${r2.bucket}:${key}`;
  const cached = r2HeadSizeCache.get(cacheKey);
  if (cached && Date.now() - cached.checkedAt < R2_HEAD_CACHE_TTL_MS) {
    return { size: cached.size, contentType: cached.contentType };
  }
  try {
    const head = await r2.client.send(
      new HeadObjectCommand({ Bucket: r2.bucket, Key: key })
    );
    const size = Number(head.ContentLength || 0);
    if (size <= 0) return null;
    const contentType = String(head.ContentType || 'application/pdf');
    r2HeadSizeCache.set(cacheKey, { size, contentType, checkedAt: Date.now() });
    return { size, contentType };
  } catch {
    return null;
  }
}

/**
 * Streams a PDF book with full HTTP Range support (`Accept-Ranges: bytes`, `206 Partial Content`)
 * so pdf.js (`rangeChunkSize: 65536, disableAutoFetch: true`) renders page 1 in ~1–2s without
 * buffering an entire 40 MB textbook on the server.
 */
export async function streamPdfWithRangeSupport(params: {
  req: Request;
  res: Response;
  bookId: string;
  storagePathHint?: string;
  forceR2Key?: string;
  deps: PdfRenderRouteDeps;
}): Promise<boolean> {
  const { req, res } = params;
  const source = await resolvePdfStreamSource({
    bookId: params.bookId,
    storagePathHint: params.storagePathHint,
    forceR2Key: params.forceR2Key,
    deps: params.deps,
  });

  // 1) Local file: zero-copy fs.createReadStream range slice
  if (source.localFilePath && fs.existsSync(source.localFilePath)) {
    serveLocalPdfFileWithRange(req, res, source.localFilePath);
    return true;
  }

  // 2) Cloudflare R2: direct byte-range S3 GetObjectCommand (zero full-file server buffering!)
  if (source.r2Key && isR2Configured()) {
    const r2 = getDirectR2Client();
    if (r2) {
      const r2Candidates = [source.r2Key];
      if (source.r2Key.startsWith('bis-library/')) {
        r2Candidates.push(source.r2Key.replace(/^bis-library\//, 'library-books/'));
      }

      for (const candidateKey of r2Candidates) {
        const meta = await headR2ObjectCached(r2, candidateKey);
        if (!meta || meta.size <= 0) continue;

        sendCommonRangePdfHeaders(res, meta.contentType || 'application/pdf');
        if (req.method === 'HEAD') {
          res.setHeader('Content-Length', String(meta.size));
          res.status(200).end();
          return true;
        }

        const parsedRange = parseHttpByteRange(
          typeof req.headers.range === 'string' ? req.headers.range : undefined,
          meta.size
        );
        if (parsedRange.status === 'unsatisfiable') {
          res.setHeader('Content-Range', `bytes */${meta.size}`);
          res.status(416).end();
          return true;
        }

        const getCmd =
          parsedRange.status === 'ok'
            ? new GetObjectCommand({
                Bucket: r2.bucket,
                Key: candidateKey,
                Range: `bytes=${parsedRange.start}-${parsedRange.end}`,
              })
            : new GetObjectCommand({
                Bucket: r2.bucket,
                Key: candidateKey,
              });

        const out = await r2.client.send(getCmd);
        if (!out.Body) continue;

        if (parsedRange.status === 'ok') {
          res.setHeader(
            'Content-Range',
            `bytes ${parsedRange.start}-${parsedRange.end}/${meta.size}`
          );
          res.setHeader('Content-Length', String(parsedRange.chunkLength));
          res.status(206);
        } else {
          res.setHeader('Content-Length', String(meta.size));
          res.status(200);
        }

        const bodyStream: any = out.Body;
        if (typeof bodyStream.pipe === 'function') {
          bodyStream.on('error', () => {
            if (!res.headersSent) res.status(502).end();
            else res.end();
          });
          bodyStream.pipe(res);
          return true;
        }
        if (typeof bodyStream.transformToWebStream === 'function') {
          const nodeReadable = Readable.fromWeb(bodyStream.transformToWebStream());
          nodeReadable.on('error', () => {
            if (!res.headersSent) res.status(502).end();
            else res.end();
          });
          nodeReadable.pipe(res);
          return true;
        }
        const bytes = await bodyStream.transformToByteArray();
        res.end(Buffer.from(bytes));
        return true;
      }
    }
  }

  // 3) Direct allowed remote / Supabase Storage URL with upstream Range passthrough
  const cfg = params.deps.resolveSupabaseConfig();
  const upstreamUrls: Array<{ url: string; headers: Record<string, string> }> = [];
  if (source.storagePath && cfg.url && cfg.serviceKey) {
    const slashIdx = source.storagePath.indexOf('/');
    if (slashIdx > 0 && slashIdx < source.storagePath.length - 1) {
      const bucket = source.storagePath.slice(0, slashIdx);
      const objPath = source.storagePath
        .slice(slashIdx + 1)
        .split('/')
        .map(encodeURIComponent)
        .join('/');
      const sbHeaders = buildSupabaseAuthHeaders(cfg.serviceKey);
      upstreamUrls.push({
        url: `${cfg.url}/storage/v1/object/authenticated/${encodeURIComponent(bucket)}/${objPath}`,
        headers: sbHeaders,
      });
      upstreamUrls.push({
        url: `${cfg.url}/storage/v1/object/public/${encodeURIComponent(bucket)}/${objPath}`,
        headers: sbHeaders,
      });
    }
  }
  if (source.directRemoteUrl && isAllowedRemoteStorageUrl(source.directRemoteUrl, cfg.url)) {
    upstreamUrls.push({ url: source.directRemoteUrl, headers: {} });
  }

  for (const target of upstreamUrls) {
    try {
      const fwdHeaders: Record<string, string> = { ...target.headers };
      if (typeof req.headers.range === 'string' && req.headers.range.trim()) {
        fwdHeaders.Range = req.headers.range.trim();
      }
      const upstreamResp = await fetch(target.url, {
        method: req.method === 'HEAD' ? 'HEAD' : 'GET',
        headers: fwdHeaders,
        signal: AbortSignal.timeout(20_000),
      });
      if (!upstreamResp.ok && upstreamResp.status !== 206 && upstreamResp.status !== 416) {
        continue;
      }
      sendCommonRangePdfHeaders(
        res,
        upstreamResp.headers.get('content-type') || 'application/pdf'
      );
      const cr = upstreamResp.headers.get('content-range');
      const cl = upstreamResp.headers.get('content-length');
      if (cr) res.setHeader('Content-Range', cr);
      if (cl) res.setHeader('Content-Length', cl);
      res.status(upstreamResp.status);
      if (req.method === 'HEAD' || !upstreamResp.body) {
        res.end();
        return true;
      }
      const nodeStream = Readable.fromWeb(upstreamResp.body as any);
      nodeStream.on('error', () => {
        if (!res.headersSent) res.status(502).end();
        else res.end();
      });
      nodeStream.pipe(res);
      return true;
    } catch {
      // try next upstream candidate
    }
  }

  // 4) Final fallback: resolve local cached copy and serve exact Range slice
  const resolvedLocal = await resolveBookPdfLocalFile({
    bookId: params.bookId,
    storagePathHint: params.storagePathHint || params.forceR2Key,
    deps: params.deps,
  });
  if (resolvedLocal?.filePath && fs.existsSync(resolvedLocal.filePath)) {
    serveLocalPdfFileWithRange(req, res, resolvedLocal.filePath);
    return true;
  }

  return false;
}

// ============================================================================
// Express Route Registration
// ============================================================================

export function registerPdfRenderRoutes(app: Express, deps: PdfRenderRouteDeps): void {
  // 1) Serve pdfjs-dist WASM (jbig2.wasm, openjpeg.wasm, qcms_bg.wasm), cMaps, & standard_fonts
  //    so client-side rendering has full MRC/JBIG2 fidelity with zero 404s.
  app.get('/api/pdfjs-assets/:dir/:file', (req: Request, res: Response) => {
    const check = resolveSafePdfJsAssetPath(
      String(req.params.dir || ''),
      String(req.params.file || '')
    );
    if (!check.valid || !check.fullPath || !fs.existsSync(check.fullPath)) {
      res.status(404).json({ ok: false, error: 'Asset not found' });
      return;
    }
    res.setHeader('Content-Type', check.contentType || 'application/octet-stream');
    res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(check.fullPath);
  });

  // 1B) Fast HTTP Byte-Range PDF Stream (Accept-Ranges: bytes + 206 Partial Content)
  //     Enables PDF.js `rangeChunkSize: 65536, disableAutoFetch: true` to open page 1 in ~1–2s!
  const handleBookPdfRangeStream = async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    const bookId = sanitizeBookIdSegment(req.params.bookId);
    const storagePathHint = String(req.query.path || '').trim();
    if (!bookId && !storagePathHint) {
      res.status(400).json({ ok: false, error: 'Noto‘g‘ri kitob identifikatori' });
      return;
    }

    const served = await streamPdfWithRangeSupport({
      req,
      res,
      bookId: bookId || 'file',
      storagePathHint,
      deps,
    });
    if (!served && !res.headersSent) {
      const isCatalogPath = storagePathHint.startsWith('catalog-books/');
      res.status(404).json({
        ok: false,
        code: isCatalogPath ? 'R2_PDF_NOT_UPLOADED' : 'PDF_NOT_FOUND',
        r2Key: isCatalogPath ? storagePathHint : undefined,
        error: isCatalogPath
          ? 'Katalog PDF fayli hali Cloudflare R2 omboriga yuklanmagan'
          : 'PDF fayli topilmadi',
      });
    }
  };

  app.head('/api/books/:bookId/pdf-stream', handleBookPdfRangeStream);
  app.get('/api/books/:bookId/pdf-stream', handleBookPdfRangeStream);
  app.head('/api/books/:bookId/stream', handleBookPdfRangeStream);
  app.get('/api/books/:bookId/stream', handleBookPdfRangeStream);

  // 2) Book PDF page count & server renderer metadata
  app.get('/api/books/:bookId/pages/meta', async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    const bookId = sanitizeBookIdSegment(req.params.bookId);
    if (!bookId) {
      res.status(400).json({ ok: false, error: 'Noto‘g‘ri kitob identifikatori' });
      return;
    }
    const capability = await checkServerPdfRenderCapability();
    if (!capability.available) {
      res.status(503).json({
        ok: false,
        fallbackToClientPdfJs: true,
        totalPages: 0,
        engine: 'none',
      });
      return;
    }
    const storagePathHint = String(req.query.path || '').trim();
    const meta = await getBookPdfMeta({ bookId, storagePathHint, deps });
    if (!meta.ok) {
      res.status(404).json({ ok: false, totalPages: 0 });
      return;
    }
    res.json({ ok: true, totalPages: meta.totalPages, engine: meta.engine || '' });
  });

  // 3) Hybrid HD Page Render: GET /api/books/:bookId/pages/:pageNum/render?dpi=200&enhance=0|1
  app.get('/api/books/:bookId/pages/:pageNum/render', async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }

    const bookId = sanitizeBookIdSegment(req.params.bookId);
    const pageNum = Math.floor(Number(req.params.pageNum));
    if (!bookId || !Number.isFinite(pageNum) || pageNum < 1 || pageNum > 5000) {
      res.status(400).json({ ok: false, error: 'Sahifa raqami yoki kitob ID noto‘g‘ri' });
      return;
    }

    const dpi = clampRenderDpi(req.query.dpi ?? 200);
    const enhance = parseEnhanceFlag(req.query.enhance);
    const priority: 'foreground' | 'prefetch' =
      String(req.query.prefetch || '') === '1' ? 'prefetch' : 'foreground';
    const storagePathHint = String(req.query.path || '').trim();

    const result = await renderBookPageBuffer({
      bookId,
      pageNum,
      dpi,
      enhance,
      priority,
      storagePathHint,
      deps,
    });

    if (!result.ok || !result.buffer) {
      res.status(503).json({
        ok: false,
        fallbackToClientPdfJs: true,
        error: result.error || 'Serverda sahifani render qilib bo‘lmadi',
      });
      return;
    }

    res.setHeader('Content-Type', result.mimeType || 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-BIS-Render-Engine', result.engine || 'server');
    res.setHeader('X-BIS-Render-Cache', result.cacheHit || 'none');
    if (result.totalPages) {
      res.setHeader('X-BIS-Total-Pages', String(result.totalPages));
    }
    res.setHeader('Content-Length', String(result.buffer.length));
    res.send(result.buffer);
  });
}
