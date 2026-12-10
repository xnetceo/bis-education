import crypto from 'node:crypto';
import { sbRest } from './supabaseFallbackHelpers.ts';
import { normalizeR2Prefix } from './r2Storage.ts';

export interface MediaBlobRecord {
  sha256: string;
  storagePath: string;
  bucket: string;
  mimeType: string;
  sizeBytes: number;
  originalName: string;
  uploadedBy?: string;
  createdAt?: string;
}

export function computeBufferSha256Hex(buffer: Buffer | Uint8Array): string {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

export function isValidSha256Hex(value: string): boolean {
  return /^[0-9a-f]{64}$/i.test(String(value || '').trim());
}

export function normalizeSha256Hex(value: string): string {
  const clean = String(value || '').trim().toLowerCase();
  return isValidSha256Hex(clean) ? clean : '';
}

export function buildPermanentMediaStreamUrl(storagePath: string): string {
  const clean = String(storagePath || '').trim().replace(/^\/+/, '');
  if (!clean) return '';
  return `/api/media/stream?path=${encodeURIComponent(clean)}`;
}

export function buildDedupObjectKey(
  bucketOrPrefix: string,
  sha256Hex: string,
  ext: string
): string {
  const prefix = normalizeR2Prefix(bucketOrPrefix);
  const hash = normalizeSha256Hex(sha256Hex);
  if (!hash) {
    throw new Error('Invalid SHA-256 hash for content-addressable storage key');
  }
  const cleanExt = String(ext || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9.]/g, '');
  const safeExt = cleanExt
    ? cleanExt.startsWith('.')
      ? cleanExt
      : `.${cleanExt}`
    : '.bin';
  return `${prefix}/sha256/${hash}${safeExt}`;
}

export async function lookupMediaBlobBySha256(
  rawSha256: string
): Promise<MediaBlobRecord | null> {
  const sha256 = normalizeSha256Hex(rawSha256);
  if (!sha256) return null;

  try {
    const res = await sbRest<any[]>(
      'GET',
      `media_blobs?sha256=eq.${encodeURIComponent(sha256)}&select=sha256,storage_path,bucket,mime_type,size_bytes,original_name,uploaded_by,created_at&limit=1`
    );
    if (!res.ok || !Array.isArray(res.data) || !res.data[0]) return null;
    const row = res.data[0];
    const storagePath = String(row.storage_path || '').trim();
    if (!storagePath) return null;
    return {
      sha256: String(row.sha256 || sha256),
      storagePath,
      bucket: String(row.bucket || 'chat-media'),
      mimeType: String(row.mime_type || 'application/octet-stream'),
      sizeBytes: Number(row.size_bytes || 0),
      originalName: String(row.original_name || ''),
      uploadedBy: row.uploaded_by ? String(row.uploaded_by) : undefined,
      createdAt: row.created_at ? String(row.created_at) : undefined,
    };
  } catch {
    return null;
  }
}

export async function recordMediaBlob(entry: {
  sha256: string;
  storagePath: string;
  bucket: string;
  mimeType: string;
  sizeBytes: number;
  originalName: string;
  uploadedBy?: string;
}): Promise<boolean> {
  const sha256 = normalizeSha256Hex(entry.sha256);
  const storagePath = String(entry.storagePath || '').trim();
  if (!sha256 || !storagePath) return false;

  const payload: Record<string, any> = {
    sha256,
    storage_path: storagePath,
    bucket: String(entry.bucket || 'chat-media'),
    mime_type: String(entry.mimeType || 'application/octet-stream'),
    size_bytes: Math.max(0, Math.floor(Number(entry.sizeBytes) || 0)),
    original_name: String(entry.originalName || '').slice(0, 240),
  };
  if (entry.uploadedBy && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(entry.uploadedBy)) {
    payload.uploaded_by = entry.uploadedBy;
  }

  try {
    const res = await sbRest(
      'POST',
      'media_blobs?on_conflict=sha256',
      payload,
      'resolution=ignore-duplicates,return=minimal'
    );
    return Boolean(res.ok);
  } catch {
    return false;
  }
}

export interface DedupUploadDecision {
  sha256: string;
  deduplicated: boolean;
  storagePath: string;
  bucket: string;
  url: string;
  mimeType: string;
  sizeBytes: number;
  originalName: string;
}

/**
 * Pure/injectable content-addressable deduplication workflow for unit tests & server routes.
 * On SHA-256 hit: skips object storage write completely and returns existing permanent stream URL.
 * On miss: uploads to deterministic `${prefix}/sha256/${sha256}${ext}` key and records metadata.
 */
export async function resolveOrUploadDedupBlob(opts: {
  buffer: Buffer;
  bucketOrPrefix: string;
  ext: string;
  mimeType: string;
  originalName: string;
  uploadedBy?: string;
  lookup: (sha256: string) => Promise<MediaBlobRecord | null>;
  uploadNew: (objectKey: string) => Promise<{ storagePath: string; bucket: string } | null>;
  record: (entry: {
    sha256: string;
    storagePath: string;
    bucket: string;
    mimeType: string;
    sizeBytes: number;
    originalName: string;
    uploadedBy?: string;
  }) => Promise<boolean>;
}): Promise<DedupUploadDecision | null> {
  const sha256 = computeBufferSha256Hex(opts.buffer);
  const existing = await opts.lookup(sha256);
  if (existing && existing.storagePath) {
    return {
      sha256,
      deduplicated: true,
      storagePath: existing.storagePath,
      bucket: existing.bucket,
      url: buildPermanentMediaStreamUrl(existing.storagePath),
      mimeType: existing.mimeType || opts.mimeType,
      sizeBytes: existing.sizeBytes || opts.buffer.length,
      originalName: opts.originalName || existing.originalName,
    };
  }

  const objectKey = buildDedupObjectKey(opts.bucketOrPrefix, sha256, opts.ext);
  const uploaded = await opts.uploadNew(objectKey);
  if (!uploaded || !uploaded.storagePath) return null;

  await opts
    .record({
      sha256,
      storagePath: uploaded.storagePath,
      bucket: uploaded.bucket,
      mimeType: opts.mimeType,
      sizeBytes: opts.buffer.length,
      originalName: opts.originalName,
      uploadedBy: opts.uploadedBy,
    })
    .catch(() => false);

  return {
    sha256,
    deduplicated: false,
    storagePath: uploaded.storagePath,
    bucket: uploaded.bucket,
    url: buildPermanentMediaStreamUrl(uploaded.storagePath),
    mimeType: opts.mimeType,
    sizeBytes: opts.buffer.length,
    originalName: opts.originalName,
  };
}
