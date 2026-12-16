-- Migration 027: Monthly Center Coins Motivation Budget, Group Max Capacity,
-- Library Book Category Separation (Coursebook vs Library), and Teacher Payout Transfers.

-- 1) Groups max capacity (default 15 students per group)
ALTER TABLE public.groups
  ADD COLUMN IF NOT EXISTS max_students INT NOT NULL DEFAULT 15;

-- 2) Library book category: 'coursebook' (Ustoz dars kitoblari) vs 'library' (Qo'shimcha kutubxona)
ALTER TABLE public.library_books
  ADD COLUMN IF NOT EXISTS book_category VARCHAR(32) NOT NULL DEFAULT 'coursebook';

-- 3) Monthly Center Coin Budget (e.g. 1000 coins/month split across teachers by active student count)
CREATE TABLE IF NOT EXISTS public.center_coin_budgets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  budget_month VARCHAR(7) NOT NULL UNIQUE,
  total_coins INT NOT NULL DEFAULT 1000,
  updated_by UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4) Per-teacher monthly coin allocations (auto proportional or manual override)
CREATE TABLE IF NOT EXISTS public.teacher_coin_allocations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  budget_month VARCHAR(7) NOT NULL,
  teacher_id UUID NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
  allocated_coins INT NOT NULL DEFAULT 0,
  is_manual_override BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(budget_month, teacher_id)
);

CREATE INDEX IF NOT EXISTS idx_teacher_coin_alloc_month
  ON public.teacher_coin_allocations(budget_month, teacher_id);

-- 5) Student motivation coin ledger (awarded by teachers/reception after lessons or redeemed for rewards)
CREATE TABLE IF NOT EXISTS public.student_coin_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
  teacher_id UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
  group_id UUID REFERENCES public.groups(group_id) ON DELETE SET NULL,
  budget_month VARCHAR(7) NOT NULL,
  delta_coins INT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_student_coin_ledger_month_student
  ON public.student_coin_ledger(budget_month, student_id);
CREATE INDEX IF NOT EXISTS idx_student_coin_ledger_month_teacher
  ON public.student_coin_ledger(budget_month, teacher_id);

-- 6) Teacher salary payout transfer records (linked to teacher's saved payout card)
CREATE TABLE IF NOT EXISTS public.teacher_payout_transfers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id UUID NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
  billing_month VARCHAR(7) NOT NULL,
  amount_uzs BIGINT NOT NULL,
  payout_card_number VARCHAR(64) NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  paid_by UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_teacher_payout_transfers_month
  ON public.teacher_payout_transfers(billing_month, teacher_id);

-- RLS Policies (idempotent)
ALTER TABLE public.center_coin_budgets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teacher_coin_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_coin_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teacher_payout_transfers ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'center_coin_budgets' AND policyname = 'service_role_all_center_coin_budgets'
  ) THEN
    CREATE POLICY service_role_all_center_coin_budgets ON public.center_coin_budgets FOR ALL USING (true) WITH CHECK (true);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'teacher_coin_allocations' AND policyname = 'service_role_all_teacher_coin_allocations'
  ) THEN
    CREATE POLICY service_role_all_teacher_coin_allocations ON public.teacher_coin_allocations FOR ALL USING (true) WITH CHECK (true);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'student_coin_ledger' AND policyname = 'service_role_all_student_coin_ledger'
  ) THEN
    CREATE POLICY service_role_all_student_coin_ledger ON public.student_coin_ledger FOR ALL USING (true) WITH CHECK (true);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'teacher_payout_transfers' AND policyname = 'service_role_all_teacher_payout_transfers'
  ) THEN
    CREATE POLICY service_role_all_teacher_payout_transfers ON public.teacher_payout_transfers FOR ALL USING (true) WITH CHECK (true);
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
