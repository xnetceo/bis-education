-- =============================================================================
-- Migration 026: Reception Trial Lessons, Student Description, Enrollment
-- Metadata (enrolled_at, is_red_list, red_list_reason, student_note)
-- Idempotent for both Supabase and Self-Hosted PostgreSQL
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. public.trial_lessons — Trial Lesson Pipeline & Conversion Ledger
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.trial_lessons (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_name TEXT NOT NULL,
  student_phone TEXT DEFAULT '',
  parent_name TEXT DEFAULT '',
  parent_phone TEXT DEFAULT '',
  student_user_id UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
  teacher_id UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
  group_id UUID REFERENCES public.groups(group_id) ON DELETE SET NULL,
  trial_date DATE NOT NULL DEFAULT CURRENT_DATE,
  trial_time VARCHAR(20) NOT NULL DEFAULT '14:00',
  attended_trial BOOLEAN DEFAULT NULL,
  test_score INT CHECK (test_score IS NULL OR (test_score >= 0 AND test_score <= 100)),
  assessed_level VARCHAR(60) DEFAULT '',
  teacher_feedback TEXT DEFAULT '',
  attended_next_lesson BOOLEAN DEFAULT NULL,
  contacted BOOLEAN NOT NULL DEFAULT FALSE,
  contacted_at TIMESTAMPTZ,
  contact_note TEXT DEFAULT '',
  status VARCHAR(32) NOT NULL DEFAULT 'scheduled',
  created_by UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_trial_lessons_status_date
  ON public.trial_lessons (status, trial_date DESC, trial_time);
CREATE INDEX IF NOT EXISTS idx_trial_lessons_teacher_date
  ON public.trial_lessons (teacher_id, trial_date DESC);
CREATE INDEX IF NOT EXISTS idx_trial_lessons_group_date
  ON public.trial_lessons (group_id, trial_date DESC);
CREATE INDEX IF NOT EXISTS idx_trial_lessons_student_user
  ON public.trial_lessons (student_user_id);
CREATE INDEX IF NOT EXISTS idx_trial_lessons_contacted
  ON public.trial_lessons (contacted, trial_date DESC);

-- -----------------------------------------------------------------------------
-- 2. Extend public.users & public.group_enrollments
-- -----------------------------------------------------------------------------
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS student_description TEXT DEFAULT '';

ALTER TABLE public.group_enrollments
  ADD COLUMN IF NOT EXISTS enrolled_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS is_red_list BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS red_list_reason TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS student_note TEXT DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_group_enrollments_red_list
  ON public.group_enrollments (is_red_list, group_id)
  WHERE is_red_list = TRUE;

CREATE INDEX IF NOT EXISTS idx_group_enrollments_enrolled_at
  ON public.group_enrollments (enrolled_at DESC);

-- -----------------------------------------------------------------------------
-- 3. Row-Level Security Policies for public.trial_lessons
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.trial_lessons') IS NOT NULL THEN
    ALTER TABLE public.trial_lessons ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS trial_lessons_reception_all ON public.trial_lessons;
    CREATE POLICY trial_lessons_reception_all
      ON public.trial_lessons
      FOR ALL
      TO authenticated
      USING ((SELECT private.is_bis_reception_or_admin()))
      WITH CHECK ((SELECT private.is_bis_reception_or_admin()));

    DROP POLICY IF EXISTS trial_lessons_teacher_select ON public.trial_lessons;
    CREATE POLICY trial_lessons_teacher_select
      ON public.trial_lessons
      FOR SELECT
      TO authenticated
      USING (teacher_id = (SELECT private.current_bis_user_id()));

    DROP POLICY IF EXISTS trial_lessons_teacher_update ON public.trial_lessons;
    CREATE POLICY trial_lessons_teacher_update
      ON public.trial_lessons
      FOR UPDATE
      TO authenticated
      USING (teacher_id = (SELECT private.current_bis_user_id()))
      WITH CHECK (teacher_id = (SELECT private.current_bis_user_id()));
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
