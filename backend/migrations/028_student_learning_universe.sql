-- ============================================================================
-- Migration 028: Student Learning Universe, Media Lab, Activity Audit,
--                Economy/Shop, Center Events/Stories & Referrals
-- Safe & idempotent: uses IF NOT EXISTS, indexes, strict RLS, schema reload.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Extend users with crystals, stars, and unique referral code
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS total_crystals INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS total_stars INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS referral_code VARCHAR(32);

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_referral_code_unique
  ON public.users (referral_code)
  WHERE referral_code IS NOT NULL AND referral_code <> '';

-- Ensure group_enrollments has red-list columns (idempotent with 026)
ALTER TABLE public.group_enrollments
  ADD COLUMN IF NOT EXISTS is_red_list BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS red_list_reason TEXT NOT NULL DEFAULT '';

-- 2. Sequential Unit Progress per Student + Book
CREATE TABLE IF NOT EXISTS public.student_unit_progress (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
  group_id UUID REFERENCES public.groups(group_id) ON DELETE SET NULL,
  book_id UUID NOT NULL,
  unit_number INT NOT NULL CHECK (unit_number >= 1),
  progress_pct INT NOT NULL DEFAULT 0 CHECK (progress_pct >= 0 AND progress_pct <= 100),
  status VARCHAR(24) NOT NULL DEFAULT 'locked' CHECK (status IN ('locked', 'current', 'completed')),
  exercises_completed INT NOT NULL DEFAULT 0,
  exercises_total INT NOT NULL DEFAULT 30,
  exam_score_pct INT,
  exam_passed BOOLEAN NOT NULL DEFAULT FALSE,
  crystals_earned INT NOT NULL DEFAULT 0,
  coins_earned INT NOT NULL DEFAULT 0,
  completed_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (student_id, book_id, unit_number)
);

CREATE INDEX IF NOT EXISTS idx_student_unit_progress_student_book
  ON public.student_unit_progress (student_id, book_id, unit_number ASC);
CREATE INDEX IF NOT EXISTS idx_student_unit_progress_group
  ON public.student_unit_progress (group_id, status);

-- 3. Unified Student Activity Audit Logs (100% teacher-visible audit trail)
CREATE TABLE IF NOT EXISTS public.student_activity_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
  group_id UUID REFERENCES public.groups(group_id) ON DELETE SET NULL,
  activity_type VARCHAR(48) NOT NULL,
  ref_id TEXT NOT NULL DEFAULT '',
  title VARCHAR(240) NOT NULL DEFAULT '',
  score_pct INT,
  accuracy_pct INT,
  time_spent_sec INT NOT NULL DEFAULT 0,
  coins_delta INT NOT NULL DEFAULT 0,
  crystals_delta INT NOT NULL DEFAULT 0,
  details_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_student_activity_logs_student_created
  ON public.student_activity_logs (student_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_student_activity_logs_group_type
  ON public.student_activity_logs (group_id, activity_type, created_at DESC);

-- 4. Anti-Cheat Spaced Repetition Vocabulary Mastery (SRS boxes 0..4)
CREATE TABLE IF NOT EXISTS public.student_vocab_mastery (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
  book_id UUID NOT NULL,
  unit_number INT NOT NULL DEFAULT 1 CHECK (unit_number >= 1),
  word VARCHAR(160) NOT NULL,
  translation_uz VARCHAR(240) NOT NULL DEFAULT '',
  srs_box INT NOT NULL DEFAULT 0 CHECK (srs_box >= 0 AND srs_box <= 4),
  correct_streak INT NOT NULL DEFAULT 0,
  wrong_count INT NOT NULL DEFAULT 0,
  last_mode VARCHAR(32) NOT NULL DEFAULT '',
  next_review_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (student_id, book_id, unit_number, word)
);

CREATE INDEX IF NOT EXISTS idx_student_vocab_mastery_due
  ON public.student_vocab_mastery (student_id, next_review_at ASC);
CREATE INDEX IF NOT EXISTS idx_student_vocab_mastery_book_unit
  ON public.student_vocab_mastery (student_id, book_id, unit_number);

-- 5. Media Lab Items (Movie Listening, Book Reading, Extra Mandatory Lessons)
CREATE TABLE IF NOT EXISTS public.learning_media_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_name VARCHAR(120) NOT NULL DEFAULT '',
  group_id UUID REFERENCES public.groups(group_id) ON DELETE SET NULL,
  book_id UUID,
  unit_number INT,
  media_type VARCHAR(32) NOT NULL CHECK (media_type IN ('movie_listening', 'book_reading', 'audio_story', 'extra_lesson')),
  title VARCHAR(240) NOT NULL,
  level VARCHAR(48) NOT NULL DEFAULT 'Pre-Intermediate',
  storage_path TEXT NOT NULL DEFAULT '',
  media_url TEXT NOT NULL DEFAULT '',
  thumbnail_url TEXT NOT NULL DEFAULT '',
  segments_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_mandatory BOOLEAN NOT NULL DEFAULT FALSE,
  due_at TIMESTAMPTZ,
  created_by UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_learning_media_items_group_type
  ON public.learning_media_items (group_id, media_type, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_learning_media_items_mandatory_due
  ON public.learning_media_items (is_mandatory, due_at)
  WHERE is_mandatory = TRUE;

-- 6. Student Media Progress (Sequential Segment Unlock & Reading Summary)
CREATE TABLE IF NOT EXISTS public.student_media_progress (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
  media_id UUID NOT NULL REFERENCES public.learning_media_items(id) ON DELETE CASCADE,
  unlocked_segment_index INT NOT NULL DEFAULT 0,
  completed_segments INT NOT NULL DEFAULT 0,
  total_segments INT NOT NULL DEFAULT 0,
  score_pct INT NOT NULL DEFAULT 0,
  summary_text TEXT NOT NULL DEFAULT '',
  is_completed BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (student_id, media_id)
);

CREATE INDEX IF NOT EXISTS idx_student_media_progress_student
  ON public.student_media_progress (student_id, is_completed);

-- 7. Student Shop Catalog & Redemption Orders
CREATE TABLE IF NOT EXISTS public.shop_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_name VARCHAR(120) NOT NULL DEFAULT '',
  title VARCHAR(200) NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category VARCHAR(64) NOT NULL DEFAULT 'merch',
  price_coins INT NOT NULL CHECK (price_coins > 0),
  stock_qty INT NOT NULL DEFAULT 0 CHECK (stock_qty >= 0),
  image_url TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_shop_items_active_price
  ON public.shop_items (is_active, price_coins ASC);

CREATE TABLE IF NOT EXISTS public.shop_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
  item_id UUID NOT NULL REFERENCES public.shop_items(id) ON DELETE RESTRICT,
  item_title VARCHAR(200) NOT NULL DEFAULT '',
  coins_spent INT NOT NULL CHECK (coins_spent > 0),
  status VARCHAR(32) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'delivered', 'cancelled')),
  reception_note TEXT NOT NULL DEFAULT '',
  handled_by UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_shop_orders_student_created
  ON public.shop_orders (student_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_shop_orders_status
  ON public.shop_orders (status, created_at DESC);

-- 8. Center Events, RSVPs, and Stories
CREATE TABLE IF NOT EXISTS public.center_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_name VARCHAR(120) NOT NULL DEFAULT '',
  title VARCHAR(220) NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  event_type VARCHAR(48) NOT NULL DEFAULT 'speaking_club',
  location VARCHAR(200) NOT NULL DEFAULT '',
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ,
  capacity INT NOT NULL DEFAULT 50,
  cover_url TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_center_events_starts_at
  ON public.center_events (is_active, starts_at ASC);

CREATE TABLE IF NOT EXISTS public.event_registrations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES public.center_events(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
  status VARCHAR(24) NOT NULL DEFAULT 'registered' CHECK (status IN ('registered', 'attended', 'cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (event_id, student_id)
);

CREATE INDEX IF NOT EXISTS idx_event_registrations_student
  ON public.event_registrations (student_id, status);

CREATE TABLE IF NOT EXISTS public.center_stories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_name VARCHAR(120) NOT NULL DEFAULT '',
  title VARCHAR(200) NOT NULL,
  caption TEXT NOT NULL DEFAULT '',
  media_url TEXT NOT NULL DEFAULT '',
  media_type VARCHAR(24) NOT NULL DEFAULT 'image' CHECK (media_type IN ('image', 'video')),
  cta_url TEXT NOT NULL DEFAULT '',
  expires_at TIMESTAMPTZ,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_center_stories_active
  ON public.center_stories (is_active, created_at DESC);

-- 9. Leads & Student Referrals
CREATE TABLE IF NOT EXISTS public.leads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name VARCHAR(200) NOT NULL,
  phone VARCHAR(48) NOT NULL,
  source VARCHAR(64) NOT NULL DEFAULT 'referral',
  referral_code VARCHAR(32) NOT NULL DEFAULT '',
  referrer_student_id UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
  note TEXT NOT NULL DEFAULT '',
  status VARCHAR(32) NOT NULL DEFAULT 'new',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Compatibility when public.leads already exists from migration 027
ALTER TABLE public.leads
  ADD COLUMN IF NOT EXISTS referral_code VARCHAR(32) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS referrer_student_id UUID REFERENCES public.users(user_id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_leads_referral_code
  ON public.leads (referral_code, created_at DESC);

CREATE TABLE IF NOT EXISTS public.student_referrals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  referrer_student_id UUID NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
  referral_code VARCHAR(32) NOT NULL,
  referred_name VARCHAR(200) NOT NULL,
  referred_phone VARCHAR(48) NOT NULL,
  lead_id UUID REFERENCES public.leads(id) ON DELETE SET NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'trial' CHECK (status IN ('trial', 'active', 'rejected')),
  bonus_coins INT NOT NULL DEFAULT 150,
  bonus_awarded BOOLEAN NOT NULL DEFAULT FALSE,
  converted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_student_referrals_referrer
  ON public.student_referrals (referrer_student_id, created_at DESC);

-- ============================================================================
-- Strict Row-Level Security (RLS) Policies
-- ============================================================================
ALTER TABLE public.student_unit_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_activity_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_vocab_mastery ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.learning_media_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_media_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shop_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shop_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.center_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_registrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.center_stories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_referrals ENABLE ROW LEVEL SECURITY;

-- student_unit_progress
DROP POLICY IF EXISTS sup_select_scoped ON public.student_unit_progress;
CREATE POLICY sup_select_scoped ON public.student_unit_progress
  FOR SELECT USING (
    student_id = private.current_bis_user_id()
    OR private.is_bis_reception_or_admin()
    OR (group_id IS NOT NULL AND private.is_bis_group_teacher(group_id))
  );

DROP POLICY IF EXISTS sup_write_own_or_admin ON public.student_unit_progress;
CREATE POLICY sup_write_own_or_admin ON public.student_unit_progress
  FOR ALL USING (
    student_id = private.current_bis_user_id()
    OR private.is_bis_reception_or_admin()
  )
  WITH CHECK (
    student_id = private.current_bis_user_id()
    OR private.is_bis_reception_or_admin()
  );

-- student_activity_logs
DROP POLICY IF EXISTS sal_select_scoped ON public.student_activity_logs;
CREATE POLICY sal_select_scoped ON public.student_activity_logs
  FOR SELECT USING (
    student_id = private.current_bis_user_id()
    OR private.is_bis_reception_or_admin()
    OR (group_id IS NOT NULL AND private.is_bis_group_teacher(group_id))
  );

DROP POLICY IF EXISTS sal_insert_own_or_staff ON public.student_activity_logs;
CREATE POLICY sal_insert_own_or_staff ON public.student_activity_logs
  FOR INSERT WITH CHECK (
    student_id = private.current_bis_user_id()
    OR private.is_bis_reception_or_admin()
    OR (group_id IS NOT NULL AND private.is_bis_group_teacher(group_id))
  );

-- student_vocab_mastery
DROP POLICY IF EXISTS svm_select_scoped ON public.student_vocab_mastery;
CREATE POLICY svm_select_scoped ON public.student_vocab_mastery
  FOR SELECT USING (
    student_id = private.current_bis_user_id()
    OR private.is_bis_reception_or_admin()
  );

DROP POLICY IF EXISTS svm_write_own_or_admin ON public.student_vocab_mastery;
CREATE POLICY svm_write_own_or_admin ON public.student_vocab_mastery
  FOR ALL USING (
    student_id = private.current_bis_user_id()
    OR private.is_bis_reception_or_admin()
  )
  WITH CHECK (
    student_id = private.current_bis_user_id()
    OR private.is_bis_reception_or_admin()
  );

-- learning_media_items
DROP POLICY IF EXISTS lmi_select_scoped ON public.learning_media_items;
CREATE POLICY lmi_select_scoped ON public.learning_media_items
  FOR SELECT USING (
    group_id IS NULL
    OR private.is_bis_group_member(group_id)
    OR private.is_bis_group_teacher(group_id)
    OR private.is_bis_reception_or_admin()
  );

DROP POLICY IF EXISTS lmi_write_teacher_or_admin ON public.learning_media_items;
CREATE POLICY lmi_write_teacher_or_admin ON public.learning_media_items
  FOR ALL USING (
    created_by = private.current_bis_user_id()
    OR private.is_bis_reception_or_admin()
    OR (group_id IS NOT NULL AND private.is_bis_group_teacher(group_id))
  )
  WITH CHECK (
    private.is_bis_reception_or_admin()
    OR (group_id IS NOT NULL AND private.is_bis_group_teacher(group_id))
    OR created_by = private.current_bis_user_id()
  );

-- student_media_progress
DROP POLICY IF EXISTS smp_select_scoped ON public.student_media_progress;
CREATE POLICY smp_select_scoped ON public.student_media_progress
  FOR SELECT USING (
    student_id = private.current_bis_user_id()
    OR private.is_bis_reception_or_admin()
  );

DROP POLICY IF EXISTS smp_write_own_or_admin ON public.student_media_progress;
CREATE POLICY smp_write_own_or_admin ON public.student_media_progress
  FOR ALL USING (
    student_id = private.current_bis_user_id()
    OR private.is_bis_reception_or_admin()
  )
  WITH CHECK (
    student_id = private.current_bis_user_id()
    OR private.is_bis_reception_or_admin()
  );

-- shop_items (readable by authenticated users; managed by reception/admin)
DROP POLICY IF EXISTS shop_items_select_auth ON public.shop_items;
CREATE POLICY shop_items_select_auth ON public.shop_items
  FOR SELECT USING (private.current_bis_user_id() IS NOT NULL);

DROP POLICY IF EXISTS shop_items_manage_reception ON public.shop_items;
CREATE POLICY shop_items_manage_reception ON public.shop_items
  FOR ALL USING (private.is_bis_reception_or_admin())
  WITH CHECK (private.is_bis_reception_or_admin());

-- shop_orders
DROP POLICY IF EXISTS shop_orders_select_scoped ON public.shop_orders;
CREATE POLICY shop_orders_select_scoped ON public.shop_orders
  FOR SELECT USING (
    student_id = private.current_bis_user_id()
    OR private.is_bis_reception_or_admin()
  );

DROP POLICY IF EXISTS shop_orders_insert_own ON public.shop_orders;
CREATE POLICY shop_orders_insert_own ON public.shop_orders
  FOR INSERT WITH CHECK (
    student_id = private.current_bis_user_id()
    OR private.is_bis_reception_or_admin()
  );

DROP POLICY IF EXISTS shop_orders_update_reception ON public.shop_orders;
CREATE POLICY shop_orders_update_reception ON public.shop_orders
  FOR UPDATE USING (private.is_bis_reception_or_admin())
  WITH CHECK (private.is_bis_reception_or_admin());

-- center_events & center_stories
DROP POLICY IF EXISTS center_events_select_auth ON public.center_events;
CREATE POLICY center_events_select_auth ON public.center_events
  FOR SELECT USING (private.current_bis_user_id() IS NOT NULL);

DROP POLICY IF EXISTS center_events_manage_reception ON public.center_events;
CREATE POLICY center_events_manage_reception ON public.center_events
  FOR ALL USING (private.is_bis_reception_or_admin())
  WITH CHECK (private.is_bis_reception_or_admin());

DROP POLICY IF EXISTS event_registrations_own_or_reception ON public.event_registrations;
CREATE POLICY event_registrations_own_or_reception ON public.event_registrations
  FOR ALL USING (
    student_id = private.current_bis_user_id()
    OR private.is_bis_reception_or_admin()
  )
  WITH CHECK (
    student_id = private.current_bis_user_id()
    OR private.is_bis_reception_or_admin()
  );

DROP POLICY IF EXISTS center_stories_select_auth ON public.center_stories;
CREATE POLICY center_stories_select_auth ON public.center_stories
  FOR SELECT USING (private.current_bis_user_id() IS NOT NULL);

DROP POLICY IF EXISTS center_stories_manage_reception ON public.center_stories;
CREATE POLICY center_stories_manage_reception ON public.center_stories
  FOR ALL USING (private.is_bis_reception_or_admin())
  WITH CHECK (private.is_bis_reception_or_admin());

-- leads (reception/admin only)
DROP POLICY IF EXISTS leads_reception_only ON public.leads;
CREATE POLICY leads_reception_only ON public.leads
  FOR ALL USING (private.is_bis_reception_or_admin())
  WITH CHECK (private.is_bis_reception_or_admin());

-- student_referrals
DROP POLICY IF EXISTS student_referrals_select_scoped ON public.student_referrals;
CREATE POLICY student_referrals_select_scoped ON public.student_referrals
  FOR SELECT USING (
    referrer_student_id = private.current_bis_user_id()
    OR private.is_bis_reception_or_admin()
  );

DROP POLICY IF EXISTS student_referrals_manage_reception ON public.student_referrals;
CREATE POLICY student_referrals_manage_reception ON public.student_referrals
  FOR ALL USING (private.is_bis_reception_or_admin())
  WITH CHECK (private.is_bis_reception_or_admin());

NOTIFY pgrst, 'reload schema';
