-- ============================================================================
-- Migration 015: Library Book Comments & Extra Library Homework Categorization
-- ============================================================================
-- 1. Creates public.library_book_comments for persisted teacher reviews/notes
--    on supplementary Kutubxona books with strict RLS policies.
-- 2. Extends public.homework_assignments with category ('course_lesson' | 'extra_library'),
--    source_book_id, page_start, page_end, and structured questions_json.
-- Safe to run multiple times (fully idempotent).
-- ============================================================================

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

CREATE INDEX IF NOT EXISTS idx_library_book_comments_teacher
  ON public.library_book_comments (teacher_id, created_at DESC);

ALTER TABLE public.library_book_comments ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'library_book_comments'
      AND policyname = 'library_book_comments_select_authenticated'
  ) THEN
    CREATE POLICY library_book_comments_select_authenticated
      ON public.library_book_comments
      FOR SELECT
      TO authenticated
      USING (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'library_book_comments'
      AND policyname = 'library_book_comments_insert_own'
  ) THEN
    CREATE POLICY library_book_comments_insert_own
      ON public.library_book_comments
      FOR INSERT
      TO authenticated
      WITH CHECK (auth.uid() = teacher_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'library_book_comments'
      AND policyname = 'library_book_comments_delete_own'
  ) THEN
    CREATE POLICY library_book_comments_delete_own
      ON public.library_book_comments
      FOR DELETE
      TO authenticated
      USING (auth.uid() = teacher_id);
  END IF;
END $$;

-- Extend homework_assignments for clean separation of main course homework vs extra library tests
ALTER TABLE public.homework_assignments
  ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'course_lesson';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'homework_assignments_category_check'
  ) THEN
    ALTER TABLE public.homework_assignments
      ADD CONSTRAINT homework_assignments_category_check
      CHECK (category IN ('course_lesson', 'extra_library'));
  END IF;
END $$;

ALTER TABLE public.homework_assignments
  ADD COLUMN IF NOT EXISTS source_book_id TEXT;

ALTER TABLE public.homework_assignments
  ADD COLUMN IF NOT EXISTS page_start INTEGER;

ALTER TABLE public.homework_assignments
  ADD COLUMN IF NOT EXISTS page_end INTEGER;

ALTER TABLE public.homework_assignments
  ADD COLUMN IF NOT EXISTS questions_json JSONB NOT NULL DEFAULT '[]'::jsonb;

CREATE INDEX IF NOT EXISTS idx_homework_assignments_group_category_created
  ON public.homework_assignments (group_id, category, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_homework_assignments_source_book
  ON public.homework_assignments (source_book_id)
  WHERE source_book_id IS NOT NULL;
