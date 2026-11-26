-- ============================================================================
-- Migration 009: Auth Profile Full-Name Sync Trigger + Teacher RAG Knowledge
--                Base + Lesson Pacing Plans + Evidence-Based Homework Hub
-- Safe & Idempotent (PostgreSQL / Supabase)
-- ============================================================================

-- 1. Automatic full_name sync trigger: auth.users -> public.users (& public.profiles if present)
CREATE OR REPLACE FUNCTION public.fn_sync_auth_user_full_name()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_full_name TEXT;
BEGIN
  v_full_name := NULLIF(
    BTRIM(COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', '')),
    ''
  );

  IF v_full_name IS NULL THEN
    RETURN NEW;
  END IF;

  -- Sync public.users (primary BIS user table)
  IF to_regclass('public.users') IS NOT NULL THEN
    UPDATE public.users
       SET full_name = v_full_name,
           updated_at = NOW()
     WHERE user_id = NEW.id
       AND (full_name IS DISTINCT FROM v_full_name);
  END IF;

  -- Sync public.profiles if created by Supabase Auth starter schema
  IF to_regclass('public.profiles') IS NOT NULL THEN
    EXECUTE 'UPDATE public.profiles SET full_name = $1, updated_at = NOW() WHERE id = $2 AND (full_name IS DISTINCT FROM $1)'
      USING v_full_name, NEW.id;
  END IF;

  RETURN NEW;
END;
$$;

DO $$
BEGIN
  IF to_regclass('auth.users') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_sync_auth_user_full_name ON auth.users;
    CREATE TRIGGER trg_sync_auth_user_full_name
      AFTER INSERT OR UPDATE OF raw_user_meta_data ON auth.users
      FOR EACH ROW
      EXECUTE FUNCTION public.fn_sync_auth_user_full_name();
  END IF;
END;
$$;

-- 2. Teacher-owned RAG documents (uploaded textbooks, workbooks, IELTS mock PDFs/DOCX/TXT)
CREATE TABLE IF NOT EXISTS public.rag_documents (
  document_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id UUID NOT NULL,
  material_id TEXT,
  title TEXT NOT NULL,
  level TEXT DEFAULT 'Intermediate',
  file_name TEXT DEFAULT '',
  file_url TEXT DEFAULT '',
  mime_type TEXT DEFAULT '',
  extracted_char_count INTEGER NOT NULL DEFAULT 0,
  unit_count INTEGER NOT NULL DEFAULT 1,
  chunk_count INTEGER NOT NULL DEFAULT 0,
  units_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  preview_text TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rag_documents_teacher ON public.rag_documents (teacher_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_rag_documents_material ON public.rag_documents (material_id);

-- 3. Chunked RAG excerpts with unit/page citations
CREATE TABLE IF NOT EXISTS public.rag_document_chunks (
  chunk_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id UUID NOT NULL REFERENCES public.rag_documents(document_id) ON DELETE CASCADE,
  teacher_id UUID NOT NULL,
  chunk_index INTEGER NOT NULL,
  unit_number INTEGER,
  unit_label TEXT DEFAULT 'Umumiy',
  page_approx INTEGER NOT NULL DEFAULT 1,
  content_text TEXT NOT NULL,
  keywords TEXT[] NOT NULL DEFAULT '{}'::text[],
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rag_chunks_doc ON public.rag_document_chunks (document_id, chunk_index);
CREATE INDEX IF NOT EXISTS idx_rag_chunks_teacher ON public.rag_document_chunks (teacher_id);

-- 4. Teacher Lesson Pacing Plans (e.g., splitting a textbook across 12 monthly lessons / 3 weekly lessons)
CREATE TABLE IF NOT EXISTS public.lesson_pacing_plans (
  plan_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id UUID NOT NULL,
  group_id TEXT NOT NULL,
  group_name TEXT NOT NULL,
  document_id TEXT NOT NULL,
  book_title TEXT NOT NULL,
  period_label TEXT NOT NULL DEFAULT '1 oy (12 dars)',
  total_lessons INTEGER NOT NULL DEFAULT 12,
  units_count INTEGER NOT NULL DEFAULT 12,
  schedule_days TEXT NOT NULL DEFAULT 'Du-Cho-Ju',
  start_date DATE NOT NULL DEFAULT CURRENT_DATE,
  lessons_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pacing_plans_teacher ON public.lesson_pacing_plans (teacher_id, updated_at DESC);

-- 5. Homework Assignments linked to uploaded books/units & teacher's groups
CREATE TABLE IF NOT EXISTS public.homework_assignments (
  assignment_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id UUID NOT NULL,
  group_id TEXT NOT NULL,
  group_name TEXT NOT NULL,
  document_id TEXT DEFAULT '',
  book_title TEXT DEFAULT '',
  unit_label TEXT DEFAULT '',
  title TEXT NOT NULL,
  instructions TEXT NOT NULL DEFAULT '',
  target_vocab JSONB NOT NULL DEFAULT '[]'::jsonb,
  due_lesson_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_homework_assignments_teacher ON public.homework_assignments (teacher_id, created_at DESC);

-- 6. Student Homework Submissions + Strict Evidence-Based AI Audit Summary for Teacher
CREATE TABLE IF NOT EXISTS public.homework_submissions (
  submission_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  assignment_id UUID NOT NULL REFERENCES public.homework_assignments(assignment_id) ON DELETE CASCADE,
  teacher_id UUID NOT NULL,
  student_id TEXT NOT NULL,
  student_name TEXT NOT NULL,
  group_id TEXT NOT NULL,
  submission_text TEXT NOT NULL DEFAULT '',
  vocab_answers TEXT NOT NULL DEFAULT '',
  attachment_url TEXT DEFAULT '',
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  submitted_before_lesson BOOLEAN NOT NULL DEFAULT TRUE,
  vocab_mastery_pct INTEGER NOT NULL DEFAULT 0,
  ai_summary_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  teacher_note TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'reviewed'
);

CREATE INDEX IF NOT EXISTS idx_homework_submissions_teacher ON public.homework_submissions (teacher_id, submitted_at DESC);
CREATE INDEX IF NOT EXISTS idx_homework_submissions_assignment ON public.homework_submissions (assignment_id);

-- Row Level Security (strict per-teacher isolation)
ALTER TABLE public.rag_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rag_document_chunks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lesson_pacing_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.homework_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.homework_submissions ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'rag_documents' AND policyname = 'rag_documents_teacher_own') THEN
    CREATE POLICY rag_documents_teacher_own ON public.rag_documents
      FOR ALL USING (auth.uid() = teacher_id) WITH CHECK (auth.uid() = teacher_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'rag_document_chunks' AND policyname = 'rag_chunks_teacher_own') THEN
    CREATE POLICY rag_chunks_teacher_own ON public.rag_document_chunks
      FOR ALL USING (auth.uid() = teacher_id) WITH CHECK (auth.uid() = teacher_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'lesson_pacing_plans' AND policyname = 'pacing_plans_teacher_own') THEN
    CREATE POLICY pacing_plans_teacher_own ON public.lesson_pacing_plans
      FOR ALL USING (auth.uid() = teacher_id) WITH CHECK (auth.uid() = teacher_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'homework_assignments' AND policyname = 'hw_assignments_teacher_own') THEN
    CREATE POLICY hw_assignments_teacher_own ON public.homework_assignments
      FOR ALL USING (auth.uid() = teacher_id) WITH CHECK (auth.uid() = teacher_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'homework_submissions' AND policyname = 'hw_submissions_teacher_own') THEN
    CREATE POLICY hw_submissions_teacher_own ON public.homework_submissions
      FOR ALL USING (auth.uid() = teacher_id) WITH CHECK (auth.uid() = teacher_id);
  END IF;
END;
$$;
