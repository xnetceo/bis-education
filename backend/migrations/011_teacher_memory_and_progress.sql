-- ============================================================================
-- BIS English School — Migration 011: Teacher Long-Term Memory (Mem0 Pattern),
-- Persistent Teacher Chat History & Group Unit Progress Tracker
-- Safe & Idempotent (re-runnable without data loss).
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS vector;

-- 1. Teacher Chat Sessions (strictly teacher-isolated)
CREATE TABLE IF NOT EXISTS public.teacher_chat_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    teacher_id UUID NOT NULL,
    title TEXT NOT NULL DEFAULT 'Yangi suhbat',
    group_id TEXT NOT NULL DEFAULT '',
    book_id TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_teacher_chat_sessions_teacher_updated
    ON public.teacher_chat_sessions (teacher_id, updated_at DESC);

-- 2. Teacher Chat Messages (strictly teacher-isolated)
CREATE TABLE IF NOT EXISTS public.teacher_chat_messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id UUID NOT NULL REFERENCES public.teacher_chat_sessions(id) ON DELETE CASCADE,
    teacher_id UUID NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
    content TEXT NOT NULL,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_teacher_chat_messages_session_created
    ON public.teacher_chat_messages (session_id, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_teacher_chat_messages_teacher_created
    ON public.teacher_chat_messages (teacher_id, created_at DESC);

-- 3. Teacher Long-Term Memory Facts (Mem0 extraction-first pattern)
CREATE TABLE IF NOT EXISTS public.teacher_memory_facts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    teacher_id UUID NOT NULL,
    category TEXT NOT NULL DEFAULT 'preference'
        CHECK (category IN ('style', 'pacing', 'methodology', 'preference', 'group_note')),
    fact_text TEXT NOT NULL,
    confidence REAL NOT NULL DEFAULT 0.80 CHECK (confidence >= 0 AND confidence <= 1),
    embedding VECTOR,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_teacher_memory_facts_teacher_updated
    ON public.teacher_memory_facts (teacher_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_teacher_memory_facts_teacher_category
    ON public.teacher_memory_facts (teacher_id, category);

-- 4. Group Course Unit Progress (Darslarim curriculum center)
CREATE TABLE IF NOT EXISTS public.group_unit_progress (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    teacher_id UUID NOT NULL,
    group_id TEXT NOT NULL,
    book_id TEXT NOT NULL DEFAULT '',
    book_title TEXT NOT NULL DEFAULT '',
    current_unit INTEGER NOT NULL DEFAULT 1 CHECK (current_unit >= 1 AND current_unit <= 60),
    total_units INTEGER NOT NULL DEFAULT 12 CHECK (total_units >= 1 AND total_units <= 60),
    completed_units JSONB NOT NULL DEFAULT '[]'::jsonb,
    extra_units JSONB NOT NULL DEFAULT '[]'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (teacher_id, group_id)
);

CREATE INDEX IF NOT EXISTS idx_group_unit_progress_teacher_group
    ON public.group_unit_progress (teacher_id, group_id);

-- ============================================================================
-- STRICT ROW LEVEL SECURITY (RLS) — Zero Cross-Teacher Leakage
-- ============================================================================

ALTER TABLE public.teacher_chat_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teacher_chat_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teacher_memory_facts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.group_unit_progress ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS teacher_chat_sessions_own_all ON public.teacher_chat_sessions;
CREATE POLICY teacher_chat_sessions_own_all
    ON public.teacher_chat_sessions
    FOR ALL
    USING (teacher_id = auth.uid())
    WITH CHECK (teacher_id = auth.uid());

DROP POLICY IF EXISTS teacher_chat_messages_own_all ON public.teacher_chat_messages;
CREATE POLICY teacher_chat_messages_own_all
    ON public.teacher_chat_messages
    FOR ALL
    USING (teacher_id = auth.uid())
    WITH CHECK (teacher_id = auth.uid());

DROP POLICY IF EXISTS teacher_memory_facts_own_all ON public.teacher_memory_facts;
CREATE POLICY teacher_memory_facts_own_all
    ON public.teacher_memory_facts
    FOR ALL
    USING (teacher_id = auth.uid())
    WITH CHECK (teacher_id = auth.uid());

DROP POLICY IF EXISTS group_unit_progress_own_all ON public.group_unit_progress;
CREATE POLICY group_unit_progress_own_all
    ON public.group_unit_progress
    FOR ALL
    USING (teacher_id = auth.uid())
    WITH CHECK (teacher_id = auth.uid());
