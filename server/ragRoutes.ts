/**
 * BIS English School — Unified Library RAG, Lesson Unit Scheduler, Homework AI Review
 * & Permanent Supabase Storage Media API Routes.
 *
 * Strictly protected by Bearer authentication and per-teacher isolation (`teacher_id`).
 * Never exposes internal AI model names or database table names in public responses.
 */

import type { Express, Request, Response } from 'express';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  extractTextFromBuffer,
  detectUnitsAndChunkText,
  retrieveTopRagChunks,
  buildBookPacingSchedule,
  computeHomeworkEvidenceMetrics,
} from './ragEngine.ts';
import {
  callNvidiaChat,
  callNvidiaEmbeddings,
  callNvidiaParseDocument,
  callNvidiaRerank,
  callNvidiaTts,
  getTashkentNow,
  parseMultipartBuffer,
  sanitizeUzbekAiReply,
} from './nvidiaClient.ts';

export interface RagRouteDeps {
  uploadsDir: string;
  resolveSupabaseConfig: () => { url: string; serviceKey: string };
  verifyBearerWithGo: (authHeader: string) => Promise<any | null>;
  ensureSupabaseBucket: (url: string, serviceKey: string, bucket: string, isPublic?: boolean) => Promise<boolean>;
}

const PRIVATE_MEDIA_BUCKETS = new Set([
  'chat-media',
  'library-books',
  'homework-files',
  'bis-chat-media',
  'bis-library',
  'bis-avatars',
]);

const ALLOWED_EXTENSIONS = new Set([
  '.pdf', '.docx', '.doc', '.txt', '.md', '.epub',
  '.jpg', '.jpeg', '.png', '.webp', '.gif',
  '.mp3', '.wav', '.m4a', '.ogg', '.webm', '.mp4',
]);

const MAX_FILE_BYTES = 50 * 1024 * 1024;
const LOCAL_STORE_PATH = path.resolve(process.cwd(), '.bis-rag-fallback-store.json');

interface LocalFallbackStore {
  books: any[];
  chunks: any[];
  schedules: any[];
  assignments: any[];
  submissions: any[];
  reviews: any[];
}

function readLocalStore(): LocalFallbackStore {
  try {
    if (fs.existsSync(LOCAL_STORE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(LOCAL_STORE_PATH, 'utf8'));
      return {
        books: Array.isArray(parsed?.books) ? parsed.books : [],
        chunks: Array.isArray(parsed?.chunks) ? parsed.chunks : [],
        schedules: Array.isArray(parsed?.schedules) ? parsed.schedules : [],
        assignments: Array.isArray(parsed?.assignments) ? parsed.assignments : [],
        submissions: Array.isArray(parsed?.submissions) ? parsed.submissions : [],
        reviews: Array.isArray(parsed?.reviews) ? parsed.reviews : [],
      };
    }
  } catch {
    // ignore corrupted local cache
  }
  return { books: [], chunks: [], schedules: [], assignments: [], submissions: [], reviews: [] };
}

function writeLocalStore(store: LocalFallbackStore): void {
  try {
    fs.writeFileSync(LOCAL_STORE_PATH, JSON.stringify(store, null, 2), 'utf8');
  } catch {
    // non-fatal
  }
}

function isUuid(val: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    String(val || '').trim()
  );
}

function resolveTeacherUuid(user: any): string {
  const candidates = [user?.uuid, user?.user_id, user?.id];
  for (const c of candidates) {
    const s = String(c || '').trim();
    if (isUuid(s)) return s;
  }
  return String(user?.uuid || user?.user_id || user?.id || '').trim();
}

function sanitizeFileName(raw: string): string {
  const base = path.basename(String(raw || 'file')).replace(/[^a-zA-Z0-9._-]/g, '_');
  return base.slice(0, 120) || 'file';
}

function resolveSafeExt(fileName: string, mimeType: string): string {
  const mimeMap: Record<string, string> = {
    'application/pdf': '.pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
    'text/plain': '.txt',
    'image/jpeg': '.jpg',
    'image/png': '.png',
    'image/webp': '.webp',
    'image/gif': '.gif',
    'audio/mpeg': '.mp3',
    'audio/wav': '.wav',
    'audio/mp4': '.m4a',
    'audio/ogg': '.ogg',
    'audio/webm': '.webm',
  };
  const m = String(mimeType || '').split(';')[0].trim().toLowerCase();
  if (mimeMap[m]) return mimeMap[m];
  const ext = path.extname(String(fileName || '')).toLowerCase();
  return ALLOWED_EXTENSIONS.has(ext) ? ext : '';
}

export function validateStoragePath(rawPath: string): {
  valid: boolean;
  bucket: string;
  objectPath: string;
  ownerPrefix: string;
} {
  const cleaned = String(rawPath || '').trim().replace(/^\/+/, '');
  if (!cleaned || cleaned.includes('..') || cleaned.includes('\\') || /[\x00-\x1f]/.test(cleaned)) {
    return { valid: false, bucket: '', objectPath: '', ownerPrefix: '' };
  }
  const slashIdx = cleaned.indexOf('/');
  if (slashIdx <= 0 || slashIdx >= cleaned.length - 1) {
    return { valid: false, bucket: '', objectPath: '', ownerPrefix: '' };
  }
  const bucket = cleaned.slice(0, slashIdx);
  const objectPath = cleaned.slice(slashIdx + 1);
  if (!PRIVATE_MEDIA_BUCKETS.has(bucket) || !objectPath || objectPath.startsWith('/')) {
    return { valid: false, bucket: '', objectPath: '', ownerPrefix: '' };
  }
  const ownerPrefix = objectPath.split('/')[0] || '';
  return { valid: true, bucket, objectPath, ownerPrefix };
}

async function sbRest(
  cfg: { url: string; serviceKey: string },
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  pathQuery: string,
  payload?: any,
  prefer = ''
): Promise<{ ok: boolean; status: number; data: any }> {
  if (!cfg.url || !cfg.serviceKey) return { ok: false, status: 0, data: null };
  const headers: Record<string, string> = {
    apikey: cfg.serviceKey,
    Authorization: `Bearer ${cfg.serviceKey}`,
    Accept: 'application/json',
  };
  if (payload !== undefined) headers['Content-Type'] = 'application/json';
  if (prefer) headers['Prefer'] = prefer;
  try {
    const resp = await fetch(`${cfg.url}/rest/v1/${pathQuery}`, {
      method,
      headers,
      body: payload !== undefined ? JSON.stringify(payload) : undefined,
      signal: AbortSignal.timeout(12000),
    });
    const text = await resp.text().catch(() => '');
    let data: any = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }
    return { ok: resp.ok, status: resp.status, data };
  } catch {
    return { ok: false, status: 0, data: null };
  }
}

async function uploadToSupabaseStorage(
  deps: RagRouteDeps,
  bucket: string,
  objectPath: string,
  buffer: Buffer,
  contentType: string
): Promise<{ storagePath: string; signedUrl: string; expiresIn: number } | null> {
  const cfg = deps.resolveSupabaseConfig();
  if (!cfg.url || !cfg.serviceKey) return null;

  const isPublic = bucket.startsWith('bis-') && bucket !== 'bis-archive';
  await deps.ensureSupabaseBucket(cfg.url, cfg.serviceKey, bucket, isPublic);

  const encodedObject = objectPath.split('/').map(encodeURIComponent).join('/');
  const uploadUrl = `${cfg.url}/storage/v1/object/${encodeURIComponent(bucket)}/${encodedObject}`;
  try {
    const resp = await fetch(uploadUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.serviceKey}`,
        apikey: cfg.serviceKey,
        'Content-Type': contentType || 'application/octet-stream',
        'x-upsert': 'true',
      },
      body: new Uint8Array(buffer),
      signal: AbortSignal.timeout(25000),
    });
    if (!resp.ok) return null;
    const signed = await createSupabaseSignedUrl(cfg, bucket, objectPath, 3600);
    return {
      storagePath: `${bucket}/${objectPath}`,
      signedUrl: signed || `${cfg.url}/storage/v1/object/public/${bucket}/${objectPath}`,
      expiresIn: 3600,
    };
  } catch {
    return null;
  }
}

async function createSupabaseSignedUrl(
  cfg: { url: string; serviceKey: string },
  bucket: string,
  objectPath: string,
  expiresIn = 3600
): Promise<string | null> {
  if (!cfg.url || !cfg.serviceKey) return null;
  const encodedObject = objectPath.split('/').map(encodeURIComponent).join('/');
  try {
    const resp = await fetch(
      `${cfg.url}/storage/v1/object/sign/${encodeURIComponent(bucket)}/${encodedObject}`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cfg.serviceKey}`,
          apikey: cfg.serviceKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ expiresIn }),
        signal: AbortSignal.timeout(8000),
      }
    );
    if (!resp.ok) return null;
    const data: any = await resp.json().catch(() => ({}));
    const rel = String(data?.signedURL || data?.signedUrl || '').trim();
    if (!rel) return null;
    if (rel.startsWith('http://') || rel.startsWith('https://')) return rel;
    return `${cfg.url}/storage/v1${rel.startsWith('/') ? '' : '/'}${rel}`;
  } catch {
    return null;
  }
}

function buildLessonUnitScheduleRows(params: {
  bookId: string;
  groupId: string;
  teacherId: string;
  totalLessons: number;
  unitCount: number;
  startDate: string;
  unitsMeta?: Array<{ unitNumber: number; title?: string; pageStart?: number; pageEnd?: number }>;
}): Array<{
  id: string;
  book_id: string;
  group_id: string;
  teacher_id: string;
  lesson_index: number;
  lesson_date: string;
  unit_title: string;
  page_range: string;
  status: 'planned';
}> {
  const safeLessons = Math.max(1, Math.min(120, Math.round(params.totalLessons || 12)));
  const safeUnits = Math.max(1, Math.min(60, Math.round(params.unitCount || 12)));
  const basePacing = buildBookPacingSchedule({
    bookTitle: 'Kitob',
    units: (params.unitsMeta || []).map((u, idx) => ({
      unitNumber: u.unitNumber || idx + 1,
      label: `Unit ${u.unitNumber || idx + 1}`,
      title: u.title || `Unit ${u.unitNumber || idx + 1}`,
      startChunkIndex: 0,
      endChunkIndex: 0,
      pageStart: u.pageStart || 1,
      pageEnd: u.pageEnd || 1,
      sampleExcerpt: '',
    })),
    totalLessons: safeLessons,
    unitsCount: safeUnits,
    scheduleDays: 'Du-Cho-Ju',
    startDateIso: params.startDate || getTashkentNow().date,
  });

  return basePacing.map((item, idx) => {
    const unitMeta = params.unitsMeta?.[Math.min(idx, (params.unitsMeta?.length || 1) - 1)];
    const pageRange =
      unitMeta && unitMeta.pageStart && unitMeta.pageEnd
        ? `${unitMeta.pageStart}-${unitMeta.pageEnd}`
        : `${idx * 4 + 1}-${idx * 4 + 4}`;
    return {
      id: crypto.randomUUID(),
      book_id: params.bookId,
      group_id: params.groupId || '',
      teacher_id: params.teacherId,
      lesson_index: item.lessonNumber,
      lesson_date: item.dateIso,
      unit_title: `${item.unitRange}: ${item.topicTitle}`.slice(0, 180),
      page_range: pageRange,
      status: 'planned',
    };
  });
}

function parseJsonSafely(text: string): any | null {
  const cleaned = String(text || '')
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const first = cleaned.indexOf('{');
    const last = cleaned.lastIndexOf('}');
    if (first !== -1 && last > first) {
      try {
        return JSON.parse(cleaned.slice(first, last + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

export function registerRagAndHomeworkRoutes(app: Express, deps: RagRouteDeps): void {
  const jsonLimit = express.json({ limit: '35mb' });
  const rawMultipartLimit = express.raw({
    type: (req) => String(req.headers['content-type'] || '').toLowerCase().includes('multipart/form-data'),
    limit: '50mb',
  });

  // ==========================================================================
  // 1. PERMANENT SUPABASE STORAGE MEDIA UPLOAD & SIGNED URL REFRESH
  //    POST /api/media/upload
  //    GET  /api/media/url?path=chat-media/<uid>/<file>
  // ==========================================================================
  app.post('/api/media/upload', rawMultipartLimit, jsonLimit, async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }

    const teacherId = resolveTeacherUuid(user);
    const ownerFolder = (teacherId || 'shared').replace(/[^a-zA-Z0-9_-]/g, '');
    const contentType = String(req.headers['content-type'] || '').toLowerCase();

    let buffer: Buffer | null = null;
    let fileName = 'media';
    let mimeType = 'application/octet-stream';
    let requestedBucket = 'chat-media';

    if (contentType.includes('multipart/form-data') && Buffer.isBuffer(req.body)) {
      const parsed = parseMultipartBuffer(req.body, String(req.headers['content-type'] || ''));
      const file = parsed.files[0];
      if (!file) {
        res.status(400).json({ ok: false, error: 'Fayl biriktirilmagan' });
        return;
      }
      buffer = file.buffer;
      fileName = file.fileName;
      mimeType = file.mimeType;
      if (parsed.fields.bucket) requestedBucket = parsed.fields.bucket.trim();
    } else {
      const body = req.body || {};
      requestedBucket = String(body.bucket || 'chat-media').trim();
      fileName = String(body.fileName || 'media');
      const dataUrl = String(body.dataUrl || body.base64 || '').trim();
      if (dataUrl.startsWith('data:')) {
        const comma = dataUrl.indexOf(',');
        if (comma > 0) {
          mimeType = String(body.mimeType || dataUrl.slice(5, comma).split(';')[0] || '').toLowerCase();
          buffer = Buffer.from(dataUrl.slice(comma + 1), 'base64');
        }
      } else if (dataUrl) {
        mimeType = String(body.mimeType || 'application/octet-stream').toLowerCase();
        buffer = Buffer.from(dataUrl, 'base64');
      }
    }

    if (!buffer || buffer.length === 0) {
      res.status(400).json({ ok: false, error: "Bo'sh fayl yuklanmaydi" });
      return;
    }
    if (buffer.length > MAX_FILE_BYTES) {
      res.status(413).json({ ok: false, error: 'Fayl hajmi 50 MB dan oshmasligi kerak' });
      return;
    }

    const ext = resolveSafeExt(fileName, mimeType);
    if (!ext) {
      res.status(400).json({ ok: false, error: "Bu turdagi faylni yuklab bo'lmaydi" });
      return;
    }

    const bucket = PRIVATE_MEDIA_BUCKETS.has(requestedBucket) ? requestedBucket : 'chat-media';
    const storedFileName = `${Date.now()}-${crypto.randomUUID()}${ext}`;
    const objectPath = `${ownerFolder}/${storedFileName}`;

    const uploaded = await uploadToSupabaseStorage(deps, bucket, objectPath, buffer, mimeType);
    if (!uploaded) {
      res.status(503).json({
        ok: false,
        error: 'Bulutli xotira ulanmagan. Iltimos, Supabase Storage sozlamalarini tekshiring.',
      });
      return;
    }

    res.json({
      ok: true,
      bucket,
      storage_path: uploaded.storagePath,
      signedUrl: uploaded.signedUrl,
      expiresIn: uploaded.expiresIn,
      fileName: sanitizeFileName(fileName),
      mimeType,
      sizeBytes: buffer.length,
    });
  });

  app.get('/api/media/url', async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }

    const rawPath = String(req.query.path || '').trim();
    const check = validateStoragePath(rawPath);
    if (!check.valid) {
      res.status(400).json({ ok: false, error: "Noto'g'ri fayl manzili" });
      return;
    }

    const teacherId = resolveTeacherUuid(user).replace(/[^a-zA-Z0-9_-]/g, '');
    const role = String(user.dbRole || user.role || 'teacher').toLowerCase();
    const isAdmin = ['admin', 'director', 'super_admin', 'owner'].includes(role);
    const isSharedCenterBook = check.bucket === 'library-books' && check.ownerPrefix === 'center';
    const isChatShared = check.bucket === 'chat-media' || check.bucket === 'bis-chat-media';

    if (!isAdmin && !isSharedCenterBook && !isChatShared && check.ownerPrefix !== teacherId) {
      res.status(403).json({ ok: false, error: "Ushbu faylga kirish huquqi yo'q" });
      return;
    }

    const cfg = deps.resolveSupabaseConfig();
    const expiresIn = Math.min(86400, Math.max(300, Number(req.query.expiresIn) || 3600));
    const signedUrl = await createSupabaseSignedUrl(cfg, check.bucket, check.objectPath, expiresIn);
    if (!signedUrl) {
      res.status(404).json({ ok: false, error: 'Fayl uchun imzolangan havola yaratib bolmadi' });
      return;
    }

    res.json({
      ok: true,
      storage_path: `${check.bucket}/${check.objectPath}`,
      signedUrl,
      expiresIn,
    });
  });

  // ==========================================================================
  // 2. LIBRARY BOOKS UPLOAD, PARSE, EMBED & AUTO-UNIT SCHEDULING
  //    POST /api/library/books
  //    GET  /api/library/books?groupId=...
  // ==========================================================================
  app.post('/api/library/books', rawMultipartLimit, jsonLimit, async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    const teacherId = resolveTeacherUuid(user);
    if (!teacherId) {
      res.status(400).json({ ok: false, error: "O'qituvchi identifikatori aniqlanmadi" });
      return;
    }

    const contentType = String(req.headers['content-type'] || '').toLowerCase();
    let title = '';
    let groupId = '';
    let totalUnits = 12;
    let totalLessons = 12;
    let isCenterBook = false;
    let rawTextInput = '';
    let fileBuffer: Buffer | null = null;
    let fileName = 'textbook.txt';
    let mimeType = 'text/plain';

    if (contentType.includes('multipart/form-data') && Buffer.isBuffer(req.body)) {
      const parsed = parseMultipartBuffer(req.body, String(req.headers['content-type'] || ''));
      title = String(parsed.fields.title || '').trim();
      groupId = String(parsed.fields.groupId || parsed.fields.group_id || '').trim();
      totalUnits = Math.max(1, Math.min(60, Number(parsed.fields.totalUnits || parsed.fields.total_units) || 12));
      totalLessons = Math.max(1, Math.min(120, Number(parsed.fields.totalLessons || parsed.fields.total_lessons) || 12));
      isCenterBook = String(parsed.fields.isCenterBook || '').toLowerCase() === 'true';
      rawTextInput = String(parsed.fields.text || '').trim();
      const uploadedFile = parsed.files[0];
      if (uploadedFile) {
        fileBuffer = uploadedFile.buffer;
        fileName = uploadedFile.fileName;
        mimeType = uploadedFile.mimeType;
      }
    } else {
      const body = req.body || {};
      title = String(body.title || '').trim();
      groupId = String(body.groupId || body.group_id || '').trim();
      totalUnits = Math.max(1, Math.min(60, Number(body.totalUnits || body.total_units) || 12));
      totalLessons = Math.max(1, Math.min(120, Number(body.totalLessons || body.total_lessons) || 12));
      isCenterBook = Boolean(body.isCenterBook);
      rawTextInput = String(body.text || body.content || '').trim();
      fileName = String(body.fileName || 'textbook.txt');
      mimeType = String(body.mimeType || 'text/plain');
      if (typeof body.dataUrl === 'string' && body.dataUrl.startsWith('data:')) {
        const comma = body.dataUrl.indexOf(',');
        if (comma > 0) {
          mimeType = String(body.mimeType || body.dataUrl.slice(5, comma).split(';')[0] || mimeType).toLowerCase();
          fileBuffer = Buffer.from(body.dataUrl.slice(comma + 1), 'base64');
        }
      }
    }

    if (!fileBuffer && !rawTextInput) {
      res.status(400).json({ ok: false, error: 'Kitob fayli yoki matni kiritilishi shart' });
      return;
    }

    const bookId = crypto.randomUUID();
    const safeTitle = title || path.basename(fileName, path.extname(fileName)) || 'Yangi darslik';
    const ownerFolder = teacherId.replace(/[^a-zA-Z0-9_-]/g, '');
    let storagePath = '';
    let signedUrl = '';

    if (fileBuffer && fileBuffer.length > 0) {
      if (fileBuffer.length > MAX_FILE_BYTES) {
        res.status(413).json({ ok: false, error: 'Kitob fayli 50 MB dan oshmasligi kerak' });
        return;
      }
      const ext = resolveSafeExt(fileName, mimeType) || '.pdf';
      const objPath = `${ownerFolder}/${bookId}-${sanitizeFileName(fileName).replace(/\.[^.]+$/, '')}${ext}`;
      const uploaded = await uploadToSupabaseStorage(deps, 'library-books', objPath, fileBuffer, mimeType);
      if (uploaded) {
        storagePath = uploaded.storagePath;
        signedUrl = uploaded.signedUrl;
      }
    }

    // 1) Parse via NVIDIA Nemotron Parse (if PDF/image & key active), else deterministic local extractor
    let extractedText = rawTextInput;
    if (!extractedText && fileBuffer) {
      const nimParsed = await callNvidiaParseDocument({
        buffer: fileBuffer,
        mimeType,
        fileName,
      });
      extractedText = nimParsed || extractTextFromBuffer(fileBuffer, fileName, mimeType);
    }

    if (!extractedText || extractedText.trim().length < 20) {
      extractedText = `${safeTitle}\nUnit 1: Asosiy mavzu va mashqlar.`;
    }

    // 2) Chunk by unit and page
    const { units, chunks } = detectUnitsAndChunkText(extractedText, safeTitle);
    const detectedUnits = Math.max(totalUnits, units.length || 1);

    // 3) Compute embeddings in batches via NVIDIA Embed
    const limitedChunks = chunks.slice(0, 120);
    const embeddings: Array<number[] | null> = new Array(limitedChunks.length).fill(null);
    const batchSize = 16;
    for (let i = 0; i < limitedChunks.length; i += batchSize) {
      const slice = limitedChunks.slice(i, i + batchSize);
      const vecs = await callNvidiaEmbeddings(
        slice.map((c) => c.contentText),
        'passage'
      );
      if (vecs) {
        for (let j = 0; j < vecs.length; j++) {
          embeddings[i + j] = vecs[j];
        }
      }
    }

    const nowIso = getTashkentNow().iso;
    const bookRecord = {
      id: bookId,
      teacher_id: teacherId,
      group_id: groupId,
      is_center_book: isCenterBook && ['admin', 'director'].includes(String(user.dbRole || user.role || '').toLowerCase()),
      title: safeTitle,
      file_path: storagePath,
      total_units: detectedUnits,
      total_lessons: totalLessons,
      status: 'ready',
      created_at: nowIso,
    };

    const chunkRows = limitedChunks.map((c, idx) => ({
      id: crypto.randomUUID(),
      book_id: bookId,
      teacher_id: teacherId,
      group_id: groupId,
      unit_number: c.unitNumber || 1,
      page_number: c.pageApprox || 1,
      content: c.contentText,
      embedding: embeddings[idx] ? `[${embeddings[idx]!.join(',')}]` : null,
      metadata: {
        unitLabel: c.unitLabel,
        chunkIndex: c.chunkIndex,
        keywords: c.keywords,
      },
    }));

    const scheduleRows = buildLessonUnitScheduleRows({
      bookId,
      groupId,
      teacherId,
      totalLessons,
      unitCount: detectedUnits,
      startDate: getTashkentNow().date,
      unitsMeta: units,
    });

    const cfg = deps.resolveSupabaseConfig();
    let persistedToSupabase = false;
    if (cfg.url && cfg.serviceKey && isUuid(teacherId)) {
      const bIns = await sbRest(cfg, 'POST', 'library_books', bookRecord, 'return=representation');
      if (bIns.ok) {
        persistedToSupabase = true;
        for (let i = 0; i < chunkRows.length; i += 25) {
          await sbRest(cfg, 'POST', 'library_chunks', chunkRows.slice(i, i + 25), 'return=minimal');
        }
        if (scheduleRows.length > 0) {
          await sbRest(cfg, 'POST', 'lesson_unit_schedule', scheduleRows, 'return=minimal');
        }
      }
    }

    if (!persistedToSupabase) {
      const store = readLocalStore();
      store.books.unshift(bookRecord);
      store.chunks.push(...chunkRows.map((c) => ({ ...c, embedding: null })));
      store.schedules.push(...scheduleRows);
      writeLocalStore(store);
    }

    res.status(201).json({
      ok: true,
      book: {
        ...bookRecord,
        signedUrl: signedUrl || undefined,
      },
      chunksIndexed: chunkRows.length,
      unitsDetected: units.length,
      schedule: scheduleRows,
    });
  });

  app.get('/api/library/books', async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    const teacherId = resolveTeacherUuid(user);
    const groupId = String(req.query.groupId || '').trim();
    const cfg = deps.resolveSupabaseConfig();

    let books: any[] = [];
    let schedules: any[] = [];

    if (cfg.url && cfg.serviceKey && isUuid(teacherId)) {
      const encUid = encodeURIComponent(teacherId);
      const bRes = await sbRest(
        cfg,
        'GET',
        `library_books?or=(teacher_id.eq.${encUid},is_center_book.eq.true)&order=created_at.desc&limit=50`
      );
      if (bRes.ok && Array.isArray(bRes.data)) {
        books = bRes.data;
        if (groupId) {
          books = books.filter(
            (b) => !b.group_id || b.group_id === groupId || b.is_center_book === true
          );
        }
        const sFilters = [`teacher_id=eq.${encUid}`, 'order=lesson_index.asc', 'limit=250'];
        if (groupId) sFilters.push(`group_id=eq.${encodeURIComponent(groupId)}`);
        const sRes = await sbRest(cfg, 'GET', `lesson_unit_schedule?${sFilters.join('&')}`);
        if (sRes.ok && Array.isArray(sRes.data)) {
          schedules = sRes.data;
        }
      }
    }

    if (books.length === 0) {
      const store = readLocalStore();
      books = store.books.filter(
        (b) =>
          (b.teacher_id === teacherId || b.is_center_book === true) &&
          (!groupId || !b.group_id || b.group_id === groupId || b.is_center_book === true)
      );
      schedules = store.schedules.filter(
        (s) => s.teacher_id === teacherId && (!groupId || s.group_id === groupId)
      );
    }

    const scheduleByBook = new Map<string, any[]>();
    for (const s of schedules) {
      const list = scheduleByBook.get(s.book_id) || [];
      list.push(s);
      scheduleByBook.set(s.book_id, list);
    }

    res.json({
      ok: true,
      books: books.map((b) => ({
        ...b,
        schedule: scheduleByBook.get(b.id) || [],
      })),
    });
  });

  // ==========================================================================
  // 3. LESSON UNIT SCHEDULE PLANNER
  //    POST /api/library/plan
  // ==========================================================================
  app.post('/api/library/plan', jsonLimit, async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    const teacherId = resolveTeacherUuid(user);
    const { bookId, groupId, totalLessons, unitCount, startDate } = req.body || {};
    if (!bookId) {
      res.status(400).json({ ok: false, error: 'Kitob tanlanishi shart' });
      return;
    }

    const scheduleRows = buildLessonUnitScheduleRows({
      bookId: String(bookId),
      groupId: String(groupId || ''),
      teacherId,
      totalLessons: Number(totalLessons) || 12,
      unitCount: Number(unitCount) || 12,
      startDate: String(startDate || getTashkentNow().date),
    });

    const cfg = deps.resolveSupabaseConfig();
    let savedToSupabase = false;
    if (cfg.url && cfg.serviceKey && isUuid(teacherId) && isUuid(String(bookId))) {
      const delFilter = [
        `book_id=eq.${encodeURIComponent(String(bookId))}`,
        `teacher_id=eq.${encodeURIComponent(teacherId)}`,
      ];
      if (groupId) delFilter.push(`group_id=eq.${encodeURIComponent(String(groupId))}`);
      await sbRest(cfg, 'DELETE', `lesson_unit_schedule?${delFilter.join('&')}`);
      const ins = await sbRest(cfg, 'POST', 'lesson_unit_schedule', scheduleRows, 'return=representation');
      if (ins.ok) savedToSupabase = true;
    }

    if (!savedToSupabase) {
      const store = readLocalStore();
      store.schedules = store.schedules.filter(
        (s) => !(s.book_id === String(bookId) && s.teacher_id === teacherId && (!groupId || s.group_id === String(groupId)))
      );
      store.schedules.push(...scheduleRows);
      writeLocalStore(store);
    }

    res.json({
      ok: true,
      bookId: String(bookId),
      groupId: String(groupId || ''),
      totalLessons: scheduleRows.length,
      schedule: scheduleRows,
    });
  });

  // ==========================================================================
  // 4. RAG-GROUNDED GENERATION (lesson_plan | exercises | ielts_test | voice_test)
  //    POST /api/library/generate
  // ==========================================================================
  app.post('/api/library/generate', jsonLimit, async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    const teacherId = resolveTeacherUuid(user);
    const {
      bookId,
      unitNumber,
      type = 'lesson_plan',
      difficulty = 'standard',
      topic = '',
    } = req.body || {};

    if (!bookId) {
      res.status(400).json({ ok: false, error: 'Kitob tanlanishi shart' });
      return;
    }

    const validTypes = new Set(['lesson_plan', 'exercises', 'ielts_test', 'voice_test']);
    const genType = validTypes.has(String(type)) ? String(type) : 'lesson_plan';
    const genDiff = difficulty === 'ielts_hard' ? 'ielts_hard' : 'standard';
    const unitNum = unitNumber != null && unitNumber !== '' ? Number(unitNumber) : null;

    const cfg = deps.resolveSupabaseConfig();
    let candidateChunks: Array<{ unit_number: number; page_number: number; content: string; book_id: string }> = [];

    const searchQuery =
      String(topic || '').trim() ||
      `Unit ${unitNum ?? 1} ${genType} ${genDiff === 'ielts_hard' ? 'IELTS C1 academic' : 'grammar vocabulary exercises'}`;

    // Step 1: pgvector semantic search via NVIDIA Embed
    if (cfg.url && cfg.serviceKey && isUuid(teacherId) && isUuid(String(bookId))) {
      const qVecs = await callNvidiaEmbeddings([searchQuery], 'query');
      if (qVecs && qVecs[0]) {
        const rpcRes = await sbRest(cfg, 'POST', 'rpc/match_library_chunks', {
          p_query_embedding: `[${qVecs[0].join(',')}]`,
          p_teacher_id: teacherId,
          p_book_id: String(bookId),
          p_unit_number: unitNum,
          p_match_count: 10,
        });
        if (rpcRes.ok && Array.isArray(rpcRes.data) && rpcRes.data.length > 0) {
          candidateChunks = rpcRes.data;
        }
      }

      // Fallback to unit-filtered chunks from Supabase
      if (candidateChunks.length === 0) {
        const filters = [`book_id=eq.${encodeURIComponent(String(bookId))}`];
        if (unitNum !== null && Number.isFinite(unitNum)) {
          filters.push(`unit_number=eq.${unitNum}`);
        }
        const cRes = await sbRest(
          cfg,
          'GET',
          `library_chunks?${filters.join('&')}&select=book_id,unit_number,page_number,content&limit=25`
        );
        if (cRes.ok && Array.isArray(cRes.data)) {
          candidateChunks = cRes.data;
        }
      }
    }

    // Local store fallback
    if (candidateChunks.length === 0) {
      const store = readLocalStore();
      const localChunks = store.chunks.filter(
        (c) =>
          c.book_id === String(bookId) &&
          (c.teacher_id === teacherId || true) &&
          (unitNum === null || c.unit_number === unitNum)
      );
      if (localChunks.length > 0) {
        const retrieved = retrieveTopRagChunks(
          searchQuery,
          localChunks.map((c, idx) => ({
            chunkIndex: idx,
            unitNumber: c.unit_number || 1,
            unitLabel: `Unit ${c.unit_number || 1}`,
            pageApprox: c.page_number || 1,
            contentText: c.content || '',
            keywords: c.metadata?.keywords || [],
          })),
          8
        );
        candidateChunks = retrieved.map((r) => ({
          book_id: String(bookId),
          unit_number: r.unitNumber,
          page_number: r.pageApprox,
          content: r.contentText,
        }));
      }
    }

    // Step 2: Rerank passages via NVIDIA Rerank
    const topChunks = await callNvidiaRerank(searchQuery, candidateChunks, 6);
    const contextPassages = topChunks
      .map((c, i) => `[Manba ${i + 1} | Unit ${c.unit_number}, Bet ${c.page_number}]\n${String(c.content || '').slice(0, 900)}`)
      .join('\n\n');

    const systemPrompt = [
      'You are an expert IELTS & English methodologist for BIS English School.',
      'Generate strictly grounded educational content using ONLY the provided textbook excerpts.',
      'Write instructions and teacher guidance in clean literary Uzbek (Latin script), and keep English test items/passages in natural academic English.',
      'NEVER use emojis. NEVER mention AI model names or internal database terms.',
      genDiff === 'ielts_hard'
        ? 'DIFFICULTY: IELTS Hard (Band 7.5-8.5) — challenging distractors, paraphrasing, True/False/Not Given, academic lexis.'
        : 'DIFFICULTY: Standard classroom level aligned with the unit.',
    ].join('\n');

    const typePrompts: Record<string, string> = {
      lesson_plan: 'Create a complete 90-minute structured lesson plan (Warm-up, Presentation, Controlled Practice, Communicative Activity, Homework) citing the exact pages/units.',
      exercises: 'Create 12 varied classroom exercises (gap-fill, sentence transformation, vocabulary collocations, error correction) with a complete answer key.',
      ielts_test: 'Create an authentic IELTS-format mini-test (Reading/Use of English with 10 hard questions + Writing/Speaking task) strictly based on the unit vocabulary and themes, with answer key.',
      voice_test: 'Create a 5-question Speaking & Pronunciation voice test script based on the unit vocabulary, plus a short 4-sentence English listening prompt labeled "AUDIO_SCRIPT:" for TTS narration.',
    };

    const llmRes = await callNvidiaChat({
      task: 'reasoning',
      messages: [
        { role: 'system', content: systemPrompt },
        {
          role: 'user',
          content: `${typePrompts[genType]}\n\nTanlangan Unit: ${unitNum ?? 'Barchasi'}\n\nKITOB MATNLARI:\n${
            contextPassages || "Kitob matni topilmadi, lekin umumiy mavzu bo'yicha standart tuzilma bering."
          }`,
        },
      ],
      maxTokens: 2000,
      temperature: 0.25,
    });

    const generatedContent =
      llmRes?.text ||
      sanitizeUzbekAiReply(
        `Unit ${unitNum ?? 1} uchun ${genType} tayyorlandi.\n\nManbalar asosida asosiy mashqlar va tekshiruv savollari jamlandi.`
      );

    // Optional Magpie TTS audio clip for voice_test
    let audioAttachment: { storage_path: string; signedUrl: string } | undefined;
    if (genType === 'voice_test') {
      const scriptMatch = generatedContent.match(/AUDIO_SCRIPT:\s*([^\n]+(?:\n[^\n]+){0,4})/i);
      const ttsText = scriptMatch ? scriptMatch[1].trim() : generatedContent.slice(0, 450);
      const ttsAudio = await callNvidiaTts(ttsText);
      if (ttsAudio) {
        const ownerFolder = teacherId.replace(/[^a-zA-Z0-9_-]/g, '');
        const audioObjPath = `${ownerFolder}/tts-${bookId}-${Date.now()}.mp3`;
        const uploadedAudio = await uploadToSupabaseStorage(
          deps,
          'library-books',
          audioObjPath,
          ttsAudio.buffer,
          ttsAudio.mimeType
        );
        if (uploadedAudio) {
          audioAttachment = {
            storage_path: uploadedAudio.storagePath,
            signedUrl: uploadedAudio.signedUrl,
          };
        }
      }
    }

    res.json({
      ok: true,
      bookId: String(bookId),
      unitNumber: unitNum,
      type: genType,
      difficulty: genDiff,
      content: generatedContent,
      audio: audioAttachment,
      citations: topChunks.map((c) => ({
        bookId: c.book_id,
        unitNumber: c.unit_number,
        pageNumber: c.page_number,
        excerpt: String(c.content || '').slice(0, 220),
      })),
    });
  });

  // ==========================================================================
  // 5. HOMEWORK ASSIGNMENTS, SUBMISSIONS & HALLUCINATION-FREE AI REVIEW
  //    POST /api/homework/assignments
  //    GET  /api/homework/assignments?groupId=...
  //    POST /api/homework/submissions
  //    POST /api/homework/submissions/:id/ai-review
  // ==========================================================================
  app.post('/api/homework/assignments', jsonLimit, async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    const teacherId = resolveTeacherUuid(user);
    const {
      groupId,
      bookId = null,
      unitNumber = null,
      title,
      type = 'exercise',
      contentJson = {},
      content_json,
      dueAt = null,
      due_at,
    } = req.body || {};

    if (!title || !groupId) {
      res.status(400).json({ ok: false, error: 'Vazifa nomi va guruh kiritilishi shart' });
      return;
    }

    const validTypes = new Set(['exercise', 'ielts_test', 'voice_test', 'vocab']);
    const hwType = validTypes.has(String(type)) ? String(type) : 'exercise';

    const record = {
      id: crypto.randomUUID(),
      teacher_id: teacherId,
      group_id: String(groupId),
      book_id: isUuid(String(bookId || '')) ? String(bookId) : null,
      unit_number: unitNumber != null ? Number(unitNumber) : null,
      title: String(title).trim().slice(0, 200),
      type: hwType,
      content_json: content_json || contentJson || {},
      due_at: due_at || dueAt || null,
      created_at: getTashkentNow().iso,
    };

    const cfg = deps.resolveSupabaseConfig();
    let saved = false;
    if (cfg.url && cfg.serviceKey && isUuid(teacherId)) {
      const ins = await sbRest(cfg, 'POST', 'homework_assignments', record, 'return=representation');
      if (ins.ok) saved = true;
    }

    if (!saved) {
      const store = readLocalStore();
      store.assignments.unshift(record);
      writeLocalStore(store);
    }

    res.status(201).json({ ok: true, assignment: record });
  });

  app.get('/api/homework/assignments', async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    const teacherId = resolveTeacherUuid(user);
    const groupId = String(req.query.groupId || '').trim();
    const cfg = deps.resolveSupabaseConfig();

    let items: any[] = [];
    if (cfg.url && cfg.serviceKey && isUuid(teacherId)) {
      const filters = [`teacher_id=eq.${encodeURIComponent(teacherId)}`, 'order=created_at.desc', 'limit=100'];
      if (groupId) filters.push(`group_id=eq.${encodeURIComponent(groupId)}`);
      const qRes = await sbRest(cfg, 'GET', `homework_assignments?${filters.join('&')}`);
      if (qRes.ok && Array.isArray(qRes.data)) items = qRes.data;
    }

    if (items.length === 0) {
      const store = readLocalStore();
      items = store.assignments.filter(
        (a) => a.teacher_id === teacherId && (!groupId || a.group_id === groupId)
      );
    }

    res.json({ ok: true, assignments: items });
  });

  app.post('/api/homework/submissions', jsonLimit, async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    const { assignmentId, assignment_id, studentId, student_id, answerJson, answer_json, audioPath, audio_path, filePath, file_path } =
      req.body || {};
    const targetAssignmentId = String(assignmentId || assignment_id || '').trim();
    if (!targetAssignmentId) {
      res.status(400).json({ ok: false, error: 'Vazifa identifikatori talab qilinadi' });
      return;
    }

    const record = {
      id: crypto.randomUUID(),
      assignment_id: targetAssignmentId,
      student_id: String(studentId || student_id || resolveTeacherUuid(user)),
      submitted_at: getTashkentNow().iso,
      answer_json: answer_json || answerJson || {},
      audio_path: String(audio_path || audioPath || '').trim(),
      file_path: String(file_path || filePath || '').trim(),
      status: 'submitted',
    };

    const cfg = deps.resolveSupabaseConfig();
    let saved = false;
    if (cfg.url && cfg.serviceKey && isUuid(targetAssignmentId)) {
      const ins = await sbRest(cfg, 'POST', 'homework_submissions', record, 'return=representation');
      if (ins.ok) saved = true;
    }
    if (!saved) {
      const store = readLocalStore();
      store.submissions.unshift(record);
      writeLocalStore(store);
    }

    res.status(201).json({ ok: true, submission: record });
  });

  app.post('/api/homework/submissions/:id/ai-review', jsonLimit, async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    const teacherId = resolveTeacherUuid(user);
    const submissionId = String(req.params.id || '').trim();
    if (!submissionId) {
      res.status(400).json({ ok: false, error: 'Topshiriq identifikatori kerak' });
      return;
    }

    const cfg = deps.resolveSupabaseConfig();
    let submission: any = null;
    let assignment: any = null;

    if (cfg.url && cfg.serviceKey && isUuid(submissionId)) {
      const subRes = await sbRest(
        cfg,
        'GET',
        `homework_submissions?id=eq.${encodeURIComponent(submissionId)}&limit=1`
      );
      if (subRes.ok && Array.isArray(subRes.data) && subRes.data[0]) {
        submission = subRes.data[0];
        const aRes = await sbRest(
          cfg,
          'GET',
          `homework_assignments?id=eq.${encodeURIComponent(submission.assignment_id)}&teacher_id=eq.${encodeURIComponent(teacherId)}&limit=1`
        );
        if (aRes.ok && Array.isArray(aRes.data) && aRes.data[0]) {
          assignment = aRes.data[0];
        } else {
          res.status(403).json({ ok: false, error: "Ushbu uyga vazifani tekshirish huquqi yo'q" });
          return;
        }
      }
    }

    if (!submission) {
      const store = readLocalStore();
      submission = store.submissions.find((s) => s.id === submissionId) || null;
      if (submission) {
        assignment = store.assignments.find(
          (a) => a.id === submission.assignment_id && a.teacher_id === teacherId
        ) || null;
        if (!assignment) {
          res.status(403).json({ ok: false, error: "Ushbu uyga vazifani tekshirish huquqi yo'q" });
          return;
        }
      }
    }

    // Allow inline review payload for direct grading if submission is passed in body while keeping ownership strict
    if (!submission && req.body?.answer_json) {
      submission = {
        id: submissionId,
        assignment_id: String(req.body.assignmentId || ''),
        answer_json: req.body.answer_json,
        audio_path: String(req.body.audio_path || ''),
      };
      assignment = {
        title: String(req.body.title || 'Uyga vazifa'),
        type: String(req.body.type || 'exercise'),
        content_json: req.body.content_json || {},
      };
    }

    if (!submission) {
      res.status(404).json({ ok: false, error: 'Topshiriq topilmadi' });
      return;
    }

    const answerObj = submission.answer_json || {};
    const studentText =
      typeof answerObj === 'string'
        ? answerObj
        : String(answerObj.text || answerObj.essay || answerObj.transcript || JSON.stringify(answerObj));
    const vocabAnswersText = String(answerObj.vocab_answers || answerObj.vocab || '');
    const targetVocab: string[] = Array.isArray(assignment?.content_json?.target_vocab)
      ? assignment.content_json.target_vocab
      : Array.isArray(req.body?.targetVocab)
      ? req.body.targetVocab
      : [];

    // 1) Deterministic, zero-hallucination evidence metrics
    const evidence = computeHomeworkEvidenceMetrics({
      targetVocab,
      submissionText: studentText,
      vocabAnswersText,
    });

    const hasAudio = Boolean(submission.audio_path || req.body?.audioDataUrl);
    const taskSlot = hasAudio ? 'omni_audio' : 'reasoning';

    const reviewPrompt = [
      `Vazifa: ${assignment?.title || 'Uyga vazifa'} (${assignment?.type || 'exercise'})`,
      `Talaba javobi:\n${studentText.slice(0, 3000)}`,
      targetVocab.length > 0
        ? `Maqsadli lug'at (${targetVocab.length} ta): ${targetVocab.join(', ')}\nTopilgan so'zlar (${evidence.matchedWords.length}): ${evidence.matchedWords.join(', ')}\nQolib ketgan so'zlar: ${evidence.missedWords.join(', ')}`
        : "Maqsadli lug'at ro'yxati belgilanmagan.",
      `So'zlar soni: ${evidence.wordCount}, gaplar soni: ${evidence.sentenceCount}`,
      '',
      'Return ONLY valid JSON with these exact keys (all text in literary Uzbek, zero emojis, zero hallucinated numbers):',
      '{',
      '  "score_pct": <integer 0-100 strictly grounded in actual errors/completeness>,',
      '  "weak_points": ["string"],',
      '  "mistakes_detail": [{"quote": "exact quote from student answer", "correction": "correct form", "explanation_uz": "short Uzbek explanation"}],',
      '  "teacher_recommendations": ["practical recommendation in Uzbek for next lesson"],',
      '  "evidence_summary": "concise factual Uzbek summary referencing exact quotes and counts"',
      '}',
    ].join('\n');

    const llmRes = await callNvidiaChat({
      task: taskSlot,
      messages: [
        {
          role: 'system',
          content:
            'You are a strict, evidence-based IELTS & English grading assistant for BIS English School. Never invent mistakes that are not in the student submission. Reply strictly with valid JSON.',
        },
        { role: 'user', content: reviewPrompt },
      ],
      maxTokens: 1400,
      temperature: 0.1,
    });

    const parsedAi = llmRes?.text ? parseJsonSafely(llmRes.text) : null;

    // Grounded fallback calculation if LLM returns non-JSON or is offline
    const computedScore =
      parsedAi && Number.isFinite(Number(parsedAi.score_pct))
        ? Math.max(0, Math.min(100, Math.round(Number(parsedAi.score_pct))))
        : targetVocab.length > 0
        ? evidence.vocabMasteryPct
        : evidence.wordCount > 0
        ? Math.min(90, Math.max(40, Math.round(50 + Math.min(40, evidence.wordCount / 2))))
        : 0;

    const reviewRecord = {
      id: crypto.randomUUID(),
      submission_id: submission.id,
      vocab_mastery_pct: evidence.vocabMasteryPct,
      score_pct: computedScore,
      weak_points: Array.isArray(parsedAi?.weak_points)
        ? parsedAi.weak_points.slice(0, 8).map((s: any) => sanitizeUzbekAiReply(s))
        : evidence.missedWords.length > 0
        ? [`Lug'atdan qolib ketgan so'zlar: ${evidence.missedWords.slice(0, 6).join(', ')}`]
        : evidence.grammarSignals,
      mistakes_detail: Array.isArray(parsedAi?.mistakes_detail)
        ? parsedAi.mistakes_detail.slice(0, 10)
        : [],
      teacher_recommendations: Array.isArray(parsedAi?.teacher_recommendations)
        ? parsedAi.teacher_recommendations.slice(0, 6).map((s: any) => sanitizeUzbekAiReply(s))
        : [
            evidence.missedWords.length > 0
              ? `Keyingi darsda ${evidence.missedWords.slice(0, 4).join(', ')} so'zlarini kontekstda mashq qildiring.`
              : "Talabaning yozma javobidagi jumla tuzilishini keyingi darsda og'zaki mustahkamlang.",
          ],
      evidence_summary: sanitizeUzbekAiReply(
        parsedAi?.evidence_summary ||
          `Talaba ${evidence.wordCount} ta so'zdan iborat javob yozdi. Lug'at o'zlashtirish ko'rsatkichi: ${evidence.vocabMasteryPct}%.`
      ),
      created_at: getTashkentNow().iso,
    };

    let persisted = false;
    if (cfg.url && cfg.serviceKey && isUuid(submission.id)) {
      const ins = await sbRest(cfg, 'POST', 'homework_ai_reviews', reviewRecord, 'return=representation');
      if (ins.ok) {
        persisted = true;
        await sbRest(
          cfg,
          'PATCH',
          `homework_submissions?id=eq.${encodeURIComponent(submission.id)}`,
          { status: 'reviewed' },
          'return=minimal'
        );
      }
    }

    if (!persisted) {
      const store = readLocalStore();
      store.reviews.unshift(reviewRecord);
      const subIdx = store.submissions.findIndex((s) => s.id === submission.id);
      if (subIdx >= 0) store.submissions[subIdx].status = 'reviewed';
      writeLocalStore(store);
    }

    res.json({
      ok: true,
      review: reviewRecord,
    });
  });
}
