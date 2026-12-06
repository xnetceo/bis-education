import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

const warnedFiles = new Set<string>();

/**
 * Returns true when running in production (`NODE_ENV=production`).
 */
export function isProductionRuntime(): boolean {
  return String(process.env.NODE_ENV || '').trim().toLowerCase() === 'production';
}

/**
 * Local `.bis-*.json` files are strictly disallowed in production so multi-instance
 * deployments never diverge or risk unencrypted local state files.
 * In local offline development/tests (`NODE_ENV !== 'production'`), local JSON stores
 * remain available with atomic temp-file + rename writes.
 */
export function isLocalFileFallbackAllowed(): boolean {
  return !isProductionRuntime();
}

function warnProductionSkip(filePath: string, op: 'read' | 'write'): void {
  const key = `${op}:${path.basename(filePath)}`;
  if (warnedFiles.has(key)) return;
  warnedFiles.add(key);
  console.warn(
    `[localStoreGuard] Skipping local JSON ${op} for ${path.basename(filePath)} in production (PostgreSQL/Supabase only).`
  );
}

/**
 * Reads a local JSON fallback store strictly in non-production offline dev mode.
 * Returns `fallback` immediately in production or when the file does not exist.
 */
export function readLocalJsonStore<T>(filePath: string, fallback: T): T {
  if (!isLocalFileFallbackAllowed()) {
    warnProductionSkip(filePath, 'read');
    return fallback;
  }
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, 'utf8');
    if (!raw || !raw.trim()) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

/**
 * Atomically writes a local JSON fallback store (write to sibling `.tmp` then `fs.renameSync`).
 * Strictly disabled in production (`NODE_ENV=production`).
 */
export function writeLocalJsonStoreAtomic(filePath: string, data: unknown): boolean {
  if (!isLocalFileFallbackAllowed()) {
    warnProductionSkip(filePath, 'write');
    return false;
  }
  const dir = path.dirname(filePath);
  const base = path.basename(filePath);
  const tmpPath = path.join(dir, `.${base}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`);
  try {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const serialized = JSON.stringify(data, null, 2);
    fs.writeFileSync(tmpPath, serialized, { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpPath, filePath);
    return true;
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // ignore cleanup error
    }
    console.warn(`[localStoreGuard] Atomic write failed for ${base}:`, (err as any)?.message || err);
    return false;
  }
}
