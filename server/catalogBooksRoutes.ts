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
  headObjectInR2,
  isR2Configured,
  uploadExactCatalogKeyToR2Detailed,
} from './r2Storage.ts';
import { sbRest } from './supabaseFallbackHelpers.ts';
import { upsertGroupUnitProgress } from './teacherMemory.ts';

export interface CatalogRouteDeps {
  resolveSupabaseConfig: () => { url: string; serviceKey: string };
  verifyBearerWithGo: (authHeader: string) => Promise<any | null>;
}

interface CatalogPersistedState {
  offsets: Record<string, number>;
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

function isCatalogAdminOrTeacher(user: any): { allowed: boolean; isAdmin: boolean; role: string } {
  const role = String(user?.dbRole || user?.role || 'teacher')
    .trim()
    .toLowerCase();
  const isAdmin = ['admin', 'director', 'super_admin', 'owner', 'head_teacher'].includes(role);
  const isTeacher = isAdmin || role === 'teacher' || role.includes('o‘qituvchi') || role.includes("o'qituvchi");
  return { allowed: isTeacher, isAdmin, role };
}

function readCatalogStateFile(): CatalogPersistedState {
  try {
    if (fs.existsSync(CATALOG_STATE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(CATALOG_STATE_FILE, 'utf8'));
      return {
        offsets: parsed && typeof parsed.offsets === 'object' ? parsed.offsets : {},
        updatedAt: String(parsed?.updatedAt || new Date().toISOString()),
      };
    }
  } catch {
    // ignore corrupt fallback file
  }
  return { offsets: {}, updatedAt: new Date().toISOString() };
}

function writeCatalogStateFile(state: CatalogPersistedState): void {
  try {
    fs.writeFileSync(CATALOG_STATE_FILE, JSON.stringify(state, null, 2), 'utf8');
  } catch {
    // ignore disk write errors in read-only runtimes
  }
}

function upsertBookIntoRagLocalStore(bookRecord: Record<string, any>): void {
  try {
    let store: any = {
      books: [],
      chunks: [],
      schedules: [],
      assignments: [],
      submissions: [],
      reviews: [],
      comments: [],
    };
    if (fs.existsSync(RAG_LOCAL_STORE_PATH)) {
      const raw = JSON.parse(fs.readFileSync(RAG_LOCAL_STORE_PATH, 'utf8'));
      store = { ...store, ...(raw || {}) };
      if (!Array.isArray(store.books)) store.books = [];
    }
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
    fs.writeFileSync(RAG_LOCAL_STORE_PATH, JSON.stringify(store, null, 2), 'utf8');
  } catch {
    // non-fatal local mirror
  }
}

function updateOffsetInRagLocalStore(slug: string, pageOffset: number): void {
  try {
    if (!fs.existsSync(RAG_LOCAL_STORE_PATH)) return;
    const store = JSON.parse(fs.readFileSync(RAG_LOCAL_STORE_PATH, 'utf8'));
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
      fs.writeFileSync(RAG_LOCAL_STORE_PATH, JSON.stringify(store, null, 2), 'utf8');
    }
  } catch {
    // ignore
  }
}

async function seedCatalogTablesIfNeeded(cfg: { url: string; serviceKey: string }): Promise<void> {
  if (catalogSeedAttempted) return;
  catalogSeedAttempted = true;
  try {
    const existing = await sbRest(cfg, 'GET', 'catalog_books?select=slug,page_offset&limit=20');
    if (!existing.ok) return;
    const existingMap = new Map<string, number>();
    if (Array.isArray(existing.data)) {
      for (const row of existing.data) {
        if (row?.slug) existingMap.set(String(row.slug), Number(row.page_offset || 0));
      }
    }
    for (const book of CATALOG_BOOKS) {
      if (!existingMap.has(book.slug)) {
        await sbRest(cfg, 'POST', 'catalog_books?on_conflict=slug', {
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
        await sbRest(cfg, 'POST', 'catalog_book_units?on_conflict=book_slug,unit_number', unitRows);
      }
    }
  } catch {
    // Non-fatal: catalog always works from shared/catalogBooksData.ts + local fallback state
  }
}

async function loadOffsetsMap(cfg: { url: string; serviceKey: string }): Promise<Record<string, number>> {
  const local = readCatalogStateFile();
  const merged: Record<string, number> = { ...local.offsets };
  try {
    const res = await sbRest(cfg, 'GET', 'catalog_books?select=slug,page_offset&limit=30');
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
  // 1. GET /api/catalog/books — All 10 books with live R2 status & page_offset
  // --------------------------------------------------------------------------
  app.get('/api/catalog/books', async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }

    const forceRefresh = String(req.query.refresh || '') === '1' || String(req.query.refresh || '') === 'true';
    const cfg = deps.resolveSupabaseConfig();
    await seedCatalogTablesIfNeeded(cfg);

    const [offsets, statuses] = await Promise.all([
      loadOffsetsMap(cfg),
      Promise.all(CATALOG_BOOKS.map((book) => checkR2StatusForBook(book, forceRefresh))),
    ]);

    const r2Configured = isR2Configured();
    const statusBySlug = new Map<string, R2StatusCacheEntry>();
    CATALOG_BOOKS.forEach((b, idx) => statusBySlug.set(b.slug, statuses[idx]));

    const books = CATALOG_BOOKS.map((book) => {
      const st = statusBySlug.get(book.slug);
      const pairedStatus = book.pairedSlug ? statusBySlug.get(book.pairedSlug) : null;
      const pageOffset = clampCatalogPageOffset(offsets[book.slug] ?? book.defaultPageOffset);
      const pairedPageOffset = book.pairedSlug
        ? clampCatalogPageOffset(offsets[book.pairedSlug] ?? 0)
        : 0;
      return {
        ...book,
        totalUnits: book.units.length,
        totalRevisions: book.revisions.length,
        pageOffset,
        pairedPageOffset,
        r2Configured,
        r2Exists: Boolean(st?.exists),
        r2SizeBytes: Number(st?.sizeBytes || 0),
        r2LastCheckedAt: st ? new Date(st.checkedAt).toISOString() : null,
        pairedR2Exists: Boolean(pairedStatus?.exists),
        pairedR2SizeBytes: Number(pairedStatus?.sizeBytes || 0),
      };
    });

    const readyCount = books.filter((b) => b.r2Exists).length;
    res.json({
      ok: true,
      r2Configured,
      totalBooks: books.length,
      readyCount,
      books,
    });
  });

  // --------------------------------------------------------------------------
  // 2. GET /api/catalog/books/:slug — Single book full structure + R2 status
  // --------------------------------------------------------------------------
  app.get('/api/catalog/books/:slug', async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    const book = getCatalogBookBySlug(req.params.slug);
    if (!book) {
      res.status(404).json({ ok: false, error: 'Katalog kitobi topilmadi' });
      return;
    }
    const cfg = deps.resolveSupabaseConfig();
    const [offsets, st] = await Promise.all([
      loadOffsetsMap(cfg),
      checkR2StatusForBook(book, String(req.query.refresh || '') === '1'),
    ]);
    const pairedBook = getPairedCatalogBook(book.slug);
    const pairedStatus = pairedBook ? await checkR2StatusForBook(pairedBook, false) : null;

    res.json({
      ok: true,
      book: {
        ...book,
        totalUnits: book.units.length,
        totalRevisions: book.revisions.length,
        pageOffset: clampCatalogPageOffset(offsets[book.slug] ?? book.defaultPageOffset),
        pairedPageOffset: pairedBook
          ? clampCatalogPageOffset(offsets[pairedBook.slug] ?? pairedBook.defaultPageOffset)
          : 0,
        r2Configured: isR2Configured(),
        r2Exists: Boolean(st.exists),
        r2SizeBytes: Number(st.sizeBytes || 0),
        pairedR2Exists: Boolean(pairedStatus?.exists),
      },
    });
  });

  // --------------------------------------------------------------------------
  // 3. PATCH /api/catalog/books/:slug/offset — Calibrate printed-to-PDF offset
  // --------------------------------------------------------------------------
  app.patch('/api/catalog/books/:slug/offset', jsonLimit, async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    const book = getCatalogBookBySlug(req.params.slug);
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
    const cfg = deps.resolveSupabaseConfig();
    await seedCatalogTablesIfNeeded(cfg);
    await Promise.allSettled([
      sbRest(cfg, 'PATCH', `catalog_books?slug=eq.${encodeURIComponent(book.slug)}`, {
        page_offset: pageOffset,
        updated_at: new Date().toISOString(),
      }),
      sbRest(cfg, 'PATCH', `library_books?catalog_slug=eq.${encodeURIComponent(book.slug)}`, {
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
    const book = getCatalogBookBySlug(req.params.slug);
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
    const cfg = deps.resolveSupabaseConfig();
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
      totalPages: book.totalPrintedPages,
      totalUnits: book.units.length,
      unitTitles: book.units.map((u) => `${u.code}: ${u.title}`),
      units: book.units,
      revisions: book.revisions,
    };

    // Check if this catalog book is already attached to this group by this teacher
    let bookId = crypto.randomUUID();
    let existingRow: any = null;
    if (isUuid(teacherId)) {
      const checkRes = await sbRest(
        cfg,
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
        await sbRest(cfg, 'PATCH', `library_books?id=eq.${encodeURIComponent(bookId)}`, {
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
      const insertRes = await sbRest(cfg, 'POST', 'library_books', {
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
        savedRecord = { ...savedRecord, ...insertRes.data[0], id: bookId };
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
      await sbRest(cfg, 'POST', 'book_unit_kits?on_conflict=book_id,unit_number', dbKitRows).catch(() => {});
    }

    // Mirror locally so offline/fallback GET /api/library/books sees it immediately
    upsertBookIntoRagLocalStore(savedRecord);

    // Update group unit progress to the chosen startingUnit
    try {
      await upsertGroupUnitProgress(
        {
          teacherId,
          groupId,
          bookId,
          bookTitle: book.title,
          currentUnit: startingUnit,
          totalUnits: book.units.length,
          mergedUnits: [],
        },
        cfg
      );
    } catch {
      // non-fatal
    }

    res.json({
      ok: true,
      reused: Boolean(existingRow),
      book: {
        ...savedRecord,
        catalogSlug: book.slug,
        pairedCatalogSlug: book.pairedSlug || undefined,
        pageOffset,
        pairedPageOffset,
        bookType,
        r2Exists: Boolean(r2Status.exists),
        r2SizeBytes: Number(r2Status.sizeBytes || 0),
        unitTitles: analysisJson.unitTitles,
      },
      kits,
      startingUnit,
    });
  });

  // --------------------------------------------------------------------------
  // 5. POST /api/catalog/books/:slug/presign-upload — Exact 10-key R2 presign
  // --------------------------------------------------------------------------
  app.post('/api/catalog/books/:slug/presign-upload', jsonLimit, async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    const perm = isCatalogAdminOrTeacher(user);
    if (!perm.allowed) {
      res.status(403).json({ ok: false, error: 'Katalog fayllarini yuklash uchun ruxsat yo‘q' });
      return;
    }
    const book = getCatalogBookBySlug(req.params.slug);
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
  // 6. POST /api/catalog/books/:slug/upload-pdf — Direct binary PDF upload to R2
  // --------------------------------------------------------------------------
  app.post('/api/catalog/books/:slug/upload-pdf', rawPdfLimit, async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    const perm = isCatalogAdminOrTeacher(user);
    if (!perm.allowed) {
      res.status(403).json({ ok: false, error: 'Katalog PDF faylini yuklash huquqi yo‘q' });
      return;
    }
    const book = getCatalogBookBySlug(req.params.slug);
    if (!book) {
      res.status(404).json({ ok: false, error: 'Katalog kitobi topilmadi' });
      return;
    }

    const bodyBuf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (bodyBuf.length === 0) {
      res.status(400).json({ ok: false, error: 'PDF fayl bo‘sh keldi' });
      return;
    }
    if (bodyBuf.length > MAX_CATALOG_PDF_BYTES) {
      res.status(413).json({ ok: false, error: 'PDF fayl hajmi 100 MB dan oshmasligi kerak' });
      return;
    }
    // Validate PDF magic header (%PDF-)
    const headerAscii = bodyBuf.subarray(0, 8).toString('ascii');
    if (!headerAscii.startsWith('%PDF-')) {
      res.status(400).json({ ok: false, error: 'Faqat haqiqiy PDF (.pdf) faylini yuklash mumkin' });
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
}
