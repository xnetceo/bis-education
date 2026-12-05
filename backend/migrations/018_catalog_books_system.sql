-- ============================================================================
-- Migration 018: Centralized 10-Book Textbook Catalog System & Page Offset
-- Idempotent (IF NOT EXISTS / ON CONFLICT DO UPDATE) with RLS enabled.
-- ============================================================================

ALTER TABLE public.library_books
  ADD COLUMN IF NOT EXISTS catalog_slug TEXT,
  ADD COLUMN IF NOT EXISTS page_offset INT NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_library_books_catalog_slug
  ON public.library_books (catalog_slug)
  WHERE catalog_slug IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.catalog_books (
  slug TEXT PRIMARY KEY,
  order_index INT NOT NULL DEFAULT 1,
  title VARCHAR(240) NOT NULL,
  short_title VARCHAR(120) NOT NULL DEFAULT '',
  series VARCHAR(80) NOT NULL DEFAULT '',
  level VARCHAR(80) NOT NULL DEFAULT '',
  category VARCHAR(40) NOT NULL DEFAULT 'grammar',
  book_role VARCHAR(40) NOT NULL DEFAULT 'student_book',
  r2_key TEXT NOT NULL UNIQUE,
  paired_slug TEXT,
  paired_r2_key TEXT,
  page_offset INT NOT NULL DEFAULT 0,
  cover_accent VARCHAR(24) NOT NULL DEFAULT '#4F46E5',
  description_uz TEXT NOT NULL DEFAULT '',
  total_printed_pages INT NOT NULL DEFAULT 100,
  total_units INT NOT NULL DEFAULT 1,
  revisions_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.catalog_book_units (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  book_slug TEXT NOT NULL REFERENCES public.catalog_books(slug) ON DELETE CASCADE,
  unit_number INT NOT NULL,
  code VARCHAR(40) NOT NULL DEFAULT '',
  title VARCHAR(240) NOT NULL,
  page_start INT NOT NULL DEFAULT 1,
  page_end INT NOT NULL DEFAULT 1,
  sb_page_start INT,
  sb_page_end INT,
  wb_page_start INT,
  wb_page_end INT,
  homework_text TEXT NOT NULL DEFAULT '',
  sub_units_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (book_slug, unit_number)
);

CREATE INDEX IF NOT EXISTS idx_catalog_book_units_slug
  ON public.catalog_book_units (book_slug, unit_number);

-- Enable Row Level Security
ALTER TABLE public.catalog_books ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.catalog_book_units ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'catalog_books' AND policyname = 'catalog_books_read_authenticated'
  ) THEN
    CREATE POLICY catalog_books_read_authenticated
      ON public.catalog_books
      FOR SELECT
      TO authenticated
      USING (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'catalog_book_units' AND policyname = 'catalog_book_units_read_authenticated'
  ) THEN
    CREATE POLICY catalog_book_units_read_authenticated
      ON public.catalog_book_units
      FOR SELECT
      TO authenticated
      USING (true);
  END IF;
END $$;

-- Seed all 10 canonical English textbooks (idempotent upsert; preserves admin-calibrated page_offset)
INSERT INTO public.catalog_books (
  slug, order_index, title, short_title, series, level, category, book_role,
  r2_key, paired_slug, paired_r2_key, page_offset, cover_accent, description_uz,
  total_printed_pages, total_units
) VALUES
  (
    'new-round-up-starter-sb', 1, 'New Round-Up Starter (Students'' Book)', 'Round-Up Starter',
    'New Round-Up', 'Starter (Pre-A1)', 'grammar', 'student_book',
    'catalog-books/new-round-up-starter-sb.pdf', NULL, NULL, 0, '#E11D48',
    'Boshlang''ich daraja grammatika darsligi · 17 ta Unit, 8 ta Progress Check & Revision.', 110, 17
  ),
  (
    'new-round-up-1-sb', 2, 'New Round-Up 1 (Students'' Book)', 'Round-Up 1',
    'New Round-Up', 'Beginner (A1)', 'grammar', 'student_book',
    'catalog-books/new-round-up-1-sb.pdf', NULL, NULL, 0, '#EA580C',
    'A1 daraja grammatika kursi · 19 ta Unit, 9 ta Progress Check & Revision.', 126, 19
  ),
  (
    'new-round-up-2-sb', 3, 'New Round-Up 2 (Students'' Book)', 'Round-Up 2',
    'New Round-Up', 'Elementary (A1+ / A2)', 'grammar', 'student_book',
    'catalog-books/new-round-up-2-sb.pdf', NULL, NULL, 0, '#D97706',
    'Elementary grammatika darsligi · 22 ta Unit, 11 ta Progress Check & Revision.', 157, 22
  ),
  (
    'grammarway-1-sb', 4, 'Grammarway 1 (Student''s Book)', 'Grammarway 1',
    'Grammarway', 'Beginner / Elementary (A1)', 'grammar', 'student_book',
    'catalog-books/grammarway-1-sb.pdf', NULL, NULL, 0, '#059669',
    'Tizimli ingliz tili grammatikasi · 20 ta Unit va 4 ta yirik Revision testlari.', 125, 20
  ),
  (
    'grammarway-2-sb', 5, 'Grammarway 2 (with answers)', 'Grammarway 2',
    'Grammarway', 'Elementary / Pre-Int (A2)', 'grammar', 'student_book',
    'catalog-books/grammarway-2-sb.pdf', NULL, NULL, 0, '#0D9488',
    'A2–B1 grammatika kursi (javoblar bilan) · 20 ta Unit va 4 ta Revision testi.', 151, 20
  ),
  (
    'laser-a1-plus-sb', 6, 'Laser A1+ (Student''s Book + Workbook)', 'Laser A1+ SB',
    'Laser', 'A1+ (Elementary)', 'coursebook', 'student_book',
    'catalog-books/laser-a1-plus-sb.pdf', 'laser-a1-plus-wb', 'catalog-books/laser-a1-plus-wb.pdf', 0, '#2563EB',
    'Asosiy kurs darsligi (SB + bog''langan WB) · 14 ta Unit, 7 ta Revision va Final Check.', 131, 14
  ),
  (
    'laser-a1-plus-wb', 7, 'Laser A1+ (Workbook)', 'Laser A1+ WB',
    'Laser', 'A1+ (Elementary)', 'workbook', 'workbook',
    'catalog-books/laser-a1-plus-wb.pdf', 'laser-a1-plus-sb', 'catalog-books/laser-a1-plus-sb.pdf', 0, '#3B82F6',
    'Laser A1+ ish daftari (Workbook) · 14 ta Unit mashqlari, Check your progress va Final Test.', 95, 14
  ),
  (
    'laser-a2-sb', 8, 'Laser A2 (Student''s Book + Workbook)', 'Laser A2 SB',
    'Laser', 'A2 (Pre-Intermediate)', 'coursebook', 'student_book',
    'catalog-books/laser-a2-sb.pdf', 'laser-a2-wb', 'catalog-books/laser-a2-wb.pdf', 0, '#4F46E5',
    'Asosiy kurs darsligi (SB + bog''langan WB) · 14 ta Unit, 7 ta Revision va Final Check.', 131, 14
  ),
  (
    'laser-a2-wb', 9, 'Laser A2 (Workbook)', 'Laser A2 WB',
    'Laser', 'A2 (Pre-Intermediate)', 'workbook', 'workbook',
    'catalog-books/laser-a2-wb.pdf', 'laser-a2-sb', 'catalog-books/laser-a2-sb.pdf', 0, '#6366F1',
    'Laser A2 ish daftari (Workbook) · 14 ta Unit mashqlari, Check your progress va Final Test.', 95, 14
  ),
  (
    'golitsinskiy-7th', 10, 'Yu. Golitsinskiy — Grammatika: Sbornik uprajneniy (7-nashr)', 'Golitsinskiy (7-nashr)',
    'Golitsinskiy', 'A1–B2 (Mashqlar to''plami)', 'practice', 'grammar_book',
    'catalog-books/golitsinskiy-7th.pdf', NULL, NULL, 0, '#7C3AED',
    'Klassik grammatika mashqlar to''plami · 17 ta Bo''lim (567 ta mashq) va nazorat testlari.', 455, 17
  )
ON CONFLICT (slug) DO UPDATE SET
  order_index = EXCLUDED.order_index,
  title = EXCLUDED.title,
  short_title = EXCLUDED.short_title,
  series = EXCLUDED.series,
  level = EXCLUDED.level,
  category = EXCLUDED.category,
  book_role = EXCLUDED.book_role,
  r2_key = EXCLUDED.r2_key,
  paired_slug = EXCLUDED.paired_slug,
  paired_r2_key = EXCLUDED.paired_r2_key,
  cover_accent = EXCLUDED.cover_accent,
  description_uz = EXCLUDED.description_uz,
  total_printed_pages = EXCLUDED.total_printed_pages,
  total_units = EXCLUDED.total_units,
  updated_at = NOW();
