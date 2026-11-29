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
import { buildSupabaseAuthHeaders } from './supabaseFallbackHelpers.ts';
import {
  extractTextFromBuffer,
  detectUnitsAndChunkText,
  retrieveTopRagChunks,
  filterChunksByPageRange,
  extractKeyVocabularyFromChunks,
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
import {
  uploadBufferToR2,
  getR2PresignedUrl,
  getObjectBufferFromR2,
  isR2Configured,
  normalizeR2Prefix,
} from './r2Storage.ts';
import {
  getGroupUnitProgress,
  upsertGroupUnitProgress,
} from './teacherMemory.ts';
import { formatSupabaseError } from './supabaseFallbackHelpers.ts';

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
): Promise<{ ok: boolean; status: number; data: any; errText: string }> {
  if (!cfg.url || !cfg.serviceKey) {
    return { ok: false, status: 0, data: null, errText: 'Supabase sozlanmagan' };
  }
  const headers: Record<string, string> = buildSupabaseAuthHeaders(cfg.serviceKey);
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
    return { ok: resp.ok, status: resp.status, data, errText: resp.ok ? '' : text };
  } catch (err: any) {
    return { ok: false, status: 0, data: null, errText: err?.message || 'Supabase aloqa xatosi' };
  }
}

function isMissingTableError(res: { status: number; data: any; errText?: string }): boolean {
  const code = String(res.data?.code || '').trim();
  const txt = `${res.errText || ''} ${res.data?.message || ''}`.toLowerCase();
  return (
    res.status === 404 ||
    code === '42P01' ||
    code === 'PGRST205' ||
    txt.includes('could not find the table') ||
    txt.includes('does not exist')
  );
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
        ...buildSupabaseAuthHeaders(cfg.serviceKey),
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

async function uploadMediaR2First(
  deps: RagRouteDeps,
  bucketOrPrefix: string,
  ownerFolder: string,
  fileName: string,
  buffer: Buffer,
  contentType: string,
  expiresIn = 3600
): Promise<{ storage: 'r2' | 'supabase'; bucket: string; storagePath: string; signedUrl: string; expiresIn: number } | null> {
  const normalizedPrefix = normalizeR2Prefix(bucketOrPrefix);
  const r2Result = await uploadBufferToR2({
    prefix: normalizedPrefix,
    ownerFolder,
    fileName,
    buffer,
    contentType,
    expiresInSeconds: expiresIn,
  });
  if (r2Result) {
    return {
      storage: 'r2',
      bucket: normalizedPrefix,
      storagePath: r2Result.storagePath,
      signedUrl: r2Result.signedUrl,
      expiresIn: r2Result.expiresIn,
    };
  }

  const ext = resolveSafeExt(fileName, contentType) || '.bin';
  const storedFileName = `${Date.now()}-${crypto.randomUUID()}${ext}`;
  const sbBucket = PRIVATE_MEDIA_BUCKETS.has(bucketOrPrefix) ? bucketOrPrefix : normalizedPrefix;
  const sbUploaded = await uploadToSupabaseStorage(
    deps,
    sbBucket,
    `${ownerFolder}/${storedFileName}`,
    buffer,
    contentType
  );
  if (!sbUploaded) return null;
  return {
    storage: 'supabase',
    bucket: sbBucket,
    storagePath: sbUploaded.storagePath,
    signedUrl: sbUploaded.signedUrl,
    expiresIn: sbUploaded.expiresIn,
  };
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
    unitsCountOverride: safeUnits,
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
    const safeOrigName = sanitizeFileName(fileName);
    const finalName = safeOrigName.includes('.') ? safeOrigName : `${safeOrigName}${ext}`;

    const uploaded = await uploadMediaR2First(deps, bucket, ownerFolder, finalName, buffer, mimeType, 3600);
    if (!uploaded) {
      res.status(503).json({
        ok: false,
        error: 'Bulutli xotira ulanmagan. Iltimos, R2 yoki Supabase Storage sozlamalarini tekshiring.',
      });
      return;
    }

    res.json({
      ok: true,
      storage: uploaded.storage,
      bucket: uploaded.bucket,
      storage_path: uploaded.storagePath,
      storagePath: uploaded.storagePath,
      signedUrl: uploaded.signedUrl,
      url: uploaded.signedUrl,
      expiresIn: uploaded.expiresIn,
      fileName: safeOrigName,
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

    const expiresIn = Math.min(86400, Math.max(300, Number(req.query.expiresIn) || 3600));
    const canonicalPath = `${check.bucket}/${check.objectPath}`;

    // Primary: Cloudflare R2 presigned URL when configured
    if (isR2Configured()) {
      const r2Url = await getR2PresignedUrl(canonicalPath, expiresIn);
      if (r2Url) {
        res.json({
          ok: true,
          storage: 'r2',
          storage_path: canonicalPath,
          storagePath: canonicalPath,
          signedUrl: r2Url,
          url: r2Url,
          expiresIn,
        });
        return;
      }
    }

    // Fallback: Supabase Storage signed URL
    const cfg = deps.resolveSupabaseConfig();
    const signedUrl = await createSupabaseSignedUrl(cfg, check.bucket, check.objectPath, expiresIn);
    if (!signedUrl) {
      res.status(404).json({ ok: false, error: 'Fayl uchun imzolangan havola yaratib bolmadi' });
      return;
    }

    res.json({
      ok: true,
      storage: 'supabase',
      storage_path: canonicalPath,
      storagePath: canonicalPath,
      signedUrl,
      url: signedUrl,
      expiresIn,
    });
  });

  // Authenticated raw media/PDF byte stream proxy for PDF.js <canvas> rendering (zero SSRF, strict path allowlist)
  app.get('/api/media/stream', async (req: Request, res: Response) => {
    const authHeader =
      String(req.headers.authorization || '').trim() ||
      (req.query.token ? `Bearer ${String(req.query.token).trim()}` : '');
    const user = await deps.verifyBearerWithGo(authHeader);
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
    const isSharedCenterBook =
      (check.bucket === 'library-books' || check.bucket === 'bis-library') &&
      check.ownerPrefix === 'center';
    const isChatShared = check.bucket === 'chat-media' || check.bucket === 'bis-chat-media';

    if (!isAdmin && !isSharedCenterBook && !isChatShared && check.ownerPrefix !== teacherId) {
      res.status(403).json({ ok: false, error: "Ushbu faylga kirish huquqi yo'q" });
      return;
    }

    const canonicalPath = `${check.bucket}/${check.objectPath}`;
    const ext = path.extname(check.objectPath).toLowerCase();
    const fallbackMime =
      ext === '.pdf'
        ? 'application/pdf'
        : ext === '.png'
        ? 'image/png'
        : ext === '.jpg' || ext === '.jpeg'
        ? 'image/jpeg'
        : ext === '.webp'
        ? 'image/webp'
        : ext === '.mp3'
        ? 'audio/mpeg'
        : 'application/octet-stream';

    // 1) Primary: Cloudflare R2 direct object fetch
    if (isR2Configured()) {
      const obj = await getObjectBufferFromR2(canonicalPath);
      if (obj && obj.buffer.length > 0) {
        res.setHeader('Content-Type', obj.contentType || fallbackMime);
        res.setHeader('Cache-Control', 'private, max-age=300');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.send(obj.buffer);
        return;
      }
    }

    // 2) Fallback: Supabase Storage authenticated download
    const cfg = deps.resolveSupabaseConfig();
    if (cfg.url && cfg.serviceKey) {
      const encodedObj = check.objectPath.split('/').map(encodeURIComponent).join('/');
      const sbUrl = `${cfg.url}/storage/v1/object/authenticated/${encodeURIComponent(check.bucket)}/${encodedObj}`;
      try {
        const resp = await fetch(sbUrl, {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${cfg.serviceKey}`,
            apikey: cfg.serviceKey,
          },
          signal: AbortSignal.timeout(20000),
        });
        if (resp.ok) {
          const buf = Buffer.from(await resp.arrayBuffer());
          res.setHeader(
            'Content-Type',
            String(resp.headers.get('content-type') || fallbackMime).split(';')[0]
          );
          res.setHeader('Cache-Control', 'private, max-age=300');
          res.setHeader('X-Content-Type-Options', 'nosniff');
          res.send(buf);
          return;
        }
      } catch {
        // fall through to local file check
      }
    }

    // 3) Tertiary: Local uploads directory (strict basename confinement)
    const safeLocalName = path.basename(check.objectPath);
    const localFullPath = path.resolve(deps.uploadsDir, safeLocalName);
    if (localFullPath.startsWith(path.resolve(deps.uploadsDir)) && fs.existsSync(localFullPath)) {
      res.setHeader('Content-Type', fallbackMime);
      res.setHeader('Cache-Control', 'private, max-age=300');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.sendFile(localFullPath);
      return;
    }

    res.status(404).json({ ok: false, error: 'Fayl topilmadi' });
  });

  // ==========================================================================
  // 1B. GROUP UNIT PROGRESS TRACKER (Darslarim Curriculum Center)
  //     GET  /api/groups/:groupId/unit-progress
  //     POST /api/groups/:groupId/unit-progress
  // ==========================================================================
  app.get('/api/groups/:groupId/unit-progress', async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    const teacherId = resolveTeacherUuid(user);
    const groupId = String(req.params.groupId || '').trim();
    if (!groupId) {
      res.status(400).json({ ok: false, error: 'Guruh tanlanishi shart' });
      return;
    }
    const cfg = deps.resolveSupabaseConfig();
    const progress = await getGroupUnitProgress(cfg, teacherId, groupId);
    res.json({ ok: true, progress });
  });

  app.post('/api/groups/:groupId/unit-progress', jsonLimit, async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    const teacherId = resolveTeacherUuid(user);
    const groupId = String(req.params.groupId || '').trim();
    if (!groupId) {
      res.status(400).json({ ok: false, error: 'Guruh tanlanishi shart' });
      return;
    }
    const body = req.body || {};
    const cfg = deps.resolveSupabaseConfig();
    const progress = await upsertGroupUnitProgress(cfg, teacherId, {
      groupId,
      bookId: body.bookId ?? body.book_id,
      bookTitle: body.bookTitle ?? body.book_title,
      currentUnit: body.currentUnit ?? body.current_unit,
      totalUnits: body.totalUnits ?? body.total_units,
      completedUnits: body.completedUnits ?? body.completed_units,
      extraUnits: body.extraUnits ?? body.extra_units,
    });
    res.json({ ok: true, progress });
  });

  // ==========================================================================
  // 1C. MAGPIE TTS AUDIO ENDPOINT (Dictation & Pronunciation Studio)
  //     POST /api/library/tts
  // ==========================================================================
  app.post('/api/library/tts', jsonLimit, async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    const text = String(req.body?.text || '').trim().slice(0, 1200);
    if (!text) {
      res.status(400).json({ ok: false, error: 'Ovozga aylantirish uchun matn kiriting' });
      return;
    }
    const audio = await callNvidiaTts(text);
    if (!audio) {
      res.json({
        ok: true,
        fallbackWebSpeech: true,
        text,
      });
      return;
    }
    res.json({
      ok: true,
      fallbackWebSpeech: false,
      mimeType: audio.mimeType,
      audioDataUrl: `data:${audio.mimeType};base64,${audio.buffer.toString('base64')}`,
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
      const bookFileName = `${bookId}-${sanitizeFileName(fileName).replace(/\.[^.]+$/, '')}${ext}`;
      const uploaded = await uploadMediaR2First(
        deps,
        'library-books',
        ownerFolder,
        bookFileName,
        fileBuffer,
        mimeType,
        3600
      );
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
          const cIns = await sbRest(cfg, 'POST', 'library_chunks', chunkRows.slice(i, i + 25), 'return=minimal');
          if (!cIns.ok) {
            console.error('[ragRoutes] library_chunks insert error:', cIns.status, cIns.errText);
          }
        }
        if (scheduleRows.length > 0) {
          const sIns = await sbRest(cfg, 'POST', 'lesson_unit_schedule', scheduleRows, 'return=minimal');
          if (!sIns.ok) {
            console.error('[ragRoutes] lesson_unit_schedule insert error:', sIns.status, sIns.errText);
          }
        }
      } else if (!isMissingTableError(bIns)) {
        console.error('[ragRoutes] library_books insert failed:', bIns.status, bIns.errText);
        const mapped = formatSupabaseError(bIns, "Kitob bazaga saqlanmadi. Qayta urinib ko'ring.");
        res.status(mapped.httpStatus).json({ ok: false, error: mapped.message });
        return;
      } else {
        console.warn('[ragRoutes] library_books table missing in Supabase; falling back to local store');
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
      if (ins.ok) {
        savedToSupabase = true;
      } else if (!isMissingTableError(ins)) {
        console.error('[ragRoutes] lesson_unit_schedule save failed:', ins.status, ins.errText);
        const mapped = formatSupabaseError(ins, "Dars rejasi bazaga saqlanmadi. Qayta urinib ko'ring.");
        res.status(mapped.httpStatus).json({ ok: false, error: mapped.message });
        return;
      }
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
  // 4. REAL 3-TIER PEDAGOGICAL STUDIO (lesson_plan | homework | ielts_test | voice_dictation)
  //    Supports Unit OR Exact Page Range (pageStart..pageEnd), On-Demand Book Indexing,
  //    Strict Structured JSON Preview, Zero Fake Stubs & Magpie TTS Audio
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
      bookTitle: requestedBookTitle = '',
      groupId = '',
      groupName = '',
      scopeMode = 'unit',
      unitNumber,
      pageStart,
      pageEnd,
      type = 'lesson_plan',
      difficulty = 'standard',
      questionCount = 10,
      topic = '',
      fallbackText = '',
    } = req.body || {};

    if (!bookId && !String(topic || '').trim()) {
      res.status(400).json({ ok: false, error: 'Kitob yoki mavzu tanlanishi shart' });
      return;
    }

    const rawType = String(type || 'lesson_plan').trim().toLowerCase();
    const genType: 'lesson_plan' | 'homework' | 'ielts_test' | 'voice_dictation' =
      rawType === 'exercises' || rawType === 'homework'
        ? 'homework'
        : rawType === 'ielts_test'
        ? 'ielts_test'
        : rawType === 'voice_test' || rawType === 'voice_dictation' || rawType === 'dictation'
        ? 'voice_dictation'
        : 'lesson_plan';

    const rawDiff = String(difficulty || 'standard').trim().toLowerCase();
    const genDiff: 'standard' | 'intermediate' | 'ielts_hard' =
      rawDiff === 'ielts_hard'
        ? 'ielts_hard'
        : rawDiff === 'intermediate'
        ? 'intermediate'
        : 'standard';

    const safeCount = Math.max(5, Math.min(20, Math.round(Number(questionCount) || 10)));
    const isPagesScope =
      scopeMode === 'pages' ||
      (pageStart != null && pageStart !== '') ||
      (pageEnd != null && pageEnd !== '');
    const pStart = pageStart != null && pageStart !== '' ? Math.max(1, Math.floor(Number(pageStart))) : null;
    const pEnd = pageEnd != null && pageEnd !== '' ? Math.max(1, Math.floor(Number(pageEnd))) : null;
    const unitNum =
      !isPagesScope && unitNumber != null && unitNumber !== '' ? Number(unitNumber) : null;

    const cfg = deps.resolveSupabaseConfig();
    let resolvedBookTitle = String(requestedBookTitle || '').trim();
    let bookRow: any = null;
    let candidateChunks: Array<{ unit_number: number; page_number: number; content: string; book_id: string }> = [];

    // Resolve book metadata for title & potential on-demand indexing
    if (bookId && cfg.url && cfg.serviceKey && isUuid(String(bookId))) {
      const bMeta = await sbRest(
        cfg,
        'GET',
        `library_books?id=eq.${encodeURIComponent(String(bookId))}&limit=1`
      );
      if (bMeta.ok && Array.isArray(bMeta.data) && bMeta.data[0]) {
        bookRow = bMeta.data[0];
        if (!resolvedBookTitle) resolvedBookTitle = String(bookRow.title || '');
      }
    }

    const searchQuery =
      String(topic || '').trim() ||
      (isPagesScope
        ? `${resolvedBookTitle} pages ${pStart ?? 1}-${pEnd ?? pStart ?? 5} ${genType} ${genDiff}`
        : `${resolvedBookTitle} Unit ${unitNum ?? 1} ${genType} ${genDiff}`);

    // Step 1: Retrieve chunks strictly by page range OR unit + pgvector semantic search
    if (bookId && cfg.url && cfg.serviceKey && isUuid(teacherId) && isUuid(String(bookId))) {
      if (isPagesScope && (pStart !== null || pEnd !== null)) {
        const filters = [`book_id=eq.${encodeURIComponent(String(bookId))}`];
        const lo = pStart !== null && pEnd !== null ? Math.min(pStart, pEnd) : pStart ?? 1;
        const hi = pStart !== null && pEnd !== null ? Math.max(pStart, pEnd) : pEnd ?? lo + 10;
        filters.push(`page_number=gte.${lo}`);
        filters.push(`page_number=lte.${hi}`);
        const pRes = await sbRest(
          cfg,
          'GET',
          `library_chunks?${filters.join('&')}&select=book_id,unit_number,page_number,content&order=page_number.asc&limit=30`
        );
        if (pRes.ok && Array.isArray(pRes.data)) {
          candidateChunks = pRes.data;
        }
      } else {
        const qVecs = await callNvidiaEmbeddings([searchQuery], 'query');
        if (qVecs && qVecs[0]) {
          const rpcRes = await sbRest(cfg, 'POST', 'rpc/match_library_chunks', {
            p_query_embedding: `[${qVecs[0].join(',')}]`,
            p_teacher_id: teacherId,
            p_book_id: String(bookId),
            p_unit_number: unitNum,
            p_match_count: 12,
          });
          if (rpcRes.ok && Array.isArray(rpcRes.data) && rpcRes.data.length > 0) {
            candidateChunks = rpcRes.data;
          }
        }
        if (candidateChunks.length === 0) {
          const filters = [`book_id=eq.${encodeURIComponent(String(bookId))}`];
          if (unitNum !== null && Number.isFinite(unitNum)) {
            filters.push(`unit_number=eq.${unitNum}`);
          }
          const cRes = await sbRest(
            cfg,
            'GET',
            `library_chunks?${filters.join('&')}&select=book_id,unit_number,page_number,content&order=page_number.asc&limit=30`
          );
          if (cRes.ok && Array.isArray(cRes.data)) {
            candidateChunks = cRes.data;
          }
        }
      }

      // On-demand automatic book indexing when a book has 0 chunks in library_chunks
      if (candidateChunks.length === 0 && bookRow?.file_path) {
        try {
          let fileBuf: Buffer | null = null;
          const filePath = String(bookRow.file_path);
          if (isR2Configured()) {
            const r2Obj = await getObjectBufferFromR2(filePath);
            if (r2Obj?.buffer?.length) fileBuf = r2Obj.buffer;
          }
          if (!fileBuf) {
            const pathCheck = validateStoragePath(filePath);
            if (pathCheck.valid) {
              const encObj = pathCheck.objectPath.split('/').map(encodeURIComponent).join('/');
              const dl = await fetch(
                `${cfg.url}/storage/v1/object/authenticated/${encodeURIComponent(pathCheck.bucket)}/${encObj}`,
                {
                  headers: { Authorization: `Bearer ${cfg.serviceKey}`, apikey: cfg.serviceKey },
                  signal: AbortSignal.timeout(15000),
                }
              );
              if (dl.ok) fileBuf = Buffer.from(await dl.arrayBuffer());
            }
          }
          if (fileBuf && fileBuf.length > 0) {
            const ext = path.extname(filePath).toLowerCase();
            const mime = ext === '.pdf' ? 'application/pdf' : ext === '.docx' ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' : 'text/plain';
            const parsedText =
              (await callNvidiaParseDocument({ buffer: fileBuf, mimeType: mime, fileName: path.basename(filePath) })) ||
              extractTextFromBuffer(fileBuf, path.basename(filePath), mime);
            if (parsedText && parsedText.length > 30) {
              const { chunks } = detectUnitsAndChunkText(parsedText, resolvedBookTitle || 'Darslik', Number(bookRow.total_units) || 12);
              const indexedRows = chunks.slice(0, 120).map((c) => ({
                id: crypto.randomUUID(),
                book_id: String(bookId),
                teacher_id: teacherId,
                group_id: String(bookRow.group_id || groupId || ''),
                unit_number: c.unitNumber || 1,
                page_number: c.pageApprox || 1,
                content: c.contentText,
                metadata: { unitLabel: c.unitLabel, chunkIndex: c.chunkIndex, keywords: c.keywords },
              }));
              for (let i = 0; i < indexedRows.length; i += 25) {
                await sbRest(cfg, 'POST', 'library_chunks', indexedRows.slice(i, i + 25), 'return=minimal');
              }
              const scoped = isPagesScope
                ? filterChunksByPageRange(indexedRows, pStart, pEnd)
                : unitNum !== null
                ? indexedRows.filter((r) => r.unit_number === unitNum)
                : indexedRows;
              candidateChunks = (scoped.length > 0 ? scoped : indexedRows).slice(0, 20).map((r) => ({
                book_id: String(bookId),
                unit_number: r.unit_number,
                page_number: r.page_number,
                content: r.content,
              }));
            }
          }
        } catch (idxErr: any) {
          console.warn('[ragRoutes] On-demand indexing warning:', idxErr?.message || idxErr);
        }
      }
    }

    // Local store fallback (with corrected argument order!)
    if (candidateChunks.length === 0 && bookId) {
      const store = readLocalStore();
      if (!resolvedBookTitle) {
        const localBook = store.books.find((b) => b.id === String(bookId));
        if (localBook?.title) resolvedBookTitle = String(localBook.title);
      }
      let localChunks = store.chunks.filter(
        (c) => c.book_id === String(bookId) && (c.teacher_id === teacherId || c.is_center_book === true)
      );
      if (isPagesScope) {
        const ranged = filterChunksByPageRange(localChunks, pStart, pEnd);
        if (ranged.length > 0) localChunks = ranged;
      } else if (unitNum !== null) {
        const byUnit = localChunks.filter((c) => c.unit_number === unitNum);
        if (byUnit.length > 0) localChunks = byUnit;
      }
      if (localChunks.length > 0) {
        const mappedForRag = localChunks.map((c, idx) => ({
          chunkIndex: idx,
          unitNumber: c.unit_number || 1,
          unitLabel: `Unit ${c.unit_number || 1}`,
          pageApprox: c.page_number || 1,
          contentText: c.content || '',
          keywords: c.metadata?.keywords || [],
        }));
        const retrieved = retrieveTopRagChunks(mappedForRag, searchQuery, 8, unitNum ?? undefined);
        candidateChunks = retrieved.map((r) => ({
          book_id: String(bookId),
          unit_number: r.unitNumber,
          page_number: r.pageApprox,
          content: r.contentText,
        }));
      }
    }

    // Optional fallback text supplied by UI for built-in sample books
    if (candidateChunks.length === 0 && String(fallbackText || '').trim().length > 30) {
      const { chunks } = detectUnitsAndChunkText(String(fallbackText), resolvedBookTitle || 'Darslik');
      const scoped = isPagesScope
        ? filterChunksByPageRange(chunks, pStart, pEnd)
        : unitNum !== null
        ? chunks.filter((c) => c.unitNumber === unitNum)
        : chunks;
      candidateChunks = (scoped.length > 0 ? scoped : chunks).slice(0, 8).map((c) => ({
        book_id: String(bookId || 'sample'),
        unit_number: c.unitNumber,
        page_number: c.pageApprox,
        content: c.contentText,
      }));
    }

    // Step 2: Rerank passages via NVIDIA Rerank
    const topChunks = await callNvidiaRerank(searchQuery, candidateChunks, 8);
    const contextPassages = topChunks
      .map(
        (c, i) =>
          `[Manba ${i + 1} | Unit ${c.unit_number}, ${c.page_number}-bet]\n${String(c.content || '').slice(0, 950)}`
      )
      .join('\n\n');

    const scopeLabel = isPagesScope
      ? `${pStart ?? 1}–${pEnd ?? pStart ?? 5}-betlar`
      : `Unit ${unitNum ?? 1}`;
    const displayBook = resolvedBookTitle || 'Tanlangan darslik';

    const difficultySpec: Record<'standard' | 'intermediate' | 'ielts_hard', string> = {
      standard:
        'TIER 1 — STANDART (A2-B1): Clear direct comprehension, foundational grammar & vocabulary exercises directly matching the unit.',
      intermediate:
        "TIER 2 — O'RTACHA (B1+-B2): Applied grammar transformation, contextual collocations, error correction, and moderate distractors.",
      ielts_hard:
        'TIER 3 — CHUQURLASHTIRILGAN / IELTS QIYIN (B2+-C1 / Band 7.5-8.5): Authentic IELTS True/False/Not Given, Matching Headings, Word-limit Gap-Fill (NO MORE THAN TWO WORDS), subtle academic paraphrasing and tricky distractors.',
    };

    const modeContract: Record<typeof genType, string> = {
      lesson_plan: [
        'MODE: SINF DARS REJASI (90-minute in-class teacher lesson plan).',
        'Include interactive classroom warm-up, whiteboard examples, controlled practice, communicative pair/team activity, and wrap-up.',
        'Populate "lesson_sections" with 5 timed stages AND populate "questions" with 5 quick in-class check questions.',
      ].join(' '),
      homework: [
        'MODE: INDIVIDUAL UYGA VAZIFA / TEST (strictly solo self-study assignment for each student).',
        'CRITICAL PEDAGOGY RULE: ZERO classroom pair work, ZERO team games, ZERO group discussions! Every single item must be solvable individually at home.',
        `Generate exactly ${safeCount} varied, authentic questions (multiple_choice, gap_fill, error_correction, sentence_transformation) with options (where applicable), exact correct_answer, concise literary Uzbek explanation_uz, and source_page.`,
      ].join(' '),
      ielts_test: [
        'MODE: CHUQURLASHTIRILGAN / IELTS TEST (authentic exam simulator).',
        `Generate exactly ${safeCount} authentic IELTS-style items mixing "tfng" (True / False / Not Given), "matching_headings", "gap_fill" (NO MORE THAN TWO WORDS), and "multiple_choice" grounded in the passages.`,
        'Every question MUST have exact correct_answer, Uzbek explanation_uz explaining why distractors fail, and source_page.',
      ].join(' '),
      voice_dictation: [
        'MODE: SPEAKING & DICTATION STUDIO.',
        'Extract 10 high-value English vocabulary words directly from the passages into "vocab_items" (word, phonetic IPA, definition_uz, example sentence, source_page).',
        'Generate 3 authentic IELTS Speaking parts (Part 1, Part 2 Cue Card, Part 3 Discussion) in "speaking_parts" AND 6 dictation/pronunciation check items in "questions".',
        'Include a clean 3-4 sentence natural English "audio_script" using the target words for TTS playback.',
      ].join(' '),
    };

    const systemPrompt = [
      'You are an expert IELTS & English methodologist inside BIS English School.',
      'Return ONLY valid JSON matching the exact schema below. No markdown fences, no commentary outside JSON.',
      'All teacher notes, titles, and explanations MUST be in clean, polished literary Uzbek (Latin script). Keep English test stems, options, and vocabulary in natural academic English.',
      'ZERO emojis. ZERO AI model names. ZERO database terms. Cite exact source_page integers from the provided passages.',
      difficultySpec[genDiff],
      modeContract[genType],
    ].join('\n');

    const userPrompt = [
      `Kitob: ${displayBook}`,
      `Guruh: ${groupName || groupId || 'Tanlangan guruh'}`,
      `Qamrov: ${scopeLabel}`,
      topic ? `Qo'shimcha mavzu/talab: ${String(topic).trim()}` : '',
      '',
      'REQUIRED JSON SCHEMA:',
      '{',
      '  "title": "Uzbek title of the generated material",',
      '  "summary_uz": "2-sentence literary Uzbek overview for the teacher",',
      '  "lesson_sections": [{"stage": "Warm-up", "duration_min": 10, "activity_uz": "concrete teacher steps", "board_examples": ["example 1"], "source_page": 1}],',
      '  "questions": [{"id": "q1", "type": "multiple_choice|gap_fill|tfng|matching_headings|error_correction|dictation", "prompt": "English question stem", "options": ["A) ...", "B) ...", "C) ...", "D) ..."], "correct_answer": "exact answer", "explanation_uz": "concise Uzbek explanation", "source_page": 1}],',
      '  "vocab_items": [{"word": "english word", "phonetic": "/.../", "definition_uz": "o\'zbekcha ma\'nosi", "example": "English context sentence", "source_page": 1}],',
      '  "speaking_parts": [{"part": "Part 1", "prompt": "English speaking prompt", "target_vocab": ["word1", "word2"], "follow_ups": ["question 1"]}],',
      '  "audio_script": "short English dictation/listening script if voice_dictation else empty string"',
      '}',
      '',
      'TEXTBOOK EXCERPTS:',
      contextPassages ||
        `Kitob matni hali to'liq indekslanmagan. ${displayBook} (${scopeLabel}) mavzusiga mos haqiqiy o'quv materiallarini tuzing.`,
    ]
      .filter(Boolean)
      .join('\n');

    const llmRes = await callNvidiaChat({
      task: 'reasoning',
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      maxTokens: 2800,
      temperature: 0.25,
    });

    if (!llmRes?.text || !String(llmRes.text).trim()) {
      console.error('[ragRoutes] /api/library/generate AI call failed for bookId=', bookId, 'type=', genType);
      res.status(502).json({
        ok: false,
        error: "Material yaratib bo'lmadi. Birozdan so'ng qayta urinib ko'ring.",
      });
      return;
    }

    const parsedJson = parseJsonSafely(llmRes.text);
    const defaultPage = topChunks[0]?.page_number || pStart || 1;

    const normalizedQuestions = Array.isArray(parsedJson?.questions)
      ? parsedJson.questions
          .map((q: any, idx: number) => ({
            id: String(q?.id || `q_${idx + 1}`),
            type: String(q?.type || (genType === 'ielts_test' ? 'tfng' : 'multiple_choice')),
            prompt: sanitizeUzbekAiReply(q?.prompt || q?.question || ''),
            options: Array.isArray(q?.options)
              ? q.options.map((o: any) => sanitizeUzbekAiReply(o)).filter(Boolean)
              : [],
            correct_answer: sanitizeUzbekAiReply(q?.correct_answer || q?.answer || ''),
            explanation_uz: sanitizeUzbekAiReply(q?.explanation_uz || q?.explanation || ''),
            source_page: Number(q?.source_page) || defaultPage,
          }))
          .filter((q: any) => q.prompt.length > 3)
      : [];

    const extractedVocabFallback =
      genType === 'voice_dictation' && (!Array.isArray(parsedJson?.vocab_items) || parsedJson.vocab_items.length === 0)
        ? extractKeyVocabularyFromChunks(topChunks, 8).map((v) => ({
            word: v.word,
            phonetic: '',
            definition_uz: "Darslik matnidagi tayanch so'z",
            example: `Use "${v.word}" in a complete sentence.`,
            source_page: v.source_page,
          }))
        : [];

    const normalizedVocab = Array.isArray(parsedJson?.vocab_items) && parsedJson.vocab_items.length > 0
      ? parsedJson.vocab_items
          .map((v: any) => ({
            word: String(v?.word || '').trim(),
            phonetic: String(v?.phonetic || '').trim(),
            definition_uz: sanitizeUzbekAiReply(v?.definition_uz || ''),
            example: sanitizeUzbekAiReply(v?.example || ''),
            source_page: Number(v?.source_page) || defaultPage,
          }))
          .filter((v: any) => v.word.length >= 2)
      : extractedVocabFallback;

    const normalizedSections = Array.isArray(parsedJson?.lesson_sections)
      ? parsedJson.lesson_sections
          .map((s: any) => ({
            stage: sanitizeUzbekAiReply(s?.stage || 'Bosqich'),
            duration_min: Math.max(5, Math.min(45, Number(s?.duration_min) || 15)),
            activity_uz: sanitizeUzbekAiReply(s?.activity_uz || s?.activity || ''),
            board_examples: Array.isArray(s?.board_examples)
              ? s.board_examples.map((e: any) => sanitizeUzbekAiReply(e)).filter(Boolean)
              : [],
            source_page: Number(s?.source_page) || defaultPage,
          }))
          .filter((s: any) => s.activity_uz.length > 3)
      : [];

    const normalizedSpeaking = Array.isArray(parsedJson?.speaking_parts)
      ? parsedJson.speaking_parts
          .map((sp: any) => ({
            part: sanitizeUzbekAiReply(sp?.part || 'Part 1'),
            prompt: sanitizeUzbekAiReply(sp?.prompt || ''),
            target_vocab: Array.isArray(sp?.target_vocab) ? sp.target_vocab.map(String) : [],
            follow_ups: Array.isArray(sp?.follow_ups) ? sp.follow_ups.map((f: any) => sanitizeUzbekAiReply(f)) : [],
          }))
          .filter((sp: any) => sp.prompt.length > 3)
      : [];

    const titleOut = sanitizeUzbekAiReply(
      parsedJson?.title || `${displayBook} — ${scopeLabel}`
    );
    const summaryOut = sanitizeUzbekAiReply(parsedJson?.summary_uz || '');
    const audioScript = sanitizeUzbekAiReply(parsedJson?.audio_script || '');

    // Render crisp Markdown summary alongside structured JSON for backwards-compatible viewers
    const mdLines: string[] = [`# ${titleOut}`];
    if (summaryOut) mdLines.push('', summaryOut);
    if (normalizedSections.length > 0) {
      mdLines.push('', '## Dars bosqichlari');
      normalizedSections.forEach((sec: any, idx: number) => {
        mdLines.push(`${idx + 1}. **${sec.stage}** (${sec.duration_min} daq) [${sec.source_page}-bet]: ${sec.activity_uz}`);
      });
    }
    if (normalizedVocab.length > 0) {
      mdLines.push('', "## Tayanch lug'at (Dictation & Speaking)");
      normalizedVocab.forEach((v: any, idx: number) => {
        mdLines.push(`${idx + 1}. **${v.word}** ${v.phonetic} — ${v.definition_uz} [${v.source_page}-bet]`);
      });
    }
    if (normalizedQuestions.length > 0) {
      mdLines.push('', '## Savollar');
      normalizedQuestions.forEach((q: any, idx: number) => {
        mdLines.push(`${idx + 1}. ${q.prompt} [${q.source_page}-bet]`);
        if (q.options.length > 0) {
          mdLines.push(`   ${q.options.join(' | ')}`);
        }
      });
    }
    if (normalizedSpeaking.length > 0) {
      mdLines.push('', '## Speaking topshiriqlari');
      normalizedSpeaking.forEach((sp: any) => {
        mdLines.push(`- **${sp.part}:** ${sp.prompt}`);
      });
    }
    const generatedContent =
      parsedJson && (normalizedQuestions.length > 0 || normalizedSections.length > 0 || normalizedVocab.length > 0)
        ? mdLines.join('\n')
        : sanitizeUzbekAiReply(llmRes.text);

    // Optional Magpie TTS audio clip for voice_dictation
    let audioAttachment: { storage_path?: string; signedUrl?: string; audioDataUrl?: string; script?: string } | undefined;
    if (genType === 'voice_dictation') {
      const ttsText =
        audioScript ||
        normalizedVocab.map((v: any) => v.word).join('. ') ||
        generatedContent.slice(0, 400);
      if (ttsText) {
        const ttsAudio = await callNvidiaTts(ttsText);
        if (ttsAudio) {
          const ownerFolder = teacherId.replace(/[^a-zA-Z0-9_-]/g, '');
          const uploadedAudio = await uploadMediaR2First(
            deps,
            'library-books',
            ownerFolder,
            `tts-${bookId || 'studio'}.mp3`,
            ttsAudio.buffer,
            ttsAudio.mimeType,
            3600
          );
          audioAttachment = uploadedAudio
            ? {
                storage_path: uploadedAudio.storagePath,
                signedUrl: uploadedAudio.signedUrl,
                script: ttsText,
              }
            : {
                audioDataUrl: `data:${ttsAudio.mimeType};base64,${ttsAudio.buffer.toString('base64')}`,
                script: ttsText,
              };
        } else {
          audioAttachment = { script: ttsText };
        }
      }
    }

    res.json({
      ok: true,
      bookId: String(bookId || ''),
      groupId: String(groupId || ''),
      source_book: displayBook,
      unit_or_pages: scopeLabel,
      scopeMode: isPagesScope ? 'pages' : 'unit',
      unitNumber: unitNum,
      pageStart: pStart,
      pageEnd: pEnd,
      type: genType,
      mode: genType,
      difficulty: genDiff,
      shuffle_per_student: genType === 'homework' || genType === 'ielts_test',
      title: titleOut,
      summary_uz: summaryOut,
      lesson_sections: normalizedSections,
      questions: normalizedQuestions,
      vocab_items: normalizedVocab,
      speaking_parts: normalizedSpeaking,
      answer_key: normalizedQuestions.map((q: any, idx: number) => ({
        index: idx + 1,
        id: q.id,
        correct_answer: q.correct_answer,
        explanation_uz: q.explanation_uz,
        source_page: q.source_page,
      })),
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
      if (ins.ok) {
        saved = true;
      } else if (!isMissingTableError(ins)) {
        console.error('[ragRoutes] homework_assignments insert failed:', ins.status, ins.errText);
        const mapped = formatSupabaseError(ins, "Uyga vazifa bazaga saqlanmadi. Qayta urinib ko'ring.");
        res.status(mapped.httpStatus).json({ ok: false, error: mapped.message });
        return;
      }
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
    const {
      assignmentId,
      assignment_id,
      studentId,
      student_id,
      answerJson,
      answer_json,
      audioPath,
      audio_path,
      audioDataUrl,
      filePath,
      file_path,
      fileDataUrl,
      fileName,
    } = req.body || {};
    const targetAssignmentId = String(assignmentId || assignment_id || '').trim();
    if (!targetAssignmentId) {
      res.status(400).json({ ok: false, error: 'Vazifa identifikatori talab qilinadi' });
      return;
    }

    const ownerFolder = resolveTeacherUuid(user).replace(/[^a-zA-Z0-9_-]/g, '') || 'homework';
    let resolvedAudioPath = String(audio_path || audioPath || '').trim();
    let resolvedFilePath = String(file_path || filePath || '').trim();

    if (!resolvedAudioPath && typeof audioDataUrl === 'string' && audioDataUrl.startsWith('data:')) {
      const comma = audioDataUrl.indexOf(',');
      if (comma > 0) {
        const mime = audioDataUrl.slice(5, comma).split(';')[0] || 'audio/webm';
        const buf = Buffer.from(audioDataUrl.slice(comma + 1), 'base64');
        if (buf.length > 0 && buf.length <= MAX_FILE_BYTES) {
          const ext = resolveSafeExt('voice.webm', mime) || '.webm';
          const up = await uploadMediaR2First(deps, 'homework-files', ownerFolder, `hw-audio${ext}`, buf, mime, 3600);
          if (up) resolvedAudioPath = up.storagePath;
        }
      }
    }

    if (!resolvedFilePath && typeof fileDataUrl === 'string' && fileDataUrl.startsWith('data:')) {
      const comma = fileDataUrl.indexOf(',');
      if (comma > 0) {
        const mime = fileDataUrl.slice(5, comma).split(';')[0] || 'application/octet-stream';
        const buf = Buffer.from(fileDataUrl.slice(comma + 1), 'base64');
        if (buf.length > 0 && buf.length <= MAX_FILE_BYTES) {
          const ext = resolveSafeExt(String(fileName || 'homework.bin'), mime);
          if (ext) {
            const up = await uploadMediaR2First(
              deps,
              'homework-files',
              ownerFolder,
              sanitizeFileName(String(fileName || `hw-file${ext}`)),
              buf,
              mime,
              3600
            );
            if (up) resolvedFilePath = up.storagePath;
          }
        }
      }
    }

    const record = {
      id: crypto.randomUUID(),
      assignment_id: targetAssignmentId,
      student_id: String(studentId || student_id || resolveTeacherUuid(user)),
      submitted_at: getTashkentNow().iso,
      answer_json: answer_json || answerJson || {},
      audio_path: resolvedAudioPath,
      file_path: resolvedFilePath,
      status: 'submitted',
    };

    const cfg = deps.resolveSupabaseConfig();
    let saved = false;
    if (cfg.url && cfg.serviceKey && isUuid(targetAssignmentId)) {
      const ins = await sbRest(cfg, 'POST', 'homework_submissions', record, 'return=representation');
      if (ins.ok) {
        saved = true;
      } else if (!isMissingTableError(ins)) {
        console.error('[ragRoutes] homework_submissions insert failed:', ins.status, ins.errText);
        const mapped = formatSupabaseError(ins, "Topshiriq bazaga saqlanmadi. Qayta urinib ko'ring.");
        res.status(mapped.httpStatus).json({ ok: false, error: mapped.message });
        return;
      }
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
      vocabAnswers: vocabAnswersText,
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
        const patchRes = await sbRest(
          cfg,
          'PATCH',
          `homework_submissions?id=eq.${encodeURIComponent(submission.id)}`,
          { status: 'reviewed' },
          'return=minimal'
        );
        if (!patchRes.ok && !isMissingTableError(patchRes)) {
          console.error('[ragRoutes] homework_submissions status patch failed:', patchRes.status, patchRes.errText);
        }
      } else if (!isMissingTableError(ins)) {
        console.error('[ragRoutes] homework_ai_reviews insert failed:', ins.status, ins.errText);
        const mapped = formatSupabaseError(ins, "Tekshiruv natijasi bazaga saqlanmadi. Qayta urinib ko'ring.");
        res.status(mapped.httpStatus).json({ ok: false, error: mapped.message });
        return;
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
      aiOffline: !parsedAi,
      matched_words: evidence.matchedWords,
      missed_words: evidence.missedWords,
      review: {
        ...reviewRecord,
        matched_words: evidence.matchedWords,
        missed_words: evidence.missedWords,
      },
    });
  });
}
