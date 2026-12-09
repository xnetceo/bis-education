-- =============================================================================
-- Migration 024: Media SHA-256 Deduplication + Chat Realtime REPLICA IDENTITY FULL
-- =============================================================================

-- 1. Content-addressable media deduplication table (upload once, reuse URL everywhere)
CREATE TABLE IF NOT EXISTS public.media_blobs (
  sha256 TEXT PRIMARY KEY,
  storage_path TEXT NOT NULL UNIQUE,
  bucket TEXT NOT NULL DEFAULT 'chat-media',
  mime_type TEXT NOT NULL DEFAULT 'application/octet-stream',
  size_bytes BIGINT NOT NULL DEFAULT 0,
  original_name TEXT NOT NULL DEFAULT '',
  uploaded_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_media_blobs_storage_path
  ON public.media_blobs (storage_path);

ALTER TABLE public.media_blobs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS media_blobs_authenticated_select ON public.media_blobs;
CREATE POLICY media_blobs_authenticated_select
  ON public.media_blobs
  FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS media_blobs_authenticated_insert ON public.media_blobs;
CREATE POLICY media_blobs_authenticated_insert
  ON public.media_blobs
  FOR INSERT
  TO authenticated
  WITH CHECK (
    uploaded_by = (SELECT private.current_bis_user_id())
    OR (SELECT private.is_bis_admin())
  );

-- 2. Enable REPLICA IDENTITY FULL so Realtime DELETE/UPDATE carries message_id & user_id
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'direct_messages',
    'group_contextual_messages',
    'message_reactions',
    'message_read_receipts'
  ]
  LOOP
    IF to_regclass('public.' || tbl) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I REPLICA IDENTITY FULL', tbl);
      IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = tbl
      ) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', tbl);
      END IF;
    END IF;
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';