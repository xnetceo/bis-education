-- =============================================================================
-- 001_extend_schema.sql
-- BIS Education Platform — Full Production Schema Extensions (Supabase PostgreSQL)
-- =============================================================================

BEGIN;

-- 1. Extend public.users
ALTER TABLE public.users
    ADD COLUMN IF NOT EXISTS display_code VARCHAR(30) UNIQUE,
    ADD COLUMN IF NOT EXISTS branch_name VARCHAR(120) DEFAULT 'Toshkent - Yunusobod filiali',
    ADD COLUMN IF NOT EXISTS title_badge VARCHAR(120) DEFAULT 'IELTS 8.0 • CELTA Certified',
    ADD COLUMN IF NOT EXISTS bio_text TEXT,
    ADD COLUMN IF NOT EXISTS telegram_handle TEXT,
    ADD COLUMN IF NOT EXISTS payout_card_number TEXT,
    ADD COLUMN IF NOT EXISTS notifications_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS notify_before_minutes INT NOT NULL DEFAULT 10,
    ADD COLUMN IF NOT EXISTS ui_theme_mode VARCHAR(10) NOT NULL DEFAULT 'light';

-- 2. Dedicated table for student parent contacts
CREATE TABLE IF NOT EXISTS public.student_parent_contacts (
    student_id UUID PRIMARY KEY REFERENCES public.users(user_id) ON DELETE CASCADE,
    father_name TEXT,
    father_phone TEXT,
    mother_name TEXT,
    mother_phone TEXT,
    primary_parent_relation VARCHAR(20) NOT NULL DEFAULT 'father',
    parent_telegram TEXT,
    parent_telegram_chat_id TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_student_parent_contacts_updated_at
    ON public.student_parent_contacts(updated_at DESC);

-- 3. Extend public.groups
ALTER TABLE public.groups
    ADD COLUMN IF NOT EXISTS monthly_price_som BIGINT NOT NULL DEFAULT 500000,
    ADD COLUMN IF NOT EXISTS is_pinned BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS is_live_now BOOLEAN NOT NULL DEFAULT FALSE;

-- 4. Extend public.group_enrollments
ALTER TABLE public.group_enrollments
    ADD COLUMN IF NOT EXISTS remaining_paid_lessons INT NOT NULL DEFAULT 8,
    ADD COLUMN IF NOT EXISTS monthly_lessons_quota INT NOT NULL DEFAULT 12,
    ADD COLUMN IF NOT EXISTS debt_amount_som BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS last_payment_date DATE DEFAULT CURRENT_DATE,
    ADD COLUMN IF NOT EXISTS is_xavf_flagged BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS is_nazorat_flagged BOOLEAN NOT NULL DEFAULT FALSE;

-- 5. Extend public.lesson_student_records
ALTER TABLE public.lesson_student_records
    ADD COLUMN IF NOT EXISTS attendance_change_count INT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS attendance_reason TEXT,
    ADD COLUMN IF NOT EXISTS last_override_confirmed BOOLEAN NOT NULL DEFAULT FALSE;

-- 6. Center holidays table
CREATE TABLE IF NOT EXISTS public.center_holidays (
    holiday_date DATE PRIMARY KEY,
    holiday_title VARCHAR(120) NOT NULL DEFAULT 'Markaz dam olish kuni'
);

-- 7. Auth sessions and IP logs
CREATE TABLE IF NOT EXISTS public.auth_sessions_and_ip_logs (
    session_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
    access_token_hash TEXT NOT NULL UNIQUE,
    refresh_token_hash TEXT NOT NULL UNIQUE,
    ip_address TEXT NOT NULL DEFAULT '0.0.0.0',
    user_agent TEXT,
    app_mode VARCHAR(30) NOT NULL DEFAULT 'web_desktop',
    is_revoked BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_active_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL
);

-- 8. Security audit logs
CREATE TABLE IF NOT EXISTS public.security_audit_logs (
    audit_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_user_id UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
    actor_ip TEXT NOT NULL DEFAULT '0.0.0.0',
    app_mode VARCHAR(30) NOT NULL DEFAULT 'web_desktop',
    action_type VARCHAR(80) NOT NULL,
    entity_type VARCHAR(60) NOT NULL,
    entity_id TEXT,
    summary_text TEXT NOT NULL,
    payload_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. Teacher notifications
CREATE TABLE IF NOT EXISTS public.teacher_notifications (
    notification_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    teacher_id UUID NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
    student_id UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
    group_id UUID REFERENCES public.groups(group_id) ON DELETE SET NULL,
    category_tag VARCHAR(80) NOT NULL DEFAULT 'Tizim xabari',
    title_text VARCHAR(200) NOT NULL,
    body_text TEXT NOT NULL,
    is_read BOOLEAN NOT NULL DEFAULT FALSE,
    read_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMIT;
