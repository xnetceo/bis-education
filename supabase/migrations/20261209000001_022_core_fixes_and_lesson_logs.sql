-- ============================================================================
-- BIS Education — Migration 022: Core Fixes, Lesson Logs & Contacts Integrity
-- Idempotent migration: safe to run multiple times on Supabase / PostgreSQL.
-- ============================================================================

-- 1. Ensure student_parent_contacts has a UNIQUE index on student_id (dedup first)
DO $$
BEGIN
  IF to_regclass('public.student_parent_contacts') IS NOT NULL THEN
    DELETE FROM public.student_parent_contacts a
    USING public.student_parent_contacts b
    WHERE a.ctid < b.ctid
      AND a.student_id = b.student_id;

    CREATE UNIQUE INDEX IF NOT EXISTS idx_student_parent_contacts_student_id_uidx
      ON public.student_parent_contacts (student_id);
  END IF;
END $$;

-- 2. Add start_date column on groups (defaults to current Tashkent/UTC date)
DO $$
BEGIN
  IF to_regclass('public.groups') IS NOT NULL THEN
    ALTER TABLE public.groups
      ADD COLUMN IF NOT EXISTS start_date DATE DEFAULT CURRENT_DATE;
  END IF;
END $$;

-- 3. Enrich live_lesson_sessions with hidden archive metrics (unit_number, actual_duration_minutes, lesson_date)
DO $$
BEGIN
  IF to_regclass('public.live_lesson_sessions') IS NOT NULL THEN
    ALTER TABLE public.live_lesson_sessions
      ADD COLUMN IF NOT EXISTS unit_number INT;
    ALTER TABLE public.live_lesson_sessions
      ADD COLUMN IF NOT EXISTS actual_duration_minutes INT;
    ALTER TABLE public.live_lesson_sessions
      ADD COLUMN IF NOT EXISTS lesson_date DATE;

    CREATE INDEX IF NOT EXISTS idx_live_lesson_sessions_date_group
      ON public.live_lesson_sessions (lesson_date DESC, group_id);
  END IF;
END $$;

-- 4. Ensure group_unit_progress has native merged_units INT[] column for atomic unit merging
DO $$
BEGIN
  IF to_regclass('public.group_unit_progress') IS NOT NULL THEN
    ALTER TABLE public.group_unit_progress
      ADD COLUMN IF NOT EXISTS merged_units INT[] DEFAULT '{}';
  END IF;
END $$;

-- 5. Ensure direct_messages compatibility columns exist for legacy & modern writers
DO $$
BEGIN
  IF to_regclass('public.direct_messages') IS NOT NULL THEN
    ALTER TABLE public.direct_messages
      ADD COLUMN IF NOT EXISTS chat_key TEXT;
    ALTER TABLE public.direct_messages
      ADD COLUMN IF NOT EXISTS client_msg_id TEXT;
  END IF;
END $$;
