-- ============================================================================
-- Migration 017: Supabase Schema Hygiene, Missing Tables, FK Indexes & RLS Opt
-- ============================================================================
-- Resolves all items flagged in Supabase Logs & Performance Advisor:
-- 1. Ensures public.live_lesson_sessions, public.homework_assignments (with
--    migration 015 columns), public.book_units, public.reception_alerts, and
--    public.library_book_comments exist cleanly.
-- 2. Automatically creates missing B-Tree indexes on ALL unindexed foreign keys
--    in schema public (resolves the 46 unindexed FK Performance Advisor items).
-- 3. Automatically optimizes RLS policies in schema public to use
--    `(select auth.uid())` / `(select auth.role())` instead of bare `auth.uid()`
--    so PostgreSQL evaluates auth context once per query (InitPlan).
-- 4. Refreshes PostgREST schema cache (`NOTIFY pgrst, 'reload schema'`).
--
-- Safe to run multiple times (100% idempotent).
-- ============================================================================

-- 1. Ensure public.live_lesson_sessions exists
CREATE TABLE IF NOT EXISTS public.live_lesson_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id UUID NOT NULL,
  group_id TEXT NOT NULL,
  group_name TEXT NOT NULL DEFAULT '',
  schedule_type TEXT NOT NULL DEFAULT '3_days_weekly'
    CHECK (schedule_type IN ('3_days_weekly', 'daily')),
  duration_minutes INTEGER NOT NULL DEFAULT 90
    CHECK (duration_minutes IN (60, 90)),
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ends_at TIMESTAMPTZ NOT NULL,
  ended_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'live'
    CHECK (status IN ('live', 'completed')),
  end_notified BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_live_lesson_sessions_teacher_status
  ON public.live_lesson_sessions (teacher_id, status, started_at DESC);

CREATE INDEX IF NOT EXISTS idx_live_lesson_sessions_group_status
  ON public.live_lesson_sessions (group_id, status);

ALTER TABLE public.live_lesson_sessions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS live_lesson_sessions_teacher_all ON public.live_lesson_sessions;
CREATE POLICY live_lesson_sessions_teacher_all
  ON public.live_lesson_sessions
  FOR ALL
  USING ((select auth.uid()) = teacher_id)
  WITH CHECK ((select auth.uid()) = teacher_id);

-- 2. Ensure public.homework_assignments exists with full 010 + 015 columns
CREATE TABLE IF NOT EXISTS public.homework_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id UUID NOT NULL,
  group_id TEXT NOT NULL,
  book_id UUID,
  unit_number INTEGER,
  title TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'exercise',
  category TEXT NOT NULL DEFAULT 'course_lesson',
  source_book_id TEXT,
  page_start INTEGER,
  page_end INTEGER,
  questions_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  content_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  due_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.homework_assignments
  ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'course_lesson',
  ADD COLUMN IF NOT EXISTS source_book_id TEXT,
  ADD COLUMN IF NOT EXISTS page_start INTEGER,
  ADD COLUMN IF NOT EXISTS page_end INTEGER,
  ADD COLUMN IF NOT EXISTS questions_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS content_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS due_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_homework_assignments_teacher_group
  ON public.homework_assignments (teacher_id, group_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_homework_assignments_group_category_created
  ON public.homework_assignments (group_id, category, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_homework_assignments_source_book
  ON public.homework_assignments (source_book_id)
  WHERE source_book_id IS NOT NULL;

ALTER TABLE public.homework_assignments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS hw_assignments_teacher_strict ON public.homework_assignments;
CREATE POLICY hw_assignments_teacher_strict
  ON public.homework_assignments
  FOR ALL
  USING ((select auth.uid()) = teacher_id)
  WITH CHECK ((select auth.uid()) = teacher_id);

-- 3. Ensure public.book_units exists
CREATE TABLE IF NOT EXISTS public.book_units (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id UUID NOT NULL,
  unit_number INTEGER NOT NULL,
  unit_label TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  page_start INTEGER NOT NULL DEFAULT 1,
  page_end INTEGER NOT NULL DEFAULT 1,
  topic_summary TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (book_id, unit_number)
);

CREATE INDEX IF NOT EXISTS idx_book_units_book_unit
  ON public.book_units (book_id, unit_number);

ALTER TABLE public.book_units ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS book_units_authenticated_select ON public.book_units;
CREATE POLICY book_units_authenticated_select
  ON public.book_units
  FOR SELECT
  TO authenticated
  USING (true);

-- 4. Ensure public.reception_alerts & public.library_book_comments exist
CREATE TABLE IF NOT EXISTS public.reception_alerts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id UUID NOT NULL,
  group_id TEXT NOT NULL,
  group_name TEXT NOT NULL DEFAULT '',
  student_id TEXT,
  student_name TEXT NOT NULL DEFAULT '',
  attendance_status TEXT NOT NULL DEFAULT 'absent'
    CHECK (attendance_status IN ('absent', 'excused')),
  reason TEXT NOT NULL DEFAULT '',
  lesson_date DATE NOT NULL DEFAULT CURRENT_DATE,
  is_resolved BOOLEAN NOT NULL DEFAULT false,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_reception_alerts_teacher_date
  ON public.reception_alerts (teacher_id, lesson_date DESC, created_at DESC);

ALTER TABLE public.reception_alerts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS reception_alerts_teacher_select ON public.reception_alerts;
CREATE POLICY reception_alerts_teacher_select
  ON public.reception_alerts
  FOR SELECT
  USING (
    (select auth.uid()) = teacher_id
    OR EXISTS (
      SELECT 1 FROM public.users u
      WHERE (u.user_id = (select auth.uid()) OR u.auth_uid = (select auth.uid()))
        AND u.role::text IN ('reception', 'admin', 'director')
    )
  );

CREATE TABLE IF NOT EXISTS public.library_book_comments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id TEXT NOT NULL,
  teacher_id UUID NOT NULL,
  author_name TEXT NOT NULL DEFAULT 'Ustoz',
  body TEXT NOT NULL CHECK (char_length(trim(body)) >= 1 AND char_length(body) <= 2000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_library_book_comments_book_created
  ON public.library_book_comments (book_id, created_at DESC);

ALTER TABLE public.library_book_comments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS library_book_comments_select_authenticated ON public.library_book_comments;
CREATE POLICY library_book_comments_select_authenticated
  ON public.library_book_comments
  FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS library_book_comments_insert_own ON public.library_book_comments;
CREATE POLICY library_book_comments_insert_own
  ON public.library_book_comments
  FOR INSERT
  TO authenticated
  WITH CHECK ((select auth.uid()) = teacher_id);

DROP POLICY IF EXISTS library_book_comments_delete_own ON public.library_book_comments;
CREATE POLICY library_book_comments_delete_own
  ON public.library_book_comments
  FOR DELETE
  TO authenticated
  USING ((select auth.uid()) = teacher_id);

-- 5. Auto-create missing B-Tree indexes on ALL unindexed foreign keys in schema public
--    (Resolves Supabase Performance Advisor: unindexed_foreign_keys)
DO $$
DECLARE
  fk RECORD;
  idx_name TEXT;
  col_list TEXT;
BEGIN
  FOR fk IN
    SELECT
      c.conrelid,
      cls.relname AS table_name,
      c.conname AS constraint_name,
      c.conkey AS fk_attnums
    FROM pg_constraint c
    JOIN pg_class cls ON cls.oid = c.conrelid
    JOIN pg_namespace ns ON ns.oid = cls.relnamespace
    WHERE c.contype = 'f'
      AND ns.nspname = 'public'
      AND NOT EXISTS (
        SELECT 1
        FROM pg_index i
        WHERE i.indrelid = c.conrelid
          AND i.indisvalid
          AND i.indpred IS NULL
          AND (i.indkey::int2[])[1:array_length(c.conkey, 1)] = c.conkey
      )
  LOOP
    SELECT string_agg(quote_ident(a.attname), ', ' ORDER BY ord.n)
      INTO col_list
      FROM unnest(fk.fk_attnums) WITH ORDINALITY AS ord(attnum, n)
      JOIN pg_attribute a
        ON a.attrelid = fk.conrelid AND a.attnum = ord.attnum;

    idx_name := left('idx_fk_' || fk.table_name || '_' || fk.constraint_name, 63);
    EXECUTE format(
      'CREATE INDEX IF NOT EXISTS %I ON public.%I (%s)',
      idx_name,
      fk.table_name,
      col_list
    );
  END LOOP;
END $$;

-- 6. Optimize RLS policies in schema public to wrap bare auth.uid() / auth.role()
--    in (select ...) for single-evaluation InitPlan performance
DO $$
DECLARE
  pol RECORD;
  new_qual TEXT;
  new_check TEXT;
  sql_cmd TEXT;
BEGIN
  FOR pol IN
    SELECT schemaname, tablename, policyname, qual, with_check
    FROM pg_policies
    WHERE schemaname = 'public'
      AND (
        (qual IS NOT NULL AND (qual ~* '(?<!select\s)auth\.(uid|role|jwt)\(\)' ))
        OR (with_check IS NOT NULL AND (with_check ~* '(?<!select\s)auth\.(uid|role|jwt)\(\)' ))
      )
  LOOP
    new_qual := pol.qual;
    new_check := pol.with_check;

    IF new_qual IS NOT NULL THEN
      new_qual := regexp_replace(new_qual, '\(\s*select\s+auth\.uid\(\)\s*\)', '__AUTH_UID_OPT__', 'gi');
      new_qual := regexp_replace(new_qual, '\(\s*select\s+auth\.role\(\)\s*\)', '__AUTH_ROLE_OPT__', 'gi');
      new_qual := regexp_replace(new_qual, '\bauth\.uid\(\)', '(select auth.uid())', 'gi');
      new_qual := regexp_replace(new_qual, '\bauth\.role\(\)', '(select auth.role())', 'gi');
      new_qual := replace(new_qual, '__AUTH_UID_OPT__', '(select auth.uid())');
      new_qual := replace(new_qual, '__AUTH_ROLE_OPT__', '(select auth.role())');
    END IF;

    IF new_check IS NOT NULL THEN
      new_check := regexp_replace(new_check, '\(\s*select\s+auth\.uid\(\)\s*\)', '__AUTH_UID_OPT__', 'gi');
      new_check := regexp_replace(new_check, '\(\s*select\s+auth\.role\(\)\s*\)', '__AUTH_ROLE_OPT__', 'gi');
      new_check := regexp_replace(new_check, '\bauth\.uid\(\)', '(select auth.uid())', 'gi');
      new_check := regexp_replace(new_check, '\bauth\.role\(\)', '(select auth.role())', 'gi');
      new_check := replace(new_check, '__AUTH_UID_OPT__', '(select auth.uid())');
      new_check := replace(new_check, '__AUTH_ROLE_OPT__', '(select auth.role())');
    END IF;

    IF new_qual IS DISTINCT FROM pol.qual OR new_check IS DISTINCT FROM pol.with_check THEN
      sql_cmd := format('ALTER POLICY %I ON %I.%I', pol.policyname, pol.schemaname, pol.tablename);
      IF new_qual IS NOT NULL THEN
        sql_cmd := sql_cmd || format(' USING (%s)', new_qual);
      END IF;
      IF new_check IS NOT NULL THEN
        sql_cmd := sql_cmd || format(' WITH CHECK (%s)', new_check);
      END IF;
      BEGIN
        EXECUTE sql_cmd;
      EXCEPTION WHEN OTHERS THEN
        RAISE NOTICE 'Skipped RLS optimize on %.%: %', pol.tablename, pol.policyname, SQLERRM;
      END;
    END IF;
  END LOOP;
END $$;

-- 7. Reload PostgREST schema cache immediately
NOTIFY pgrst, 'reload schema';
