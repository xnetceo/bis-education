import crypto from 'node:crypto';
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  DeleteObjectsCommand,
  ListObjectsV2Command,
  HeadObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

import { ALLOWED_CATALOG_R2_KEYS } from '../shared/catalogBooksData.ts';

export const R2_ALLOWED_PREFIXES = [
  'chat-media',
  'library-books',
  'course-books',
  'homework-files',
  'catalog-books',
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

export interface R2UploadFailure {
  ok: false;
  code: string;
  httpStatus: number;
  error: string;
}

export type R2DetailedUploadResult = R2UploadResult | R2UploadFailure;

export interface R2ClassifiedError {
  code: string;
  httpStatus: number;
  message: string;
}

let cachedClientKey = '';
let cachedClient: S3Client | null = null;

function cleanEnvVal(v: unknown): string {
  return String(v || '')
    .trim()
    .replace(/^['"]+|['"]+$/g, '')
    .trim();
}

/**
 * Normalizes a Cloudflare R2 S3 API endpoint so ONLY `https://<ACCOUNT_ID>.r2.cloudflarestorage.com` remains.
 * Automatically strips trailing `/` and trailing `/<bucket_name>` (a very common mistake when copying
 * the Bucket S3 API URL from the Cloudflare dashboard, which breaks AWS SDK v3 path-style URLs).
 */
export function normalizeR2Endpoint(
  rawEndpoint: string,
  accountId = '',
  bucketName = ''
): string {
  let clean = cleanEnvVal(rawEndpoint).replace(/\/+$/, '');
  const cleanAccount = cleanEnvVal(accountId);
  const cleanBucket = cleanEnvVal(bucketName);

  if (!clean && cleanAccount) {
    return `https://${cleanAccount}.r2.cloudflarestorage.com`;
  }
  if (!clean) return '';

  if (!/^https?:\/\//i.test(clean)) {
    clean = `https://${clean}`;
  }

  try {
    const parsed = new URL(clean);
    const host = parsed.host.toLowerCase();
    // For Cloudflare R2 hosts, strip any path (such as /<bucket_name>) so origin is exact
    if (host.endsWith('.r2.cloudflarestorage.com')) {
      return `${parsed.protocol}//${parsed.host}`;
    }
    // For custom S3-compatible endpoints, strip trailing /<bucketName> if duplicated
    let pathname = parsed.pathname.replace(/\/+$/, '');
    if (cleanBucket) {
      const suffix = `/${cleanBucket.toLowerCase()}`;
      if (pathname.toLowerCase().endsWith(suffix)) {
        pathname = pathname.slice(0, pathname.length - suffix.length).replace(/\/+$/, '');
      }
    }
    return `${parsed.protocol}//${parsed.host}${pathname}`;
  } catch {
    if (cleanBucket) {
      const re = new RegExp(`/${cleanBucket.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
      clean = clean.replace(re, '');
    }
    return clean.replace(/\/+$/, '');
  }
}

export function classifyR2Error(err: any, fallbackContext = 'R2 xatosi'): R2ClassifiedError {
  const httpStatus = Number(err?.$metadata?.httpStatusCode || err?.statusCode || err?.status || 0);
  const rawName = String(err?.Code || err?.code || err?.name || '').trim();
  const rawMsg = String(err?.message || err || '').trim();
  const combined = `${rawName} ${rawMsg}`.toLowerCase();

  if (combined.includes('signaturedoesnotmatch') || rawName === 'SignatureDoesNotMatch') {
    return {
      code: 'SignatureDoesNotMatch',
      httpStatus: httpStatus || 403,
      message: `R2 SignatureDoesNotMatch (HTTP ${httpStatus || 403}): R2_SECRET_ACCESS_KEY yoki R2_ENDPOINT noto'g'ri, yoxud checksum sarlavhasi mos kelmadi.`,
    };
  }
  if (combined.includes('invalidaccesskeyid') || rawName === 'InvalidAccessKeyId') {
    return {
      code: 'InvalidAccessKeyId',
      httpStatus: httpStatus || 403,
      message: `R2 InvalidAccessKeyId (HTTP ${httpStatus || 403}): R2_ACCESS_KEY_ID noto'g'ri yoki muddati tugagan.`,
    };
  }
  if (combined.includes('nosuchbucket') || rawName === 'NoSuchBucket') {
    return {
      code: 'NoSuchBucket',
      httpStatus: httpStatus || 404,
      message: `R2 NoSuchBucket (HTTP ${httpStatus || 404}): R2_BUCKET_NAME topilmadi yoki R2_ENDPOINT ichida bucket nomi takrorlangan.`,
    };
  }
  if (combined.includes('accessdenied') || rawName === 'AccessDenied' || httpStatus === 403) {
    return {
      code: rawName || 'AccessDenied',
      httpStatus: httpStatus || 403,
      message: `R2 AccessDenied (HTTP ${httpStatus || 403}): R2 API tokenida Object Read & Write ruxsati yo'q yoki bucket nomi mos emas.`,
    };
  }
  if (
    combined.includes('enotfound') ||
    combined.includes('econnrefused') ||
    combined.includes('etimedout') ||
    combined.includes('fetch failed') ||
    combined.includes('network')
  ) {
    return {
      code: 'R2_NETWORK_ERROR',
      httpStatus: httpStatus || 502,
      message: `R2 tarmoq/CORS xatosi (HTTP ${httpStatus || 502}): ${rawMsg.slice(0, 140) || 'Cloudflare R2 serveriga ulanib bo‘lmadi.'}`,
    };
  }
  if (combined.includes('notfound') || combined.includes('nosuchkey') || httpStatus === 404) {
    return {
      code: rawName && rawName !== 'Error' ? rawName : 'NotFound',
      httpStatus: 404,
      message: `R2 NotFound (HTTP 404): Fayl Cloudflare R2 bucketida topilmadi.`,
    };
  }

  return {
    code: rawName || 'R2_OPERATION_FAILED',
    httpStatus: httpStatus || 502,
    message: `${fallbackContext}${httpStatus ? ` (HTTP ${httpStatus})` : ''}: ${rawMsg.slice(0, 160) || 'Noma’lum R2 xatosi'}`,
  };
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
  const rawBucketName = cleanEnvVal(
    env.R2_BUCKET_NAME || env.R2_BUCKET || env.CLOUDFLARE_R2_BUCKET_NAME || env.CLOUDFLARE_R2_BUCKET || env.CF_R2_BUCKET
  );
  const bucketName = rawBucketName.replace(/^<([a-z0-9][a-z0-9.-]{1,61}[a-z0-9])>$/i, '$1');
  const rawEndpoint = cleanEnvVal(
    env.R2_ENDPOINT || env.R2_ENDPOINT_URL || env.R2_S3_ENDPOINT || env.CLOUDFLARE_R2_ENDPOINT || env.CF_R2_ENDPOINT
  );
  const endpoint = normalizeR2Endpoint(rawEndpoint, accountId, bucketName);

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

export function buildR2ClientOptions(cfg: R2Config) {
  return {
    region: 'auto' as const,
    endpoint: cfg.endpoint,
    credentials: {
      accessKeyId: cfg.accessKeyId,
      secretAccessKey: cfg.secretAccessKey,
    },
    forcePathStyle: true,
    // CRITICAL for Cloudflare R2 + AWS SDK v3:
    // Prevents SDK v3 from injecting x-amz-checksum-crc32 into presigned PUT URLs (which breaks browser PUT with HTTP 403).
    requestChecksumCalculation: 'WHEN_REQUIRED' as const,
    responseChecksumValidation: 'WHEN_REQUIRED' as const,
  };
}

function getR2Client(cfg: R2Config): S3Client | null {
  if (!cfg.configured) return null;
  const key = `${cfg.endpoint}|${cfg.accessKeyId}|${cfg.bucketName}`;
  if (cachedClient && cachedClientKey === key) {
    return cachedClient;
  }
  cachedClient = new S3Client(buildR2ClientOptions(cfg));
  cachedClientKey = key;
  return cachedClient;
}

export function normalizeR2Prefix(bucketOrPrefix?: string): R2MediaPrefix {
  const raw = String(bucketOrPrefix || '')
    .trim()
    .toLowerCase();
  if (raw === 'catalog-books') {
    return 'catalog-books';
  }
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
  key?: string;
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
    'catalog-books': 'catalog-books',
    'bis-library': 'library-books',
    'homework-files': 'homework-files',
    'bis-homework': 'homework-files',
  };

  const mapped = prefixMap[head];
  if (!mapped) {
    return { valid: false, error: "Ruxsat etilmagan saqlash bo'limi" };
  }

  const normalizedPath = `${mapped}/${tail}`;
  return {
    valid: true,
    prefix: mapped,
    normalizedPath,
    key: normalizedPath,
  };
}

/**
 * Uploads a buffer directly to R2 and returns a structured detailed result (never swallows R2 errors).
 */
export async function uploadBufferToR2Detailed(opts: {
  prefix?: string;
  bucket?: string;
  ownerFolder: string;
  fileName: string;
  buffer: Buffer;
  contentType: string;
  expiresInSeconds?: number;
}): Promise<R2DetailedUploadResult> {
  const cfg = getR2Config();
  const client = getR2Client(cfg);
  if (!cfg.configured || !client) {
    return {
      ok: false,
      code: 'R2_NOT_CONFIGURED',
      httpStatus: 503,
      error: 'Cloudflare R2 sozlanmagan (R2_ENDPOINT, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME kerak).',
    };
  }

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
    const classified = classifyR2Error(err, 'Cloudflare R2 yuklash xatosi');
    console.error('[BIS-R2] PutObject failed:', classified.code, classified.httpStatus, classified.message);
    return {
      ok: false,
      code: classified.code,
      httpStatus: classified.httpStatus,
      error: classified.message,
    };
  }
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
  const res = await uploadBufferToR2Detailed(opts);
  return res.ok ? res : null;
}

/**
 * Content-addressable deduplicated upload to an exact SHA-256 object key
 * (`${prefix}/sha256/${sha256}${ext}`). Rejects any path that fails strict R2 validation
 * or lacks the `/sha256/` content-addressable segment.
 */
export async function uploadExactDedupBufferToR2(opts: {
  objectKey: string;
  buffer: Buffer;
  contentType: string;
  expiresInSeconds?: number;
}): Promise<R2DetailedUploadResult> {
  const cfg = getR2Config();
  const client = getR2Client(cfg);
  if (!cfg.configured || !client) {
    return {
      ok: false,
      code: 'R2_NOT_CONFIGURED',
      httpStatus: 503,
      error: 'Cloudflare R2 sozlanmagan (R2_ENDPOINT, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME kerak).',
    };
  }

  const check = validateR2StoragePath(opts.objectKey);
  if (!check.valid || !check.normalizedPath || !check.normalizedPath.includes('/sha256/')) {
    return {
      ok: false,
      code: 'INVALID_DEDUP_OBJECT_KEY',
      httpStatus: 400,
      error: "Noto'g'ri content-addressable fayl kaliti",
    };
  }

  const objectKey = check.normalizedPath;
  const expiresIn = Math.max(60, Math.min(604800, Number(opts.expiresInSeconds) || 3600));

  try {
    await client.send(
      new PutObjectCommand({
        Bucket: cfg.bucketName,
        Key: objectKey,
        Body: opts.buffer,
        ContentType: opts.contentType || 'application/octet-stream',
        CacheControl: 'private, max-age=31536000, immutable',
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
    const classified = classifyR2Error(err, 'Cloudflare R2 dedup yuklash xatosi');
    console.error('[BIS-R2] Dedup PutObject failed:', classified.code, classified.httpStatus, classified.message);
    return {
      ok: false,
      code: classified.code,
      httpStatus: classified.httpStatus,
      error: classified.message,
    };
  }
}

export async function getR2PresignedUrl(storagePath: string, expiresInSeconds = 14400, downloadFileName?: string): Promise<string | null> {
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
    console.warn('[BIS-R2] Presigned GET URL generation failed:', err?.message || err);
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

/**
 * Extracts a canonical R2 storage key from a raw path, signed R2 URL, or stream reference.
 */
export function extractR2KeyFromReference(rawRef: unknown): string {
  const raw = String(rawRef || '').trim();
  if (!raw) return '';
  // Direct key like "course-books/teacher1/123-book.pdf" or "library-books/..."
  const direct = validateR2StoragePath(raw);
  if (direct.valid && direct.normalizedPath) {
    return direct.normalizedPath;
  }
  // Signed R2 URL like "https://<acct>.r2.cloudflarestorage.com/<bucket>/library-books/..."
  try {
    if (/^https?:\/\//i.test(raw)) {
      const parsed = new URL(raw);
      const cleanPath = decodeURIComponent(parsed.pathname).replace(/^\/+/, '');
      for (const prefix of ['course-books/', 'library-books/', 'homework-files/', 'chat-media/', 'bis-library/', 'bis-homework/', 'bis-chat-media/']) {
        const idx = cleanPath.indexOf(prefix);
        if (idx >= 0) {
          const candidate = cleanPath.slice(idx);
          const check = validateR2StoragePath(candidate);
          if (check.valid && check.normalizedPath) return check.normalizedPath;
        }
      }
    }
  } catch {
    // ignore invalid URL
  }
  return '';
}

/**
 * Deletes all cached objects under a safe prefix (e.g., `book-pages-cache/<bookId>/`).
 */
export async function deletePrefixFromR2(prefixPath: string): Promise<number> {
  const cfg = getR2Config();
  const client = getR2Client(cfg);
  if (!client) return 0;

  const clean = String(prefixPath || '').trim().replace(/^\/+/, '');
  if (!clean || clean.includes('..') || !clean.startsWith('book-pages-cache/')) {
    return 0;
  }

  let deletedCount = 0;
  let continuationToken: string | undefined;
  try {
    for (let page = 0; page < 10; page += 1) {
      const listOut = await client.send(
        new ListObjectsV2Command({
          Bucket: cfg.bucketName,
          Prefix: clean,
          MaxKeys: 500,
          ContinuationToken: continuationToken,
        })
      );
      const keys = (listOut.Contents || [])
        .map((obj) => obj.Key)
        .filter((k): k is string => Boolean(k));
      if (keys.length > 0) {
        await client.send(
          new DeleteObjectsCommand({
            Bucket: cfg.bucketName,
            Delete: { Objects: keys.map((Key) => ({ Key })), Quiet: true },
          })
        );
        deletedCount += keys.length;
      }
      if (!listOut.IsTruncated || !listOut.NextContinuationToken) break;
      continuationToken = listOut.NextContinuationToken;
    }
  } catch {
    // non-fatal cache cleanup
  }
  return deletedCount;
}

export interface R2RoundtripResult {
  configured: boolean;
  connected: boolean;
  bucket: string;
  endpointHost: string;
  forcePathStyle: boolean;
  checksumSafe: boolean;
  latencyMs: number;
  writeOk: boolean;
  headOk: boolean;
  readOk: boolean;
  deleteOk: boolean;
  presignOk: boolean;
  httpStatus?: number;
  errorCode?: string;
  missingFields?: string[];
  error?: string;
}

/**
 * Performs a real Cloudflare R2 Put -> Head -> Get -> PresignPut -> Delete roundtrip test.
 * Never exposes credentials or secrets.
 */
export async function testR2Roundtrip(): Promise<R2RoundtripResult> {
  const cfg = getR2Config();
  const client = getR2Client(cfg);
  let endpointHost = '';
  try {
    endpointHost = cfg.endpoint ? new URL(cfg.endpoint).host : '';
  } catch {
    endpointHost = '';
  }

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
      endpointHost,
      forcePathStyle: true,
      checksumSafe: true,
      latencyMs: 0,
      writeOk: false,
      headOk: false,
      readOk: false,
      deleteOk: false,
      presignOk: false,
      errorCode: 'R2_NOT_CONFIGURED',
      missingFields,
      error: `Cloudflare R2 uchun yetishmayotgan o‘zgaruvchilar: ${missingFields.join(', ')}`,
    };
  }

  const startedAt = Date.now();
  const probeKey = `library-books/health-check/bis-probe-${Date.now()}-${crypto.randomBytes(3).toString('hex')}.txt`;
  const payload = `bis-r2-ok-${Date.now()}`;
  let writeOk = false;
  let headOk = false;
  let readOk = false;
  let deleteOk = false;
  let presignOk = false;

  try {
    // Verify presigned PUT URL generation does NOT inject unsupported CRC32 checksum headers
    const presignedCheckUrl = await getSignedUrl(
      client,
      new PutObjectCommand({
        Bucket: cfg.bucketName,
        Key: probeKey,
        ContentType: 'text/plain',
      }),
      { expiresIn: 120 }
    );
    presignOk =
      Boolean(presignedCheckUrl) &&
      !presignedCheckUrl.toLowerCase().includes('x-amz-checksum-crc32');

    await client.send(
      new PutObjectCommand({
        Bucket: cfg.bucketName,
        Key: probeKey,
        Body: Buffer.from(payload, 'utf8'),
        ContentType: 'text/plain',
      })
    );
    writeOk = true;

    const headOut = await client.send(
      new HeadObjectCommand({
        Bucket: cfg.bucketName,
        Key: probeKey,
      })
    );
    headOk = Number(headOut.ContentLength || 0) === Buffer.byteLength(payload, 'utf8');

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

    const allOk = writeOk && headOk && readOk && deleteOk && presignOk;
    return {
      configured: true,
      connected: allOk,
      bucket: cfg.bucketName,
      endpointHost,
      forcePathStyle: true,
      checksumSafe: true,
      latencyMs: Date.now() - startedAt,
      writeOk,
      headOk,
      readOk,
      deleteOk,
      presignOk,
      httpStatus: 200,
      error: allOk ? undefined : 'R2 roundtrip verification incomplete',
    };
  } catch (err: any) {
    if (writeOk && !deleteOk) {
      await client
        .send(new DeleteObjectCommand({ Bucket: cfg.bucketName, Key: probeKey }))
        .catch(() => {});
    }
    const classified = classifyR2Error(err, 'Cloudflare R2 diagnostika xatosi');
    return {
      configured: true,
      connected: false,
      bucket: cfg.bucketName,
      endpointHost,
      forcePathStyle: true,
      checksumSafe: true,
      latencyMs: Date.now() - startedAt,
      writeOk,
      headOk,
      readOk,
      deleteOk,
      presignOk,
      httpStatus: classified.httpStatus,
      errorCode: classified.code,
      error: classified.message,
    };
  }
}

/**
 * Verifies that an R2 storage key is well-formed (no traversal, valid prefix)
 * AND strictly belongs to the authenticated teacher's owner folder.
 */
export function isR2KeyOwnedByTeacher(storageKey: string, teacherId: string): boolean {
  const checked = validateR2StoragePath(storageKey);
  if (!checked.valid || !checked.normalizedPath) return false;
  const owner = sanitizeR2Segment(teacherId, '');
  if (!owner) return false;
  const parts = checked.normalizedPath.split('/');
  return parts.length >= 3 && parts[1] === owner;
}

export interface R2PresignedPutResult {
  ok: boolean;
  uploadUrl?: string;
  key?: string;
  storageKey?: string;
  contentType?: string;
  expiresIn?: number;
  bucket?: string;
  httpStatus?: number;
  code?: string;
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
    const missing: string[] = [];
    if (!cfg.endpoint) missing.push('R2_ENDPOINT');
    if (!cfg.accessKeyId) missing.push('R2_ACCESS_KEY_ID');
    if (!cfg.secretAccessKey) missing.push('R2_SECRET_ACCESS_KEY');
    if (!cfg.bucketName) missing.push('R2_BUCKET_NAME');
    return {
      ok: false,
      httpStatus: 503,
      code: 'R2_NOT_CONFIGURED',
      error: `Cloudflare R2 sozlanmagan (${missing.join(', ') || 'env kalitlari yetishmayapti'}).`,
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
      key: storageKey,
      storageKey,
      contentType,
      expiresIn,
      bucket: cfg.bucketName,
    };
  } catch (err: any) {
    const classified = classifyR2Error(err, 'Presigned PUT URL yaratib bo‘lmadi');
    console.error('[r2Storage] createR2PresignedPutUrl failed:', classified.code, classified.message);
    return {
      ok: false,
      httpStatus: classified.httpStatus,
      code: classified.code,
      error: classified.message,
    };
  }
}

export interface R2HeadObjectResult {
  exists: boolean;
  contentLength?: number;
  contentType?: string;
  etag?: string;
  httpStatus?: number;
  errorCode?: string;
  error?: string;
}

/**
 * Verifies via HeadObject that a direct presigned PUT upload actually landed in Cloudflare R2.
 */
export async function headObjectInR2(storagePath: string): Promise<R2HeadObjectResult> {
  const cfg = getR2Config();
  const client = getR2Client(cfg);
  if (!cfg.configured || !client) {
    return {
      exists: false,
      httpStatus: 503,
      errorCode: 'R2_NOT_CONFIGURED',
      error: 'Cloudflare R2 kalitlari sozlanmagan',
    };
  }
  const check = validateR2StoragePath(storagePath);
  if (!check.valid || !check.normalizedPath) {
    return {
      exists: false,
      httpStatus: 400,
      errorCode: 'INVALID_STORAGE_KEY',
      error: "Noto'g'ri storage key",
    };
  }
  try {
    const out = await client.send(
      new HeadObjectCommand({
        Bucket: cfg.bucketName,
        Key: check.normalizedPath,
      })
    );
    return {
      exists: true,
      httpStatus: 200,
      contentLength: Number(out.ContentLength || 0),
      contentType: String(out.ContentType || ''),
      etag: String(out.ETag || ''),
    };
  } catch (err: any) {
    const classified = classifyR2Error(err, 'HeadObject xatosi');
    return {
      exists: false,
      httpStatus: classified.httpStatus,
      errorCode: classified.code,
      error: classified.message,
    };
  }
}

/**
 * Strictly uploads a PDF buffer to one of the 10 allowlisted canonical catalog R2 keys
 * (`catalog-books/<slug>.pdf`). Rejects any arbitrary or non-catalog key.
 */
export async function uploadExactCatalogKeyToR2Detailed(params: {
  r2Key: string;
  buffer: Buffer;
  contentType?: string;
}): Promise<R2UploadResult | R2UploadFailure> {
  const cleanKey = String(params.r2Key || '').trim().replace(/^\/+/, '');
  if (!ALLOWED_CATALOG_R2_KEYS.has(cleanKey)) {
    return {
      ok: false,
      code: 'FORBIDDEN_CATALOG_KEY',
      httpStatus: 400,
      error: 'Faqat ruxsat etilgan 10 ta katalog PDF kalitlariga yuklash mumkin.',
    };
  }
  const cfg = getR2Config();
  const client = getR2Client(cfg);
  if (!cfg.configured || !client) {
    return {
      ok: false,
      code: 'R2_NOT_CONFIGURED',
      httpStatus: 503,
      error: 'Cloudflare R2 sozlanmagan (env kalitlari yetishmayapti).',
    };
  }
  const contentType = String(params.contentType || 'application/pdf').trim() || 'application/pdf';
  try {
    await client.send(
      new PutObjectCommand({
        Bucket: cfg.bucketName,
        Key: cleanKey,
        Body: params.buffer,
        ContentType: contentType,
        CacheControl: 'private, max-age=86400',
      })
    );
    const signedUrl = await getR2PresignedUrl(cleanKey, 3600);
    return {
      ok: true,
      storage: 'r2',
      storagePath: cleanKey,
      signedUrl: signedUrl || '',
      expiresIn: 3600,
      bucket: cfg.bucketName,
    };
  } catch (err: any) {
    const classified = classifyR2Error(err, 'Katalog PDF faylini R2 ga yuklab bo‘lmadi');
    console.error('[r2Storage] uploadExactCatalogKeyToR2Detailed failed:', classified.code, classified.message);
    return {
      ok: false,
      code: classified.code,
      httpStatus: classified.httpStatus,
      error: classified.message,
    };
  }
}

/**
 * Generates a presigned PUT URL strictly for one of the 10 canonical catalog PDF keys.
 */
export async function createR2PresignedPutUrlForCatalogKey(params: {
  r2Key: string;
  contentType?: string;
  expiresInSeconds?: number;
}): Promise<R2PresignedPutResult> {
  const cleanKey = String(params.r2Key || '').trim().replace(/^\/+/, '');
  if (!ALLOWED_CATALOG_R2_KEYS.has(cleanKey)) {
    return {
      ok: false,
      httpStatus: 400,
      code: 'FORBIDDEN_CATALOG_KEY',
      error: 'Faqat ruxsat etilgan 10 ta katalog PDF kalitlari uchun presign yaratiladi.',
    };
  }
  const cfg = getR2Config();
  const client = getR2Client(cfg);
  if (!cfg.configured || !client) {
    return {
      ok: false,
      httpStatus: 503,
      code: 'R2_NOT_CONFIGURED',
      error: 'Cloudflare R2 sozlanmagan (env kalitlari yetishmayapti).',
    };
  }
  const contentType = String(params.contentType || 'application/pdf').trim() || 'application/pdf';
  const expiresIn = Math.max(60, Math.min(3600, Math.floor(params.expiresInSeconds ?? 900)));
  try {
    const command = new PutObjectCommand({
      Bucket: cfg.bucketName,
      Key: cleanKey,
      ContentType: contentType,
    });
    const uploadUrl = await getSignedUrl(client, command, { expiresIn });
    return {
      ok: true,
      uploadUrl,
      key: cleanKey,
      storageKey: cleanKey,
      contentType,
      expiresIn,
      bucket: cfg.bucketName,
    };
  } catch (err: any) {
    const classified = classifyR2Error(err, 'Katalog presigned PUT yaratib bo‘lmadi');
    return {
      ok: false,
      httpStatus: classified.httpStatus,
      code: classified.code,
      error: classified.message,
    };
  }
}
