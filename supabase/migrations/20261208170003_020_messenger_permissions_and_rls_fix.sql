-- =============================================================================
-- Migration 020: Messenger Per-User Soft Delete, CEO Escalations,
-- Remaining RLS Policies (30 App Tables), Function Privilege Revocation,
-- and Strict Service-Role-Only Lockdown for Sensitive Tables
-- =============================================================================
-- Runs AFTER 019_rls_auth_uid_hardening.sql.
-- Standards:
--   1. Strictly idempotent (IF EXISTS / IF NOT EXISTS / dynamic column checks).
--   2. Every client policy explicitly targets `TO authenticated` (zero `anon`).
--   3. Every auth/helper predicate uses `(SELECT private.*)` initPlan caching.
--   4. Sensitive tables (`auth_sessions_and_ip_logs`, `security_audit_logs`,
--      `teacher_payout_cards`) have RLS enabled with ZERO client policies
--      (`service_role` only).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Messenger Per-User Soft-Delete Columns & GIN Indexes
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.group_contextual_messages') IS NOT NULL THEN
    ALTER TABLE public.group_contextual_messages
      ADD COLUMN IF NOT EXISTS deleted_for_user_ids UUID[] NOT NULL DEFAULT '{}'::uuid[];
    CREATE INDEX IF NOT EXISTS idx_group_contextual_messages_deleted_for_gin
      ON public.group_contextual_messages USING GIN (deleted_for_user_ids);
  END IF;

  IF to_regclass('public.direct_messages') IS NOT NULL THEN
    ALTER TABLE public.direct_messages
      ADD COLUMN IF NOT EXISTS deleted_for_user_ids UUID[] NOT NULL DEFAULT '{}'::uuid[];
    CREATE INDEX IF NOT EXISTS idx_direct_messages_deleted_for_gin
      ON public.direct_messages USING GIN (deleted_for_user_ids);
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 2. CEO Escalations Table (Super-AI Escalation Audit & Tracking)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ceo_escalations (
  escalation_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reported_by_user_id UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
  ceo_user_id UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
  group_id UUID REFERENCES public.groups(group_id) ON DELETE SET NULL,
  student_id UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
  category VARCHAR(40) NOT NULL DEFAULT 'general',
  urgency VARCHAR(20) NOT NULL DEFAULT 'normal' CHECK (urgency IN ('normal', 'high', 'critical')),
  summary TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT '',
  status VARCHAR(24) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_review', 'resolved', 'dismissed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_ceo_escalations_status_created
  ON public.ceo_escalations (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ceo_escalations_reporter
  ON public.ceo_escalations (reported_by_user_id, created_at DESC);

ALTER TABLE public.ceo_escalations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ceo_escalations_select_own_or_admin ON public.ceo_escalations;
CREATE POLICY ceo_escalations_select_own_or_admin
  ON public.ceo_escalations
  FOR SELECT
  TO authenticated
  USING (
    reported_by_user_id = (SELECT private.current_bis_user_id())
    OR ceo_user_id = (SELECT private.current_bis_user_id())
    OR (SELECT private.is_bis_admin())
  );

DROP POLICY IF EXISTS ceo_escalations_insert_own ON public.ceo_escalations;
CREATE POLICY ceo_escalations_insert_own
  ON public.ceo_escalations
  FOR INSERT
  TO authenticated
  WITH CHECK (
    reported_by_user_id = (SELECT private.current_bis_user_id())
    OR (SELECT private.is_bis_admin())
  );

DROP POLICY IF EXISTS ceo_escalations_admin_update ON public.ceo_escalations;
CREATE POLICY ceo_escalations_admin_update
  ON public.ceo_escalations
  FOR UPDATE
  TO authenticated
  USING ((SELECT private.is_bis_admin()) OR ceo_user_id = (SELECT private.current_bis_user_id()))
  WITH CHECK ((SELECT private.is_bis_admin()) OR ceo_user_id = (SELECT private.current_bis_user_id()));

-- -----------------------------------------------------------------------------
-- 3. Revoke Public/Anon/Authenticated Execute on public.rls_auto_enable()
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  fn_sig regprocedure;
BEGIN
  FOR fn_sig IN
    SELECT p.oid::regprocedure
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = 'rls_auto_enable'
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', fn_sig);
    BEGIN
      EXECUTE format('ALTER FUNCTION %s SET search_path = ''''', fn_sig);
    EXCEPTION
      WHEN others THEN NULL;
    END;
  END LOOP;
END $$;

-- -----------------------------------------------------------------------------
-- 4. Additional Private Security Helper Functions (SECURITY DEFINER)
-- -----------------------------------------------------------------------------
CREATE SCHEMA IF NOT EXISTS private;

CREATE OR REPLACE FUNCTION private.is_bis_group_teacher(p_group_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.groups g
    WHERE g.group_id = p_group_id
      AND (
        g.main_teacher_id = private.current_bis_user_id()
        OR g.support_teacher_id = private.current_bis_user_id()
      )
  );
$$;

CREATE OR REPLACE FUNCTION private.is_bis_group_member(p_group_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    private.is_bis_group_teacher(p_group_id)
    OR private.is_bis_reception_or_admin()
    OR EXISTS (
      SELECT 1
      FROM public.group_enrollments ge
      WHERE ge.group_id = p_group_id
        AND ge.student_id = private.current_bis_user_id()
    );
$$;

CREATE OR REPLACE FUNCTION private.is_bis_student_of_current_teacher(p_student_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.group_enrollments ge
    JOIN public.groups g ON g.group_id = ge.group_id
    WHERE ge.student_id = p_student_id
      AND (
        g.main_teacher_id = private.current_bis_user_id()
        OR g.support_teacher_id = private.current_bis_user_id()
      )
  );
$$;

REVOKE ALL ON FUNCTION private.is_bis_group_teacher(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.is_bis_group_member(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.is_bis_student_of_current_teacher(UUID) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION private.is_bis_group_teacher(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION private.is_bis_group_member(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION private.is_bis_student_of_current_teacher(UUID) TO authenticated;

-- -----------------------------------------------------------------------------
-- 5. Chat & Realtime Tables (7 Tables)
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  dm_sender_col TEXT;
  dm_recip_col TEXT;
BEGIN
  -- 5.1 direct_conversations
  IF to_regclass('public.direct_conversations') IS NOT NULL THEN
    ALTER TABLE public.direct_conversations ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS direct_conversations_participant_all ON public.direct_conversations;
    CREATE POLICY direct_conversations_participant_all
      ON public.direct_conversations
      FOR ALL
      TO authenticated
      USING (
        user_low_id = (SELECT private.current_bis_user_id())
        OR user_high_id = (SELECT private.current_bis_user_id())
        OR (SELECT private.is_bis_admin())
      )
      WITH CHECK (
        user_low_id = (SELECT private.current_bis_user_id())
        OR user_high_id = (SELECT private.current_bis_user_id())
        OR (SELECT private.is_bis_admin())
      );
  END IF;

  -- 5.2 direct_messages (adapts safely to sender_user_id/recipient_user_id or legacy sender_id/recipient_id)
  IF to_regclass('public.direct_messages') IS NOT NULL THEN
    ALTER TABLE public.direct_messages ENABLE ROW LEVEL SECURITY;

    SELECT column_name INTO dm_sender_col
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'direct_messages'
      AND column_name IN ('sender_user_id', 'sender_id')
    ORDER BY (column_name = 'sender_user_id') DESC
    LIMIT 1;

    SELECT column_name INTO dm_recip_col
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'direct_messages'
      AND column_name IN ('recipient_user_id', 'recipient_id')
    ORDER BY (column_name = 'recipient_user_id') DESC
    LIMIT 1;

    dm_sender_col := COALESCE(dm_sender_col, 'sender_user_id');
    dm_recip_col := COALESCE(dm_recip_col, 'recipient_user_id');

    DROP POLICY IF EXISTS direct_messages_participant_select ON public.direct_messages;
    EXECUTE format($pol$
      CREATE POLICY direct_messages_participant_select
        ON public.direct_messages
        FOR SELECT
        TO authenticated
        USING (
          (
            %I = (SELECT private.current_bis_user_id())
            OR %I = (SELECT private.current_bis_user_id())
            OR (SELECT private.is_bis_admin())
          )
          AND NOT ((SELECT private.current_bis_user_id()) = ANY(COALESCE(deleted_for_user_ids, '{}'::uuid[])))
        )
    $pol$, dm_sender_col, dm_recip_col);

    DROP POLICY IF EXISTS direct_messages_sender_insert ON public.direct_messages;
    EXECUTE format($pol$
      CREATE POLICY direct_messages_sender_insert
        ON public.direct_messages
        FOR INSERT
        TO authenticated
        WITH CHECK (
          %I = (SELECT private.current_bis_user_id())
          OR (SELECT private.is_bis_admin())
        )
    $pol$, dm_sender_col);

    DROP POLICY IF EXISTS direct_messages_participant_update ON public.direct_messages;
    EXECUTE format($pol$
      CREATE POLICY direct_messages_participant_update
        ON public.direct_messages
        FOR UPDATE
        TO authenticated
        USING (
          %I = (SELECT private.current_bis_user_id())
          OR %I = (SELECT private.current_bis_user_id())
          OR (SELECT private.is_bis_admin())
        )
        WITH CHECK (
          %I = (SELECT private.current_bis_user_id())
          OR %I = (SELECT private.current_bis_user_id())
          OR (SELECT private.is_bis_admin())
        )
    $pol$, dm_sender_col, dm_recip_col, dm_sender_col, dm_recip_col);
  END IF;

  -- 5.3 group_contextual_messages
  IF to_regclass('public.group_contextual_messages') IS NOT NULL THEN
    ALTER TABLE public.group_contextual_messages ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS group_messages_member_select ON public.group_contextual_messages;
    CREATE POLICY group_messages_member_select
      ON public.group_contextual_messages
      FOR SELECT
      TO authenticated
      USING (
        (SELECT private.is_bis_group_member(group_id))
        AND NOT ((SELECT private.current_bis_user_id()) = ANY(COALESCE(deleted_for_user_ids, '{}'::uuid[])))
      );

    DROP POLICY IF EXISTS group_messages_member_insert ON public.group_contextual_messages;
    CREATE POLICY group_messages_member_insert
      ON public.group_contextual_messages
      FOR INSERT
      TO authenticated
      WITH CHECK (
        sender_user_id = (SELECT private.current_bis_user_id())
        AND (SELECT private.is_bis_group_member(group_id))
      );

    DROP POLICY IF EXISTS group_messages_author_or_mod_update ON public.group_contextual_messages;
    CREATE POLICY group_messages_author_or_mod_update
      ON public.group_contextual_messages
      FOR UPDATE
      TO authenticated
      USING (
        sender_user_id = (SELECT private.current_bis_user_id())
        OR (SELECT private.is_bis_group_teacher(group_id))
        OR (SELECT private.is_bis_admin())
      )
      WITH CHECK (
        sender_user_id = (SELECT private.current_bis_user_id())
        OR (SELECT private.is_bis_group_teacher(group_id))
        OR (SELECT private.is_bis_admin())
      );
  END IF;

  -- 5.4 message_reactions
  IF to_regclass('public.message_reactions') IS NOT NULL THEN
    ALTER TABLE public.message_reactions ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS message_reactions_authenticated_select ON public.message_reactions;
    CREATE POLICY message_reactions_authenticated_select
      ON public.message_reactions
      FOR SELECT
      TO authenticated
      USING (
        user_id = (SELECT private.current_bis_user_id())
        OR (SELECT private.is_bis_admin())
        OR (
          group_message_id IS NOT NULL
          AND EXISTS (
            SELECT 1 FROM public.group_contextual_messages gm
            WHERE gm.message_id = message_reactions.group_message_id
              AND (SELECT private.is_bis_group_member(gm.group_id))
          )
        )
        OR (
          direct_message_id IS NOT NULL
          AND EXISTS (
            SELECT 1 FROM public.direct_messages dm
            WHERE dm.message_id = message_reactions.direct_message_id
          )
        )
      );

    DROP POLICY IF EXISTS message_reactions_own_write ON public.message_reactions;
    CREATE POLICY message_reactions_own_write
      ON public.message_reactions
      FOR ALL
      TO authenticated
      USING (user_id = (SELECT private.current_bis_user_id()) OR (SELECT private.is_bis_admin()))
      WITH CHECK (user_id = (SELECT private.current_bis_user_id()) OR (SELECT private.is_bis_admin()));
  END IF;

  -- 5.5 message_read_receipts
  IF to_regclass('public.message_read_receipts') IS NOT NULL THEN
    ALTER TABLE public.message_read_receipts ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS message_read_receipts_own_or_admin ON public.message_read_receipts;
    CREATE POLICY message_read_receipts_own_or_admin
      ON public.message_read_receipts
      FOR ALL
      TO authenticated
      USING (user_id = (SELECT private.current_bis_user_id()) OR (SELECT private.is_bis_admin()))
      WITH CHECK (user_id = (SELECT private.current_bis_user_id()) OR (SELECT private.is_bis_admin()));
  END IF;

  -- 5.6 chat_user_settings
  IF to_regclass('public.chat_user_settings') IS NOT NULL THEN
    ALTER TABLE public.chat_user_settings ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS chat_user_settings_own_all ON public.chat_user_settings;
    CREATE POLICY chat_user_settings_own_all
      ON public.chat_user_settings
      FOR ALL
      TO authenticated
      USING (user_id = (SELECT private.current_bis_user_id()))
      WITH CHECK (user_id = (SELECT private.current_bis_user_id()));
  END IF;

  -- 5.7 user_online_status
  IF to_regclass('public.user_online_status') IS NOT NULL THEN
    ALTER TABLE public.user_online_status ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS user_online_status_select_authenticated ON public.user_online_status;
    CREATE POLICY user_online_status_select_authenticated
      ON public.user_online_status
      FOR SELECT
      TO authenticated
      USING (TRUE);

    DROP POLICY IF EXISTS user_online_status_write_own ON public.user_online_status;
    CREATE POLICY user_online_status_write_own
      ON public.user_online_status
      FOR ALL
      TO authenticated
      USING (user_id = (SELECT private.current_bis_user_id()) OR (SELECT private.is_bis_admin()))
      WITH CHECK (user_id = (SELECT private.current_bis_user_id()) OR (SELECT private.is_bis_admin()));
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 6. Academic, Schedule, Finance & Staff Tables (14 Tables)
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  tn_owner_col TEXT;
  wr_owner_col TEXT;
BEGIN
  -- 6.1 group_enrollments
  IF to_regclass('public.group_enrollments') IS NOT NULL THEN
    ALTER TABLE public.group_enrollments ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS group_enrollments_scoped_select ON public.group_enrollments;
    CREATE POLICY group_enrollments_scoped_select
      ON public.group_enrollments
      FOR SELECT
      TO authenticated
      USING (
        student_id = (SELECT private.current_bis_user_id())
        OR (SELECT private.is_bis_group_teacher(group_id))
        OR (SELECT private.is_bis_reception_or_admin())
      );

    DROP POLICY IF EXISTS group_enrollments_staff_write ON public.group_enrollments;
    CREATE POLICY group_enrollments_staff_write
      ON public.group_enrollments
      FOR ALL
      TO authenticated
      USING (
        (SELECT private.is_bis_group_teacher(group_id))
        OR (SELECT private.is_bis_reception_or_admin())
      )
      WITH CHECK (
        (SELECT private.is_bis_group_teacher(group_id))
        OR (SELECT private.is_bis_reception_or_admin())
      );
  END IF;

  -- 6.2 group_lesson_schedule
  IF to_regclass('public.group_lesson_schedule') IS NOT NULL THEN
    ALTER TABLE public.group_lesson_schedule ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS group_lesson_schedule_member_select ON public.group_lesson_schedule;
    CREATE POLICY group_lesson_schedule_member_select
      ON public.group_lesson_schedule
      FOR SELECT
      TO authenticated
      USING ((SELECT private.is_bis_group_member(group_id)));

    DROP POLICY IF EXISTS group_lesson_schedule_teacher_write ON public.group_lesson_schedule;
    CREATE POLICY group_lesson_schedule_teacher_write
      ON public.group_lesson_schedule
      FOR ALL
      TO authenticated
      USING (
        (SELECT private.is_bis_group_teacher(group_id))
        OR (SELECT private.is_bis_reception_or_admin())
      )
      WITH CHECK (
        (SELECT private.is_bis_group_teacher(group_id))
        OR (SELECT private.is_bis_reception_or_admin())
      );
  END IF;

  -- 6.3 lesson_student_records
  IF to_regclass('public.lesson_student_records') IS NOT NULL THEN
    ALTER TABLE public.lesson_student_records ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS lesson_student_records_scoped_select ON public.lesson_student_records;
    CREATE POLICY lesson_student_records_scoped_select
      ON public.lesson_student_records
      FOR SELECT
      TO authenticated
      USING (
        student_id = (SELECT private.current_bis_user_id())
        OR (SELECT private.is_bis_student_of_current_teacher(student_id))
        OR (SELECT private.is_bis_reception_or_admin())
      );

    DROP POLICY IF EXISTS lesson_student_records_teacher_write ON public.lesson_student_records;
    CREATE POLICY lesson_student_records_teacher_write
      ON public.lesson_student_records
      FOR ALL
      TO authenticated
      USING (
        (SELECT private.is_bis_student_of_current_teacher(student_id))
        OR (SELECT private.is_bis_reception_or_admin())
      )
      WITH CHECK (
        (SELECT private.is_bis_student_of_current_teacher(student_id))
        OR (SELECT private.is_bis_reception_or_admin())
      );
  END IF;

  -- 6.4 curriculum_units
  IF to_regclass('public.curriculum_units') IS NOT NULL THEN
    ALTER TABLE public.curriculum_units ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS curriculum_units_read_authenticated ON public.curriculum_units;
    CREATE POLICY curriculum_units_read_authenticated
      ON public.curriculum_units
      FOR SELECT
      TO authenticated
      USING (TRUE);

    DROP POLICY IF EXISTS curriculum_units_staff_write ON public.curriculum_units;
    CREATE POLICY curriculum_units_staff_write
      ON public.curriculum_units
      FOR ALL
      TO authenticated
      USING (
        (SELECT private.current_bis_role()) IN ('teacher', 'main_teacher', 'support_teacher', 'admin', 'director', 'super_admin', 'owner')
      )
      WITH CHECK (
        (SELECT private.current_bis_role()) IN ('teacher', 'main_teacher', 'support_teacher', 'admin', 'director', 'super_admin', 'owner')
      );
  END IF;

  -- 6.5 student_parent_contacts
  IF to_regclass('public.student_parent_contacts') IS NOT NULL THEN
    ALTER TABLE public.student_parent_contacts ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS student_parent_contacts_scoped_select ON public.student_parent_contacts;
    CREATE POLICY student_parent_contacts_scoped_select
      ON public.student_parent_contacts
      FOR SELECT
      TO authenticated
      USING (
        student_id = (SELECT private.current_bis_user_id())
        OR (SELECT private.is_bis_student_of_current_teacher(student_id))
        OR (SELECT private.is_bis_reception_or_admin())
      );

    DROP POLICY IF EXISTS student_parent_contacts_staff_write ON public.student_parent_contacts;
    CREATE POLICY student_parent_contacts_staff_write
      ON public.student_parent_contacts
      FOR ALL
      TO authenticated
      USING (
        (SELECT private.is_bis_student_of_current_teacher(student_id))
        OR (SELECT private.is_bis_reception_or_admin())
      )
      WITH CHECK (
        (SELECT private.is_bis_student_of_current_teacher(student_id))
        OR (SELECT private.is_bis_reception_or_admin())
      );
  END IF;

  -- 6.6 student_tuition_payments
  IF to_regclass('public.student_tuition_payments') IS NOT NULL THEN
    ALTER TABLE public.student_tuition_payments ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS student_tuition_payments_scoped_select ON public.student_tuition_payments;
    CREATE POLICY student_tuition_payments_scoped_select
      ON public.student_tuition_payments
      FOR SELECT
      TO authenticated
      USING (
        student_id = (SELECT private.current_bis_user_id())
        OR (SELECT private.is_bis_group_teacher(group_id))
        OR (SELECT private.is_bis_reception_or_admin())
      );

    DROP POLICY IF EXISTS student_tuition_payments_reception_write ON public.student_tuition_payments;
    CREATE POLICY student_tuition_payments_reception_write
      ON public.student_tuition_payments
      FOR ALL
      TO authenticated
      USING ((SELECT private.is_bis_reception_or_admin()))
      WITH CHECK ((SELECT private.is_bis_reception_or_admin()));
  END IF;

  -- 6.7 coins_ledger
  IF to_regclass('public.coins_ledger') IS NOT NULL THEN
    ALTER TABLE public.coins_ledger ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS coins_ledger_scoped_select ON public.coins_ledger;
    CREATE POLICY coins_ledger_scoped_select
      ON public.coins_ledger
      FOR SELECT
      TO authenticated
      USING (
        student_id = (SELECT private.current_bis_user_id())
        OR awarded_by_teacher_id = (SELECT private.current_bis_user_id())
        OR (SELECT private.is_bis_student_of_current_teacher(student_id))
        OR (SELECT private.is_bis_admin())
      );

    DROP POLICY IF EXISTS coins_ledger_teacher_insert ON public.coins_ledger;
    CREATE POLICY coins_ledger_teacher_insert
      ON public.coins_ledger
      FOR INSERT
      TO authenticated
      WITH CHECK (
        awarded_by_teacher_id = (SELECT private.current_bis_user_id())
        OR (SELECT private.is_bis_admin())
      );
  END IF;

  -- 6.8 teacher_notifications (adapts to teacher_id or user_id)
  IF to_regclass('public.teacher_notifications') IS NOT NULL THEN
    ALTER TABLE public.teacher_notifications ENABLE ROW LEVEL SECURITY;

    SELECT column_name INTO tn_owner_col
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'teacher_notifications'
      AND column_name IN ('teacher_id', 'user_id')
    ORDER BY (column_name = 'teacher_id') DESC
    LIMIT 1;
    tn_owner_col := COALESCE(tn_owner_col, 'teacher_id');

    DROP POLICY IF EXISTS teacher_notifications_own_all ON public.teacher_notifications;
    EXECUTE format($pol$
      CREATE POLICY teacher_notifications_own_all
        ON public.teacher_notifications
        FOR ALL
        TO authenticated
        USING (
          %I = (SELECT private.current_bis_user_id())
          OR (SELECT private.is_bis_admin())
        )
        WITH CHECK (
          %I = (SELECT private.current_bis_user_id())
          OR (SELECT private.is_bis_admin())
        )
    $pol$, tn_owner_col, tn_owner_col);
  END IF;

  -- 6.9 support_slots
  IF to_regclass('public.support_slots') IS NOT NULL THEN
    ALTER TABLE public.support_slots ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS support_slots_read_authenticated ON public.support_slots;
    CREATE POLICY support_slots_read_authenticated
      ON public.support_slots
      FOR SELECT
      TO authenticated
      USING (TRUE);

    DROP POLICY IF EXISTS support_slots_staff_write ON public.support_slots;
    CREATE POLICY support_slots_staff_write
      ON public.support_slots
      FOR ALL
      TO authenticated
      USING (
        support_teacher_id = (SELECT private.current_bis_user_id())
        OR (SELECT private.current_bis_role()) IN ('teacher', 'main_teacher', 'support_teacher')
        OR (SELECT private.is_bis_reception_or_admin())
      )
      WITH CHECK (
        support_teacher_id = (SELECT private.current_bis_user_id())
        OR (SELECT private.current_bis_role()) IN ('teacher', 'main_teacher', 'support_teacher')
        OR (SELECT private.is_bis_reception_or_admin())
      );
  END IF;

  -- 6.10 support_and_reception_tickets
  IF to_regclass('public.support_and_reception_tickets') IS NOT NULL THEN
    ALTER TABLE public.support_and_reception_tickets ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS support_tickets_authenticated_scoped ON public.support_and_reception_tickets;
    CREATE POLICY support_tickets_authenticated_scoped
      ON public.support_and_reception_tickets
      FOR ALL
      TO authenticated
      USING (
        (SELECT private.is_bis_reception_or_admin())
        OR (SELECT private.current_bis_role()) IN ('teacher', 'main_teacher', 'support_teacher')
      )
      WITH CHECK (
        (SELECT private.is_bis_reception_or_admin())
        OR (SELECT private.current_bis_role()) IN ('teacher', 'main_teacher', 'support_teacher')
      );
  END IF;

  -- 6.11 center_holidays
  IF to_regclass('public.center_holidays') IS NOT NULL THEN
    ALTER TABLE public.center_holidays ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS center_holidays_read_authenticated ON public.center_holidays;
    CREATE POLICY center_holidays_read_authenticated
      ON public.center_holidays
      FOR SELECT
      TO authenticated
      USING (TRUE);

    DROP POLICY IF EXISTS center_holidays_admin_write ON public.center_holidays;
    CREATE POLICY center_holidays_admin_write
      ON public.center_holidays
      FOR ALL
      TO authenticated
      USING ((SELECT private.is_bis_admin()))
      WITH CHECK ((SELECT private.is_bis_admin()));
  END IF;

  -- 6.12 teacher_monthly_bonuses
  IF to_regclass('public.teacher_monthly_bonuses') IS NOT NULL THEN
    ALTER TABLE public.teacher_monthly_bonuses ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS teacher_monthly_bonuses_own_select ON public.teacher_monthly_bonuses;
    CREATE POLICY teacher_monthly_bonuses_own_select
      ON public.teacher_monthly_bonuses
      FOR SELECT
      TO authenticated
      USING (
        teacher_id = (SELECT private.current_bis_user_id())
        OR (SELECT private.is_bis_admin())
      );
  END IF;

  -- 6.13 student_exam_results
  IF to_regclass('public.student_exam_results') IS NOT NULL THEN
    ALTER TABLE public.student_exam_results ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS student_exam_results_scoped_select ON public.student_exam_results;
    CREATE POLICY student_exam_results_scoped_select
      ON public.student_exam_results
      FOR SELECT
      TO authenticated
      USING (
        student_id = (SELECT private.current_bis_user_id())
        OR (SELECT private.is_bis_student_of_current_teacher(student_id))
        OR (SELECT private.is_bis_reception_or_admin())
      );

    DROP POLICY IF EXISTS student_exam_results_teacher_write ON public.student_exam_results;
    CREATE POLICY student_exam_results_teacher_write
      ON public.student_exam_results
      FOR ALL
      TO authenticated
      USING (
        (SELECT private.is_bis_student_of_current_teacher(student_id))
        OR (SELECT private.is_bis_reception_or_admin())
      )
      WITH CHECK (
        (SELECT private.is_bis_student_of_current_teacher(student_id))
        OR (SELECT private.is_bis_reception_or_admin())
      );
  END IF;

  -- 6.14 waiting_room_uploads (adapts dynamically to owner column name)
  IF to_regclass('public.waiting_room_uploads') IS NOT NULL THEN
    ALTER TABLE public.waiting_room_uploads ENABLE ROW LEVEL SECURITY;

    SELECT column_name INTO wr_owner_col
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'waiting_room_uploads'
      AND column_name IN ('uploaded_by', 'user_id', 'teacher_id', 'student_id')
    ORDER BY array_position(ARRAY['uploaded_by', 'user_id', 'teacher_id', 'student_id'], column_name::text)
    LIMIT 1;

    DROP POLICY IF EXISTS waiting_room_uploads_scoped_all ON public.waiting_room_uploads;
    IF wr_owner_col IS NOT NULL THEN
      EXECUTE format($pol$
        CREATE POLICY waiting_room_uploads_scoped_all
          ON public.waiting_room_uploads
          FOR ALL
          TO authenticated
          USING (
            %I = (SELECT private.current_bis_user_id())
            OR (SELECT private.is_bis_reception_or_admin())
          )
          WITH CHECK (
            %I = (SELECT private.current_bis_user_id())
            OR (SELECT private.is_bis_reception_or_admin())
          )
      $pol$, wr_owner_col, wr_owner_col);
    ELSE
      CREATE POLICY waiting_room_uploads_scoped_all
        ON public.waiting_room_uploads
        FOR ALL
        TO authenticated
        USING ((SELECT private.is_bis_reception_or_admin()))
        WITH CHECK ((SELECT private.is_bis_reception_or_admin()));
    END IF;
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 7. Library, Materials, Quizzes & AI Tables (9+ Tables)
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  ai_conv_owner_col TEXT;
  lm_comment_owner_col TEXT;
  mat_owner_col TEXT;
BEGIN
  -- 7.1 library_materials
  IF to_regclass('public.library_materials') IS NOT NULL THEN
    ALTER TABLE public.library_materials ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS library_materials_read_authenticated ON public.library_materials;
    CREATE POLICY library_materials_read_authenticated
      ON public.library_materials
      FOR SELECT
      TO authenticated
      USING (TRUE);

    DROP POLICY IF EXISTS library_materials_author_write ON public.library_materials;
    CREATE POLICY library_materials_author_write
      ON public.library_materials
      FOR ALL
      TO authenticated
      USING (
        author_user_id = (SELECT private.current_bis_user_id())
        OR (SELECT private.is_bis_admin())
      )
      WITH CHECK (
        author_user_id = (SELECT private.current_bis_user_id())
        OR (SELECT private.is_bis_admin())
      );
  END IF;

  -- 7.2 library_material_likes
  IF to_regclass('public.library_material_likes') IS NOT NULL THEN
    ALTER TABLE public.library_material_likes ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS library_material_likes_read_authenticated ON public.library_material_likes;
    CREATE POLICY library_material_likes_read_authenticated
      ON public.library_material_likes
      FOR SELECT
      TO authenticated
      USING (TRUE);

    DROP POLICY IF EXISTS library_material_likes_own_write ON public.library_material_likes;
    CREATE POLICY library_material_likes_own_write
      ON public.library_material_likes
      FOR ALL
      TO authenticated
      USING (user_id = (SELECT private.current_bis_user_id()))
      WITH CHECK (user_id = (SELECT private.current_bis_user_id()));
  END IF;

  -- 7.3 library_material_comments
  IF to_regclass('public.library_material_comments') IS NOT NULL THEN
    ALTER TABLE public.library_material_comments ENABLE ROW LEVEL SECURITY;

    SELECT column_name INTO lm_comment_owner_col
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'library_material_comments'
      AND column_name IN ('author_user_id', 'author_id', 'user_id')
    ORDER BY array_position(ARRAY['author_user_id', 'author_id', 'user_id'], column_name::text)
    LIMIT 1;

    DROP POLICY IF EXISTS library_material_comments_read_authenticated ON public.library_material_comments;
    CREATE POLICY library_material_comments_read_authenticated
      ON public.library_material_comments
      FOR SELECT
      TO authenticated
      USING (TRUE);

    DROP POLICY IF EXISTS library_material_comments_own_write ON public.library_material_comments;
    IF lm_comment_owner_col IS NOT NULL THEN
      EXECUTE format($pol$
        CREATE POLICY library_material_comments_own_write
          ON public.library_material_comments
          FOR ALL
          TO authenticated
          USING (
            %I = (SELECT private.current_bis_user_id())
            OR (SELECT private.is_bis_admin())
          )
          WITH CHECK (
            %I = (SELECT private.current_bis_user_id())
            OR (SELECT private.is_bis_admin())
          )
      $pol$, lm_comment_owner_col, lm_comment_owner_col);
    ELSE
      CREATE POLICY library_material_comments_own_write
        ON public.library_material_comments
        FOR ALL
        TO authenticated
        USING ((SELECT private.is_bis_admin()))
        WITH CHECK ((SELECT private.is_bis_admin()));
    END IF;
  END IF;

  -- 7.4 ai_conversations (adapts to teacher_id or user_id)
  IF to_regclass('public.ai_conversations') IS NOT NULL THEN
    ALTER TABLE public.ai_conversations ENABLE ROW LEVEL SECURITY;

    SELECT column_name INTO ai_conv_owner_col
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'ai_conversations'
      AND column_name IN ('teacher_id', 'user_id')
    ORDER BY (column_name = 'teacher_id') DESC
    LIMIT 1;
    ai_conv_owner_col := COALESCE(ai_conv_owner_col, 'user_id');

    DROP POLICY IF EXISTS ai_conversations_own_all ON public.ai_conversations;
    EXECUTE format($pol$
      CREATE POLICY ai_conversations_own_all
        ON public.ai_conversations
        FOR ALL
        TO authenticated
        USING (
          %I = (SELECT private.current_bis_user_id())
          OR (SELECT private.is_bis_admin())
        )
        WITH CHECK (
          %I = (SELECT private.current_bis_user_id())
          OR (SELECT private.is_bis_admin())
        )
    $pol$, ai_conv_owner_col, ai_conv_owner_col);
  END IF;

  -- 7.5 ai_messages (scoped via parent ai_conversations ownership)
  IF to_regclass('public.ai_messages') IS NOT NULL AND to_regclass('public.ai_conversations') IS NOT NULL THEN
    ALTER TABLE public.ai_messages ENABLE ROW LEVEL SECURITY;

    SELECT column_name INTO ai_conv_owner_col
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'ai_conversations'
      AND column_name IN ('teacher_id', 'user_id')
    ORDER BY (column_name = 'teacher_id') DESC
    LIMIT 1;
    ai_conv_owner_col := COALESCE(ai_conv_owner_col, 'user_id');

    DROP POLICY IF EXISTS ai_messages_own_all ON public.ai_messages;
    EXECUTE format($pol$
      CREATE POLICY ai_messages_own_all
        ON public.ai_messages
        FOR ALL
        TO authenticated
        USING (
          (SELECT private.is_bis_admin())
          OR EXISTS (
            SELECT 1 FROM public.ai_conversations c
            WHERE c.conversation_id = ai_messages.conversation_id
              AND c.%I = (SELECT private.current_bis_user_id())
          )
        )
        WITH CHECK (
          (SELECT private.is_bis_admin())
          OR EXISTS (
            SELECT 1 FROM public.ai_conversations c
            WHERE c.conversation_id = ai_messages.conversation_id
              AND c.%I = (SELECT private.current_bis_user_id())
          )
        )
    $pol$, ai_conv_owner_col, ai_conv_owner_col);
  END IF;

  -- 7.6 materials
  IF to_regclass('public.materials') IS NOT NULL THEN
    ALTER TABLE public.materials ENABLE ROW LEVEL SECURITY;

    SELECT column_name INTO mat_owner_col
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'materials'
      AND column_name IN ('author_id', 'teacher_id', 'created_by')
    ORDER BY array_position(ARRAY['author_id', 'teacher_id', 'created_by'], column_name::text)
    LIMIT 1;

    DROP POLICY IF EXISTS materials_read_authenticated ON public.materials;
    CREATE POLICY materials_read_authenticated
      ON public.materials
      FOR SELECT
      TO authenticated
      USING (TRUE);

    DROP POLICY IF EXISTS materials_author_write ON public.materials;
    IF mat_owner_col IS NOT NULL THEN
      EXECUTE format($pol$
        CREATE POLICY materials_author_write
          ON public.materials
          FOR ALL
          TO authenticated
          USING (
            %I = (SELECT private.current_bis_user_id())
            OR (SELECT private.is_bis_admin())
          )
          WITH CHECK (
            %I = (SELECT private.current_bis_user_id())
            OR (SELECT private.is_bis_admin())
          )
      $pol$, mat_owner_col, mat_owner_col);
    ELSE
      CREATE POLICY materials_author_write
        ON public.materials
        FOR ALL
        TO authenticated
        USING ((SELECT private.current_bis_role()) IN ('teacher', 'main_teacher', 'support_teacher', 'admin', 'director', 'super_admin', 'owner'))
        WITH CHECK ((SELECT private.current_bis_role()) IN ('teacher', 'main_teacher', 'support_teacher', 'admin', 'director', 'super_admin', 'owner'));
    END IF;
  END IF;

  -- 7.7 material_books
  IF to_regclass('public.material_books') IS NOT NULL THEN
    ALTER TABLE public.material_books ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS material_books_read_authenticated ON public.material_books;
    CREATE POLICY material_books_read_authenticated
      ON public.material_books
      FOR SELECT
      TO authenticated
      USING (TRUE);

    DROP POLICY IF EXISTS material_books_staff_write ON public.material_books;
    CREATE POLICY material_books_staff_write
      ON public.material_books
      FOR ALL
      TO authenticated
      USING ((SELECT private.current_bis_role()) IN ('teacher', 'main_teacher', 'support_teacher', 'admin', 'director', 'super_admin', 'owner'))
      WITH CHECK ((SELECT private.current_bis_role()) IN ('teacher', 'main_teacher', 'support_teacher', 'admin', 'director', 'super_admin', 'owner'));
  END IF;

  -- 7.8 material_videos
  IF to_regclass('public.material_videos') IS NOT NULL THEN
    ALTER TABLE public.material_videos ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS material_videos_read_authenticated ON public.material_videos;
    CREATE POLICY material_videos_read_authenticated
      ON public.material_videos
      FOR SELECT
      TO authenticated
      USING (TRUE);

    DROP POLICY IF EXISTS material_videos_staff_write ON public.material_videos;
    CREATE POLICY material_videos_staff_write
      ON public.material_videos
      FOR ALL
      TO authenticated
      USING ((SELECT private.current_bis_role()) IN ('teacher', 'main_teacher', 'support_teacher', 'admin', 'director', 'super_admin', 'owner'))
      WITH CHECK ((SELECT private.current_bis_role()) IN ('teacher', 'main_teacher', 'support_teacher', 'admin', 'director', 'super_admin', 'owner'));
  END IF;

  -- 7.9 material_quizzes, quiz_questions, quiz_attempts, book_units
  IF to_regclass('public.material_quizzes') IS NOT NULL THEN
    ALTER TABLE public.material_quizzes ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS material_quizzes_read_authenticated ON public.material_quizzes;
    CREATE POLICY material_quizzes_read_authenticated
      ON public.material_quizzes
      FOR SELECT
      TO authenticated
      USING (TRUE);

    DROP POLICY IF EXISTS material_quizzes_staff_write ON public.material_quizzes;
    CREATE POLICY material_quizzes_staff_write
      ON public.material_quizzes
      FOR ALL
      TO authenticated
      USING ((SELECT private.current_bis_role()) IN ('teacher', 'main_teacher', 'support_teacher', 'admin', 'director', 'super_admin', 'owner'))
      WITH CHECK ((SELECT private.current_bis_role()) IN ('teacher', 'main_teacher', 'support_teacher', 'admin', 'director', 'super_admin', 'owner'));
  END IF;

  IF to_regclass('public.quiz_questions') IS NOT NULL THEN
    ALTER TABLE public.quiz_questions ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS quiz_questions_read_authenticated ON public.quiz_questions;
    CREATE POLICY quiz_questions_read_authenticated
      ON public.quiz_questions
      FOR SELECT
      TO authenticated
      USING (TRUE);

    DROP POLICY IF EXISTS quiz_questions_staff_write ON public.quiz_questions;
    CREATE POLICY quiz_questions_staff_write
      ON public.quiz_questions
      FOR ALL
      TO authenticated
      USING ((SELECT private.current_bis_role()) IN ('teacher', 'main_teacher', 'support_teacher', 'admin', 'director', 'super_admin', 'owner'))
      WITH CHECK ((SELECT private.current_bis_role()) IN ('teacher', 'main_teacher', 'support_teacher', 'admin', 'director', 'super_admin', 'owner'));
  END IF;

  IF to_regclass('public.quiz_attempts') IS NOT NULL THEN
    ALTER TABLE public.quiz_attempts ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS quiz_attempts_own_or_staff ON public.quiz_attempts;
    CREATE POLICY quiz_attempts_own_or_staff
      ON public.quiz_attempts
      FOR ALL
      TO authenticated
      USING (
        user_id = (SELECT private.current_bis_user_id())
        OR (SELECT private.current_bis_role()) IN ('teacher', 'main_teacher', 'support_teacher', 'admin', 'director', 'super_admin', 'owner')
      )
      WITH CHECK (
        user_id = (SELECT private.current_bis_user_id())
        OR (SELECT private.is_bis_admin())
      );
  END IF;

  IF to_regclass('public.book_units') IS NOT NULL THEN
    ALTER TABLE public.book_units ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS book_units_read_authenticated ON public.book_units;
    CREATE POLICY book_units_read_authenticated
      ON public.book_units
      FOR SELECT
      TO authenticated
      USING (TRUE);

    DROP POLICY IF EXISTS book_units_staff_write ON public.book_units;
    CREATE POLICY book_units_staff_write
      ON public.book_units
      FOR ALL
      TO authenticated
      USING ((SELECT private.current_bis_role()) IN ('teacher', 'main_teacher', 'support_teacher', 'admin', 'director', 'super_admin', 'owner'))
      WITH CHECK ((SELECT private.current_bis_role()) IN ('teacher', 'main_teacher', 'support_teacher', 'admin', 'director', 'super_admin', 'owner'));
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 8. STRICT SERVICE-ROLE-ONLY LOCKDOWN (ZERO CLIENT POLICIES)
-- Sensitive security, IP session logs, and payout card numbers must NEVER be
-- directly readable or writable by `anon` or `authenticated` browser clients.
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  pol RECORD;
  locked_tbl TEXT;
BEGIN
  FOREACH locked_tbl IN ARRAY ARRAY[
    'auth_sessions_and_ip_logs',
    'security_audit_logs',
    'teacher_payout_cards'
  ] LOOP
    IF to_regclass('public.' || locked_tbl) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', locked_tbl);
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon, authenticated', locked_tbl);
      FOR pol IN
        SELECT policyname
        FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename = locked_tbl
      LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', pol.policyname, locked_tbl);
      END LOOP;
    END IF;
  END LOOP;
END $$;
