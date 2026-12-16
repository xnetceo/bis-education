-- Migration 029: Real-Time Battle Rooms, Participants, and Official Blue Certificates
-- Strictly idempotent for Supabase & Self-Hosted PostgreSQL

BEGIN;

-- 1. Battle Rooms
CREATE TABLE IF NOT EXISTS public.battle_rooms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  mode VARCHAR(20) NOT NULL DEFAULT 'ai' CHECK (mode IN ('p2p', 'group', 'ai')),
  lobby_type VARCHAR(24) NOT NULL DEFAULT 'mixed' CHECK (lobby_type IN ('grammar', 'vocabulary', 'mixed')),
  group_id UUID,
  host_student_id UUID NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'active', 'finished', 'cancelled')),
  question_timer_sec INT NOT NULL DEFAULT 10,
  common_units_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  questions_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  winner_student_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  started_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_battle_rooms_status_created ON public.battle_rooms (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_battle_rooms_group_status ON public.battle_rooms (group_id, status);
CREATE INDEX IF NOT EXISTS idx_battle_rooms_host ON public.battle_rooms (host_student_id, created_at DESC);

-- 2. Battle Participants
CREATE TABLE IF NOT EXISTS public.battle_participants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID NOT NULL REFERENCES public.battle_rooms(id) ON DELETE CASCADE,
  student_id UUID,
  display_name TEXT NOT NULL DEFAULT 'O''quvchi',
  is_ai BOOLEAN NOT NULL DEFAULT FALSE,
  is_ready BOOLEAN NOT NULL DEFAULT FALSE,
  score INT NOT NULL DEFAULT 0,
  correct_count INT NOT NULL DEFAULT 0,
  wrong_count INT NOT NULL DEFAULT 0,
  total_time_ms INT NOT NULL DEFAULT 0,
  answers_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  coins_awarded INT NOT NULL DEFAULT 0,
  rank_position INT,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_battle_participants_room ON public.battle_participants (room_id, joined_at ASC);
CREATE INDEX IF NOT EXISTS idx_battle_participants_student ON public.battle_participants (student_id, joined_at DESC);

-- 3. Official Blue Certificates
CREATE TABLE IF NOT EXISTS public.student_certificates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL,
  level_name VARCHAR(60) NOT NULL CHECK (
    level_name IN (
      'Beginner',
      'Elementary',
      'Pre-Intermediate',
      'Intermediate',
      'Upper-Intermediate',
      'IELTS'
    )
  ),
  score_pct INT NOT NULL DEFAULT 0 CHECK (score_pct >= 0 AND score_pct <= 100),
  certificate_code VARCHAR(40) NOT NULL UNIQUE,
  teacher_name TEXT NOT NULL DEFAULT 'Blue Academic Board',
  center_name TEXT NOT NULL DEFAULT 'Blue',
  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_student_certificates_student_level
  ON public.student_certificates (student_id, level_name);
CREATE INDEX IF NOT EXISTS idx_student_certificates_student
  ON public.student_certificates (student_id, issued_at DESC);

-- 4. Row-Level Security (RLS)
ALTER TABLE public.battle_rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.battle_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_certificates ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'battle_rooms' AND policyname = 'battle_rooms_service_all'
  ) THEN
    CREATE POLICY battle_rooms_service_all ON public.battle_rooms
      FOR ALL USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'battle_rooms' AND policyname = 'battle_rooms_authenticated_read'
  ) THEN
    CREATE POLICY battle_rooms_authenticated_read ON public.battle_rooms
      FOR SELECT TO authenticated USING (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'battle_participants' AND policyname = 'battle_participants_service_all'
  ) THEN
    CREATE POLICY battle_participants_service_all ON public.battle_participants
      FOR ALL USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'battle_participants' AND policyname = 'battle_participants_authenticated_read'
  ) THEN
    CREATE POLICY battle_participants_authenticated_read ON public.battle_participants
      FOR SELECT TO authenticated USING (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'student_certificates' AND policyname = 'student_certificates_service_all'
  ) THEN
    CREATE POLICY student_certificates_service_all ON public.student_certificates
      FOR ALL USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'student_certificates' AND policyname = 'student_certificates_own_read'
  ) THEN
    CREATE POLICY student_certificates_own_read ON public.student_certificates
      FOR SELECT TO authenticated USING (student_id = auth.uid());
  END IF;
END $$;

COMMIT;

NOTIFY pgrst, 'reload schema';
