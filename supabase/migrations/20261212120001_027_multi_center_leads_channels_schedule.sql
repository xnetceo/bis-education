-- ============================================================================
-- Migration 027: Multi-Center Lead Channels, Leads Inbox, Call Logs & Schedule Capacity
-- Idempotent for both Supabase and self-hosted PostgreSQL
-- ============================================================================

-- 1) Connected acquisition channels per learning center / branch
CREATE TABLE IF NOT EXISTS public.lead_channels (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_name TEXT NOT NULL DEFAULT 'Asosiy filial',
  channel_type VARCHAR(32) NOT NULL CHECK (channel_type IN ('instagram_ads', 'instagram_dm', 'telegram_bot', 'website')),
  display_name TEXT NOT NULL DEFAULT '',
  external_page_id TEXT DEFAULT '',
  access_token TEXT DEFAULT '',
  webhook_key TEXT NOT NULL UNIQUE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  last_event_at TIMESTAMPTZ,
  created_by UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2) Multi-center Leads Inbox table
CREATE TABLE IF NOT EXISTS public.leads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_name TEXT NOT NULL DEFAULT 'Asosiy filial',
  channel_id UUID REFERENCES public.lead_channels(id) ON DELETE SET NULL,
  full_name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  phone_normalized TEXT NOT NULL DEFAULT '',
  username TEXT DEFAULT '',
  external_user_id TEXT DEFAULT '',
  external_lead_id TEXT DEFAULT '',
  source VARCHAR(32) NOT NULL DEFAULT 'phone' CHECK (source IN ('instagram', 'telegram', 'website', 'phone', 'walk_in')),
  source_detail TEXT DEFAULT '',
  interested_course TEXT DEFAULT '',
  preferred_time TEXT DEFAULT '',
  stage VARCHAR(32) NOT NULL DEFAULT 'new' CHECK (stage IN ('new', 'callback', 'trial', 'enrolled', 'lost')),
  assigned_to UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
  trial_lesson_id UUID,
  converted_student_id UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
  last_answer TEXT DEFAULT '',
  last_outcome VARCHAR(32) DEFAULT '' CHECK (last_outcome IN ('', 'answered', 'no_answer', 'busy', 'thinking', 'trial_agreed', 'declined')),
  next_call_at TIMESTAMPTZ,
  call_count INT NOT NULL DEFAULT 0,
  first_called_at TIMESTAMPTZ,
  last_called_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3) Chronological call answers, incoming messages, and stage transition history
CREATE TABLE IF NOT EXISTS public.lead_call_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id UUID NOT NULL REFERENCES public.leads(id) ON DELETE CASCADE,
  actor_user_id UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
  actor_name TEXT DEFAULT '',
  entry_type VARCHAR(24) NOT NULL DEFAULT 'call' CHECK (entry_type IN ('call', 'incoming_message', 'stage_change', 'trial_booked', 'enrolled', 'note')),
  outcome VARCHAR(32) DEFAULT '' CHECK (outcome IN ('', 'answered', 'no_answer', 'busy', 'thinking', 'trial_agreed', 'declined')),
  answer_text TEXT NOT NULL DEFAULT '',
  next_call_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4) Group room/class capacity column & branch_name on users (safe if already present)
ALTER TABLE public.groups
  ADD COLUMN IF NOT EXISTS max_capacity INT DEFAULT 14;

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS branch_name TEXT NOT NULL DEFAULT 'Asosiy filial';

-- 5) Performance indexes
CREATE INDEX IF NOT EXISTS idx_lead_channels_branch ON public.lead_channels (branch_name, is_active);
CREATE INDEX IF NOT EXISTS idx_lead_channels_page_id ON public.lead_channels (external_page_id) WHERE external_page_id <> '';
CREATE INDEX IF NOT EXISTS idx_lead_channels_webhook_key ON public.lead_channels (webhook_key);

CREATE INDEX IF NOT EXISTS idx_leads_branch_stage ON public.leads (branch_name, stage, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_leads_source ON public.leads (branch_name, source, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_leads_phone_norm ON public.leads (branch_name, phone_normalized) WHERE phone_normalized <> '';
CREATE INDEX IF NOT EXISTS idx_leads_external_lead ON public.leads (external_lead_id) WHERE external_lead_id <> '';
CREATE INDEX IF NOT EXISTS idx_leads_external_user ON public.leads (branch_name, external_user_id) WHERE external_user_id <> '';
CREATE INDEX IF NOT EXISTS idx_leads_next_call ON public.leads (branch_name, next_call_at) WHERE next_call_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_lead_call_logs_lead ON public.lead_call_logs (lead_id, created_at DESC);

-- 6) Row Level Security & Reception/Admin Policies
ALTER TABLE public.lead_channels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lead_call_logs ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'private' AND p.proname = 'is_bis_reception_or_admin'
  ) THEN
    DROP POLICY IF EXISTS lead_channels_reception_all ON public.lead_channels;
    CREATE POLICY lead_channels_reception_all
      ON public.lead_channels
      FOR ALL
      USING (private.is_bis_reception_or_admin())
      WITH CHECK (private.is_bis_reception_or_admin());

    DROP POLICY IF EXISTS leads_reception_all ON public.leads;
    CREATE POLICY leads_reception_all
      ON public.leads
      FOR ALL
      USING (private.is_bis_reception_or_admin())
      WITH CHECK (private.is_bis_reception_or_admin());

    DROP POLICY IF EXISTS lead_call_logs_reception_all ON public.lead_call_logs;
    CREATE POLICY lead_call_logs_reception_all
      ON public.lead_call_logs
      FOR ALL
      USING (private.is_bis_reception_or_admin())
      WITH CHECK (private.is_bis_reception_or_admin());
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
