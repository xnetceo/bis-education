-- ============================================================================
-- BIS Education — Migration 014:
-- 1) public.book_units (real book TOC units, page_start..page_end, zero 12-unit hardcode)
-- 2) library_books R2-first columns (storage_provider, r2_key, total_pages, starting_unit)
-- 3) public.users <-> Supabase Auth (auth_uid UUID) bridge & password_hash protection
-- 4) Safe RLS helper functions preventing "invalid input syntax for type uuid" on display_code
-- ============================================================================

-- 1. Real book units table (one row per real unit in a book)
CREATE TABLE IF NOT EXISTS public.book_units (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id           UUID NOT NULL REFERENCES public.library_books(id) ON DELETE CASCADE,
  unit_number       INT  NOT NULL CHECK (unit_number >= 1 AND unit_number <= 100),
  unit_title        TEXT NOT NULL,
  topic_summary     TEXT NOT NULL DEFAULT '',
  page_start        INT  NOT NULL DEFAULT 1 CHECK (page_start >= 1),
  page_end          INT  NOT NULL DEFAULT 1 CHECK (page_end >= page_start),
  total_pages       INT  NOT NULL DEFAULT 1 CHECK (total_pages >= 1),
  extraction_method TEXT NOT NULL DEFAULT 'pdf_outline',
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (book_id, unit_number)
);

CREATE INDEX IF NOT EXISTS idx_book_units_book_order
  ON public.book_units (book_id, unit_number ASC);

-- 2. Ensure library_books tracks Cloudflare R2 storage_provider, r2_key, total_pages, starting_unit
ALTER TABLE public.library_books
  ADD COLUMN IF NOT EXISTS storage_provider TEXT NOT NULL DEFAULT 'r2',
  ADD COLUMN IF NOT EXISTS r2_key           TEXT,
  ADD COLUMN IF NOT EXISTS total_pages      INT,
  ADD COLUMN IF NOT EXISTS starting_unit    INT NOT NULL DEFAULT 1;

UPDATE public.library_books
SET r2_key = storage_path
WHERE r2_key IS NULL AND storage_path IS NOT NULL AND storage_path <> '';

-- 3. Ensure public.users has clean display_code and auth_uid bridge to auth.users(id)
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS display_code TEXT,
  ADD COLUMN IF NOT EXISTS auth_uid     UUID;

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_display_code_unique
  ON public.users (lower(display_code))
  WHERE display_code IS NOT NULL AND display_code <> '';

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_auth_uid_unique
  ON public.users (auth_uid)
  WHERE auth_uid IS NOT NULL;

-- Link auth_uid to auth.users(id) safely if auth schema exists
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'auth' AND table_name = 'users'
  ) THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conname = 'users_auth_uid_fkey'
    ) THEN
      ALTER TABLE public.users
        ADD CONSTRAINT users_auth_uid_fkey
        FOREIGN KEY (auth_uid) REFERENCES auth.users(id) ON DELETE SET NULL;
    END IF;
  END IF;
END $$;

-- 4. Safe public projection view that NEVER exposes password_hash
CREATE OR REPLACE VIEW public.users_public_safe AS
SELECT
  user_id,
  auth_uid,
  display_code,
  full_name,
  role,
  phone,
  email,
  branch_name,
  title_badge,
  telegram_handle,
  bio_text,
  avatar_gcs_url,
  salary_share_pct,
  is_active,
  notifications_enabled,
  notify_before_minutes,
  ui_theme_mode,
  ui_language,
  created_at,
  updated_at
FROM public.users;

-- 5. Safe UUID resolver helper for RLS (maps auth.uid() -> public.users.user_id cleanly)
CREATE OR REPLACE FUNCTION public.current_bis_user_uuid()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
AS $$
  SELECT u.user_id
  FROM public.users u
  WHERE u.auth_uid = auth.uid() OR u.user_id = auth.uid()
  LIMIT 1;
$$;

-- 6. Safe text-to-UUID guard (returns NULL instead of throwing 22P02 on '202604')
CREATE OR REPLACE FUNCTION public.try_parse_uuid(raw_text TEXT)
RETURNS UUID
LANGUAGE plpgsql
IMMUTABLE
AS $$
BEGIN
  IF raw_text IS NULL OR btrim(raw_text) = '' THEN
    RETURN NULL;
  END IF;
  IF raw_text ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RETURN raw_text::UUID;
  END IF;
  RETURN NULL;
END;
$$;

-- 7. RLS policies for book_units & users using auth.uid() bridge
ALTER TABLE public.book_units ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS book_units_scoped_select ON public.book_units;
CREATE POLICY book_units_scoped_select ON public.book_units
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1
      FROM public.library_books b
      WHERE b.id = book_units.book_id
        AND (
          b.is_center_book = TRUE
          OR b.teacher_id = public.current_bis_user_uuid()
          OR b.teacher_id = auth.uid()
        )
    )
  );

DROP POLICY IF EXISTS book_units_owner_write ON public.book_units;
CREATE POLICY book_units_owner_write ON public.book_units
  FOR ALL
  USING (
    EXISTS (
      SELECT 1
      FROM public.library_books b
      WHERE b.id = book_units.book_id
        AND (
          b.teacher_id = public.current_bis_user_uuid()
          OR b.teacher_id = auth.uid()
        )
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.library_books b
      WHERE b.id = book_units.book_id
        AND (
          b.teacher_id = public.current_bis_user_uuid()
          OR b.teacher_id = auth.uid()
        )
    )
  );

-- Ensure authenticated users can read their own profile via auth_uid (while service_role retains full access)
DROP POLICY IF EXISTS users_self_auth_uid_select ON public.users;
CREATE POLICY users_self_auth_uid_select ON public.users
  FOR SELECT
  USING (auth.uid() IS NOT NULL AND (auth_uid = auth.uid() OR user_id = auth.uid()));
