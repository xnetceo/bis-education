-- =============================================================================
-- Migration 021: Remaining 6 Live Tables RLS + Auto FK Performance Indexes
-- Idempotent, safe after 019 & 020 (never overwrites existing 019/020 policies)
-- =============================================================================

-- 1. RLS policies for the 6 remaining live public tables
DO $$
DECLARE
  has_student_id BOOLEAN;
  has_group_id   BOOLEAN;
  tbl            TEXT;
BEGIN
  IF to_regclass('public.branches') IS NOT NULL THEN
    ALTER TABLE public.branches ENABLE ROW LEVEL SECURITY;
    DROP POLICY IF EXISTS branches_read_authenticated ON public.branches;
    CREATE POLICY branches_read_authenticated ON public.branches
      FOR SELECT TO authenticated USING (true);
    DROP POLICY IF EXISTS branches_admin_write ON public.branches;
    CREATE POLICY branches_admin_write ON public.branches
      FOR ALL TO authenticated
      USING ((SELECT private.is_bis_admin()))
      WITH CHECK ((SELECT private.is_bis_admin()));
  END IF;

  FOREACH tbl IN ARRAY ARRAY[
    'exams_and_quizzes',
    'student_attendance_events',
    'student_grade_history',
    'student_homework_submissions',
    'student_weekly_ratings'
  ]
  LOOP
    IF to_regclass('public.' || tbl) IS NULL THEN
      CONTINUE;
    END IF;

    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', tbl || '_scoped_select', tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', tbl || '_staff_write', tbl);

    SELECT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = tbl AND column_name = 'student_id'
    ) INTO has_student_id;

    SELECT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = tbl AND column_name = 'group_id'
    ) INTO has_group_id;

    IF has_student_id AND has_group_id THEN
      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (
          student_id::text = (SELECT private.current_bis_user_id())::text
          OR (SELECT private.is_bis_group_teacher(group_id))
          OR (SELECT private.is_bis_reception_or_admin())
        )', tbl || '_scoped_select', tbl
      );
      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (
          (SELECT private.is_bis_group_teacher(group_id))
          OR (SELECT private.is_bis_reception_or_admin())
        ) WITH CHECK (
          (SELECT private.is_bis_group_teacher(group_id))
          OR (SELECT private.is_bis_reception_or_admin())
        )', tbl || '_staff_write', tbl
      );
    ELSIF has_student_id THEN
      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (
          student_id::text = (SELECT private.current_bis_user_id())::text
          OR (SELECT private.is_bis_student_of_current_teacher(student_id))
          OR (SELECT private.is_bis_reception_or_admin())
        )', tbl || '_scoped_select', tbl
      );
      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (
          (SELECT private.is_bis_student_of_current_teacher(student_id))
          OR (SELECT private.is_bis_reception_or_admin())
        ) WITH CHECK (
          (SELECT private.is_bis_student_of_current_teacher(student_id))
          OR (SELECT private.is_bis_reception_or_admin())
        )', tbl || '_staff_write', tbl
      );
    ELSIF has_group_id THEN
      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (
          (SELECT private.is_bis_group_member(group_id))
        )', tbl || '_scoped_select', tbl
      );
      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (
          (SELECT private.is_bis_group_teacher(group_id))
          OR (SELECT private.is_bis_reception_or_admin())
        ) WITH CHECK (
          (SELECT private.is_bis_group_teacher(group_id))
          OR (SELECT private.is_bis_reception_or_admin())
        )', tbl || '_staff_write', tbl
      );
    ELSE
      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (
          (SELECT private.is_bis_reception_or_admin())
        )', tbl || '_scoped_select', tbl
      );
      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (
          (SELECT private.is_bis_reception_or_admin())
        ) WITH CHECK (
          (SELECT private.is_bis_reception_or_admin())
        )', tbl || '_staff_write', tbl
      );
    END IF;
  END LOOP;
END $$;

-- 2. Auto-create missing B-Tree indexes on all unindexed foreign keys in schema public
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

NOTIFY pgrst, 'reload schema';