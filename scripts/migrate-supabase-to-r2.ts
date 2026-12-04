/**
 * BIS Education — One-Time Migration: Supabase Storage -> Cloudflare R2 (bis-education-media).
 *
 * Scans library_books, library_materials, and users (avatars) for any legacy Supabase Storage
 * URLs (/storage/v1/object/...) or non-R2 storage paths, downloads each object using Supabase
 * service role credentials, uploads it to Cloudflare R2 via server/r2Storage.ts, verifies via
 * HeadObject, and updates PostgreSQL rows to storage_provider = 'r2' & r2_key.
 *
 * Run via CLI:
 *   npx tsx scripts/migrate-supabase-to-r2.ts
 * Or invoked programmatically by POST /api/admin/migrate-storage-to-r2.
 */

import {
  headObjectInR2,
  isR2Configured,
  normalizeR2Prefix,
  uploadBufferToR2Detailed,
} from '../server/r2Storage.ts';

export interface R2MigrationItemReport {
  table: string;
  id: string;
  oldPath: string;
  newR2Key?: string;
  status: 'migrated' | 'skipped' | 'failed';
  reason?: string;
}

export interface R2MigrationSummary {
  ok: boolean;
  dryRun: boolean;
  scanned: number;
  migrated: number;
  skipped: number;
  failed: number;
  items: R2MigrationItemReport[];
  error?: string;
}

function parseSupabaseStorageRef(rawUrlOrPath: string): { bucket: string; objectPath: string } | null {
  const s = String(rawUrlOrPath || '').trim();
  if (!s) return null;

  const markers = [
    '/storage/v1/object/public/',
    '/storage/v1/object/authenticated/',
    '/storage/v1/object/sign/',
    '/storage/v1/object/',
  ];
  for (const m of markers) {
    const idx = s.indexOf(m);
    if (idx >= 0) {
      const rest = decodeURIComponent(s.slice(idx + m.length).split('?')[0]);
      const slash = rest.indexOf('/');
      if (slash > 0) {
        return {
          bucket: rest.slice(0, slash),
          objectPath: rest.slice(slash + 1),
        };
      }
    }
  }

  // Legacy bare bucket/path format (e.g., bis-library/teacherId/file.pdf)
  if (/^(bis-library|bis-chat-media|bis-avatars|bis-archive)\//i.test(s)) {
    const slash = s.indexOf('/');
    return {
      bucket: s.slice(0, slash),
      objectPath: s.slice(slash + 1),
    };
  }
  return null;
}

async function downloadFromSupabaseStorage(
  supabaseUrl: string,
  serviceKey: string,
  bucket: string,
  objectPath: string
): Promise<{ ok: boolean; buffer?: Buffer; contentType?: string; error?: string }> {
  const encoded = objectPath.split('/').map(encodeURIComponent).join('/');
  const endpoints = [
    `${supabaseUrl}/storage/v1/object/authenticated/${encodeURIComponent(bucket)}/${encoded}`,
    `${supabaseUrl}/storage/v1/object/public/${encodeURIComponent(bucket)}/${encoded}`,
  ];
  for (const url of endpoints) {
    try {
      const resp = await fetch(url, {
        headers: {
          Authorization: `Bearer ${serviceKey}`,
          apikey: serviceKey,
        },
        signal: AbortSignal.timeout(45000),
      });
      if (resp.ok) {
        const arr = await resp.arrayBuffer();
        return {
          ok: true,
          buffer: Buffer.from(arr),
          contentType: resp.headers.get('content-type') || 'application/octet-stream',
        };
      }
    } catch {
      // try next endpoint
    }
  }
  return { ok: false, error: `Supabase Storage fayli topilmadi: ${bucket}/${objectPath}` };
}

export async function runSupabaseToR2Migration(opts: {
  supabaseUrl?: string;
  serviceKey?: string;
  dryRun?: boolean;
  limit?: number;
} = {}): Promise<R2MigrationSummary> {
  const supabaseUrl = String(
    opts.supabaseUrl || process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || ''
  )
    .trim()
    .replace(/\/+$/, '');
  const serviceKey = String(
    opts.serviceKey || process.env.SUPABASE_SERVICE_ROLE_KEY || ''
  ).trim();
  const dryRun = Boolean(opts.dryRun);
  const limit = Math.max(1, Math.min(200, Number(opts.limit) || 100));

  if (!isR2Configured()) {
    return {
      ok: false,
      dryRun,
      scanned: 0,
      migrated: 0,
      skipped: 0,
      failed: 0,
      items: [],
      error: 'Cloudflare R2 env o‘zgaruvchilari sozlanmagan (R2_ENDPOINT, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME).',
    };
  }
  if (!supabaseUrl || !serviceKey) {
    return {
      ok: false,
      dryRun,
      scanned: 0,
      migrated: 0,
      skipped: 0,
      failed: 0,
      items: [],
      error: 'SUPABASE_URL yoki SUPABASE_SERVICE_ROLE_KEY topilmadi.',
    };
  }

  const headers = {
    Authorization: `Bearer ${serviceKey}`,
    apikey: serviceKey,
    'Content-Type': 'application/json',
  };

  const items: R2MigrationItemReport[] = [];

  // 1) Migrate library_books
  try {
    const res = await fetch(
      `${supabaseUrl}/rest/v1/library_books?select=id,teacher_id,file_name,mime_type,storage_path,file_url,r2_key,storage_provider&limit=${limit}`,
      { headers, signal: AbortSignal.timeout(15000) }
    );
    const rows: any[] = res.ok ? await res.json().catch(() => []) : [];
    for (const row of rows) {
      const candidate = String(row.r2_key || row.storage_path || row.file_url || '').trim();
      const sbRef = parseSupabaseStorageRef(candidate) || parseSupabaseStorageRef(row.file_url || '');
      if (!sbRef) {
        // Already R2 key? Verify with HeadObject if storage_path looks like R2 prefix
        items.push({
          table: 'library_books',
          id: String(row.id),
          oldPath: candidate,
          status: 'skipped',
          reason: 'Allaqachon R2 yoki Supabase havolasi emas',
        });
        continue;
      }

      if (dryRun) {
        items.push({
          table: 'library_books',
          id: String(row.id),
          oldPath: `${sbRef.bucket}/${sbRef.objectPath}`,
          status: 'skipped',
          reason: 'dryRun=true',
        });
        continue;
      }

      const dl = await downloadFromSupabaseStorage(supabaseUrl, serviceKey, sbRef.bucket, sbRef.objectPath);
      if (!dl.ok || !dl.buffer) {
        items.push({
          table: 'library_books',
          id: String(row.id),
          oldPath: `${sbRef.bucket}/${sbRef.objectPath}`,
          status: 'failed',
          reason: dl.error,
        });
        continue;
      }

      const ownerFolder = String(row.teacher_id || 'migrated').replace(/[^a-zA-Z0-9_-]/g, '') || 'migrated';
      const fileName = String(row.file_name || sbRef.objectPath.split('/').pop() || 'book.pdf');
      const uploaded = await uploadBufferToR2Detailed({
        prefix: normalizeR2Prefix('library-books'),
        ownerFolder,
        fileName,
        buffer: dl.buffer,
        contentType: row.mime_type || dl.contentType || 'application/pdf',
      });
      if (!uploaded.ok) {
        items.push({
          table: 'library_books',
          id: String(row.id),
          oldPath: `${sbRef.bucket}/${sbRef.objectPath}`,
          status: 'failed',
          reason: uploaded.error,
        });
        continue;
      }

      const head = await headObjectInR2(uploaded.storagePath);
      if (!head.exists) {
        items.push({
          table: 'library_books',
          id: String(row.id),
          oldPath: `${sbRef.bucket}/${sbRef.objectPath}`,
          status: 'failed',
          reason: head.error || 'HeadObject tasdiqlamadi',
        });
        continue;
      }

      const streamUrl = `/api/media/stream/${encodeURIComponent(String(row.id))}`;
      const patchRes = await fetch(
        `${supabaseUrl}/rest/v1/library_books?id=eq.${encodeURIComponent(String(row.id))}`,
        {
          method: 'PATCH',
          headers: { ...headers, Prefer: 'return=minimal' },
          body: JSON.stringify({
            storage_path: uploaded.storagePath,
            r2_key: uploaded.storagePath,
            storage_provider: 'r2',
            file_url: streamUrl,
          }),
        }
      );

      if (!patchRes.ok) {
        // Fallback patch if r2_key/storage_provider columns not yet migrated
        await fetch(
          `${supabaseUrl}/rest/v1/library_books?id=eq.${encodeURIComponent(String(row.id))}`,
          {
            method: 'PATCH',
            headers: { ...headers, Prefer: 'return=minimal' },
            body: JSON.stringify({
              storage_path: uploaded.storagePath,
              file_url: streamUrl,
            }),
          }
        );
      }

      items.push({
        table: 'library_books',
        id: String(row.id),
        oldPath: `${sbRef.bucket}/${sbRef.objectPath}`,
        newR2Key: uploaded.storagePath,
        status: 'migrated',
      });
    }
  } catch (err: any) {
    items.push({
      table: 'library_books',
      id: 'batch',
      oldPath: '',
      status: 'failed',
      reason: String(err?.message || err),
    });
  }

  // 2) Migrate users.avatar_gcs_url if still pointing to Supabase Storage
  try {
    const res = await fetch(
      `${supabaseUrl}/rest/v1/users?select=user_id,avatar_gcs_url&limit=${limit}`,
      { headers, signal: AbortSignal.timeout(15000) }
    );
    const rows: any[] = res.ok ? await res.json().catch(() => []) : [];
    for (const row of rows) {
      const av = String(row.avatar_gcs_url || '').trim();
      const sbRef = parseSupabaseStorageRef(av);
      if (!sbRef) continue;
      if (dryRun) {
        items.push({
          table: 'users',
          id: String(row.user_id),
          oldPath: `${sbRef.bucket}/${sbRef.objectPath}`,
          status: 'skipped',
          reason: 'dryRun=true',
        });
        continue;
      }

      const dl = await downloadFromSupabaseStorage(supabaseUrl, serviceKey, sbRef.bucket, sbRef.objectPath);
      if (!dl.ok || !dl.buffer) {
        items.push({
          table: 'users',
          id: String(row.user_id),
          oldPath: `${sbRef.bucket}/${sbRef.objectPath}`,
          status: 'failed',
          reason: dl.error,
        });
        continue;
      }

      const ownerFolder = String(row.user_id || 'avatar').replace(/[^a-zA-Z0-9_-]/g, '');
      const fileName = sbRef.objectPath.split('/').pop() || 'avatar.webp';
      const uploaded = await uploadBufferToR2Detailed({
        prefix: normalizeR2Prefix('avatars'),
        ownerFolder,
        fileName,
        buffer: dl.buffer,
        contentType: dl.contentType || 'image/webp',
      });
      if (!uploaded.ok) {
        items.push({
          table: 'users',
          id: String(row.user_id),
          oldPath: `${sbRef.bucket}/${sbRef.objectPath}`,
          status: 'failed',
          reason: uploaded.error,
        });
        continue;
      }

      const head = await headObjectInR2(uploaded.storagePath);
      if (!head.exists) {
        items.push({
          table: 'users',
          id: String(row.user_id),
          oldPath: `${sbRef.bucket}/${sbRef.objectPath}`,
          status: 'failed',
          reason: head.error || 'HeadObject tasdiqlamadi',
        });
        continue;
      }

      await fetch(
        `${supabaseUrl}/rest/v1/users?user_id=eq.${encodeURIComponent(String(row.user_id))}`,
        {
          method: 'PATCH',
          headers: { ...headers, Prefer: 'return=minimal' },
          body: JSON.stringify({
            avatar_gcs_url: `/api/media/stream?path=${encodeURIComponent(uploaded.storagePath)}`,
            updated_at: new Date().toISOString(),
          }),
        }
      );

      items.push({
        table: 'users',
        id: String(row.user_id),
        oldPath: `${sbRef.bucket}/${sbRef.objectPath}`,
        newR2Key: uploaded.storagePath,
        status: 'migrated',
      });
    }
  } catch (err: any) {
    items.push({
      table: 'users',
      id: 'batch',
      oldPath: '',
      status: 'failed',
      reason: String(err?.message || err),
    });
  }

  const migrated = items.filter((i) => i.status === 'migrated').length;
  const skipped = items.filter((i) => i.status === 'skipped').length;
  const failed = items.filter((i) => i.status === 'failed').length;

  return {
    ok: failed === 0,
    dryRun,
    scanned: items.length,
    migrated,
    skipped,
    failed,
    items,
  };
}

// Allow running directly via `npx tsx scripts/migrate-supabase-to-r2.ts`
const isDirectRun =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1]?.includes('migrate-supabase-to-r2');

if (isDirectRun) {
  const dryRun = process.argv.includes('--dry-run');
  runSupabaseToR2Migration({ dryRun })
    .then((summary) => {
      console.log(JSON.stringify(summary, null, 2));
      process.exit(summary.ok ? 0 : 1);
    })
    .catch((err) => {
      console.error('Migration failed:', err);
      process.exit(1);
    });
}
