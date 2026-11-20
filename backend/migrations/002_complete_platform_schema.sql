-- =============================================================================
-- 002_complete_platform_schema.sql
-- BIS Teacher Platform — Complete Production Schema Extensions & Realtime
-- Run this idempotent SQL migration in Supabase SQL Editor.
-- =============================================================================

BEGIN;

-- 1. Extend public.users with language preference & bcrypt password hash
ALTER TABLE public.users
    ADD COLUMN IF NOT EXISTS ui_language VARCHAR(10) NOT NULL DEFAULT 'uz',
    ADD COLUMN IF NOT EXISTS password_hash TEXT;

-- 2. Extend public.groups with explicit curriculum unit metadata, custom schedule days & auto-lesson tracking
ALTER TABLE public.groups
    ADD COLUMN IF NOT EXISTS custom_days_list TEXT[],
    ADD COLUMN IF NOT EXISTS lesson_end_time TIME,
    ADD COLUMN IF NOT EXISTS current_unit_code VARCHAR(60),
    ADD COLUMN IF NOT EXISTS current_unit_title TEXT,
    ADD COLUMN IF NOT EXISTS current_unit_topic TEXT,
    ADD COLUMN IF NOT EXISTS merged_unit_codes TEXT[],
    ADD COLUMN IF NOT EXISTS auto_started_date DATE,
    ADD COLUMN IF NOT EXISTS auto_ended_date DATE;

-- 3. Extend public.group_contextual_messages for rich real-time messenger support
ALTER TABLE public.group_contextual_messages
    ADD COLUMN IF NOT EXISTS message_type VARCHAR(30) NOT NULL DEFAULT 'text',
    ADD COLUMN IF NOT EXISTS reply_to_message_id UUID,
    ADD COLUMN IF NOT EXISTS reactions_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS media_url TEXT,
    ADD COLUMN IF NOT EXISTS media_meta JSONB NOT NULL DEFAULT '{}'::jsonb,
    ADD COLUMN IF NOT EXISTS is_edited BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN NOT NULL DEFAULT FALSE;

-- 4. Student Tuition Payments Ledger
CREATE TABLE IF NOT EXISTS public.student_tuition_payments (
    payment_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id UUID NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
    group_id UUID NOT NULL REFERENCES public.groups(group_id) ON DELETE CASCADE,
    recorded_by_user_id UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
    amount_uzs BIGINT NOT NULL CHECK (amount_uzs >= 0),
    payment_method VARCHAR(30) NOT NULL DEFAULT 'card',
    coverage_start_date DATE NOT NULL DEFAULT CURRENT_DATE,
    coverage_end_date DATE NOT NULL,
    note_text TEXT,
    paid_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_student_tuition_payments_student
    ON public.student_tuition_payments(student_id, paid_at DESC);
CREATE INDEX IF NOT EXISTS idx_student_tuition_payments_group
    ON public.student_tuition_payments(group_id, paid_at DESC);

-- 5. Library Materials & Likes
CREATE TABLE IF NOT EXISTS public.library_materials (
    material_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    kind VARCHAR(20) NOT NULL DEFAULT 'book' CHECK (kind IN ('book', 'video', 'test', 'audio')),
    source_type VARCHAR(20) NOT NULL DEFAULT 'teacher' CHECK (source_type IN ('center', 'teacher')),
    title VARCHAR(250) NOT NULL,
    level_label VARCHAR(80) NOT NULL DEFAULT 'Pre-Intermediate',
    author_user_id UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
    author_name VARCHAR(160) NOT NULL,
    author_role VARCHAR(120) NOT NULL DEFAULT 'Ustoz',
    duration_label VARCHAR(80) NOT NULL DEFAULT 'PDF',
    pages_count INT NOT NULL DEFAULT 1,
    description_text TEXT NOT NULL DEFAULT '',
    cover_url TEXT,
    file_url TEXT,
    is_recommended BOOLEAN NOT NULL DEFAULT FALSE,
    likes_count INT NOT NULL DEFAULT 0,
    views_count INT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_library_materials_created
    ON public.library_materials(created_at DESC);

CREATE TABLE IF NOT EXISTS public.library_material_likes (
    material_id UUID NOT NULL REFERENCES public.library_materials(material_id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (material_id, user_id)
);

-- 6. Direct Messages (Teacher <-> Student / Staff / Saved Notes) & Chat User Settings
CREATE TABLE IF NOT EXISTS public.direct_messages (
    message_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    chat_key VARCHAR(120) NOT NULL,
    sender_id UUID NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
    recipient_id UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
    message_text TEXT NOT NULL DEFAULT '',
    message_type VARCHAR(30) NOT NULL DEFAULT 'text',
    reply_to_message_id UUID,
    reactions_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    media_url TEXT,
    media_meta JSONB NOT NULL DEFAULT '{}'::jsonb,
    is_edited BOOLEAN NOT NULL DEFAULT FALSE,
    edited_at TIMESTAMPTZ,
    is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
    sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_direct_messages_chat_key
    ON public.direct_messages(chat_key, sent_at ASC);

CREATE TABLE IF NOT EXISTS public.chat_user_settings (
    user_id UUID NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
    chat_key VARCHAR(120) NOT NULL,
    is_pinned BOOLEAN NOT NULL DEFAULT FALSE,
    is_muted BOOLEAN NOT NULL DEFAULT FALSE,
    auto_delete_ttl VARCHAR(30) NOT NULL DEFAULT 'off',
    chat_theme VARCHAR(30) NOT NULL DEFAULT 'day',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, chat_key)
);

-- 7. Coins Ledger
CREATE TABLE IF NOT EXISTS public.coins_ledger (
    ledger_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id UUID NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
    group_id UUID REFERENCES public.groups(group_id) ON DELETE SET NULL,
    awarded_by_teacher_id UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
    delta_coins INT NOT NULL,
    reason_text TEXT NOT NULL DEFAULT 'Darsdagi faollik',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_coins_ledger_created
    ON public.coins_ledger(created_at DESC);

-- 8. Support Teacher Slots
CREATE TABLE IF NOT EXISTS public.support_slots (
    slot_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    support_teacher_id UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
    support_teacher_name VARCHAR(160) NOT NULL,
    slot_date DATE NOT NULL DEFAULT CURRENT_DATE,
    slot_time VARCHAR(20) NOT NULL,
    room_number VARCHAR(60) NOT NULL DEFAULT 'Support xona',
    student_id UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
    group_id UUID REFERENCES public.groups(group_id) ON DELETE SET NULL,
    weak_topic TEXT,
    status VARCHAR(30) NOT NULL DEFAULT 'available',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. Teacher Extra Payout Cards
CREATE TABLE IF NOT EXISTS public.teacher_payout_cards (
    card_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    teacher_id UUID NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
    card_number VARCHAR(32) NOT NULL,
    card_label VARCHAR(80) NOT NULL DEFAULT 'Qo''shimcha karta',
    is_primary BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_teacher_payout_cards_teacher
    ON public.teacher_payout_cards(teacher_id, created_at DESC);

-- 10. AI Assistant Conversations & Messages
CREATE TABLE IF NOT EXISTS public.ai_conversations (
    conversation_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
    title VARCHAR(200) NOT NULL DEFAULT 'BIS AI Yordamchi',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.ai_messages (
    ai_message_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    conversation_id UUID NOT NULL REFERENCES public.ai_conversations(conversation_id) ON DELETE CASCADE,
    sender_role VARCHAR(20) NOT NULL CHECK (sender_role IN ('user', 'assistant')),
    content_text TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_messages_conv
    ON public.ai_messages(conversation_id, created_at ASC);

-- 11. Enable Supabase Realtime publications for live sync (Reception additions, Chat, Attendance, Notifications)
DO $$
DECLARE
    tbl TEXT;
    tables TEXT[] := ARRAY[
        'users',
        'groups',
        'group_enrollments',
        'group_lesson_schedule',
        'lesson_student_records',
        'curriculum_units',
        'group_contextual_messages',
        'direct_messages',
        'teacher_notifications',
        'support_and_reception_tickets',
        'library_materials'
    ];
BEGIN
    FOREACH tbl IN ARRAY tables LOOP
        BEGIN
            EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', tbl);
        EXCEPTION
            WHEN duplicate_object THEN NULL;
            WHEN undefined_table THEN NULL;
            WHEN undefined_object THEN NULL;
        END;
    END LOOP;
END $$;

COMMIT;
