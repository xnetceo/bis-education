/**
 * Zero-dependency .env / .env.local loader for Node/Express startup.
 * - Ignores placeholder values wrapped in angle brackets like <YOUR_KEY>.
 * - In development, loads local .env values (preferring real values over empty vars).
 * - In production, never overrides host/Cloud Run Secrets already injected in process.env.
 */
import fs from 'node:fs';
import path from 'node:path';

function parseEnvLine(rawLine: string): [string, string] | null {
  const line = rawLine.trim();
  if (!line || line.startsWith('#')) return null;
  const eq = line.indexOf('=');
  if (eq <= 0) return null;
  const key = line.slice(0, eq).trim();
  let val = line.slice(eq + 1).trim();
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) return null;
  if (
    (val.startsWith('"') && val.endsWith('"')) ||
    (val.startsWith("'") && val.endsWith("'"))
  ) {
    val = val.slice(1, -1);
  }
  // Skip template placeholders like <NVIDIA_NVAPI_KALITINGIZ>
  if (!val || /^<[^>]+>$/.test(val)) return null;
  return [key, val];
}

export function loadLocalEnvFiles(cwd = process.cwd()): void {
  const isProd = String(process.env.NODE_ENV || '').toLowerCase() === 'production';
  const files = ['.env', '.env.local'];
  for (const rel of files) {
    const abs = path.resolve(cwd, rel);
    if (!fs.existsSync(abs)) continue;
    try {
      const content = fs.readFileSync(abs, 'utf8');
      for (const rawLine of content.split(/\r?\n/)) {
        const parsed = parseEnvLine(rawLine);
        if (!parsed) continue;
        const [key, val] = parsed;
        if (isProd) {
          if (!process.env[key]) process.env[key] = val;
        } else {
          // In local dev, apply .env so updated workspace keys take effect immediately
          process.env[key] = val;
        }
      }
    } catch {
      // ignore unreadable .env
    }
  }
}

loadLocalEnvFiles();
