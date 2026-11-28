-- ============================================================================
-- Migration 010: BIS Production Core — Profile Sync Trigger, Strict Teacher RLS,
--                Asia/Tashkent Real-Time Helpers, pgvector Library RAG,
--                Lesson Unit Schedule, Homework AI Reviews & Supabase Storage
-- Safe & Idempotent (PostgreSQL / Supabase)
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS vector;

-- ============================================================================
-- 1. REAL-TIME TASHKENT (UTC+5) HELPERS (Zero hardcoded dates)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.bis_tashkent_now()
RETURNS TIMESTAMP WITHOUT TIME ZONE
LANGUAGE sql
STABLE
AS $$
  SELECT NOW() AT TIME ZONE 'Asia/Tashkent';
$$;

CREATE OR REPLACE FUNCTION public.bis_tashkent_today()
RETURNS DATE
LANGUAGE sql
STABLE
AS $$
  SELECT (NOW() AT TIME ZONE 'Asia/Tashkent')::DATE;
$$;

-- ============================================================================
-- 2. AUTH PROFILE SYNC TRIGGER (auth.users -> public.profiles & public.users)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY,
  full_name TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT 'teacher',
  branch_name TEXT NOT NULL DEFAULT '',
  avatar_url TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE OR REPLACE FUNCTION public.fn_sync_auth_profile_full_name()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_full_name TEXT;
BEGIN
  v_full_name := NULLIF(
    BTRIM(
      COALESCE(
        NEW.raw_user_meta_data->>'full_name',
        NEW.raw_user_meta_data->>'name',
        ''
      )
    ),
    ''
  );

  IF v_full_name IS NULL THEN
    RETURN NEW;
  END IF;

  -- Upsert/update public.profiles
  INSERT INTO public.profiles (id, full_name, updated_at)
  VALUES (NEW.id, v_full_name, NOW())
  ON CONFLICT (id) DO UPDATE
    SET full_name = EXCLUDED.full_name,
        updated_at = NOW()
    WHERE public.profiles.full_name IS DISTINCT FROM EXCLUDED.full_name;

  -- Keep public.users synchronized if present
  IF to_regclass('public.users') IS NOT NULL THEN
    UPDATE public.users
       SET full_name = v_full_name,
           updated_at = NOW()
     WHERE user_id = NEW.id
       AND (full_name IS DISTINCT FROM v_full_name);
  END IF;

  RETURN NEW;
END;
$$;

DO $$
BEGIN
  IF to_regclass('auth.users') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_sync_auth_user_full_name ON auth.users;
    DROP TRIGGER IF EXISTS trg_sync_auth_profile_full_name ON auth.users;
    CREATE TRIGGER trg_sync_auth_profile_full_name
      AFTER INSERT OR UPDATE OF raw_user_meta_data ON auth.users
      FOR EACH ROW
      EXECUTE FUNCTION public.fn_sync_auth_profile_full_name();
  END IF;
END;
$$;

-- ============================================================================
-- 3. LIBRARY BOOKS, PGVECTOR CHUNKS & LESSON UNIT SCHEDULE
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.library_books (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id UUID NOT NULL,
  group_id TEXT DEFAULT '',
  is_center_book BOOLEAN NOT NULL DEFAULT FALSE,
  title TEXT NOT NULL,
  file_path TEXT NOT NULL DEFAULT '',
  total_units INTEGER NOT NULL DEFAULT 1 CHECK (total_units >= 1),
  total_lessons INTEGER NOT NULL DEFAULT 12 CHECK (total_lessons >= 1),
  status TEXT NOT NULL DEFAULT 'ready' CHECK (status IN ('uploading', 'parsing', 'embedding', 'ready', 'failed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_library_books_teacher ON public.library_books (teacher_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_library_books_group ON public.library_books (group_id);
CREATE INDEX IF NOT EXISTS idx_library_books_center ON public.library_books (is_center_book) WHERE is_center_book = TRUE;

CREATE TABLE IF NOT EXISTS public.library_chunks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id UUID NOT NULL REFERENCES public.library_books(id) ON DELETE CASCADE,
  teacher_id UUID NOT NULL,
  group_id TEXT DEFAULT '',
  unit_number INTEGER NOT NULL DEFAULT 1,
  page_number INTEGER NOT NULL DEFAULT 1,
  content TEXT NOT NULL,
  embedding vector,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_library_chunks_book_unit ON public.library_chunks (book_id, unit_number, page_number);
CREATE INDEX IF NOT EXISTS idx_library_chunks_teacher ON public.library_chunks (teacher_id);

CREATE TABLE IF NOT EXISTS public.lesson_unit_schedule (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id UUID NOT NULL REFERENCES public.library_books(id) ON DELETE CASCADE,
  group_id TEXT NOT NULL,
  teacher_id UUID NOT NULL,
  lesson_index INTEGER NOT NULL CHECK (lesson_index >= 1),
  lesson_date DATE NOT NULL DEFAULT public.bis_tashkent_today(),
  unit_title TEXT NOT NULL,
  page_range TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'in_progress', 'completed', 'skipped')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_lesson_unit_schedule_teacher_group
  ON public.lesson_unit_schedule (teacher_id, group_id, lesson_index);
CREATE INDEX IF NOT EXISTS idx_lesson_unit_schedule_book
  ON public.lesson_unit_schedule (book_id, lesson_index);

-- ============================================================================
-- 4. HOMEWORK ASSIGNMENTS, SUBMISSIONS & EVIDENCE-BACKED AI REVIEWS
--    (Idempotent & backward-compatible with migration 009 if already applied)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.homework_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id UUID NOT NULL,
  group_id TEXT NOT NULL,
  book_id UUID REFERENCES public.library_books(id) ON DELETE SET NULL,
  unit_number INTEGER,
  title TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'exercise' CHECK (type IN ('exercise', 'ielts_test', 'voice_test', 'vocab')),
  content_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  due_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Align columns if homework_assignments already existed from migration 009
ALTER TABLE public.homework_assignments ADD COLUMN IF NOT EXISTS id UUID DEFAULT gen_random_uuid();
ALTER TABLE public.homework_assignments ADD COLUMN IF NOT EXISTS book_id UUID REFERENCES public.library_books(id) ON DELETE SET NULL;
ALTER TABLE public.homework_assignments ADD COLUMN IF NOT EXISTS unit_number INTEGER;
ALTER TABLE public.homework_assignments ADD COLUMN IF NOT EXISTS type TEXT NOT NULL DEFAULT 'exercise';
ALTER TABLE public.homework_assignments ADD COLUMN IF NOT EXISTS content_json JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.homework_assignments ADD COLUMN IF NOT EXISTS due_at TIMESTAMPTZ;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'homework_assignments' AND column_name = 'assignment_id'
  ) THEN
    EXECUTE 'UPDATE public.homework_assignments SET id = assignment_id WHERE id IS NULL';
  END IF;
  UPDATE public.homework_assignments SET id = gen_random_uuid() WHERE id IS NULL;
  ALTER TABLE public.homework_assignments ALTER COLUMN id SET NOT NULL;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.homework_assignments'::regclass AND conname = 'chk_homework_assignments_type'
  ) THEN
    ALTER TABLE public.homework_assignments
      ADD CONSTRAINT chk_homework_assignments_type
      CHECK (type IN ('exercise', 'ielts_test', 'voice_test', 'vocab'));
  END IF;
END;
$$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_homework_assignments_id ON public.homework_assignments (id);
CREATE INDEX IF NOT EXISTS idx_homework_assignments_teacher_group ON public.homework_assignments (teacher_id, group_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.homework_submissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  assignment_id UUID NOT NULL REFERENCES public.homework_assignments(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  answer_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  audio_path TEXT NOT NULL DEFAULT '',
  file_path TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'grading', 'reviewed', 'returned'))
);

-- Align columns if homework_submissions already existed from migration 009
ALTER TABLE public.homework_submissions ADD COLUMN IF NOT EXISTS id UUID DEFAULT gen_random_uuid();
ALTER TABLE public.homework_submissions ADD COLUMN IF NOT EXISTS answer_json JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.homework_submissions ADD COLUMN IF NOT EXISTS audio_path TEXT NOT NULL DEFAULT '';
ALTER TABLE public.homework_submissions ADD COLUMN IF NOT EXISTS file_path TEXT NOT NULL DEFAULT '';
ALTER TABLE public.homework_submissions ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'submitted';

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'homework_submissions' AND column_name = 'submission_id'
  ) THEN
    EXECUTE 'UPDATE public.homework_submissions SET id = submission_id WHERE id IS NULL';
  END IF;
  UPDATE public.homework_submissions SET id = gen_random_uuid() WHERE id IS NULL;
  ALTER TABLE public.homework_submissions ALTER COLUMN id SET NOT NULL;
END;
$$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_homework_submissions_id ON public.homework_submissions (id);
CREATE INDEX IF NOT EXISTS idx_homework_submissions_assignment_id ON public.homework_submissions (assignment_id, submitted_at DESC);

CREATE TABLE IF NOT EXISTS public.homework_ai_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id UUID NOT NULL REFERENCES public.homework_submissions(id) ON DELETE CASCADE,
  vocab_mastery_pct INTEGER NOT NULL DEFAULT 0 CHECK (vocab_mastery_pct BETWEEN 0 AND 100),
  score_pct INTEGER NOT NULL DEFAULT 0 CHECK (score_pct BETWEEN 0 AND 100),
  weak_points JSONB NOT NULL DEFAULT '[]'::jsonb,
  mistakes_detail JSONB NOT NULL DEFAULT '[]'::jsonb,
  teacher_recommendations JSONB NOT NULL DEFAULT '[]'::jsonb,
  evidence_summary TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_homework_ai_reviews_submission ON public.homework_ai_reviews (submission_id, created_at DESC);

-- Ensure permanent Supabase Storage path tracking on chat tables if present
DO $$
BEGIN
  IF to_regclass('public.group_contextual_messages') IS NOT NULL THEN
    ALTER TABLE public.group_contextual_messages ADD COLUMN IF NOT EXISTS storage_path TEXT DEFAULT '';
  END IF;
  IF to_regclass('public.direct_messages') IS NOT NULL THEN
    ALTER TABLE public.direct_messages ADD COLUMN IF NOT EXISTS storage_path TEXT DEFAULT '';
  END IF;
  IF to_regclass('public.ai_messages') IS NOT NULL THEN
    ALTER TABLE public.ai_messages ADD COLUMN IF NOT EXISTS storage_path TEXT DEFAULT '';
  END IF;
END;
$$;

-- ============================================================================
-- 5. PGVECTOR SEMANTIC SEARCH RPC (STRICTLY SCOPED TO TEACHER / CENTER BOOK)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.match_library_chunks(
  p_query_embedding vector,
  p_teacher_id UUID,
  p_book_id UUID DEFAULT NULL,
  p_unit_number INTEGER DEFAULT NULL,
  p_match_count INTEGER DEFAULT 8
)
RETURNS TABLE (
  id UUID,
  book_id UUID,
  unit_number INTEGER,
  page_number INTEGER,
  content TEXT,
  metadata JSONB,
  similarity DOUBLE PRECISION
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    c.id,
    c.book_id,
    c.unit_number,
    c.page_number,
    c.content,
    c.metadata,
    1 - (c.embedding <=> p_query_embedding) AS similarity
  FROM public.library_chunks c
  JOIN public.library_books b ON b.id = c.book_id
  WHERE c.embedding IS NOT NULL
    AND (b.teacher_id = p_teacher_id OR b.is_center_book = TRUE)
    AND (p_book_id IS NULL OR c.book_id = p_book_id)
    AND (p_unit_number IS NULL OR c.unit_number = p_unit_number)
  ORDER BY c.embedding <=> p_query_embedding ASC
  LIMIT GREATEST(1, LEAST(COALESCE(p_match_count, 8), 30));
$$;

-- ============================================================================
-- 6. STRICT ROW LEVEL SECURITY (PER-TEACHER ISOLATION)
-- ============================================================================
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.library_books ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.library_chunks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lesson_unit_schedule ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.homework_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.homework_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.homework_ai_reviews ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  -- Profiles: user can only see/edit own profile
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'profiles' AND policyname = 'profiles_own_all') THEN
    CREATE POLICY profiles_own_all ON public.profiles
      FOR ALL USING (auth.uid() = id) WITH CHECK (auth.uid() = id);
  END IF;

  -- library_books: teacher reads own + center books, writes only own
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'library_books' AND policyname = 'library_books_teacher_select') THEN
    CREATE POLICY library_books_teacher_select ON public.library_books
      FOR SELECT USING (teacher_id = auth.uid() OR is_center_book = TRUE);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'library_books' AND policyname = 'library_books_teacher_write') THEN
    CREATE POLICY library_books_teacher_write ON public.library_books
      FOR INSERT WITH CHECK (teacher_id = auth.uid());
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'library_books' AND policyname = 'library_books_teacher_update') THEN
    CREATE POLICY library_books_teacher_update ON public.library_books
      FOR UPDATE USING (teacher_id = auth.uid()) WITH CHECK (teacher_id = auth.uid());
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'library_books' AND policyname = 'library_books_teacher_delete') THEN
    CREATE POLICY library_books_teacher_delete ON public.library_books
      FOR DELETE USING (teacher_id = auth.uid());
  END IF;

  -- library_chunks: teacher reads own or center book chunks, writes only own
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'library_chunks' AND policyname = 'library_chunks_teacher_select') THEN
    CREATE POLICY library_chunks_teacher_select ON public.library_chunks
      FOR SELECT USING (
        teacher_id = auth.uid()
        OR EXISTS (
          SELECT 1 FROM public.library_books b
          WHERE b.id = library_chunks.book_id AND b.is_center_book = TRUE
        )
      );
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'library_chunks' AND policyname = 'library_chunks_teacher_write') THEN
    CREATE POLICY library_chunks_teacher_write ON public.library_chunks
      FOR ALL USING (teacher_id = auth.uid()) WITH CHECK (teacher_id = auth.uid());
  END IF;

  -- lesson_unit_schedule: strictly teacher_id = auth.uid()
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'lesson_unit_schedule' AND policyname = 'lesson_unit_schedule_teacher_own') THEN
    CREATE POLICY lesson_unit_schedule_teacher_own ON public.lesson_unit_schedule
      FOR ALL USING (teacher_id = auth.uid()) WITH CHECK (teacher_id = auth.uid());
  END IF;

  -- homework_assignments: strictly teacher_id = auth.uid()
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'homework_assignments' AND policyname = 'hw_assignments_teacher_strict') THEN
    CREATE POLICY hw_assignments_teacher_strict ON public.homework_assignments
      FOR ALL USING (teacher_id = auth.uid()) WITH CHECK (teacher_id = auth.uid());
  END IF;

  -- homework_submissions: visible/editable by assignment's teacher or submitting student
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'homework_submissions' AND policyname = 'hw_submissions_teacher_or_student') THEN
    CREATE POLICY hw_submissions_teacher_or_student ON public.homework_submissions
      FOR ALL USING (
        student_id = auth.uid()::text
        OR EXISTS (
          SELECT 1 FROM public.homework_assignments a
          WHERE a.id = homework_submissions.assignment_id
            AND a.teacher_id = auth.uid()
        )
      )
      WITH CHECK (
        student_id = auth.uid()::text
        OR EXISTS (
          SELECT 1 FROM public.homework_assignments a
          WHERE a.id = homework_submissions.assignment_id
            AND a.teacher_id = auth.uid()
        )
      );
  END IF;

  -- homework_ai_reviews: strictly scoped to the assignment's teacher (or submitting student read)
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'homework_ai_reviews' AND policyname = 'hw_ai_reviews_teacher_own') THEN
    CREATE POLICY hw_ai_reviews_teacher_own ON public.homework_ai_reviews
      FOR ALL USING (
        EXISTS (
          SELECT 1
          FROM public.homework_submissions s
          JOIN public.homework_assignments a ON a.id = s.assignment_id
          WHERE s.id = homework_ai_reviews.submission_id
            AND (a.teacher_id = auth.uid() OR s.student_id = auth.uid()::text)
        )
      )
      WITH CHECK (
        EXISTS (
          SELECT 1
          FROM public.homework_submissions s
          JOIN public.homework_assignments a ON a.id = s.assignment_id
          WHERE s.id = homework_ai_reviews.submission_id
            AND a.teacher_id = auth.uid()
        )
      );
  END IF;

  -- Harden existing teacher-owned tables if present
  IF to_regclass('public.teacher_monthly_payouts') IS NOT NULL THEN
    ALTER TABLE public.teacher_monthly_payouts ENABLE ROW LEVEL SECURITY;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'teacher_monthly_payouts' AND policyname = 'payouts_teacher_own_select') THEN
      CREATE POLICY payouts_teacher_own_select ON public.teacher_monthly_payouts
        FOR SELECT USING (teacher_id = auth.uid());
    END IF;
  END IF;

  IF to_regclass('public.teacher_kpi_and_leaderboard') IS NOT NULL THEN
    ALTER TABLE public.teacher_kpi_and_leaderboard ENABLE ROW LEVEL SECURITY;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'teacher_kpi_and_leaderboard' AND policyname = 'kpi_teacher_own_select') THEN
      CREATE POLICY kpi_teacher_own_select ON public.teacher_kpi_and_leaderboard
        FOR SELECT USING (teacher_id = auth.uid());
    END IF;
  END IF;

  IF to_regclass('public.groups') IS NOT NULL THEN
    ALTER TABLE public.groups ENABLE ROW LEVEL SECURITY;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'groups' AND policyname = 'groups_teacher_assigned_select') THEN
      CREATE POLICY groups_teacher_assigned_select ON public.groups
        FOR SELECT USING (main_teacher_id = auth.uid() OR support_teacher_id = auth.uid());
    END IF;
  END IF;
END;
$$;

-- ============================================================================
-- 7. SUPABASE STORAGE BUCKETS & POLICIES (chat-media, library-books, homework-files)
-- ============================================================================
DO $$
BEGIN
  IF to_regclass('storage.buckets') IS NOT NULL THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit)
    VALUES
      ('chat-media', 'chat-media', FALSE, 26214400),
      ('library-books', 'library-books', FALSE, 52428800),
      ('homework-files', 'homework-files', FALSE, 26214400)
    ON CONFLICT (id) DO NOTHING;
  END IF;

  IF to_regclass('storage.objects') IS NOT NULL THEN
    -- chat-media: authenticated users can upload/read within their own UID folder
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'bis_chat_media_own_select') THEN
      CREATE POLICY bis_chat_media_own_select ON storage.objects
        FOR SELECT TO authenticated
        USING (bucket_id = 'chat-media' AND (storage.foldername(name))[1] = auth.uid()::text);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'bis_chat_media_own_insert') THEN
      CREATE POLICY bis_chat_media_own_insert ON storage.objects
        FOR INSERT TO authenticated
        WITH CHECK (bucket_id = 'chat-media' AND (storage.foldername(name))[1] = auth.uid()::text);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'bis_chat_media_own_delete') THEN
      CREATE POLICY bis_chat_media_own_delete ON storage.objects
        FOR DELETE TO authenticated
        USING (bucket_id = 'chat-media' AND (storage.foldername(name))[1] = auth.uid()::text);
    END IF;

    -- library-books: teacher manages own folder + reads shared 'center/' folder
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'bis_library_books_select') THEN
      CREATE POLICY bis_library_books_select ON storage.objects
        FOR SELECT TO authenticated
        USING (
          bucket_id = 'library-books'
          AND ((storage.foldername(name))[1] = auth.uid()::text OR (storage.foldername(name))[1] = 'center')
        );
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'bis_library_books_insert') THEN
      CREATE POLICY bis_library_books_insert ON storage.objects
        FOR INSERT TO authenticated
        WITH CHECK (bucket_id = 'library-books' AND (storage.foldername(name))[1] = auth.uid()::text);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'bis_library_books_delete') THEN
      CREATE POLICY bis_library_books_delete ON storage.objects
        FOR DELETE TO authenticated
        USING (bucket_id = 'library-books' AND (storage.foldername(name))[1] = auth.uid()::text);
    END IF;

    -- homework-files: owner folder isolation
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'bis_homework_files_select') THEN
      CREATE POLICY bis_homework_files_select ON storage.objects
        FOR SELECT TO authenticated
        USING (bucket_id = 'homework-files' AND (storage.foldername(name))[1] = auth.uid()::text);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'bis_homework_files_insert') THEN
      CREATE POLICY bis_homework_files_insert ON storage.objects
        FOR INSERT TO authenticated
        WITH CHECK (bucket_id = 'homework-files' AND (storage.foldername(name))[1] = auth.uid()::text);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'bis_homework_files_delete') THEN
      CREATE POLICY bis_homework_files_delete ON storage.objects
        FOR DELETE TO authenticated
        USING (bucket_id = 'homework-files' AND (storage.foldername(name))[1] = auth.uid()::text);
    END IF;
  END IF;
END;
$$;
