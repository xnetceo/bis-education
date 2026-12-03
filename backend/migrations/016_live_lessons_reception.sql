-- Migration 016: Live Lesson Countdown Sessions & Reception Attendance Alerts
-- Strictly RLS-protected per teacher/reception role.

-- 1. Reception Attendance Alerts (auto-created when AI or teacher marks absent / excused)
CREATE TABLE IF NOT EXISTS public.reception_alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id uuid NOT NULL,
  group_id text NOT NULL,
  group_name text NOT NULL DEFAULT '',
  student_id text,
  student_name text NOT NULL,
  attendance_status text NOT NULL CHECK (attendance_status IN ('absent', 'excused')),
  reason text NOT NULL DEFAULT '',
  lesson_date date NOT NULL DEFAULT CURRENT_DATE,
  is_resolved boolean NOT NULL DEFAULT false,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_reception_alerts_teacher_date
  ON public.reception_alerts (teacher_id, lesson_date DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_reception_alerts_unresolved
  ON public.reception_alerts (is_resolved, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_reception_alerts_group_date
  ON public.reception_alerts (group_id, lesson_date DESC);

ALTER TABLE public.reception_alerts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS reception_alerts_teacher_select ON public.reception_alerts;
CREATE POLICY reception_alerts_teacher_select
  ON public.reception_alerts
  FOR SELECT
  USING (
    auth.uid() = teacher_id
    OR EXISTS (
      SELECT 1 FROM public.users u
      WHERE u.user_id = auth.uid()
        AND u.role IN ('reception', 'admin', 'director', 'super_admin')
    )
  );

DROP POLICY IF EXISTS reception_alerts_teacher_insert ON public.reception_alerts;
CREATE POLICY reception_alerts_teacher_insert
  ON public.reception_alerts
  FOR INSERT
  WITH CHECK (
    auth.uid() = teacher_id
    OR EXISTS (
      SELECT 1 FROM public.users u
      WHERE u.user_id = auth.uid()
        AND u.role IN ('reception', 'admin', 'director', 'super_admin')
    )
  );

DROP POLICY IF EXISTS reception_alerts_reception_update ON public.reception_alerts;
CREATE POLICY reception_alerts_reception_update
  ON public.reception_alerts
  FOR UPDATE
  USING (
    auth.uid() = teacher_id
    OR EXISTS (
      SELECT 1 FROM public.users u
      WHERE u.user_id = auth.uid()
        AND u.role IN ('reception', 'admin', 'director', 'super_admin')
    )
  );

-- 2. Live Lesson Timer Sessions (90 min for 3-days-weekly, 60 min for daily groups)
CREATE TABLE IF NOT EXISTS public.live_lesson_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id uuid NOT NULL,
  group_id text NOT NULL,
  group_name text NOT NULL DEFAULT '',
  schedule_type text NOT NULL CHECK (schedule_type IN ('3_days_weekly', 'daily')),
  duration_minutes integer NOT NULL CHECK (duration_minutes IN (60, 90)),
  started_at timestamptz NOT NULL DEFAULT now(),
  ends_at timestamptz NOT NULL,
  ended_at timestamptz,
  status text NOT NULL DEFAULT 'live' CHECK (status IN ('live', 'completed')),
  end_notified boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_live_lesson_sessions_teacher_status
  ON public.live_lesson_sessions (teacher_id, status, started_at DESC);

CREATE INDEX IF NOT EXISTS idx_live_lesson_sessions_group_status
  ON public.live_lesson_sessions (group_id, status);

ALTER TABLE public.live_lesson_sessions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS live_lesson_sessions_teacher_all ON public.live_lesson_sessions;
CREATE POLICY live_lesson_sessions_teacher_all
  ON public.live_lesson_sessions
  FOR ALL
  USING (auth.uid() = teacher_id)
  WITH CHECK (auth.uid() = teacher_id);
