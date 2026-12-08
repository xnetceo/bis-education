-- =============================================================================
-- Migration 019: Consolidated RLS Hardening, auth_uid <-> user_id Bridge,
-- initPlan Performance Optimization & Duplicate Policy Reconciliation
-- =============================================================================
-- Standards:
--   1. Strictly idempotent (`DROP POLICY IF EXISTS` before every `CREATE POLICY`).
--   2. Every policy targets `TO authenticated` explicitly (zero `anon` exposure).
--   3. All `auth.uid()` and helper calls are wrapped in `(select ...)` so
--      PostgreSQL caches them via initPlan once per statement instead of per row.
--   4. Bridges Supabase Auth `auth.uid()` to `public.users.user_id` via
--      `public.users.auth_uid` using `private` schema SECURITY DEFINER helpers
--      with `SET search_path = ''`.
--   5. Reconciles overlapping policies introduced by migrations 009 & 010.
--   6. Adds missing `WITH CHECK` clauses on UPDATE policies.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Private Security Helper Schema & Functions (not exposed to PostgREST)
-- -----------------------------------------------------------------------------
CREATE SCHEMA IF NOT EXISTS private;

REVOKE ALL ON SCHEMA private FROM PUBLIC;
REVOKE ALL ON SCHEMA private FROM anon;
GRANT USAGE ON SCHEMA private TO authenticated;

CREATE INDEX IF NOT EXISTS idx_users_auth_uid
  ON public.users (auth_uid)
  WHERE auth_uid IS NOT NULL;

CREATE OR REPLACE FUNCTION private.current_bis_user_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT u.user_id
  FROM public.users u
  WHERE u.is_active = TRUE
    AND (u.auth_uid = (SELECT auth.uid()) OR u.user_id = (SELECT auth.uid()))
  ORDER BY (u.auth_uid = (SELECT auth.uid())) DESC
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION private.current_bis_role()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(u.role::text, '')
  FROM public.users u
  WHERE u.is_active = TRUE
    AND (u.auth_uid = (SELECT auth.uid()) OR u.user_id = (SELECT auth.uid()))
  ORDER BY (u.auth_uid = (SELECT auth.uid())) DESC
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION private.is_bis_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(private.current_bis_role() IN ('admin', 'director', 'super_admin', 'owner'), FALSE);
$$;

CREATE OR REPLACE FUNCTION private.is_bis_reception_or_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(private.current_bis_role() IN ('reception', 'admin', 'director', 'super_admin', 'owner'), FALSE);
$$;

REVOKE ALL ON FUNCTION private.current_bis_user_id() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.current_bis_role() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.is_bis_admin() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.is_bis_reception_or_admin() FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION private.current_bis_user_id() TO authenticated;
GRANT EXECUTE ON FUNCTION private.current_bis_role() TO authenticated;
GRANT EXECUTE ON FUNCTION private.is_bis_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION private.is_bis_reception_or_admin() TO authenticated;

-- -----------------------------------------------------------------------------
-- 2. public.users вЂ” Strict Self-Row Isolation & Admin Visibility
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.users') IS NOT NULL THEN
    ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS users_select_own_or_admin ON public.users;
    CREATE POLICY users_select_own_or_admin
      ON public.users
      FOR SELECT
      TO authenticated
      USING (
        user_id = (SELECT private.current_bis_user_id())
        OR auth_uid = (SELECT auth.uid())
        OR (SELECT private.is_bis_reception_or_admin())
      );

    DROP POLICY IF EXISTS users_update_own_safe ON public.users;
    CREATE POLICY users_update_own_safe
      ON public.users
      FOR UPDATE
      TO authenticated
      USING (
        user_id = (SELECT private.current_bis_user_id())
        OR (SELECT private.is_bis_admin())
      )
      WITH CHECK (
        (SELECT private.is_bis_admin())
        OR (
          user_id = (SELECT private.current_bis_user_id())
          AND role::text = (SELECT private.current_bis_role())
          AND is_active = TRUE
        )
      );
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 3. public.profiles
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.profiles') IS NOT NULL THEN
    ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS profiles_own_all ON public.profiles;
    CREATE POLICY profiles_own_all
      ON public.profiles
      FOR ALL
      TO authenticated
      USING (
        id = (SELECT auth.uid())
        OR id = (SELECT private.current_bis_user_id())
        OR (SELECT private.is_bis_admin())
      )
      WITH CHECK (
        id = (SELECT auth.uid())
        OR id = (SELECT private.current_bis_user_id())
        OR (SELECT private.is_bis_admin())
      );
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 4. public.groups, public.teacher_monthly_payouts, public.teacher_kpi_and_leaderboard
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.groups') IS NOT NULL THEN
    ALTER TABLE public.groups ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS groups_teacher_assigned_select ON public.groups;
    CREATE POLICY groups_teacher_assigned_select
      ON public.groups
      FOR SELECT
      TO authenticated
      USING (
        main_teacher_id = (SELECT private.current_bis_user_id())
        OR support_teacher_id = (SELECT private.current_bis_user_id())
        OR (SELECT private.is_bis_reception_or_admin())
      );

    DROP POLICY IF EXISTS groups_teacher_assigned_update ON public.groups;
    CREATE POLICY groups_teacher_assigned_update
      ON public.groups
      FOR UPDATE
      TO authenticated
      USING (
        main_teacher_id = (SELECT private.current_bis_user_id())
        OR (SELECT private.is_bis_admin())
      )
      WITH CHECK (
        main_teacher_id = (SELECT private.current_bis_user_id())
        OR (SELECT private.is_bis_admin())
      );
  END IF;

  IF to_regclass('public.teacher_monthly_payouts') IS NOT NULL THEN
    ALTER TABLE public.teacher_monthly_payouts ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS payouts_teacher_own_select ON public.teacher_monthly_payouts;
    CREATE POLICY payouts_teacher_own_select
      ON public.teacher_monthly_payouts
      FOR SELECT
      TO authenticated
      USING (
        teacher_id = (SELECT private.current_bis_user_id())
        OR (SELECT private.is_bis_admin())
      );
  END IF;

  IF to_regclass('public.teacher_kpi_and_leaderboard') IS NOT NULL THEN
    ALTER TABLE public.teacher_kpi_and_leaderboard ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS kpi_teacher_own_select ON public.teacher_kpi_and_leaderboard;
    CREATE POLICY kpi_teacher_own_select
      ON public.teacher_kpi_and_leaderboard
      FOR SELECT
      TO authenticated
      USING (
        teacher_id = (SELECT private.current_bis_user_id())
        OR (SELECT private.is_bis_admin())
      );
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 5. Library Books, Chunks, Comments & Lesson Unit Schedules
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.library_books') IS NOT NULL THEN
    ALTER TABLE public.library_books ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS library_books_teacher_select ON public.library_books;
    CREATE POLICY library_books_teacher_select
      ON public.library_books
      FOR SELECT
      TO authenticated
      USING (
        is_center_book = TRUE
        OR teacher_id = (SELECT private.current_bis_user_id())
        OR (SELECT private.is_bis_admin())
      );

    DROP POLICY IF EXISTS library_books_teacher_write ON public.library_books;
    CREATE POLICY library_books_teacher_write
      ON public.library_books
      FOR INSERT
      TO authenticated
      WITH CHECK (
        teacher_id = (SELECT private.current_bis_user_id())
        OR (SELECT private.is_bis_admin())
      );

    DROP POLICY IF EXISTS library_books_teacher_update ON public.library_books;
    CREATE POLICY library_books_teacher_update
      ON public.library_books
      FOR UPDATE
      TO authenticated
      USING (
        teacher_id = (SELECT private.current_bis_user_id())
        OR (SELECT private.is_bis_admin())
      )
      WITH CHECK (
        teacher_id = (SELECT private.current_bis_user_id())
        OR (SELECT private.is_bis_admin())
      );

    DROP POLICY IF EXISTS library_books_teacher_delete ON public.library_books;
    CREATE POLICY library_books_teacher_delete
      ON public.library_books
      FOR DELETE
      TO authenticated
      USING (
        teacher_id = (SELECT private.current_bis_user_id())
        OR (SELECT private.is_bis_admin())
      );
  END IF;

  IF to_regclass('public.library_chunks') IS NOT NULL THEN
    ALTER TABLE public.library_chunks ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS library_chunks_teacher_select ON public.library_chunks;
    CREATE POLICY library_chunks_teacher_select
      ON public.library_chunks
      FOR SELECT
      TO authenticated
      USING (
        teacher_id = (SELECT private.current_bis_user_id())
        OR (SELECT private.is_bis_admin())
        OR EXISTS (
          SELECT 1 FROM public.library_books b
          WHERE b.id = library_chunks.book_id
            AND (b.is_center_book = TRUE OR b.teacher_id = (SELECT private.current_bis_user_id()))
        )
      );

    DROP POLICY IF EXISTS library_chunks_teacher_write ON public.library_chunks;
    CREATE POLICY library_chunks_teacher_write
      ON public.library_chunks
      FOR ALL
      TO authenticated
      USING (
        teacher_id = (SELECT private.current_bis_user_id())
        OR (SELECT private.is_bis_admin())
      )
      WITH CHECK (
        teacher_id = (SELECT private.current_bis_user_id())
        OR (SELECT private.is_bis_admin())
      );
  END IF;

  IF to_regclass('public.library_book_comments') IS NOT NULL THEN
    ALTER TABLE public.library_book_comments ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS library_book_comments_select_authenticated ON public.library_book_comments;
    CREATE POLICY library_book_comments_select_authenticated
      ON public.library_book_comments
      FOR SELECT
      TO authenticated
      USING (
        teacher_id = (SELECT private.current_bis_user_id())
        OR (SELECT private.is_bis_admin())
        OR EXISTS (
          SELECT 1 FROM public.library_books b
          WHERE b.id::text = library_book_comments.book_id::text
            AND (b.is_center_book = TRUE OR b.teacher_id = (SELECT private.current_bis_user_id()))
        )
      );

    DROP POLICY IF EXISTS library_book_comments_insert_own ON public.library_book_comments;
    CREATE POLICY library_book_comments_insert_own
      ON public.library_book_comments
      FOR INSERT
      TO authenticated
      WITH CHECK (teacher_id = (SELECT private.current_bis_user_id()));

    DROP POLICY IF EXISTS library_book_comments_delete_own ON public.library_book_comments;
    CREATE POLICY library_book_comments_delete_own
      ON public.library_book_comments
      FOR DELETE
      TO authenticated
      USING (
        teacher_id = (SELECT private.current_bis_user_id())
        OR (SELECT private.is_bis_admin())
      );
  END IF;

  IF to_regclass('public.lesson_unit_schedule') IS NOT NULL THEN
    ALTER TABLE public.lesson_unit_schedule ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS lesson_unit_schedule_teacher_own ON public.lesson_unit_schedule;
    CREATE POLICY lesson_unit_schedule_teacher_own
      ON public.lesson_unit_schedule
      FOR ALL
      TO authenticated
      USING (
        teacher_id = (SELECT private.current_bis_user_id())
        OR (SELECT private.is_bis_admin())
      )
      WITH CHECK (
        teacher_id = (SELECT private.current_bis_user_id())
        OR (SELECT private.is_bis_admin())
      );
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 6. Homework Tables (Reconcile Duplicate 009 + 010 Policies)
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.homework_assignments') IS NOT NULL THEN
    ALTER TABLE public.homework_assignments ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS hw_assignments_teacher_own ON public.homework_assignments;
    DROP POLICY IF EXISTS hw_assignments_teacher_strict ON public.homework_assignments;

    CREATE POLICY hw_assignments_teacher_strict
      ON public.homework_assignments
      FOR ALL
      TO authenticated
      USING (
        teacher_id = (SELECT private.current_bis_user_id())
        OR (SELECT private.is_bis_admin())
      )
      WITH CHECK (
        teacher_id = (SELECT private.current_bis_user_id())
        OR (SELECT private.is_bis_admin())
      );
  END IF;

  IF to_regclass('public.homework_submissions') IS NOT NULL THEN
    ALTER TABLE public.homework_submissions ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS hw_submissions_teacher_own ON public.homework_submissions;
    DROP POLICY IF EXISTS hw_submissions_teacher_or_student ON public.homework_submissions;

    CREATE POLICY hw_submissions_teacher_or_student
      ON public.homework_submissions
      FOR ALL
      TO authenticated
      USING (
        student_id::text = (SELECT private.current_bis_user_id())::text
        OR (SELECT private.is_bis_admin())
        OR EXISTS (
          SELECT 1 FROM public.homework_assignments a
          WHERE a.id = homework_submissions.assignment_id
            AND a.teacher_id = (SELECT private.current_bis_user_id())
        )
      )
      WITH CHECK (
        student_id::text = (SELECT private.current_bis_user_id())::text
        OR (SELECT private.is_bis_admin())
        OR EXISTS (
          SELECT 1 FROM public.homework_assignments a
          WHERE a.id = homework_submissions.assignment_id
            AND a.teacher_id = (SELECT private.current_bis_user_id())
        )
      );
  END IF;

  IF to_regclass('public.homework_ai_reviews') IS NOT NULL THEN
    ALTER TABLE public.homework_ai_reviews ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS hw_ai_reviews_teacher_own ON public.homework_ai_reviews;
    CREATE POLICY hw_ai_reviews_teacher_own
      ON public.homework_ai_reviews
      FOR ALL
      TO authenticated
      USING (
        (SELECT private.is_bis_admin())
        OR EXISTS (
          SELECT 1
          FROM public.homework_submissions s
          JOIN public.homework_assignments a ON a.id = s.assignment_id
          WHERE s.id = homework_ai_reviews.submission_id
            AND a.teacher_id = (SELECT private.current_bis_user_id())
        )
      )
      WITH CHECK (
        (SELECT private.is_bis_admin())
        OR EXISTS (
          SELECT 1
          FROM public.homework_submissions s
          JOIN public.homework_assignments a ON a.id = s.assignment_id
          WHERE s.id = homework_ai_reviews.submission_id
            AND a.teacher_id = (SELECT private.current_bis_user_id())
        )
      );
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 7. RAG Documents, Chunks & Lesson Pacing Plans (Migration 009)
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.rag_documents') IS NOT NULL THEN
    ALTER TABLE public.rag_documents ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS rag_documents_teacher_own ON public.rag_documents;
    CREATE POLICY rag_documents_teacher_own
      ON public.rag_documents
      FOR ALL
      TO authenticated
      USING (
        teacher_id = (SELECT private.current_bis_user_id())
        OR (SELECT private.is_bis_admin())
      )
      WITH CHECK (
        teacher_id = (SELECT private.current_bis_user_id())
        OR (SELECT private.is_bis_admin())
      );
  END IF;

  IF to_regclass('public.rag_document_chunks') IS NOT NULL THEN
    ALTER TABLE public.rag_document_chunks ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS rag_chunks_teacher_own ON public.rag_document_chunks;
    CREATE POLICY rag_chunks_teacher_own
      ON public.rag_document_chunks
      FOR ALL
      TO authenticated
      USING (
        teacher_id = (SELECT private.current_bis_user_id())
        OR (SELECT private.is_bis_admin())
      )
      WITH CHECK (
        teacher_id = (SELECT private.current_bis_user_id())
        OR (SELECT private.is_bis_admin())
      );
  END IF;

  IF to_regclass('public.lesson_pacing_plans') IS NOT NULL THEN
    ALTER TABLE public.lesson_pacing_plans ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS pacing_plans_teacher_own ON public.lesson_pacing_plans;
    CREATE POLICY pacing_plans_teacher_own
      ON public.lesson_pacing_plans
      FOR ALL
      TO authenticated
      USING (
        teacher_id = (SELECT private.current_bis_user_id())
        OR (SELECT private.is_bis_admin())
      )
      WITH CHECK (
        teacher_id = (SELECT private.current_bis_user_id())
        OR (SELECT private.is_bis_admin())
      );
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 8. Teacher Memory, Chat History & Group Unit Progress (Migration 011)
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.teacher_chat_sessions') IS NOT NULL THEN
    ALTER TABLE public.teacher_chat_sessions ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS teacher_chat_sessions_own_all ON public.teacher_chat_sessions;
    CREATE POLICY teacher_chat_sessions_own_all
      ON public.teacher_chat_sessions
      FOR ALL
      TO authenticated
      USING (teacher_id = (SELECT private.current_bis_user_id()))
      WITH CHECK (teacher_id = (SELECT private.current_bis_user_id()));
  END IF;

  IF to_regclass('public.teacher_chat_messages') IS NOT NULL THEN
    ALTER TABLE public.teacher_chat_messages ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS teacher_chat_messages_own_all ON public.teacher_chat_messages;
    CREATE POLICY teacher_chat_messages_own_all
      ON public.teacher_chat_messages
      FOR ALL
      TO authenticated
      USING (teacher_id = (SELECT private.current_bis_user_id()))
      WITH CHECK (teacher_id = (SELECT private.current_bis_user_id()));
  END IF;

  IF to_regclass('public.teacher_memory_facts') IS NOT NULL THEN
    ALTER TABLE public.teacher_memory_facts ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS teacher_memory_facts_own_all ON public.teacher_memory_facts;
    CREATE POLICY teacher_memory_facts_own_all
      ON public.teacher_memory_facts
      FOR ALL
      TO authenticated
      USING (teacher_id = (SELECT private.current_bis_user_id()))
      WITH CHECK (teacher_id = (SELECT private.current_bis_user_id()));
  END IF;

  IF to_regclass('public.group_unit_progress') IS NOT NULL THEN
    ALTER TABLE public.group_unit_progress ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS group_unit_progress_own_all ON public.group_unit_progress;
    CREATE POLICY group_unit_progress_own_all
      ON public.group_unit_progress
      FOR ALL
      TO authenticated
      USING (
        teacher_id = (SELECT private.current_bis_user_id())
        OR (SELECT private.is_bis_admin())
      )
      WITH CHECK (
        teacher_id = (SELECT private.current_bis_user_id())
        OR (SELECT private.is_bis_admin())
      );
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 9. Notifications, Frozen Unit Kits, Feedback Lessons, Live Lessons & Alerts
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.notifications') IS NOT NULL THEN
    ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS notifications_own_all ON public.notifications;
    CREATE POLICY notifications_own_all
      ON public.notifications
      FOR ALL
      TO authenticated
      USING (user_id = (SELECT private.current_bis_user_id()))
      WITH CHECK (user_id = (SELECT private.current_bis_user_id()));
  END IF;

  IF to_regclass('public.book_unit_kits') IS NOT NULL THEN
    ALTER TABLE public.book_unit_kits ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS book_unit_kits_owner_select ON public.book_unit_kits;
    CREATE POLICY book_unit_kits_owner_select
      ON public.book_unit_kits
      FOR SELECT
      TO authenticated
      USING (
        (SELECT private.is_bis_admin())
        OR EXISTS (
          SELECT 1 FROM public.library_books b
          WHERE b.id = book_unit_kits.book_id
            AND (b.is_center_book = TRUE OR b.teacher_id = (SELECT private.current_bis_user_id()))
        )
      );

    DROP POLICY IF EXISTS book_unit_kits_owner_write ON public.book_unit_kits;
    CREATE POLICY book_unit_kits_owner_write
      ON public.book_unit_kits
      FOR ALL
      TO authenticated
      USING (
        (SELECT private.is_bis_admin())
        OR EXISTS (
          SELECT 1 FROM public.library_books b
          WHERE b.id = book_unit_kits.book_id
            AND b.teacher_id = (SELECT private.current_bis_user_id())
        )
      )
      WITH CHECK (
        (SELECT private.is_bis_admin())
        OR EXISTS (
          SELECT 1 FROM public.library_books b
          WHERE b.id = book_unit_kits.book_id
            AND b.teacher_id = (SELECT private.current_bis_user_id())
        )
      );
  END IF;

  IF to_regclass('public.ai_feedback_lessons') IS NOT NULL THEN
    ALTER TABLE public.ai_feedback_lessons ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS ai_feedback_lessons_owner_all ON public.ai_feedback_lessons;
    CREATE POLICY ai_feedback_lessons_owner_all
      ON public.ai_feedback_lessons
      FOR ALL
      TO authenticated
      USING (
        teacher_id = (SELECT private.current_bis_user_id())
        OR (SELECT private.is_bis_admin())
      )
      WITH CHECK (
        teacher_id = (SELECT private.current_bis_user_id())
        OR (SELECT private.is_bis_admin())
      );
  END IF;

  IF to_regclass('public.ai_message_feedback') IS NOT NULL THEN
    ALTER TABLE public.ai_message_feedback ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS "ai_feedback_select_own_or_admin" ON public.ai_message_feedback;
    CREATE POLICY "ai_feedback_select_own_or_admin"
      ON public.ai_message_feedback
      FOR SELECT
      TO authenticated
      USING (
        user_id = (SELECT private.current_bis_user_id())
        OR (SELECT private.is_bis_admin())
      );

    DROP POLICY IF EXISTS "ai_feedback_insert_own" ON public.ai_message_feedback;
    CREATE POLICY "ai_feedback_insert_own"
      ON public.ai_message_feedback
      FOR INSERT
      TO authenticated
      WITH CHECK (user_id = (SELECT private.current_bis_user_id()));

    DROP POLICY IF EXISTS "ai_feedback_update_own" ON public.ai_message_feedback;
    CREATE POLICY "ai_feedback_update_own"
      ON public.ai_message_feedback
      FOR UPDATE
      TO authenticated
      USING (user_id = (SELECT private.current_bis_user_id()))
      WITH CHECK (user_id = (SELECT private.current_bis_user_id()));
  END IF;

  IF to_regclass('public.reception_alerts') IS NOT NULL THEN
    ALTER TABLE public.reception_alerts ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS reception_alerts_teacher_select ON public.reception_alerts;
    CREATE POLICY reception_alerts_teacher_select
      ON public.reception_alerts
      FOR SELECT
      TO authenticated
      USING (
        teacher_id = (SELECT private.current_bis_user_id())
        OR (SELECT private.is_bis_reception_or_admin())
      );

    DROP POLICY IF EXISTS reception_alerts_teacher_insert ON public.reception_alerts;
    CREATE POLICY reception_alerts_teacher_insert
      ON public.reception_alerts
      FOR INSERT
      TO authenticated
      WITH CHECK (
        teacher_id = (SELECT private.current_bis_user_id())
        OR (SELECT private.is_bis_reception_or_admin())
      );

    DROP POLICY IF EXISTS reception_alerts_reception_update ON public.reception_alerts;
    CREATE POLICY reception_alerts_reception_update
      ON public.reception_alerts
      FOR UPDATE
      TO authenticated
      USING (
        teacher_id = (SELECT private.current_bis_user_id())
        OR (SELECT private.is_bis_reception_or_admin())
      )
      WITH CHECK (
        teacher_id = (SELECT private.current_bis_user_id())
        OR (SELECT private.is_bis_reception_or_admin())
      );
  END IF;

  IF to_regclass('public.live_lesson_sessions') IS NOT NULL THEN
    ALTER TABLE public.live_lesson_sessions ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS live_lesson_sessions_teacher_all ON public.live_lesson_sessions;
    CREATE POLICY live_lesson_sessions_teacher_all
      ON public.live_lesson_sessions
      FOR ALL
      TO authenticated
      USING (
        teacher_id = (SELECT private.current_bis_user_id())
        OR (SELECT private.is_bis_admin())
      )
      WITH CHECK (
        teacher_id = (SELECT private.current_bis_user_id())
        OR (SELECT private.is_bis_admin())
      );
  END IF;

  IF to_regclass('public.chat_messages_archive') IS NOT NULL THEN
    ALTER TABLE public.chat_messages_archive ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS chat_archive_owner_read ON public.chat_messages_archive;
    CREATE POLICY chat_archive_owner_read
      ON public.chat_messages_archive
      FOR SELECT
      TO authenticated
      USING (
        sender_user_id = (SELECT private.current_bis_user_id())
        OR deleted_by = (SELECT private.current_bis_user_id())
        OR (SELECT private.is_bis_admin())
      );
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 10. Catalog Books & Units (Read for authenticated, Write for admins only)
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.catalog_books') IS NOT NULL THEN
    ALTER TABLE public.catalog_books ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS catalog_books_read_authenticated ON public.catalog_books;
    CREATE POLICY catalog_books_read_authenticated
      ON public.catalog_books
      FOR SELECT
      TO authenticated
      USING (TRUE);

    DROP POLICY IF EXISTS catalog_books_admin_write ON public.catalog_books;
    CREATE POLICY catalog_books_admin_write
      ON public.catalog_books
      FOR ALL
      TO authenticated
      USING ((SELECT private.is_bis_admin()))
      WITH CHECK ((SELECT private.is_bis_admin()));
  END IF;

  IF to_regclass('public.catalog_book_units') IS NOT NULL THEN
    ALTER TABLE public.catalog_book_units ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS catalog_book_units_read_authenticated ON public.catalog_book_units;
    CREATE POLICY catalog_book_units_read_authenticated
      ON public.catalog_book_units
      FOR SELECT
      TO authenticated
      USING (TRUE);

    DROP POLICY IF EXISTS catalog_book_units_admin_write ON public.catalog_book_units;
    CREATE POLICY catalog_book_units_admin_write
      ON public.catalog_book_units
      FOR ALL
      TO authenticated
      USING ((SELECT private.is_bis_admin()))
      WITH CHECK ((SELECT private.is_bis_admin()));
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 11. View Security Invoker & Function search_path Hardening (Migration 007)
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.v_reception_monthly_debtors') IS NOT NULL THEN
    EXECUTE 'ALTER VIEW public.v_reception_monthly_debtors SET (security_invoker = true)';
  END IF;
  IF to_regclass('public.v_student_profile_360') IS NOT NULL THEN
    EXECUTE 'ALTER VIEW public.v_student_profile_360 SET (security_invoker = true)';
  END IF;
  IF to_regclass('public.v_group_metrics') IS NOT NULL THEN
    EXECUTE 'ALTER VIEW public.v_group_metrics SET (security_invoker = true)';
  END IF;
EXCEPTION
  WHEN others THEN
    -- Ignore if PostgreSQL version < 15 or view does not support option
    NULL;
END $$;

DO $$
DECLARE
  fn_sig regprocedure;
BEGIN
  FOR fn_sig IN
    SELECT p.oid::regprocedure
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN (
        'fn_record_tuition_payment',
        'fn_sync_auth_user_full_name',
        'fn_sync_auth_profile_full_name',
        'bis_tashkent_now',
        'bis_tashkent_today'
      )
  LOOP
    EXECUTE format('ALTER FUNCTION %s SET search_path = public', fn_sig);
  END LOOP;
END $$;
