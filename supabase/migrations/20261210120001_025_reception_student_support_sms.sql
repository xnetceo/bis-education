-- =============================================================================
-- Migration 025: Reception Call Logs, Group Transfers, SMS Delivery Logs
-- and Extended Support Teacher Slots (Idempotent, Supabase & Self-Hosted PG)
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. public.parent_call_logs — Reception Parent Call Queue & Audit History
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.parent_call_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
  group_id UUID REFERENCES public.groups(group_id) ON DELETE SET NULL,
  alert_id UUID,
  called_by UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
  parent_name TEXT DEFAULT '',
  parent_phone TEXT DEFAULT '',
  outcome VARCHAR(32) NOT NULL DEFAULT 'resolved',
  note TEXT DEFAULT '',
  lesson_date DATE NOT NULL DEFAULT CURRENT_DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_parent_call_logs_student_date
  ON public.parent_call_logs (student_id, lesson_date DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_parent_call_logs_group_date
  ON public.parent_call_logs (group_id, lesson_date DESC);
CREATE INDEX IF NOT EXISTS idx_parent_call_logs_outcome_date
  ON public.parent_call_logs (outcome, lesson_date DESC);
CREATE INDEX IF NOT EXISTS idx_parent_call_logs_called_by
  ON public.parent_call_logs (called_by, created_at DESC);

-- -----------------------------------------------------------------------------
-- 2. public.student_group_transfers — Student Group Transfer Audit Ledger
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.student_group_transfers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
  from_group_id UUID REFERENCES public.groups(group_id) ON DELETE SET NULL,
  to_group_id UUID REFERENCES public.groups(group_id) ON DELETE SET NULL,
  transferred_by UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
  reason TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_student_group_transfers_student
  ON public.student_group_transfers (student_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_student_group_transfers_groups
  ON public.student_group_transfers (from_group_id, to_group_id, created_at DESC);

-- -----------------------------------------------------------------------------
-- 3. public.sms_delivery_logs — Unified SMS Gateway Delivery & Retry Log
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.sms_delivery_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_user_id UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
  phone TEXT NOT NULL,
  sms_type VARCHAR(40) NOT NULL DEFAULT 'credentials',
  message_preview TEXT NOT NULL DEFAULT '',
  provider VARCHAR(32) NOT NULL DEFAULT 'traccar',
  status VARCHAR(32) NOT NULL DEFAULT 'queued',
  provider_response TEXT DEFAULT '',
  created_by UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sms_delivery_logs_created
  ON public.sms_delivery_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sms_delivery_logs_recipient
  ON public.sms_delivery_logs (recipient_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sms_delivery_logs_status
  ON public.sms_delivery_logs (status, created_at DESC);

-- -----------------------------------------------------------------------------
-- 4. Extend public.support_slots for Main Teacher, Booker & Completion Sync
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.support_slots (
  slot_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  support_teacher_id UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
  support_teacher_name VARCHAR(160) NOT NULL DEFAULT 'Support ustoz',
  slot_date DATE NOT NULL DEFAULT CURRENT_DATE,
  slot_time VARCHAR(20) NOT NULL DEFAULT '15:00',
  room_number VARCHAR(60) NOT NULL DEFAULT 'Support xona',
  student_id UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
  group_id UUID REFERENCES public.groups(group_id) ON DELETE SET NULL,
  weak_topic TEXT DEFAULT '',
  status VARCHAR(30) NOT NULL DEFAULT 'available',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.support_slots
  ADD COLUMN IF NOT EXISTS main_teacher_id UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS booked_by_user_id UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS outcome_notes TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS mastery_after_pct INT,
  ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE INDEX IF NOT EXISTS idx_support_slots_teacher_date
  ON public.support_slots (support_teacher_id, slot_date DESC, slot_time);
CREATE INDEX IF NOT EXISTS idx_support_slots_student_date
  ON public.support_slots (student_id, slot_date DESC);
CREATE INDEX IF NOT EXISTS idx_support_slots_group_status
  ON public.support_slots (group_id, status, slot_date DESC);

-- -----------------------------------------------------------------------------
-- 5. Row-Level Security Policies (initPlan-optimized, zero anon access)
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  -- parent_call_logs RLS
  IF to_regclass('public.parent_call_logs') IS NOT NULL THEN
    ALTER TABLE public.parent_call_logs ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS parent_call_logs_reception_all ON public.parent_call_logs;
    CREATE POLICY parent_call_logs_reception_all
      ON public.parent_call_logs
      FOR ALL
      TO authenticated
      USING ((SELECT private.is_bis_reception_or_admin()))
      WITH CHECK ((SELECT private.is_bis_reception_or_admin()));

    DROP POLICY IF EXISTS parent_call_logs_student_own_select ON public.parent_call_logs;
    CREATE POLICY parent_call_logs_student_own_select
      ON public.parent_call_logs
      FOR SELECT
      TO authenticated
      USING (student_id = (SELECT private.current_bis_user_id()));
  END IF;

  -- student_group_transfers RLS
  IF to_regclass('public.student_group_transfers') IS NOT NULL THEN
    ALTER TABLE public.student_group_transfers ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS student_group_transfers_reception_all ON public.student_group_transfers;
    CREATE POLICY student_group_transfers_reception_all
      ON public.student_group_transfers
      FOR ALL
      TO authenticated
      USING ((SELECT private.is_bis_reception_or_admin()))
      WITH CHECK ((SELECT private.is_bis_reception_or_admin()));

    DROP POLICY IF EXISTS student_group_transfers_student_own_select ON public.student_group_transfers;
    CREATE POLICY student_group_transfers_student_own_select
      ON public.student_group_transfers
      FOR SELECT
      TO authenticated
      USING (student_id = (SELECT private.current_bis_user_id()));
  END IF;

  -- sms_delivery_logs RLS
  IF to_regclass('public.sms_delivery_logs') IS NOT NULL THEN
    ALTER TABLE public.sms_delivery_logs ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS sms_delivery_logs_reception_all ON public.sms_delivery_logs;
    CREATE POLICY sms_delivery_logs_reception_all
      ON public.sms_delivery_logs
      FOR ALL
      TO authenticated
      USING ((SELECT private.is_bis_reception_or_admin()))
      WITH CHECK ((SELECT private.is_bis_reception_or_admin()));
  END IF;

  -- support_slots RLS
  IF to_regclass('public.support_slots') IS NOT NULL THEN
    ALTER TABLE public.support_slots ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS support_slots_reception_all ON public.support_slots;
    CREATE POLICY support_slots_reception_all
      ON public.support_slots
      FOR ALL
      TO authenticated
      USING ((SELECT private.is_bis_reception_or_admin()))
      WITH CHECK ((SELECT private.is_bis_reception_or_admin()));

    DROP POLICY IF EXISTS support_slots_participant_select ON public.support_slots;
    CREATE POLICY support_slots_participant_select
      ON public.support_slots
      FOR SELECT
      TO authenticated
      USING (
        student_id = (SELECT private.current_bis_user_id())
        OR support_teacher_id = (SELECT private.current_bis_user_id())
        OR main_teacher_id = (SELECT private.current_bis_user_id())
        OR booked_by_user_id = (SELECT private.current_bis_user_id())
      );

    DROP POLICY IF EXISTS support_slots_support_teacher_write ON public.support_slots;
    CREATE POLICY support_slots_support_teacher_write
      ON public.support_slots
      FOR UPDATE
      TO authenticated
      USING (
        support_teacher_id = (SELECT private.current_bis_user_id())
        OR (SELECT private.is_bis_reception_or_admin())
      )
      WITH CHECK (
        support_teacher_id = (SELECT private.current_bis_user_id())
        OR (SELECT private.is_bis_reception_or_admin())
      );

    DROP POLICY IF EXISTS support_slots_student_book_insert ON public.support_slots;
    CREATE POLICY support_slots_student_book_insert
      ON public.support_slots
      FOR INSERT
      TO authenticated
      WITH CHECK (
        student_id = (SELECT private.current_bis_user_id())
        OR support_teacher_id = (SELECT private.current_bis_user_id())
        OR (SELECT private.is_bis_reception_or_admin())
      );
  END IF;
END
$$;

NOTIFY pgrst, 'reload schema';
