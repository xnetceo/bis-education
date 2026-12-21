/**
 * BIS Education — Centralized 10-Book Catalog API & Admin Cloudflare R2 Manager Routes
 *
 * Routes:
 *   GET    /api/catalog/books                  — All 10 books + persisted page_offset + live R2 HeadObject status
 *   GET    /api/catalog/books/:slug            — Single catalog book full details, units, sub-units & revisions
 *   PATCH  /api/catalog/books/:slug/offset     — Save printed-to-PDF page_offset (-100..200)
 *   POST   /api/catalog/books/:slug/attach     — Attach ready catalog book to a group in <1s (zero file upload)
 *   POST   /api/catalog/books/:slug/presign-upload — Strict 10-key allowlisted R2 presigned PUT URL
 *   POST   /api/catalog/books/:slug/upload-pdf — Direct authenticated R2 upload for canonical catalog-books/*.pdf
 */

import { hasServerDatabaseWriteAccess as __bisHasDb } from './supabaseFallbackHelpers.ts';
import type { Express, Request, Response } from 'express';
import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  CATALOG_BOOKS,
  buildCatalogUnitKits,
  clampCatalogPageOffset,
  getCatalogBookBySlug,
  getPairedCatalogBook,
  type CatalogBookDefinition,
} from '../shared/catalogBooksData.ts';
import {
  createR2PresignedPutUrlForCatalogKey,
  getR2PresignedUrl,
  headObjectInR2,
  isR2Configured,
  uploadExactCatalogKeyToR2Detailed,
} from './r2Storage.ts';
import { streamPdfWithRangeSupport } from './pdfRenderService.ts';
import { normalizeManualUnits } from './bookStructureExtractor.ts';
import { sbRest } from './supabaseFallbackHelpers.ts';
import { upsertGroupUnitProgress } from './teacherMemory.ts';
import { readLocalJsonStore, writeLocalJsonStoreAtomic } from './localStoreGuard.ts';
import { validateUploadedBuffer } from './uploadValidation.ts';
import { ensureAutoHomeworkForGroupUnit } from './autoHomeworkService.ts';
import { resolveFirstEffectiveLessonDate } from '../src/features/lessons/curriculumPlanner.ts';

export interface CatalogRouteDeps {
  resolveSupabaseConfig: () => { url: string; serviceKey: string };
  verifyBearerWithGo: (authHeader: string) => Promise<any | null>;
}

interface CatalogPersistedState {
  offsets: Record<string, number>;
  customUnitsByBookId?: Record<string, any[]>;
  updatedAt: string;
}

interface R2StatusCacheEntry {
  exists: boolean;
  sizeBytes: number;
  contentType: string;
  checkedAt: number;
  errorCode?: string;
}

const CATALOG_STATE_FILE = path.resolve(process.cwd(), '.bis-catalog-state.json');
const RAG_LOCAL_STORE_PATH = path.resolve(process.cwd(), '.bis-rag-fallback-store.json');
const MAX_CATALOG_PDF_BYTES = 100 * 1024 * 1024;
const R2_STATUS_TTL_MS = 30_000;

const r2StatusCache = new Map<string, R2StatusCacheEntry>();
let catalogSeedAttempted = false;

function isUuid(val: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(val || '').trim());
}

function resolveTeacherUuid(user: any): string {
  const candidates = [user?.uuid, user?.user_id, user?.id];
  for (const c of candidates) {
    const s = String(c || '').trim();
    if (isUuid(s)) return s;
  }
  return String(user?.uuid || user?.user_id || user?.id || 'teacher').trim();
}

export function isCatalogAdminRole(user: any): { allowed: boolean; isAdmin: boolean; role: string } {
  const role = String(user?.dbRole || user?.role || '')
    .trim()
    .toLowerCase();
  const isAdmin = ['admin', 'director', 'super_admin', 'owner', 'reception'].includes(role);
  const isTeacher =
    isAdmin ||
    role === 'teacher' ||
    role === 'main_teacher' ||
    role === 'support_teacher' ||
    role === 'head_teacher' ||
    role.includes('o‘qituvchi') ||
    role.includes("o'qituvchi");
  return { allowed: isTeacher, isAdmin, role };
}

function readCatalogStateFile(): CatalogPersistedState {
  const parsed = readLocalJsonStore<Partial<CatalogPersistedState> | null>(CATALOG_STATE_FILE, null);
  if (parsed && typeof parsed === 'object') {
    return {
      offsets: parsed.offsets && typeof parsed.offsets === 'object' ? parsed.offsets : {},
      customUnitsByBookId:
        parsed.customUnitsByBookId && typeof parsed.customUnitsByBookId === 'object'
          ? parsed.customUnitsByBookId
          : {},
      updatedAt: String(parsed.updatedAt || new Date().toISOString()),
    };
  }
  return { offsets: {}, customUnitsByBookId: {}, updatedAt: new Date().toISOString() };
}

function writeCatalogStateFile(state: CatalogPersistedState): void {
  writeLocalJsonStoreAtomic(CATALOG_STATE_FILE, state);
}

function upsertBookIntoRagLocalStore(bookRecord: Record<string, any>): void {
  const empty: any = {
    books: [],
    chunks: [],
    schedules: [],
    assignments: [],
    submissions: [],
    reviews: [],
    comments: [],
  };
  const raw = readLocalJsonStore<any>(RAG_LOCAL_STORE_PATH, null);
  const store = raw && typeof raw === 'object' ? { ...empty, ...raw } : empty;
  if (!Array.isArray(store.books)) store.books = [];
  const idx = store.books.findIndex(
    (b: any) =>
      b.id === bookRecord.id ||
      (b.group_id === bookRecord.group_id &&
        b.teacher_id === bookRecord.teacher_id &&
        (b.catalog_slug === bookRecord.catalog_slug || b.file_path === bookRecord.file_path))
  );
  if (idx >= 0) {
    store.books[idx] = { ...store.books[idx], ...bookRecord };
  } else {
    store.books.unshift(bookRecord);
  }
  writeLocalJsonStoreAtomic(RAG_LOCAL_STORE_PATH, store);
}

function updateOffsetInRagLocalStore(slug: string, pageOffset: number): void {
  const store = readLocalJsonStore<any>(RAG_LOCAL_STORE_PATH, null);
  if (!Array.isArray(store?.books)) return;
  let changed = false;
  for (const b of store.books) {
    if (b?.catalog_slug === slug || b?.analysis_json?.catalogSlug === slug) {
      b.page_offset = pageOffset;
      if (b.analysis_json && typeof b.analysis_json === 'object') {
        b.analysis_json.pageOffset = pageOffset;
      }
      changed = true;
    }
  }
  if (changed) {
    writeLocalJsonStoreAtomic(RAG_LOCAL_STORE_PATH, store);
  }
}

async function seedCatalogTablesIfNeeded(cfg: { url: string; serviceKey: string }): Promise<void> {
  if (catalogSeedAttempted) return;
  catalogSeedAttempted = true;
  try {
    const existing = await sbRest('GET', 'catalog_books?select=slug,page_offset&limit=50');
    if (!existing.ok) return;
    const existingMap = new Map<string, number>();
    if (Array.isArray(existing.data)) {
      for (const row of existing.data) {
        if (row?.slug) existingMap.set(String(row.slug), Number(row.page_offset || 0));
      }
    }
    for (const book of CATALOG_BOOKS) {
      if (!existingMap.has(book.slug)) {
        await sbRest('POST', 'catalog_books?on_conflict=slug', {
          slug: book.slug,
          order_index: book.orderIndex,
          title: book.title,
          short_title: book.shortTitle,
          series: book.series,
          level: book.level,
          category: book.category,
          book_role: book.bookRole,
          r2_key: book.r2Key,
          paired_slug: book.pairedSlug || null,
          paired_r2_key: book.pairedR2Key || null,
          page_offset: book.defaultPageOffset,
          cover_accent: book.coverAccent,
          description_uz: book.descriptionUz,
          total_printed_pages: book.totalPrintedPages,
          total_units: book.units.length,
          revisions_json: book.revisions,
        });
      }
      // Ensure units exist for this book
      const unitRows = book.units.map((u) => ({
        book_slug: book.slug,
        unit_number: u.unitNumber,
        code: u.code,
        title: u.title,
        page_start: u.pageStart,
        page_end: u.pageEnd,
        sb_page_start: u.sbPageStart ?? null,
        sb_page_end: u.sbPageEnd ?? null,
        wb_page_start: u.wbPageStart ?? null,
        wb_page_end: u.wbPageEnd ?? null,
        homework_text: u.homeworkText,
        sub_units_json: u.subUnits,
      }));
      if (unitRows.length > 0 && !existingMap.has(book.slug)) {
        await sbRest('POST', 'catalog_book_units?on_conflict=book_slug,unit_number', unitRows);
      }
    }
  } catch {
    // Non-fatal: catalog always works from shared/catalogBooksData.ts + local fallback state
  }
}

/**
 * Merges static CATALOG_BOOKS with any newly added rows in the `catalog_books` + `catalog_book_units`
 * database tables so new books added later appear automatically for teachers without a code redeploy.
 */
async function loadMergedCatalogBooks(
  cfg: { url: string; serviceKey: string }
): Promise<CatalogBookDefinition[]> {
  const bySlug = new Map<string, CatalogBookDefinition>();
  for (const b of CATALOG_BOOKS) {
    bySlug.set(b.slug, b);
  }
  try {
    const dbBooksRes = await sbRest(
      'GET',
      'catalog_books?select=*&order=order_index.asc&limit=100'
    );
    if (!dbBooksRes.ok || !Array.isArray(dbBooksRes.data)) {
      return Array.from(bySlug.values());
    }
    const extraDbRows = dbBooksRes.data.filter(
      (row: any) => row?.slug && !bySlug.has(String(row.slug).trim())
    );
    if (extraDbRows.length === 0) {
      return Array.from(bySlug.values());
    }

    const dbUnitsRes = await sbRest(
      'GET',
      'catalog_book_units?select=*&order=unit_number.asc&limit=2000'
    );
    const unitsBySlug = new Map<string, any[]>();
    if (dbUnitsRes.ok && Array.isArray(dbUnitsRes.data)) {
      for (const u of dbUnitsRes.data) {
        const s = String(u?.book_slug || '').trim();
        if (!s) continue;
        if (!unitsBySlug.has(s)) unitsBySlug.set(s, []);
        unitsBySlug.get(s)!.push(u);
      }
    }

    for (const row of extraDbRows) {
      const slug = String(row.slug).trim();
      const rawUnits = unitsBySlug.get(slug) || [];
      const fallbackTotal = Math.max(1, Number(row.total_units || 12));
      const units =
        rawUnits.length > 0
          ? rawUnits.map((u: any, idx: number) => {
              const uNum = Math.max(1, Number(u.unit_number || idx + 1));
              const pStart = Math.max(1, Number(u.page_start || 1));
              const pEnd = Math.max(pStart, Number(u.page_end || pStart));
              return {
                unitNumber: uNum,
                code: String(u.code || `Unit ${uNum}`),
                title: String(u.title || `Unit ${uNum}`),
                pageStart: pStart,
                pageEnd: pEnd,
                sbPageStart: u.sb_page_start != null ? Number(u.sb_page_start) : undefined,
                sbPageEnd: u.sb_page_end != null ? Number(u.sb_page_end) : undefined,
                wbPageStart: u.wb_page_start != null ? Number(u.wb_page_start) : undefined,
                wbPageEnd: u.wb_page_end != null ? Number(u.wb_page_end) : undefined,
                homeworkText: String(u.homework_text || ''),
                subUnits: Array.isArray(u.sub_units_json) ? u.sub_units_json : [],
              };
            })
          : Array.from({ length: fallbackTotal }, (_, idx) => ({
              unitNumber: idx + 1,
              code: `Unit ${idx + 1}`,
              title: `Unit ${idx + 1}`,
              pageStart: idx * 6 + 1,
              pageEnd: idx * 6 + 6,
              homeworkText: '',
              subUnits: [],
            }));

      const extraDef: CatalogBookDefinition = {
        slug,
        orderIndex: Number(row.order_index || bySlug.size + 1),
        title: String(row.title || slug),
        shortTitle: String(row.short_title || row.title || slug),
        series: String(row.series || 'Solutions') as CatalogBookDefinition['series'],
        level: String(row.level || 'Elementary'),
        category: (row.category || 'coursebook') as CatalogBookDefinition['category'],
        bookRole: (row.book_role || 'student_book') as CatalogBookDefinition['bookRole'],
        r2Key: String(row.r2_key || `catalog/${slug}.pdf`),
        pairedSlug: row.paired_slug ? String(row.paired_slug) : undefined,
        pairedR2Key: row.paired_r2_key ? String(row.paired_r2_key) : undefined,
        defaultPageOffset: clampCatalogPageOffset(row.page_offset ?? 0),
        coverAccent: String(row.cover_accent || '#4F46E5'),
        coverGradient: String(row.cover_gradient || 'from-indigo-600 to-blue-700'),
        descriptionUz: String(row.description_uz || ''),
        totalPrintedPages: Math.max(1, Number(row.total_printed_pages || 100)),
        units,
        revisions: Array.isArray(row.revisions_json) ? row.revisions_json : [],
      };
      bySlug.set(slug, extraDef);
    }
  } catch {
    // Fallback cleanly to built-in CATALOG_BOOKS
  }
  return Array.from(bySlug.values()).sort((a, b) => a.orderIndex - b.orderIndex);
}

async function resolveCatalogBookBySlug(
  cfg: { url: string; serviceKey: string },
  slug: string
): Promise<CatalogBookDefinition | null> {
  const staticBook = getCatalogBookBySlug(slug);
  if (staticBook) return staticBook;
  const all = await loadMergedCatalogBooks(cfg);
  return all.find((b) => b.slug === slug) || null;
}

async function loadOffsetsMap(cfg: { url: string; serviceKey: string }): Promise<Record<string, number>> {
  const local = readCatalogStateFile();
  const merged: Record<string, number> = { ...local.offsets };
  try {
    const res = await sbRest('GET', 'catalog_books?select=slug,page_offset&limit=100');
    if (res.ok && Array.isArray(res.data)) {
      for (const row of res.data) {
        if (row?.slug && Number.isFinite(Number(row.page_offset))) {
          merged[String(row.slug)] = clampCatalogPageOffset(row.page_offset);
        }
      }
    }
  } catch {
    // fallback to local offsets
  }
  return merged;
}

async function checkR2StatusForBook(
  book: CatalogBookDefinition,
  forceRefresh = false
): Promise<R2StatusCacheEntry> {
  const now = Date.now();
  const cached = r2StatusCache.get(book.r2Key);
  if (!forceRefresh && cached && now - cached.checkedAt < R2_STATUS_TTL_MS) {
    return cached;
  }
  if (!isR2Configured()) {
    const entry: R2StatusCacheEntry = {
      exists: false,
      sizeBytes: 0,
      contentType: '',
      checkedAt: now,
      errorCode: 'R2_NOT_CONFIGURED',
    };
    r2StatusCache.set(book.r2Key, entry);
    return entry;
  }
  const head = await headObjectInR2(book.r2Key);
  const entry: R2StatusCacheEntry = {
    exists: Boolean(head.exists),
    sizeBytes: Number(head.contentLength || 0),
    contentType: String(head.contentType || ''),
    checkedAt: now,
    errorCode: head.exists ? undefined : head.errorCode || 'NOT_FOUND',
  };
  r2StatusCache.set(book.r2Key, entry);
  return entry;
}

export function getCatalogBookOffsetSync(slug: string): number {
  const state = readCatalogStateFile();
  return clampCatalogPageOffset(state.offsets[slug] ?? 0);
}

export function registerCatalogBooksRoutes(app: Express, deps: CatalogRouteDeps): void {
  const jsonLimit = express.json({ limit: '512kb' });
  const rawPdfLimit = express.raw({ type: '*/*', limit: '105mb' });

  // --------------------------------------------------------------------------
  // 1. GET /api/catalog/books — All catalog books (static + DB) with RBAC-scoped R2 metadata
  // --------------------------------------------------------------------------
  app.get('/api/catalog/books', async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }

    const perm = isCatalogAdminRole(user);
    const forceRefresh =
      String(req.query.refresh || '') === '1' || String(req.query.refresh || '') === 'true';
    if (forceRefresh) {
      r2StatusCache.clear();
    }

    const cfg = deps.resolveSupabaseConfig();
    await seedCatalogTablesIfNeeded(cfg);
    const catalogBooks = await loadMergedCatalogBooks(cfg);

    const [offsets, statuses] = await Promise.all([
      loadOffsetsMap(cfg),
      Promise.all(catalogBooks.map((book) => checkR2StatusForBook(book, forceRefresh))),
    ]);

    const r2Configured = isR2Configured();
    const statusBySlug = new Map<string, R2StatusCacheEntry>();
    catalogBooks.forEach((b, idx) => statusBySlug.set(b.slug, statuses[idx]));

    const books = catalogBooks.map((book) => {
      const st = statusBySlug.get(book.slug);
      const pairedStatus = book.pairedSlug ? statusBySlug.get(book.pairedSlug) : null;
      const pageOffset = clampCatalogPageOffset(offsets[book.slug] ?? book.defaultPageOffset);
      const pairedPageOffset = book.pairedSlug
        ? clampCatalogPageOffset(offsets[book.pairedSlug] ?? 0)
        : 0;
      const basePayload = {
        ...book,
        totalUnits: book.units.length,
        totalRevisions: book.revisions.length,
        pageOffset,
        pairedPageOffset,
        r2Exists: Boolean(st?.exists),
        pairedR2Exists: Boolean(pairedStatus?.exists),
      };
      if (!perm.isAdmin) {
        return basePayload;
      }
      return {
        ...basePayload,
        r2Configured,
        r2SizeBytes: Number(st?.sizeBytes || 0),
        r2LastCheckedAt: st ? new Date(st.checkedAt).toISOString() : null,
        pairedR2SizeBytes: Number(pairedStatus?.sizeBytes || 0),
      };
    });

    const responseBody: Record<string, any> = {
      ok: true,
      canManageR2: perm.isAdmin,
      totalBooks: books.length,
      books,
    };
    if (perm.isAdmin) {
      responseBody.r2Configured = r2Configured;
      responseBody.readyCount = books.filter((b) => b.r2Exists).length;
    }

    res.json(responseBody);
  });

  // --------------------------------------------------------------------------
  // 2. GET /api/catalog/books/:slug — Single book full structure
  // --------------------------------------------------------------------------
  app.get('/api/catalog/books/:slug', async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    const perm = isCatalogAdminRole(user);
    const cfg = deps.resolveSupabaseConfig();
    const book = await resolveCatalogBookBySlug(cfg, String(req.params.slug || ''));
    if (!book) {
      res.status(404).json({ ok: false, error: 'Katalog kitobi topilmadi' });
      return;
    }
    const [offsets, st] = await Promise.all([
      loadOffsetsMap(cfg),
      checkR2StatusForBook(book, String(req.query.refresh || '') === '1'),
    ]);
    const pairedBook = getPairedCatalogBook(book.slug);
    const pairedStatus = pairedBook ? await checkR2StatusForBook(pairedBook, false) : null;
    const r2SignedUrl =
      st.exists && isR2Configured()
        ? await getR2PresignedUrl(book.r2Key, 3600).catch(() => null)
        : null;

    res.json({
      ok: true,
      canManageR2: perm.isAdmin,
      book: {
        ...book,
        totalUnits: book.units.length,
        totalRevisions: book.revisions.length,
        pageOffset: clampCatalogPageOffset(offsets[book.slug] ?? book.defaultPageOffset),
        pairedPageOffset: pairedBook
          ? clampCatalogPageOffset(offsets[pairedBook.slug] ?? pairedBook.defaultPageOffset)
          : 0,
        streamUrl: `/api/catalog/books/${encodeURIComponent(book.slug)}/pdf-stream`,
        ...(r2SignedUrl ? { r2SignedUrl } : {}),
        r2Exists: Boolean(st.exists),
        pairedR2Exists: Boolean(pairedStatus?.exists),
        ...(perm.isAdmin
          ? {
              r2Configured: isR2Configured(),
              r2SizeBytes: Number(st.sizeBytes || 0),
            }
          : {}),
      },
    });
  });

  // --------------------------------------------------------------------------
  // 2B. HEAD/GET /api/catalog/books/:slug/pdf-stream — Range-capable (206 Partial Content) PDF stream
  // --------------------------------------------------------------------------
  const handleCatalogPdfRangeStream = async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    const cfg = deps.resolveSupabaseConfig();
    const book = await resolveCatalogBookBySlug(cfg, String(req.params.slug || ''));
    if (!book) {
      res.status(404).json({ ok: false, error: 'Katalog kitobi topilmadi' });
      return;
    }

    const served = await streamPdfWithRangeSupport({
      req,
      res,
      bookId: book.slug,
      forceR2Key: book.r2Key,
      deps: {
        uploadsDir: path.resolve(process.cwd(), 'uploads'),
        resolveSupabaseConfig: deps.resolveSupabaseConfig,
        verifyBearerWithGo: deps.verifyBearerWithGo,
      },
    });

    if (!served && !res.headersSent) {
      res.status(404).json({
        ok: false,
        code: 'R2_PDF_NOT_UPLOADED',
        slug: book.slug,
        r2Key: book.r2Key,
        error: 'Ushbu katalog darsligining PDF fayli hali Cloudflare R2 omboriga yuklanmagan',
      });
    }
  };

  app.head('/api/catalog/books/:slug/pdf-stream', handleCatalogPdfRangeStream);
  app.get('/api/catalog/books/:slug/pdf-stream', handleCatalogPdfRangeStream);

  // --------------------------------------------------------------------------
  // 3. PATCH /api/catalog/books/:slug/offset — Admin-only printed-to-PDF offset calibration
  // --------------------------------------------------------------------------
  app.patch('/api/catalog/books/:slug/offset', jsonLimit, async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    const perm = isCatalogAdminRole(user);
    if (!perm.allowed) {
      res.status(403).json({ ok: false, error: "Faqat o'qituvchi, admin yoki direktor uchun ruxsat etilgan" });
      return;
    }
    const cfg = deps.resolveSupabaseConfig();
    const book = await resolveCatalogBookBySlug(cfg, String(req.params.slug || ''));
    if (!book) {
      res.status(404).json({ ok: false, error: 'Katalog kitobi topilmadi' });
      return;
    }
    const rawOffset = req.body?.pageOffset ?? req.body?.page_offset;
    if (rawOffset === undefined || !Number.isFinite(Number(rawOffset))) {
      res.status(400).json({ ok: false, error: 'pageOffset butun son bo‘lishi kerak (-100..200)' });
      return;
    }
    const pageOffset = clampCatalogPageOffset(rawOffset);

    // 1) Persist locally (always succeeds immediately)
    const state = readCatalogStateFile();
    state.offsets[book.slug] = pageOffset;
    state.updatedAt = new Date().toISOString();
    writeCatalogStateFile(state);
    updateOffsetInRagLocalStore(book.slug, pageOffset);

    // 2) Persist in PostgreSQL / Supabase
    await seedCatalogTablesIfNeeded(cfg);
    await Promise.allSettled([
      sbRest('PATCH', `catalog_books?slug=eq.${encodeURIComponent(book.slug)}`, {
        page_offset: pageOffset,
        updated_at: new Date().toISOString(),
      }),
      sbRest('PATCH', `library_books?catalog_slug=eq.${encodeURIComponent(book.slug)}`, {
        page_offset: pageOffset,
      }),
    ]);

    res.json({
      ok: true,
      slug: book.slug,
      pageOffset,
    });
  });

  // --------------------------------------------------------------------------
  // 4. POST /api/catalog/books/:slug/attach — Instant group attachment (<1s)
  // --------------------------------------------------------------------------
  app.post('/api/catalog/books/:slug/attach', jsonLimit, async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    const cfg = deps.resolveSupabaseConfig();
    const book = await resolveCatalogBookBySlug(cfg, String(req.params.slug || ''));
    if (!book) {
      res.status(404).json({ ok: false, error: 'Katalog kitobi topilmadi' });
      return;
    }
    const groupId = String(req.body?.groupId || '').trim();
    if (!groupId) {
      res.status(400).json({ ok: false, error: 'Guruh tanlanishi shart (groupId)' });
      return;
    }

    const teacherId = resolveTeacherUuid(user);
    const startingUnitRaw = Math.floor(Number(req.body?.startingUnit) || 1);
    const startingUnit = Math.max(1, Math.min(book.units.length, startingUnitRaw));
    await seedCatalogTablesIfNeeded(cfg);

    const offsets = await loadOffsetsMap(cfg);
    const pageOffset = clampCatalogPageOffset(offsets[book.slug] ?? book.defaultPageOffset);
    const pairedBook = getPairedCatalogBook(book.slug);
    const pairedPageOffset = pairedBook
      ? clampCatalogPageOffset(offsets[pairedBook.slug] ?? pairedBook.defaultPageOffset)
      : 0;
    const r2Status = await checkR2StatusForBook(book, false);

    const bookType =
      book.bookRole === 'workbook'
        ? 'workbook'
        : book.category === 'grammar' || book.category === 'practice'
          ? 'grammar_book'
          : 'main_textbook';

    // Resolve the group's real schedule & start_date so Unit counting starts from
    // the group's first effective lesson day — NEVER from an arbitrary non-lesson attachment day.
    let groupRowForSchedule: Record<string, any> | null = null;
    if (isUuid(teacherId)) {
      const grpLookupFilter = isUuid(groupId)
        ? `groups?group_id=eq.${encodeURIComponent(groupId)}&select=group_id,group_code,schedule_type,custom_days_list,start_date,lesson_start_time,lesson_duration_min,is_live_now&limit=1`
        : `groups?group_code=eq.${encodeURIComponent(groupId)}&main_teacher_id=eq.${encodeURIComponent(teacherId)}&select=group_id,group_code,schedule_type,custom_days_list,start_date,lesson_start_time,lesson_duration_min,is_live_now&limit=1`;
      const grpLookupRes = await sbRest('GET', grpLookupFilter).catch(() => null);
      if (grpLookupRes?.ok && Array.isArray(grpLookupRes.data) && grpLookupRes.data[0]) {
        groupRowForSchedule = grpLookupRes.data[0];
      }
    }
    const groupScheduleInput =
      Array.isArray(groupRowForSchedule?.custom_days_list) &&
      groupRowForSchedule.custom_days_list.length > 0
        ? groupRowForSchedule.custom_days_list
        : String(groupRowForSchedule?.schedule_type || 'odd');
    const firstLessonAnchor = resolveFirstEffectiveLessonDate({
      scheduleDays: groupScheduleInput,
      groupStartDateIso: groupRowForSchedule?.start_date
        ? String(groupRowForSchedule.start_date).slice(0, 10)
        : null,
      lessonTime: groupRowForSchedule?.lesson_start_time
        ? String(groupRowForSchedule.lesson_start_time)
        : null,
      lessonDurationMin: Number(groupRowForSchedule?.lesson_duration_min) || null,
      isLive: Boolean(groupRowForSchedule?.is_live_now),
    });

    const analysisJson = {
      source: 'central_catalog',
      catalogSlug: book.slug,
      pairedCatalogSlug: book.pairedSlug || null,
      pairedR2Key: book.pairedR2Key || null,
      pairedTitle: pairedBook?.title || null,
      pairedPageOffset,
      bookRole: book.bookRole,
      bookType,
      series: book.series,
      level: book.level,
      pageOffset,
      startingUnit,
      scheduleStartDateIso: firstLessonAnchor.dateIso,
      totalPages: book.totalPrintedPages,
      totalUnits: book.units.length,
      unitTitles: book.units.map((u) => `${u.code}: ${u.title}`),
      units: book.units,
      revisions: book.revisions,
    };

    // Check if this catalog book is already attached to this group by this teacher
    let bookId: string = crypto.randomUUID();
    let existingRow: any = null;
    if (isUuid(teacherId)) {
      const checkRes = await sbRest(
        'GET',
        `library_books?teacher_id=eq.${encodeURIComponent(teacherId)}&group_id=eq.${encodeURIComponent(groupId)}&limit=40`
      );
      if (checkRes.ok && Array.isArray(checkRes.data)) {
        existingRow = checkRes.data.find(
          (row: any) =>
            row?.catalog_slug === book.slug ||
            row?.analysis_json?.catalogSlug === book.slug ||
            row?.file_path === book.r2Key
        );
      }
    }

    const nowIso = new Date().toISOString();
    let savedRecord: Record<string, any> = {
      id: existingRow?.id || bookId,
      teacher_id: teacherId,
      group_id: groupId,
      is_center_book: false,
      title: book.title,
      file_path: book.r2Key,
      catalog_slug: book.slug,
      page_offset: pageOffset,
      starting_unit: startingUnit,
      total_units: book.units.length,
      total_lessons: book.units.length,
      status: 'ready',
      book_type: bookType,
      analysis_json: analysisJson,
      created_at: existingRow?.created_at || nowIso,
    };

    if (existingRow?.id) {
      bookId = String(existingRow.id);
      if (isUuid(teacherId)) {
        await sbRest('PATCH', `library_books?id=eq.${encodeURIComponent(bookId)}`, {
          title: book.title,
          file_path: book.r2Key,
          catalog_slug: book.slug,
          page_offset: pageOffset,
          total_units: book.units.length,
          total_lessons: book.units.length,
          status: 'ready',
          analysis_json: analysisJson,
        });
      }
    } else if (isUuid(teacherId)) {
      const insertRes = await sbRest('POST', 'library_books', {
        id: bookId,
        teacher_id: teacherId,
        group_id: groupId,
        is_center_book: false,
        title: book.title,
        file_path: book.r2Key,
        catalog_slug: book.slug,
        page_offset: pageOffset,
        total_units: book.units.length,
        total_lessons: book.units.length,
        status: 'ready',
        analysis_json: analysisJson,
      });
      if (insertRes.ok && Array.isArray(insertRes.data) && insertRes.data[0]?.id) {
        bookId = String(insertRes.data[0].id);
        savedRecord = { ...savedRecord, ...insertRes.data[0], id: bookId, starting_unit: startingUnit };
      }
    }

    // Seed real catalog unit kits in DB so Homework/Journal/Roadmap stay 100% synced
    const kits = buildCatalogUnitKits(bookId, book);
    if (isUuid(bookId)) {
      const dbKitRows = kits.map((k) => ({
        book_id: bookId,
        unit_number: k.unit_number,
        unit_title: k.unit_title,
        page_start: k.page_start,
        page_end: k.page_end,
        summary_uz: k.summary_uz,
        recommended_test_types: k.recommended_test_types,
        frozen_homework_json: k.frozen_homework_json,
        frozen_vocab_json: k.frozen_vocab_json,
      }));
      await sbRest('POST', 'book_unit_kits?on_conflict=book_id,unit_number', dbKitRows).catch(() => {});
    }

    // Mirror locally so offline/fallback GET /api/library/books sees it immediately
    upsertBookIntoRagLocalStore(savedRecord);

    // Persist chosen startingUnit as the group's authoritative current_unit (fixed argument order!)
    const completedUnits = Array.from(
      { length: Math.max(0, startingUnit - 1) },
      (_, idx) => idx + 1
    );
    let savedProgress: any = null;
    try {
      savedProgress = await upsertGroupUnitProgress(cfg, teacherId, {
        groupId,
        bookId,
        bookTitle: book.title,
        currentUnit: startingUnit,
        completedUnits,
        totalUnits: book.units.length,
        mergedUnits: [],
      });
    } catch (err) {
      console.error('[CatalogAttach] upsertGroupUnitProgress failed:', err);
      res.status(500).json({
        ok: false,
        error: "Boshlang'ich Unit holatini saqlab bo'lmadi, qayta urinib ko'ring",
      });
      return;
    }

    // Also keep groups.current_unit_code in sync so Home/Journal/Notifications match immediately
    if (isUuid(teacherId)) {
      const groupFilter = isUuid(groupId)
        ? `groups?group_id=eq.${encodeURIComponent(groupId)}&main_teacher_id=eq.${encodeURIComponent(teacherId)}`
        : `groups?group_code=eq.${encodeURIComponent(groupId)}&main_teacher_id=eq.${encodeURIComponent(teacherId)}`;
      await sbRest('PATCH', groupFilter, {
        current_unit_code: `Unit ${startingUnit}`,
      }).catch(() => {});
    }

    // Auto-generate homework assignment for the attached book's starting Unit and assign to all group students
    const startUnitDef =
      book.units.find((u) => u.unitNumber === startingUnit) || book.units[0] || null;
    const startUnitKit =
      Array.isArray(kits)
        ? kits.find((k: any) => Number(k?.unitNumber || k?.unit_number) === startingUnit) || null
        : null;
    const autoHomework = await ensureAutoHomeworkForGroupUnit(cfg, {
      teacherId,
      groupId,
      bookId: String(savedRecord?.id || ''),
      bookSlug: book.slug,
      bookTitle: book.title,
      unitNumber: startingUnit,
      unitTitle: startUnitDef?.title || `Unit ${startingUnit}`,
      homeworkText: startUnitDef?.homeworkText || '',
      firstLessonDateIso: firstLessonAnchor.dateIso,
      unitKit: startUnitKit,
    }).catch(() => null);

    res.json({
      ok: true,
      reused: Boolean(existingRow),
      book: {
        ...savedRecord,
        catalogSlug: book.slug,
        pairedCatalogSlug: book.pairedSlug || undefined,
        pageOffset,
        pairedPageOffset,
        startingUnit,
        starting_unit: startingUnit,
        startDateIso: firstLessonAnchor.dateIso,
        bookType,
        r2Exists: Boolean(r2Status.exists),
        unitTitles: analysisJson.unitTitles,
      },
      kits,
      startingUnit,
      firstLessonDateIso: firstLessonAnchor.dateIso,
      firstLessonDisplayDate: firstLessonAnchor.displayDate,
      progress: savedProgress,
      autoHomework,
    });
  });

  // --------------------------------------------------------------------------
  // 5. POST /api/catalog/books/:slug/presign-upload — Admin-only R2 presign
  // --------------------------------------------------------------------------
  app.post('/api/catalog/books/:slug/presign-upload', jsonLimit, async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    const perm = isCatalogAdminRole(user);
    if (!perm.isAdmin) {
      res.status(403).json({ ok: false, error: 'Faqat admin/direktor katalog fayllarini yuklashi mumkin' });
      return;
    }
    const cfg = deps.resolveSupabaseConfig();
    const book = await resolveCatalogBookBySlug(cfg, String(req.params.slug || ''));
    if (!book) {
      res.status(404).json({ ok: false, error: 'Katalog kitobi topilmadi' });
      return;
    }

    const signed = await createR2PresignedPutUrlForCatalogKey({
      r2Key: book.r2Key,
      contentType: 'application/pdf',
      expiresInSeconds: 900,
    });
    if (!signed.ok) {
      res.status(signed.httpStatus || 500).json(signed);
      return;
    }
    res.json({
      ok: true,
      slug: book.slug,
      r2Key: book.r2Key,
      uploadUrl: signed.uploadUrl,
      contentType: signed.contentType,
      expiresIn: signed.expiresIn,
    });
  });

  // --------------------------------------------------------------------------
  // 6. POST /api/catalog/books/:slug/upload-pdf — Admin-only binary PDF upload to R2
  // --------------------------------------------------------------------------
  app.post('/api/catalog/books/:slug/upload-pdf', rawPdfLimit, async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    const perm = isCatalogAdminRole(user);
    if (!perm.isAdmin) {
      res.status(403).json({ ok: false, error: 'Faqat admin/direktor katalog PDF faylini yuklashi mumkin' });
      return;
    }
    const cfg = deps.resolveSupabaseConfig();
    const book = await resolveCatalogBookBySlug(cfg, String(req.params.slug || ''));
    if (!book) {
      res.status(404).json({ ok: false, error: 'Katalog kitobi topilmadi' });
      return;
    }

    const bodyBuf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    const validatedPdf = validateUploadedBuffer({
      buffer: bodyBuf,
      fileName: `${book.slug}.pdf`,
      mimeType: 'application/pdf',
      maxBytes: MAX_CATALOG_PDF_BYTES,
      allowedCategories: ['pdf'],
    });
    if (!validatedPdf.ok) {
      res.status(validatedPdf.httpStatus).json({
        ok: false,
        code: validatedPdf.code,
        error: validatedPdf.httpStatus === 413 ? validatedPdf.error : 'Faqat haqiqiy PDF (.pdf) faylini yuklash mumkin',
      });
      return;
    }

    const uploaded = await uploadExactCatalogKeyToR2Detailed({
      r2Key: book.r2Key,
      buffer: bodyBuf,
      contentType: 'application/pdf',
    });
    if (!uploaded.ok) {
      res.status(uploaded.httpStatus || 500).json(uploaded);
      return;
    }

    // Refresh HeadObject status immediately
    const head = await checkR2StatusForBook(book, true);
    res.json({
      ok: true,
      slug: book.slug,
      r2Key: book.r2Key,
      r2Exists: head.exists || true,
      r2SizeBytes: head.sizeBytes || bodyBuf.length,
      r2LastCheckedAt: new Date().toISOString(),
    });
  });

  // --------------------------------------------------------------------------
  // 7. GET & PUT /api/books/:bookId/units — Load & Save Unit Structure (book_units + book_unit_kits)
  // --------------------------------------------------------------------------
  app.get('/api/books/:bookId/units', async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }

    const rawBookId = String(req.params.bookId || '').trim();
    if (!rawBookId || rawBookId.length > 140) {
      res.status(400).json({ ok: false, error: 'Noto‘g‘ri kitob identifikatori' });
      return;
    }

    const cfg = deps.resolveSupabaseConfig();

    // 1) Check built-in/DB catalog slug first -> always 100% ready immediately
    const catalogBook = await resolveCatalogBookBySlug(cfg, rawBookId);
    if (catalogBook) {
      const offsets = await loadOffsetsMap(cfg);
      const pageOffset = clampCatalogPageOffset(
        offsets[catalogBook.slug] ?? catalogBook.defaultPageOffset
      );
      res.json({
        ok: true,
        bookId: catalogBook.slug,
        source: 'catalog',
        pageOffset,
        units: catalogBook.units.map((u) => ({
          unitNumber: u.unitNumber,
          label: u.code || `Unit ${u.unitNumber}`,
          title: u.title,
          pageStart: u.pageStart,
          pageEnd: u.pageEnd,
          homeworkText: u.homeworkText || '',
          subUnits: Array.isArray(u.subUnits) ? u.subUnits : [],
        })),
        revisions: catalogBook.revisions || [],
      });
      return;
    }

    // 2) Check Supabase book_units & book_unit_kits
    if (isUuid(rawBookId) && (__bisHasDb() || (cfg.url && cfg.serviceKey))) {
      const [buRes, kitRes] = await Promise.all([
        sbRest(
          'GET',
          `book_units?book_id=eq.${encodeURIComponent(rawBookId)}&order=unit_number.asc&limit=80`
        ),
        sbRest(
          'GET',
          `book_unit_kits?book_id=eq.${encodeURIComponent(rawBookId)}&order=unit_number.asc&limit=80`
        ),
      ]);

      const buRows = buRes.ok && Array.isArray(buRes.data) ? buRes.data : [];
      const kitRows = kitRes.ok && Array.isArray(kitRes.data) ? kitRes.data : [];

      if (buRows.length > 0 || kitRows.length > 0) {
        const primaryRows = buRows.length >= kitRows.length ? buRows : kitRows;
        const units = primaryRows.map((row: any, idx: number) => ({
          unitNumber: Number(row.unit_number) || idx + 1,
          label: String(row.unit_label || `Unit ${Number(row.unit_number) || idx + 1}`),
          title: String(row.title || row.unit_title || `Unit ${idx + 1}`),
          pageStart: Math.max(1, Number(row.page_start) || 1),
          pageEnd: Math.max(1, Number(row.page_end) || Number(row.page_start) || 1),
          topicSummary: String(row.topic_summary || row.summary_uz || ''),
        }));
        res.json({
          ok: true,
          bookId: rawBookId,
          source: buRows.length >= kitRows.length ? 'book_units' : 'book_unit_kits',
          pageOffset: 0,
          units,
        });
        return;
      }
    }

    // 3) Local persisted custom units store / local RAG fallback store
    const state = readCatalogStateFile();
    const localCustom = state.customUnitsByBookId?.[rawBookId];
    if (Array.isArray(localCustom) && localCustom.length > 0) {
      res.json({
        ok: true,
        bookId: rawBookId,
        source: 'local_custom',
        pageOffset: 0,
        units: localCustom,
      });
      return;
    }

    const ragStore = readLocalJsonStore<any>(RAG_LOCAL_STORE_PATH, null);
    const localBook = Array.isArray(ragStore?.books)
      ? ragStore.books.find((b: any) => String(b?.id || '') === rawBookId)
      : null;
    const localUnits = Array.isArray(localBook?.analysis_json?.units)
      ? localBook.analysis_json.units
      : [];

    res.json({
      ok: true,
      bookId: rawBookId,
      source: localUnits.length > 0 ? 'local_rag' : 'empty',
      pageOffset: Number(localBook?.page_offset || 0) || 0,
      units: localUnits.map((u: any, idx: number) => ({
        unitNumber: Number(u.unitNumber ?? u.unit_number) || idx + 1,
        label: String(u.label || u.code || `Unit ${idx + 1}`),
        title: String(u.title || u.unit_title || `Unit ${idx + 1}`),
        pageStart: Math.max(1, Number(u.pageStart ?? u.page_start) || 1),
        pageEnd: Math.max(1, Number(u.pageEnd ?? u.page_end) || 1),
        topicSummary: String(u.topicSummary || u.summary_uz || ''),
      })),
    });
  });

  app.put('/api/books/:bookId/units', jsonLimit, async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    if (!isCatalogAdminRole(user).allowed) {
      res.status(403).json({ ok: false, error: "Kitob mavzularini faqat ustoz yoki admin tahrirlashi mumkin." });
      return;
    }

    const rawBookId = String(req.params.bookId || '').trim();
    if (!rawBookId || rawBookId.length > 140) {
      res.status(400).json({ ok: false, error: 'Noto‘g‘ri kitob identifikatori' });
      return;
    }

    const totalPages = Math.max(1, Math.floor(Number(req.body?.totalPages) || 5000));
    const normalized = normalizeManualUnits(req.body?.units, totalPages);
    if (normalized.length === 0) {
      res.status(400).json({
        ok: false,
        error: 'Kamida 1 ta to‘g‘ri Unit (boshlanish va tugash beti bilan) kiriting',
      });
      return;
    }

    const cfg = deps.resolveSupabaseConfig();
    const persistedTables: string[] = [];

    // 1) Persist to BOTH `book_units` and `book_unit_kits` in Supabase / PostgreSQL
    if (isUuid(rawBookId) && (__bisHasDb() || (cfg.url && cfg.serviceKey))) {
      const bookUnitsRows = normalized.map((u) => ({
        book_id: rawBookId,
        unit_number: u.unitNumber,
        unit_label: u.label,
        title: u.title,
        page_start: u.pageStart,
        page_end: u.pageEnd,
        topic_summary: u.topicSummary || `${u.title} (${u.pageStart}–${u.pageEnd}-bet)`,
      }));

      const kitRows = normalized.map((u) => ({
        book_id: rawBookId,
        unit_number: u.unitNumber,
        unit_title: u.title,
        page_start: u.pageStart,
        page_end: u.pageEnd,
        summary_uz: u.topicSummary || `${u.title} (${u.pageStart}–${u.pageEnd}-bet)`,
        recommended_test_types: ['quiz', 'fill_blank'],
        frozen_homework_json: {},
        frozen_vocab_json: [],
      }));

      // Remove stale trailing unit numbers cleanly before upserting
      await Promise.allSettled([
        sbRest(
          'DELETE',
          `book_units?book_id=eq.${encodeURIComponent(rawBookId)}&unit_number=gt.${normalized.length}`,
          undefined,
          'return=minimal'
        ),
        sbRest(
          'DELETE',
          `book_unit_kits?book_id=eq.${encodeURIComponent(rawBookId)}&unit_number=gt.${normalized.length}`,
          undefined,
          'return=minimal'
        ),
      ]);

      const [buSave, kitSave] = await Promise.all([
        sbRest('POST', 'book_units?on_conflict=book_id,unit_number', bookUnitsRows),
        sbRest('POST', 'book_unit_kits?on_conflict=book_id,unit_number', kitRows),
      ]);
      if (buSave.ok) persistedTables.push('book_units');
      if (kitSave.ok) persistedTables.push('book_unit_kits');

      await sbRest('PATCH', `library_books?id=eq.${encodeURIComponent(rawBookId)}`, {
        total_units: normalized.length,
        total_lessons: normalized.length,
      }).catch(() => {});
    }

    // 2) Always mirror to local catalog state & RAG local store for offline/fallback durability
    const state = readCatalogStateFile();
    state.customUnitsByBookId = {
      ...(state.customUnitsByBookId || {}),
      [rawBookId]: normalized,
    };
    state.updatedAt = new Date().toISOString();
    writeCatalogStateFile(state);
    persistedTables.push('local_store');

    const ragRaw = readLocalJsonStore<any>(RAG_LOCAL_STORE_PATH, null);
    if (ragRaw && Array.isArray(ragRaw.books)) {
      let touched = false;
      for (const b of ragRaw.books) {
        if (String(b?.id || '') === rawBookId) {
          b.total_units = normalized.length;
          b.total_lessons = normalized.length;
          b.analysis_json = {
            ...(b.analysis_json && typeof b.analysis_json === 'object' ? b.analysis_json : {}),
            totalUnits: normalized.length,
            unitTitles: normalized.map((u) => u.title),
            units: normalized,
          };
          touched = true;
        }
      }
      if (touched) {
        writeLocalJsonStoreAtomic(RAG_LOCAL_STORE_PATH, ragRaw);
      }
    }

    res.json({
      ok: true,
      bookId: rawBookId,
      totalUnits: normalized.length,
      persistedTables,
      units: normalized,
    });
  });
}
