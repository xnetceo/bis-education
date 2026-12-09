import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  clearMissingTableCache,
  extractTableNameFromRelPath,
  hasServerDatabaseWriteAccess,
  isMissingColumnErr,
  isMissingTableErr,
  isPlaceholderEnvValue,
  isTableMarkedMissing,
  markTableMissing,
  resolveDirectSupabaseConfig,
} from './supabaseFallbackHelpers.ts';
import { resolveDatabaseUrl } from './pgFallback.ts';

test('isMissingTableErr matches missing relations but NOT missing columns', () => {
  assert.equal(
    isMissingTableErr('{"code":"PGRST205","message":"Could not find the table \'public.live_lesson_sessions\' in the schema cache"}'),
    true
  );
  assert.equal(
    isMissingTableErr('relation "public.homework_assignments" does not exist (42P01)'),
    true
  );
  assert.equal(
    isMissingTableErr('{"code":"42703","message":"column users.lesson_reminder_minutes does not exist"}'),
    false
  );
  assert.equal(
    isMissingColumnErr('{"code":"42703","message":"column users.lesson_reminder_minutes does not exist"}'),
    true
  );
});

test('missing-table circuit breaker caches missing tables and expires after TTL', () => {
  clearMissingTableCache();
  assert.equal(extractTableNameFromRelPath('live_lesson_sessions?teacher_id=eq.123&limit=1'), 'live_lesson_sessions');
  assert.equal(extractTableNameFromRelPath('/homework_assignments?order=created_at.desc'), 'homework_assignments');
  assert.equal(extractTableNameFromRelPath('rpc/match_chunks'), '');

  const t0 = 1_700_000_000_000;
  assert.equal(isTableMarkedMissing('live_lesson_sessions', t0), false);

  markTableMissing('live_lesson_sessions', t0);
  assert.equal(isTableMarkedMissing('live_lesson_sessions', t0 + 60_000), true);
  assert.equal(isTableMarkedMissing('live_lesson_sessions', t0 + 10 * 60_000 + 1), false);

  clearMissingTableCache();
});

test('notificationScheduler uses valid notify_before_minutes column and valid user_role enums', () => {
  const src = fs.readFileSync(path.resolve(process.cwd(), 'server/notificationScheduler.ts'), 'utf8');
  assert.equal(src.includes('lesson_reminder_minutes'), false, 'lesson_reminder_minutes must not be queried');
  assert.equal(src.includes('notify_before_minutes'), true, 'notify_before_minutes should be queried');
  assert.equal(
    /users\?role=in\.\([^)]*\bteacher\b[^)]*\)/.test(src),
    false,
    'invalid enum value "teacher" must not be sent in users?role=in.(...)'
  );
});

test('server.ts does not blindly POST /storage/v1/bucket on startup', () => {
  const src = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf8');
  assert.equal(
    /Promise\.all\(\[\s*ensureSupabaseBucket/.test(src),
    false,
    'startup must not fire parallel POST /storage/v1/bucket calls'
  );
  assert.equal(
    src.includes('hydrateExistingSupabaseBucketsOnce'),
    true,
    'ensureSupabaseBucket must check existing buckets via GET once before any POST'
  );
});

test('placeholder Supabase secrets are ignored in favor of real values and DB write access is detected accurately', () => {
  assert.equal(isPlaceholderEnvValue('https://[PROJECT_REF].supabase.co'), true);
  assert.equal(isPlaceholderEnvValue('your-supabase-service-role-key'), true);
  assert.equal(isPlaceholderEnvValue('postgresql://postgres.[PROJECT_REF]:[YOUR-PASSWORD]@host:6543/postgres'), true);
  assert.equal(isPlaceholderEnvValue('https://realproj123.supabase.co'), false);
  assert.equal(isPlaceholderEnvValue('sb_secret_realvalue123456'), false);

  const cfg = resolveDirectSupabaseConfig({
    SUPABASE_URL: 'https://[PROJECT_REF].supabase.co',
    VITE_SUPABASE_URL: 'https://realproj123.supabase.co/rest/v1',
    SUPABASE_ANON_KEY: 'your-supabase-anon-key',
    VITE_SUPABASE_ANON_KEY: 'sb_publishable_real_anon_key',
    SUPABASE_SERVICE_ROLE_KEY: 'your-supabase-service-role-key',
    DATABASE_URL: 'postgresql://postgres.[PROJECT_REF]:[YOUR-PASSWORD]@aws-0-eu-central-1.pooler.supabase.com:6543/postgres',
  });
  assert.equal(cfg.url, 'https://realproj123.supabase.co');
  assert.equal(cfg.anonKey, 'sb_publishable_real_anon_key');
  assert.equal(
    hasServerDatabaseWriteAccess({
      SUPABASE_URL: 'https://[PROJECT_REF].supabase.co',
      VITE_SUPABASE_URL: 'https://realproj123.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: 'your-supabase-service-role-key',
      DATABASE_URL: 'postgresql://postgres.[PROJECT_REF]:[YOUR-PASSWORD]@aws-0-eu-central-1.pooler.supabase.com:6543/postgres',
    }),
    false
  );
  assert.equal(
    hasServerDatabaseWriteAccess({
      SUPABASE_URL: 'https://realproj123.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_real_service_role_key',
    }),
    true
  );
  assert.equal(
    resolveDatabaseUrl({
      DATABASE_URL: 'postgresql://postgres.[PROJECT_REF]:[YOUR-PASSWORD]@aws-0-eu-central-1.pooler.supabase.com:6543/postgres',
    }),
    ''
  );
  assert.equal(
    resolveDatabaseUrl({
      DATABASE_URL: 'postgresql://postgres.realproj123:RealPass99@aws-0-eu-central-1.pooler.supabase.com:6543/postgres',
    }),
    'postgresql://postgres.realproj123:RealPass99@aws-0-eu-central-1.pooler.supabase.com:6543/postgres'
  );
});

