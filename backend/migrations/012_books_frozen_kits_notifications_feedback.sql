-- ============================================================================
-- Migration 012: Books Frozen Unit Kits, Notifications, AI Feedback Lessons
-- Safe & idempotent: uses CREATE TABLE IF NOT EXISTS, indexes, and strict RLS
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1) Unified Notifications Table (DB-driven reminders, book indexing, homework, enrollments)
CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  group_id VARCHAR(120),
  type VARCHAR(64) NOT NULL DEFAULT 'general',
  title VARCHAR(240) NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  action_url VARCHAR(320) NOT NULL DEFAULT '',
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  scheduled_for TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_user_unread
  ON public.notifications (user_id, is_read, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_notifications_group_type
  ON public.notifications (group_id, type, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_notifications_scheduled
  ON public.notifications (scheduled_for)
  WHERE scheduled_for IS NOT NULL;

-- 2) Frozen Book Unit Kits (Computed ONCE per book unit -> 0-token reuse for homework/vocab/lessons)
CREATE TABLE IF NOT EXISTS public.book_unit_kits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id UUID NOT NULL REFERENCES public.library_books(id) ON DELETE CASCADE,
  unit_number INTEGER NOT NULL CHECK (unit_number >= 1),
  unit_title VARCHAR(240) NOT NULL DEFAULT '',
  page_start INTEGER NOT NULL DEFAULT 1,
  page_end INTEGER NOT NULL DEFAULT 1,
  summary_uz TEXT NOT NULL DEFAULT '',
  recommended_test_types JSONB NOT NULL DEFAULT '[]'::jsonb,
  frozen_homework_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  frozen_vocab_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (book_id, unit_number)
);

CREATE INDEX IF NOT EXISTS idx_book_unit_kits_book_unit
  ON public.book_unit_kits (book_id, unit_number ASC);

-- 3) AI Feedback Lessons (Teacher thumbs-up/down & learned rules per teacher)
CREATE TABLE IF NOT EXISTS public.ai_feedback_lessons (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id UUID NOT NULL,
  message_id VARCHAR(160) NOT NULL DEFAULT '',
  rating VARCHAR(24) NOT NULL CHECK (rating IN ('up', 'down', 'helpful', 'needs_improvement')),
  comment TEXT NOT NULL DEFAULT '',
  learned_rule TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_feedback_lessons_teacher
  ON public.ai_feedback_lessons (teacher_id, created_at DESC);

-- ============================================================================
-- Strict Row-Level Security (RLS)
-- ============================================================================
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.book_unit_kits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_feedback_lessons ENABLE ROW LEVEL SECURITY;

-- notifications: users see & update ONLY their own notifications
DROP POLICY IF EXISTS notifications_owner_select ON public.notifications;
CREATE POLICY notifications_owner_select ON public.notifications
  FOR SELECT
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS notifications_owner_update ON public.notifications;
CREATE POLICY notifications_owner_update ON public.notifications
  FOR UPDATE
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS notifications_owner_delete ON public.notifications;
CREATE POLICY notifications_owner_delete ON public.notifications
  FOR DELETE
  USING (user_id = auth.uid());

-- book_unit_kits: readable if caller owns the parent book OR parent book is a center book
DROP POLICY IF EXISTS book_unit_kits_scoped_select ON public.book_unit_kits;
CREATE POLICY book_unit_kits_scoped_select ON public.book_unit_kits
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1
      FROM public.library_books b
      WHERE b.id = book_unit_kits.book_id
        AND (b.teacher_id = auth.uid() OR b.is_center_book = TRUE)
    )
  );

DROP POLICY IF EXISTS book_unit_kits_owner_write ON public.book_unit_kits;
CREATE POLICY book_unit_kits_owner_write ON public.book_unit_kits
  FOR ALL
  USING (
    EXISTS (
      SELECT 1
      FROM public.library_books b
      WHERE b.id = book_unit_kits.book_id
        AND b.teacher_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.library_books b
      WHERE b.id = book_unit_kits.book_id
        AND b.teacher_id = auth.uid()
    )
  );

-- ai_feedback_lessons: strictly owned by teacher_id = auth.uid()
DROP POLICY IF EXISTS ai_feedback_lessons_owner_all ON public.ai_feedback_lessons;
CREATE POLICY ai_feedback_lessons_owner_all ON public.ai_feedback_lessons
  FOR ALL
  USING (teacher_id = auth.uid())
  WITH CHECK (teacher_id = auth.uid());
