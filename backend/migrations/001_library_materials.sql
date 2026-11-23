-- BIS Teacher Platform: Unified Library Materials (Books, Videos, Quizzes/Mock Exams)
-- Enforces ownership via uploaded_by, cascades cleanly on DELETE, and prevents is_main_guide conflicts.

CREATE TABLE IF NOT EXISTS public.materials (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    type VARCHAR(20) NOT NULL CHECK (type IN ('book', 'video', 'quiz')),
    title TEXT NOT NULL,
    level VARCHAR(50) NOT NULL,
    subject VARCHAR(100) NOT NULL DEFAULT 'Ingliz tili',
    description TEXT,
    file_key TEXT,
    file_type VARCHAR(16),
    cover_key TEXT,
    is_main_guide BOOLEAN NOT NULL DEFAULT FALSE,
    uploaded_by UUID NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'published' CHECK (status IN ('pending', 'processing', 'published')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_materials_type_level ON public.materials (type, level);
CREATE INDEX IF NOT EXISTS idx_materials_uploaded_by ON public.materials (uploaded_by);
CREATE UNIQUE INDEX IF NOT EXISTS idx_materials_single_main_guide
    ON public.materials (type, level, subject)
    WHERE is_main_guide = TRUE AND status = 'published';

CREATE TABLE IF NOT EXISTS public.material_books (
    material_id UUID PRIMARY KEY REFERENCES public.materials(id) ON DELETE CASCADE,
    file_key TEXT NOT NULL,
    file_type VARCHAR(16) NOT NULL CHECK (file_type IN ('pdf', 'epub', 'docx', 'doc')),
    preview_pdf_key TEXT,
    file_size_bytes BIGINT NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS public.material_videos (
    material_id UUID PRIMARY KEY REFERENCES public.materials(id) ON DELETE CASCADE,
    source_type VARCHAR(20) NOT NULL CHECK (source_type IN ('youtube', 'upload')),
    youtube_id VARCHAR(20),
    video_key TEXT,
    duration_seconds INT NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS public.material_quizzes (
    material_id UUID PRIMARY KEY REFERENCES public.materials(id) ON DELETE CASCADE,
    quiz_mode VARCHAR(20) NOT NULL CHECK (quiz_mode IN ('standard', 'pdf_mock')),
    time_limit_minutes INT NOT NULL DEFAULT 45,
    passing_score_percent INT NOT NULL DEFAULT 70,
    mock_file_key TEXT
);

CREATE TABLE IF NOT EXISTS public.quiz_questions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    quiz_id UUID NOT NULL REFERENCES public.material_quizzes(material_id) ON DELETE CASCADE,
    order_num INT NOT NULL,
    question_type VARCHAR(20) NOT NULL DEFAULT 'single_choice',
    question_text TEXT,
    options JSONB,
    correct_answer TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_quiz_questions_quiz_order ON public.quiz_questions (quiz_id, order_num);

CREATE TABLE IF NOT EXISTS public.quiz_attempts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    quiz_id UUID NOT NULL REFERENCES public.material_quizzes(material_id) ON DELETE CASCADE,
    user_id UUID NOT NULL,
    started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL,
    submitted_at TIMESTAMPTZ,
    answers JSONB NOT NULL DEFAULT '{}'::jsonb,
    score_percent NUMERIC(5,2),
    is_passed BOOLEAN
);

CREATE INDEX IF NOT EXISTS idx_quiz_attempts_user_quiz ON public.quiz_attempts (user_id, quiz_id, started_at DESC);
