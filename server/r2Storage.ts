import crypto from 'node:crypto';
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

export const R2_ALLOWED_PREFIXES = [
  'chat-media',
  'library-books',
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

export function getR2Config(env: NodeJS.ProcessEnv = process.env): R2Config {
  const accountId = String(env.R2_ACCOUNT_ID || '').trim();
  const accessKeyId = String(env.R2_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = String(env.R2_SECRET_ACCESS_KEY || '').trim();
  const bucketName = String(env.R2_BUCKET_NAME || '').trim();
  let endpoint = String(env.R2_ENDPOINT || '').trim().replace(/\/+$/, '');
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
