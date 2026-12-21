import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = process.cwd();

function readUtf8(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function collectFilesRecursive(dirPath: string): string[] {
  if (!fs.existsSync(dirPath)) return [];
  const out: string[] = [];
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectFilesRecursive(full));
    } else {
      out.push(full);
    }
  }
  return out;
}

test('server services route all DB calls through sbRest with zero direct /rest/v1/ fetches', () => {
  const targets = [
    'server/autoHomeworkService.ts',
    'server/bookPageAiRoutes.ts',
    'server/pdfRenderService.ts',
  ];

  for (const rel of targets) {
    const src = readUtf8(rel);
    assert.equal(
      src.includes('/rest/v1/'),
      false,
      `${rel} must not contain direct /rest/v1/ calls`
    );
    assert.match(src, /\bsbRest\b/, `${rel} must use shared sbRest helper`);
    assert.match(
      src,
      /\bhasServerDatabaseWriteAccess\b/,
      `${rel} must allow standalone PostgreSQL access via hasServerDatabaseWriteAccess()`
    );
  }
});

test('public/assets/aistudio and exposed secret/key files are completely removed', () => {
  const aiStudioDir = path.join(ROOT, 'public/assets/aistudio');
  assert.equal(fs.existsSync(aiStudioDir), false, 'public/assets/aistudio/ must not exist');

  const publicFiles = collectFilesRecursive(path.join(ROOT, 'public'));
  for (const f of publicFiles) {
    const base = path.basename(f).toLowerCase();
    assert.equal(
      base.includes('bis_keys') || base.includes('paste_december'),
      false,
      `Sensitive or temporary file exposed in public/: ${f}`
    );
  }

  // Legacy BIS copy removed from Cabinet and Messenger
  const cabinet = readUtf8('src/features/cabinet/CabinetScreen.jsx');
  assert.equal(cabinet.includes('BIS ENGLISH SCHOOL'), false);
  assert.equal(cabinet.includes('BIS PAYROLL'), false);
  assert.equal(cabinet.includes("'BIS English'"), false);
  assert.equal(cabinet.includes("'BIS'"), false);

  const messenger = readUtf8('src/features/messenger/MessengerScreen.jsx');
  assert.equal(messenger.includes("BIS O'quv markazi"), false);
  assert.ok(messenger.includes("Blue o'quv markazi a'zosi"));
});

test('PWA manifest, service worker, index.html, and native configs are valid and branded Blue', () => {
  const manifestPath = path.join(ROOT, 'public/manifest.webmanifest');
  assert.ok(fs.existsSync(manifestPath), 'public/manifest.webmanifest must exist');

  const manifest = JSON.parse(readUtf8('public/manifest.webmanifest'));
  assert.equal(manifest.name, 'Blue');
  assert.equal(manifest.short_name, 'Blue');
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.scope, '/');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.background_color, '#060A14');
  assert.equal(manifest.theme_color, '#060A14');
  assert.equal(manifest.lang, 'uz');
  assert.ok(
    Array.isArray(manifest.icons) &&
      manifest.icons.some((icon: any) => icon.src === '/blue-logo.svg' && icon.sizes === 'any')
  );
  assert.ok(
    Array.isArray(manifest.shortcuts) &&
      manifest.shortcuts.some((s: any) => s.url === '/login/student') &&
      manifest.shortcuts.some((s: any) => s.url === '/login/staff')
  );

  // Service worker exists, parses cleanly, and skips /api/* and non-GET requests
  const swPath = path.join(ROOT, 'public/sw.js');
  assert.ok(fs.existsSync(swPath), 'public/sw.js must exist');
  execFileSync(process.execPath, ['--check', swPath], { stdio: 'pipe' });
  const swSrc = readUtf8('public/sw.js');
  assert.ok(swSrc.includes("request.method !== 'GET'"));
  assert.ok(swSrc.includes("url.pathname.startsWith('/api/')"));
  assert.ok(swSrc.includes("request.mode === 'navigate'"));
  assert.ok(swSrc.includes('skipWaiting'));
  assert.ok(swSrc.includes('clients.claim'));

  // index.html & src/main.jsx wiring
  const indexHtml = readUtf8('index.html');
  assert.ok(indexHtml.includes('<link rel="manifest" href="/manifest.webmanifest">'));
  assert.ok(indexHtml.includes('apple-mobile-web-app-capable'));
  assert.ok(indexHtml.includes('apple-mobile-web-app-title" content="Blue"'));

  const mainJsx = readUtf8('src/main.jsx');
  assert.ok(mainJsx.includes('import.meta.env.PROD'));
  assert.ok(mainJsx.includes("register('/sw.js'"));

  // Capacitor & Tauri configs
  const cap = readUtf8('capacitor.config.ts');
  assert.ok(cap.includes("appName: 'Blue'"));
  assert.ok(cap.includes("backgroundColor: '#090D16'"));
  assert.ok(cap.includes("url: 'https://bis-edu.duckdns.org'"));
  assert.ok(cap.includes("androidScheme: 'https'"));
  assert.ok(cap.includes("iosScheme: 'https'"));

  const tauri = JSON.parse(readUtf8('src-tauri/tauri.conf.json'));
  assert.equal(tauri.productName, 'Blue');
  assert.equal(tauri.app.windows[0].title, 'Blue');
  assert.equal(tauri.app.windows[0].backgroundColor, '#090D16');
  assert.equal(tauri.app.windows[0].url, 'https://bis-edu.duckdns.org');

  // Vite chunk splitting & package.json test:all
  const viteCfg = readUtf8('vite.config.js');
  assert.ok(viteCfg.includes("'pdf-engine'"));
  assert.ok(viteCfg.includes("'markdown'"));

  const pkg = JSON.parse(readUtf8('package.json'));
  assert.ok(typeof pkg.scripts['test:all'] === 'string' && pkg.scripts['test:all'].includes('tsx --test'));
});

test('self-hosting Docker, Caddy, env template, guide, and shell scripts exist with valid syntax', () => {
  const requiredFiles = [
    '.dockerignore',
    'Dockerfile',
    'docker-compose.yml',
    'deploy/Caddyfile',
    'deploy/.env.selfhost.example',
    'deploy/migrate-from-supabase.sh',
    'deploy/backup-postgres.sh',
    'deploy/SELF_HOSTING_UZ.md',
  ];
  for (const rel of requiredFiles) {
    assert.ok(fs.existsSync(path.join(ROOT, rel)), `Missing required deploy file: ${rel}`);
  }

  const dockerfile = readUtf8('Dockerfile');
  assert.ok(dockerfile.includes('FROM node:22-bookworm-slim AS builder'));
  assert.ok(dockerfile.includes('FROM node:22-bookworm-slim AS runner'));
  assert.ok(dockerfile.includes('poppler-utils'));
  assert.ok(dockerfile.includes('USER node'));
  assert.ok(dockerfile.includes('/api/health'));
  assert.ok(dockerfile.includes('EXPOSE 3000'));
  assert.ok(dockerfile.includes('CMD ["npx", "tsx", "server.ts"]'));

  const compose = readUtf8('docker-compose.yml');
  assert.ok(compose.includes('pgvector/pgvector:pg17') || compose.includes('postgres:16-alpine'));
  assert.ok(compose.includes('minio/minio:latest') || compose.includes('pgsty/minio:latest'));
  assert.ok(compose.includes('minio/mc:latest') || compose.includes('pgsty/minio'));
  assert.ok(compose.includes('caddy:2-alpine'));
  assert.ok(compose.includes('R2_ENDPOINT'));
  assert.ok(compose.includes('TRACCAR_SMS_URL'));
  assert.ok(compose.includes('Asia/Tashkent'));

  const caddyfile = readUtf8('deploy/Caddyfile');
  assert.ok(caddyfile.includes('reverse_proxy app:3000'));
  assert.ok(caddyfile.includes('/api/ws'));
  assert.ok(caddyfile.includes('100MB'));

  // Validate bash syntax of both deploy shell scripts
  execFileSync('bash', ['-n', path.join(ROOT, 'deploy/migrate-from-supabase.sh')], { stdio: 'pipe' });
  execFileSync('bash', ['-n', path.join(ROOT, 'deploy/backup-postgres.sh')], { stdio: 'pipe' });

  const migrateSh = readUtf8('deploy/migrate-from-supabase.sh');
  assert.ok(migrateSh.includes('--dry-run'));
  assert.ok(migrateSh.includes('pg_dump'));

  const backupSh = readUtf8('deploy/backup-postgres.sh');
  assert.ok(backupSh.includes('.sql.gz'));
  assert.ok(backupSh.includes('RETENTION_DAYS'));
});
