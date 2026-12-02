-- ============================================================================
-- BIS Education — Messenger / Chat Production Schema v2 (011)
-- Safe, idempotent migration:
--   1. Edit/Delete/R2-Storage/Waveform metadata on group & direct messages
--   2. Dedicated chat_messages_archive table so deleted messages & voice/media
--      are safely archived instead of permanently disappearing without audit
--   3. High-scale composite indexes for 100s–10,000s concurrent users
-- ============================================================================

-- 1. Extend group_contextual_messages
ALTER TABLE IF EXISTS public.group_contextual_messages
  ADD COLUMN IF NOT EXISTS is_edited BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS deleted_by UUID,
  ADD COLUMN IF NOT EXISTS storage_path TEXT,
  ADD COLUMN IF NOT EXISTS media_meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS client_msg_id TEXT;

-- 2. Extend direct_messages
ALTER TABLE IF EXISTS public.direct_messages
  ADD COLUMN IF NOT EXISTS is_edited BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS deleted_by UUID,
  ADD COLUMN IF NOT EXISTS storage_path TEXT,
  ADD COLUMN IF NOT EXISTS media_meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS client_msg_id TEXT;

-- 3. Dedicated Archive table for deleted messages (voice, photos, files, text)
CREATE TABLE IF NOT EXISTS public.chat_messages_archive (
  archive_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_table TEXT NOT NULL CHECK (source_table IN ('group_contextual_messages', 'direct_messages')),
  original_message_id UUID NOT NULL,
  chat_key TEXT NOT NULL DEFAULT '',
  group_id UUID,
  conversation_id UUID,
  sender_user_id UUID,
  recipient_user_id UUID,
  message_type TEXT NOT NULL DEFAULT 'text',
  message_text TEXT NOT NULL DEFAULT '',
  media_url TEXT,
  storage_path TEXT,
  media_meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_edited BOOLEAN NOT NULL DEFAULT FALSE,
  edited_at TIMESTAMPTZ,
  original_created_at TIMESTAMPTZ,
  deleted_by UUID,
  deleted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. High-scale composite indexes (pagination, unread counts, archive lookups)
CREATE INDEX IF NOT EXISTS idx_group_msgs_group_active_created
  ON public.group_contextual_messages (group_id, created_at DESC)
  WHERE is_deleted = FALSE;

CREATE INDEX IF NOT EXISTS idx_group_msgs_sender
  ON public.group_contextual_messages (sender_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_direct_msgs_conv_active_created
  ON public.direct_messages (conversation_id, created_at DESC)
  WHERE is_deleted = FALSE;

CREATE INDEX IF NOT EXISTS idx_direct_msgs_sender_recipient
  ON public.direct_messages (sender_user_id, recipient_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_chat_archive_chat_deleted
  ON public.chat_messages_archive (chat_key, deleted_at DESC);

CREATE INDEX IF NOT EXISTS idx_chat_archive_sender
  ON public.chat_messages_archive (sender_user_id, deleted_at DESC);

CREATE INDEX IF NOT EXISTS idx_chat_archive_original_msg
  ON public.chat_messages_archive (original_message_id);

-- 5. Enable RLS on archive table (owner/admin readable, service_role bypasses)
ALTER TABLE public.chat_messages_archive ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'chat_messages_archive'
      AND policyname = 'chat_archive_owner_read'
  ) THEN
    CREATE POLICY chat_archive_owner_read
      ON public.chat_messages_archive
      FOR SELECT
      USING (auth.uid() = sender_user_id OR auth.uid() = deleted_by);
  END IF;
END $$;
