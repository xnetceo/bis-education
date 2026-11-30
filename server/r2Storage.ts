import crypto from 'node:crypto';
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  HeadObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

export const R2_ALLOWED_PREFIXES = [
  'chat-media',
  'library-books',
  'course-books',
  'homework-files',
] as const;

export type R2MediaPrefix = (typeof R2_ALLOWED_PREFIXES)[number];

export interface R2Config {
  configured: boolean;
  accountId: string;
  endpoint: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucketName: string;
}

export interface R2UploadResult {
  ok: true;
  storage: 'r2';
  storagePath: string;
  signedUrl: string;
  expiresIn: number;
  bucket: string;
}

let cachedClientKey = '';
let cachedClient: S3Client | null = null;

function cleanEnvVal(v: unknown): string {
  return String(v || '')
    .trim()
    .replace(/^['"]+|['"]+$/g, '')
    .trim();
}

export function getR2Config(env: NodeJS.ProcessEnv = process.env): R2Config {
  const accountId = cleanEnvVal(
    env.R2_ACCOUNT_ID || env.CLOUDFLARE_ACCOUNT_ID || env.CF_ACCOUNT_ID || env.CLOUDFLARE_R2_ACCOUNT_ID
  );
  const accessKeyId = cleanEnvVal(
    env.R2_ACCESS_KEY_ID ||
      env.R2_ACCESS_KEY ||
      env.CLOUDFLARE_R2_ACCESS_KEY_ID ||
      env.CLOUDFLARE_R2_ACCESS_KEY ||
      env.CF_R2_ACCESS_KEY_ID ||
      env.R2_KEY_ID ||
      env.S3_ACCESS_KEY_ID
  );
  const secretAccessKey = cleanEnvVal(
    env.R2_SECRET_ACCESS_KEY ||
      env.R2_SECRET_KEY ||
      env.CLOUDFLARE_R2_SECRET_ACCESS_KEY ||
      env.CLOUDFLARE_R2_SECRET_KEY ||
      env.CF_R2_SECRET_ACCESS_KEY ||
      env.S3_SECRET_ACCESS_KEY
  );
  const bucketName = cleanEnvVal(
    env.R2_BUCKET_NAME || env.R2_BUCKET || env.CLOUDFLARE_R2_BUCKET_NAME || env.CLOUDFLARE_R2_BUCKET || env.CF_R2_BUCKET
  );
  let endpoint = cleanEnvVal(
    env.R2_ENDPOINT || env.R2_ENDPOINT_URL || env.R2_S3_ENDPOINT || env.CLOUDFLARE_R2_ENDPOINT || env.CF_R2_ENDPOINT
  ).replace(/\/+$/, '');
  if (!endpoint && accountId) {
    endpoint = `https://${accountId}.r2.cloudflarestorage.com`;
  }

  const configured = Boolean(endpoint && accessKeyId && secretAccessKey && bucketName);
  return {
    configured,
    accountId,
    endpoint,
    accessKeyId,
    secretAccessKey,
    bucketName,
  };
}

export function isR2Configured(env: NodeJS.ProcessEnv = process.env): boolean {
  return getR2Config(env).configured;
}

function getR2Client(cfg: R2Config): S3Client | null {
  if (!cfg.configured) return null;
  const key = `${cfg.endpoint}|${cfg.accessKeyId}|${cfg.bucketName}`;
  if (cachedClient && cachedClientKey === key) {
    return cachedClient;
  }
  cachedClient = new S3Client({
    region: 'auto',
    endpoint: cfg.endpoint,
    credentials: {
      accessKeyId: cfg.accessKeyId,
      secretAccessKey: cfg.secretAccessKey,
    },
    forcePathStyle: true,
  });
  cachedClientKey = key;
  return cachedClient;
}

export function normalizeR2Prefix(bucketOrPrefix?: string): R2MediaPrefix {
  const raw = String(bucketOrPrefix || '')
    .trim()
    .toLowerCase();
  if (raw === 'course-books') {
    return 'course-books';
  }
  if (
    raw === 'library-books' ||
    raw === 'bis-library' ||
    raw === 'library' ||
    raw === 'books'
  ) {
    return 'library-books';
  }
  if (
    raw === 'homework-files' ||
    raw === 'homework' ||
    raw === 'bis-homework' ||
    raw === 'submissions'
  ) {
    return 'homework-files';
  }
  return 'chat-media';
}

export function sanitizeR2Segment(raw: string, fallback = 'user'): string {
  const cleaned = String(raw || '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
  return cleaned || fallback;
}

export function sanitizeR2FileName(rawName: string, fallbackExt = 'bin'): string {
  const base = String(rawName || '')
    .replace(/\\/g, '/')
    .split('/')
    .pop() || 'file';
  const safe = base
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 96);
  if (!safe) {
    return `file.${fallbackExt}`;
  }
  if (!safe.includes('.') && fallbackExt) {
    return `${safe}.${fallbackExt}`;
  }
  return safe;
}

export function validateR2StoragePath(rawPath: string): {
  valid: boolean;
  prefix?: R2MediaPrefix;
  normalizedPath?: string;
  error?: string;
} {
  const trimmed = String(rawPath || '').trim().replace(/^\/+/, '');
  if (!trimmed || trimmed.length > 512) {
    return { valid: false, error: "Fayl manzili noto'g'ri" };
  }
  if (
    trimmed.includes('..') ||
    trimmed.includes('\\') ||
    /[\x00-\x1f\x7f]/.test(trimmed)
  ) {
    return { valid: false, error: "Xavfsiz bo'lmagan fayl manzili" };
  }

  const slashIdx = trimmed.indexOf('/');
  if (slashIdx <= 0 || slashIdx >= trimmed.length - 1) {
    return { valid: false, error: "Fayl prefiksi noto'g'ri" };
  }

  const head = trimmed.slice(0, slashIdx).toLowerCase();
  const tail = trimmed.slice(slashIdx + 1).replace(/^\/+/, '');
  if (!tail || tail.includes('..')) {
    return { valid: false, error: "Fayl nomi noto'g'ri" };
  }

  const prefixMap: Record<string, R2MediaPrefix> = {
    'chat-media': 'chat-media',
    'bis-chat-media': 'chat-media',
    'bis-avatars': 'chat-media',
    'library-books': 'library-books',
    'course-books': 'course-books',
    'bis-library': 'library-books',
    'homework-files': 'homework-files',
    'bis-homework': 'homework-files',
  };

  const mapped = prefixMap[head];
  if (!mapped) {
    return { valid: false, error: 'Ruxsat etilmagan saqlash bo\'limi' };
  }

  return {
    valid: true,
    prefix: mapped,
    normalizedPath: `${mapped}/${tail}`,
  };
}

export async function uploadBufferToR2(opts: {
  prefix?: string;
  bucket?: string;
  ownerFolder: string;
  fileName: string;
  buffer: Buffer;
  contentType: string;
  expiresInSeconds?: number;
}): Promise<R2UploadResult | null> {
  const cfg = getR2Config();
  const client = getR2Client(cfg);
  if (!client) return null;

  const prefix = normalizeR2Prefix(opts.prefix || opts.bucket);
  const owner = sanitizeR2Segment(opts.ownerFolder, 'teacher');
  const cleanName = sanitizeR2FileName(opts.fileName, 'bin');
  const uniquePrefix = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  const objectKey = `${prefix}/${owner}/${uniquePrefix}-${cleanName}`;
  const expiresIn = Math.max(60, Math.min(604800, Number(opts.expiresInSeconds) || 3600));

  try {
    await client.send(
      new PutObjectCommand({
        Bucket: cfg.bucketName,
        Key: objectKey,
        Body: opts.buffer,
        ContentType: opts.contentType || 'application/octet-stream',
        CacheControl: 'private, max-age=31536000',
      })
    );

    const signedUrl = await getSignedUrl(
      client,
      new GetObjectCommand({
        Bucket: cfg.bucketName,
        Key: objectKey,
      }),
      { expiresIn }
    );

    return {
      ok: true,
      storage: 'r2',
      storagePath: objectKey,
      signedUrl,
      expiresIn,
      bucket: cfg.bucketName,
    };
  } catch (err: any) {
    console.warn('[BIS-R2] Upload failed, will fall back to Supabase Storage:', err?.message || err);
    return null;
  }
}

export async function getR2PresignedUrl(
  storagePath: string,
  expiresInSeconds = 3600
): Promise<string | null> {
  const cfg = getR2Config();
  const client = getR2Client(cfg);
  if (!client) return null;

  const check = validateR2StoragePath(storagePath);
  if (!check.valid || !check.normalizedPath) return null;

  const expiresIn = Math.max(60, Math.min(604800, Number(expiresInSeconds) || 3600));
  try {
    return await getSignedUrl(
      client,
      new GetObjectCommand({
        Bucket: cfg.bucketName,
        Key: check.normalizedPath,
      }),
      { expiresIn }
    );
  } catch (err: any) {
    console.warn('[BIS-R2] Presigned URL generation failed:', err?.message || err);
    return null;
  }
}

export async function getObjectBufferFromR2(
  storagePath: string
): Promise<{ buffer: Buffer; contentType: string } | null> {
  const cfg = getR2Config();
  const client = getR2Client(cfg);
  if (!client) return null;

  const check = validateR2StoragePath(storagePath);
  if (!check.valid || !check.normalizedPath) return null;

  try {
    const out = await client.send(
      new GetObjectCommand({
        Bucket: cfg.bucketName,
        Key: check.normalizedPath,
      })
    );
    if (!out.Body) return null;
    const bytes = await out.Body.transformToByteArray();
    return {
      buffer: Buffer.from(bytes),
      contentType: String(out.ContentType || 'application/octet-stream'),
    };
  } catch (err: any) {
    console.warn('[BIS-R2] GetObject failed:', err?.message || err);
    return null;
  }
}

export async function deleteObjectFromR2(storagePath: string): Promise<boolean> {
  const cfg = getR2Config();
  const client = getR2Client(cfg);
  if (!client) return false;

  const check = validateR2StoragePath(storagePath);
  if (!check.valid || !check.normalizedPath) return false;

  try {
    await client.send(
      new DeleteObjectCommand({
        Bucket: cfg.bucketName,
        Key: check.normalizedPath,
      })
    );
    return true;
  } catch {
    return false;
  }
}

export interface R2RoundtripResult {
  configured: boolean;
  connected: boolean;
  bucket: string;
  latencyMs: number;
  writeOk: boolean;
  readOk: boolean;
  deleteOk: boolean;
  missingFields?: string[];
  error?: string;
}

/**
 * Performs a real Cloudflare R2 write -> read -> verify -> delete roundtrip test.
 * Never exposes credentials or secrets.
 */
export async function testR2Roundtrip(): Promise<R2RoundtripResult> {
  const cfg = getR2Config();
  const client = getR2Client(cfg);
  if (!cfg.configured || !client) {
    const missingFields: string[] = [];
    if (!cfg.endpoint) missingFields.push('R2_ENDPOINT (yoki R2_ACCOUNT_ID)');
    if (!cfg.accessKeyId) missingFields.push('R2_ACCESS_KEY_ID');
    if (!cfg.secretAccessKey) missingFields.push('R2_SECRET_ACCESS_KEY');
    if (!cfg.bucketName) missingFields.push('R2_BUCKET_NAME');
    return {
      configured: false,
      connected: false,
      bucket: cfg.bucketName || '',
      latencyMs: 0,
      writeOk: false,
      readOk: false,
      deleteOk: false,
      missingFields,
      error: `Cloudflare R2 uchun yetishmayotgan o‘zgaruvchilar: ${missingFields.join(', ')}`,
    };
  }

  const startedAt = Date.now();
  const probeKey = `library-books/health-check/bis-probe-${Date.now()}-${crypto.randomBytes(3).toString('hex')}.txt`;
  const payload = `bis-r2-ok-${Date.now()}`;
  let writeOk = false;
  let readOk = false;
  let deleteOk = false;

  try {
    await client.send(
      new PutObjectCommand({
        Bucket: cfg.bucketName,
        Key: probeKey,
        Body: Buffer.from(payload, 'utf8'),
        ContentType: 'text/plain',
      })
    );
    writeOk = true;

    const out = await client.send(
      new GetObjectCommand({
        Bucket: cfg.bucketName,
        Key: probeKey,
      })
    );
    if (out.Body) {
      const bytes = await out.Body.transformToByteArray();
      readOk = Buffer.from(bytes).toString('utf8') === payload;
    }

    await client.send(
      new DeleteObjectCommand({
        Bucket: cfg.bucketName,
        Key: probeKey,
      })
    );
    deleteOk = true;

    return {
      configured: true,
      connected: writeOk && readOk && deleteOk,
      bucket: cfg.bucketName,
      latencyMs: Date.now() - startedAt,
      writeOk,
      readOk,
      deleteOk,
      error: writeOk && readOk && deleteOk ? undefined : 'R2 roundtrip verification incomplete',
    };
  } catch (err: any) {
    if (writeOk && !deleteOk) {
      await client
        .send(new DeleteObjectCommand({ Bucket: cfg.bucketName, Key: probeKey }))
        .catch(() => {});
    }
    return {
      configured: true,
      connected: false,
      bucket: cfg.bucketName,
      latencyMs: Date.now() - startedAt,
      writeOk,
      readOk,
      deleteOk,
      error: String(err?.message || err || 'R2 connection failed').slice(0, 200),
    };
  }
}

/**
 * Verifies that an R2 storage key is well-formed (no traversal, valid prefix)
 * AND strictly belongs to the authenticated teacher's owner folder.
 */
export function isR2KeyOwnedByTeacher(storageKey: string, teacherId: string): boolean {
  const checked = validateR2StoragePath(storageKey);
  if (!checked.valid) return false;
  const owner = sanitizeR2Segment(teacherId, '');
  if (!owner) return false;
  const parts = checked.key.split('/');
  return parts.length >= 3 && parts[1] === owner;
}

export interface R2PresignedPutResult {
  ok: boolean;
  uploadUrl?: string;
  storageKey?: string;
  contentType?: string;
  expiresIn?: number;
  bucket?: string;
  code?: 'R2_NOT_CONFIGURED' | 'R2_PRESIGN_FAILED' | 'INVALID_INPUT';
  error?: string;
}

/**
 * Generates a direct 1-hop presigned PUT URL for browser XMLHttpRequest upload to Cloudflare R2.
 * Signs ContentType and scopes key strictly under `<prefix>/<ownerFolder>/<timestamp>-<rand>-<fileName>`.
 */
export async function createR2PresignedPutUrl(params: {
  prefix: string;
  ownerFolder: string;
  fileName: string;
  contentType: string;
  expiresInSeconds?: number;
}): Promise<R2PresignedPutResult> {
  const cfg = getR2Config();
  const client = getR2Client(cfg);
  if (!cfg.configured || !client) {
    return {
      ok: false,
      code: 'R2_NOT_CONFIGURED',
      error: 'R2 ulanish/CORS xatosi: Cloudflare R2 kalitlari sozlanmagan.',
    };
  }

  const cleanPrefix = normalizeR2Prefix(params.prefix);
  const cleanOwner = sanitizeR2Segment(params.ownerFolder, 'shared');
  const cleanName = sanitizeR2FileName(params.fileName);
  const contentType = String(params.contentType || 'application/octet-stream').trim() || 'application/octet-stream';
  const rand = crypto.randomBytes(4).toString('hex');
  const storageKey = `${cleanPrefix}/${cleanOwner}/${Date.now()}-${rand}-${cleanName}`;
  const expiresIn = Math.max(60, Math.min(3600, Math.floor(params.expiresInSeconds ?? 900)));

  try {
    const command = new PutObjectCommand({
      Bucket: cfg.bucketName,
      Key: storageKey,
      ContentType: contentType,
    });
    const uploadUrl = await getSignedUrl(client, command, { expiresIn });
    return {
      ok: true,
      uploadUrl,
      storageKey,
      contentType,
      expiresIn,
      bucket: cfg.bucketName,
    };
  } catch (err: any) {
    console.warn('[r2Storage] createR2PresignedPutUrl failed:', err?.message || err);
    return {
      ok: false,
      code: 'R2_PRESIGN_FAILED',
      error: `R2 ulanish/CORS xatosi: ${String(err?.message || 'Presigned PUT URL yaratib bo‘lmadi').slice(0, 140)}`,
    };
  }
}

export interface R2HeadObjectResult {
  exists: boolean;
  contentLength?: number;
  contentType?: string;
  etag?: string;
  error?: string;
}

/**
 * Verifies via HeadObject that a direct presigned PUT upload actually landed in Cloudflare R2.
 */
export async function headObjectInR2(storagePath: string): Promise<R2HeadObjectResult> {
  const cfg = getR2Config();
  const client = getR2Client(cfg);
  if (!cfg.configured || !client) {
    return { exists: false, error: 'R2 kalitlari sozlanmagan' };
  }
  const check = validateR2StoragePath(storagePath);
  if (!check.valid) {
    return { exists: false, error: "Noto'g'ri storage key" };
  }
  try {
    const out = await client.send(
      new HeadObjectCommand({
        Bucket: cfg.bucketName,
        Key: check.key,
      })
    );
    return {
      exists: true,
      contentLength: Number(out.ContentLength || 0),
      contentType: String(out.ContentType || ''),
      etag: String(out.ETag || ''),
    };
  } catch (err: any) {
    return {
      exists: false,
      error: String(err?.name || err?.message || 'Object not found in R2').slice(0, 160),
    };
  }
}

