-- =============================================================================
-- 001_extend_schema.sql
-- BIS Education Platform — Clean Schema Extensions (No Schema Abuse)
-- =============================================================================

BEGIN;

-- 1. Extend public.users with telegram, payout card, and notification preferences
ALTER TABLE public.users
    ADD COLUMN IF NOT EXISTS telegram_handle TEXT,
    ADD COLUMN IF NOT EXISTS payout_card_number TEXT,
    ADD COLUMN IF NOT EXISTS notifications_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS notify_before_minutes INT NOT NULL DEFAULT 15;

-- 2. Dedicated table for student parent contacts (instead of stuffing JSON into lost_reason)
CREATE TABLE IF NOT EXISTS public.student_parent_contacts (
    student_id UUID PRIMARY KEY REFERENCES public.users(user_id) ON DELETE CASCADE,
    father_name TEXT,
    father_phone TEXT,
    mother_name TEXT,
    mother_phone TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_student_parent_contacts_updated_at
    ON public.student_parent_contacts(updated_at DESC);

-- 3. Extend public.lesson_student_records with 2nd-change lock counter & reason
ALTER TABLE public.lesson_student_records
    ADD COLUMN IF NOT EXISTS attendance_change_count INT NOT NULL DEFAULT 1,
    ADD COLUMN IF NOT EXISTS attendance_reason TEXT;

-- 4. Extend public.groups with explicit monthly tuition price in UZS (so'm)
ALTER TABLE public.groups
    ADD COLUMN IF NOT EXISTS monthly_price_som NUMERIC(12, 2) NOT NULL DEFAULT 500000;

COMMIT;
