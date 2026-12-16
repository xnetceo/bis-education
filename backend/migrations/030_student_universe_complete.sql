-- ============================================================================
-- Migration 030: Blue Student Universe Complete Parity
-- Adds streak_days, phonetic column for vocab mastery, and expands
-- learning_media_items.media_type to support video_dialogue, movie_dictation,
-- audiobook, and podcast alongside existing types.
-- Fully idempotent for self-hosted Postgres & Supabase.
-- ============================================================================

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS streak_days INT NOT NULL DEFAULT 0;

ALTER TABLE public.student_vocab_mastery
  ADD COLUMN IF NOT EXISTS phonetic VARCHAR(120) NOT NULL DEFAULT '';

DO $$
DECLARE
  v_constraint_name TEXT;
BEGIN
  SELECT c.conname
    INTO v_constraint_name
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
   WHERE n.nspname = 'public'
     AND t.relname = 'learning_media_items'
     AND c.contype = 'c'
     AND pg_get_constraintdef(c.oid) ILIKE '%media_type%';

  IF v_constraint_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.learning_media_items DROP CONSTRAINT %I', v_constraint_name);
  END IF;

  ALTER TABLE public.learning_media_items
    ADD CONSTRAINT learning_media_items_media_type_check
    CHECK (
      media_type IN (
        'movie_listening',
        'book_reading',
        'audio_story',
        'extra_lesson',
        'video_dialogue',
        'movie_dictation',
        'audiobook',
        'podcast'
      )
    );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

NOTIFY pgrst, 'reload schema';
