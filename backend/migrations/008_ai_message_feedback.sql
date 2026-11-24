-- =============================================================================
-- Migration 008: AI Message Feedback & Quality Monitoring Table
-- Stores user likes, dislikes, and detailed issue reports with exact model_used
-- so admins can audit model quality and Uzbek language accuracy.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.ai_message_feedback (
    feedback_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
    user_role TEXT NOT NULL DEFAULT 'teacher',
    message_key TEXT,
    model_used TEXT NOT NULL DEFAULT '',
    user_prompt TEXT NOT NULL DEFAULT '',
    ai_response TEXT NOT NULL DEFAULT '',
    rating TEXT NOT NULL CHECK (rating IN ('like', 'dislike', 'report')),
    issue_category TEXT,
    comment TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_feedback_rating_created
    ON public.ai_message_feedback (rating, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ai_feedback_model_used
    ON public.ai_message_feedback (model_used);

CREATE UNIQUE INDEX IF NOT EXISTS idx_ai_feedback_user_message_unique
    ON public.ai_message_feedback (user_id, message_key)
    WHERE user_id IS NOT NULL AND message_key IS NOT NULL;

ALTER TABLE public.ai_message_feedback ENABLE ROW LEVEL SECURITY;

-- Users can insert, view, and update their own feedback rows
DROP POLICY IF EXISTS "ai_feedback_select_own_or_admin" ON public.ai_message_feedback;
CREATE POLICY "ai_feedback_select_own_or_admin"
    ON public.ai_message_feedback
    FOR SELECT
    USING (
        auth.uid() = user_id
        OR EXISTS (
            SELECT 1 FROM public.users u
            WHERE (u.auth_uid = auth.uid() OR u.user_id = auth.uid())
              AND u.role IN ('admin', 'director')
        )
    );

DROP POLICY IF EXISTS "ai_feedback_insert_own" ON public.ai_message_feedback;
CREATE POLICY "ai_feedback_insert_own"
    ON public.ai_message_feedback
    FOR INSERT
    WITH CHECK (auth.uid() = user_id OR user_id IS NULL);

DROP POLICY IF EXISTS "ai_feedback_update_own" ON public.ai_message_feedback;
CREATE POLICY "ai_feedback_update_own"
    ON public.ai_message_feedback
    FOR UPDATE
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);
