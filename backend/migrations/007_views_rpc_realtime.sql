-- ============================================================================
-- BIS TEACHER PLATFORM — MIGRATION 007
-- PostgreSQL Views + Atomic Tuition Payment RPC + Supabase Realtime Publication
-- 100% Idempotent (safe to run multiple times in Supabase SQL Editor)
-- ============================================================================

-- 1. VIEW: v_reception_monthly_debtors
-- Reception & Teacher debt monitoring view (monthly debtors per group)
CREATE OR REPLACE VIEW public.v_reception_monthly_debtors AS
SELECT
  ge.enrollment_id,
  ge.student_id,
  u.display_code AS student_code,
  u.full_name AS student_name,
  u.phone AS student_phone,
  ge.group_id,
  g.group_code,
  g.branch_id,
  g.main_teacher_id,
  t.full_name AS teacher_name,
  ge.payment_status,
  ge.debt_amount_som,
  ge.paid_until_date,
  ge.last_payment_date,
  ge.remaining_paid_lessons,
  ge.monthly_lessons_quota,
  g.monthly_price_som,
  spc.parent_full_name,
  spc.parent_phone,
  spc.parent_telegram
FROM public.group_enrollments ge
JOIN public.users u ON u.user_id = ge.student_id
JOIN public.groups g ON g.group_id = ge.group_id
LEFT JOIN public.users t ON t.user_id = g.main_teacher_id
LEFT JOIN LATERAL (
  SELECT parent_full_name, parent_phone, parent_telegram
  FROM public.student_parent_contacts
  WHERE student_id = ge.student_id
  ORDER BY is_primary DESC, created_at ASC
  LIMIT 1
) spc ON TRUE
WHERE ge.status = 'active'
  AND (
    ge.payment_status IN ('overdue_locked', 'unpaid', 'partial')
    OR COALESCE(ge.debt_amount_som, 0) > 0
    OR COALESCE(ge.remaining_paid_lessons, 0) <= 0
  );

-- 2. VIEW: v_student_profile_360
-- Unified 360-degree student card (profile, enrollment, parent, coins, online status, latest payment)
CREATE OR REPLACE VIEW public.v_student_profile_360 AS
SELECT
  u.user_id AS student_id,
  u.display_code AS student_code,
  u.full_name,
  u.phone,
  u.avatar_gcs_url,
  u.total_coins,
  u.total_xp,
  u.branch_id,
  ge.enrollment_id,
  ge.group_id,
  g.group_code,
  g.level AS group_level,
  g.main_teacher_id,
  ge.status AS enrollment_status,
  ge.status_tag,
  ge.payment_status,
  ge.debt_amount_som,
  ge.paid_until_date,
  ge.remaining_paid_lessons,
  ge.monthly_lessons_quota,
  ge.rolling_rating_pct,
  ge.is_xavf_flagged,
  ge.is_nazorat_flagged,
  ge.main_weak_topic,
  COALESCE(uos.is_online, FALSE) AS is_online,
  uos.last_seen_at,
  (
    SELECT COUNT(*)::int
    FROM public.student_tuition_payments p
    WHERE p.student_id = u.user_id AND p.payment_status = 'paid'
  ) AS total_payments_count,
  (
    SELECT COALESCE(SUM(p.paid_amount_som), 0)::bigint
    FROM public.student_tuition_payments p
    WHERE p.student_id = u.user_id AND p.payment_status = 'paid'
  ) AS lifetime_paid_som
FROM public.users u
LEFT JOIN public.group_enrollments ge ON ge.student_id = u.user_id AND ge.status = 'active'
LEFT JOIN public.groups g ON g.group_id = ge.group_id
LEFT JOIN public.user_online_status uos ON uos.user_id = u.user_id
WHERE u.role = 'student'
  AND u.archived_at IS NULL;

-- 3. VIEW: v_group_metrics
-- Live group-level KPI, student counts, payment coverage, and current curriculum summary
CREATE OR REPLACE VIEW public.v_group_metrics AS
SELECT
  g.group_id,
  g.group_code,
  g.branch_id,
  g.direction,
  g.level,
  g.main_teacher_id,
  t.full_name AS main_teacher_name,
  g.room_number,
  g.schedule_type,
  g.lesson_start_time,
  g.lesson_end_time,
  g.lesson_duration_min,
  g.monthly_price_som,
  COALESCE(g.teacher_share_pct, t.base_salary_share_pct, 50) AS effective_share_pct,
  g.current_unit_code,
  g.current_unit_title,
  g.is_live_now,
  g.is_pinned,
  g.is_active,
  COUNT(ge.enrollment_id) FILTER (WHERE ge.status = 'active')::int AS active_students_count,
  COUNT(ge.enrollment_id) FILTER (WHERE ge.status = 'active' AND ge.payment_status = 'paid')::int AS paid_students_count,
  COUNT(ge.enrollment_id) FILTER (WHERE ge.status = 'active' AND ge.payment_status <> 'paid')::int AS unpaid_students_count,
  COUNT(ge.enrollment_id) FILTER (WHERE ge.status = 'active' AND ge.is_xavf_flagged = TRUE)::int AS risk_students_count,
  COALESCE(ROUND(AVG(ge.rolling_rating_pct) FILTER (WHERE ge.status = 'active'), 1), 0) AS avg_rating_pct,
  COALESCE(SUM(ge.debt_amount_som) FILTER (WHERE ge.status = 'active'), 0)::bigint AS total_debt_som
FROM public.groups g
LEFT JOIN public.users t ON t.user_id = g.main_teacher_id
LEFT JOIN public.group_enrollments ge ON ge.group_id = g.group_id
WHERE g.archived_at IS NULL
GROUP BY g.group_id, t.full_name, t.base_salary_share_pct;

-- 4. ATOMIC RPC FUNCTION: fn_record_tuition_payment
-- Atomically inserts student_tuition_payments, updates group_enrollments, and recalculates teacher_monthly_payouts
CREATE OR REPLACE FUNCTION public.fn_record_tuition_payment(
  p_student_id UUID,
  p_group_id UUID,
  p_recorded_by_user_id UUID,
  p_paid_amount_som BIGINT,
  p_expected_amount_som BIGINT DEFAULT NULL,
  p_discount_pct NUMERIC DEFAULT 0,
  p_payment_method TEXT DEFAULT 'card',
  p_billing_month TEXT DEFAULT TO_CHAR(CURRENT_DATE, 'YYYY-MM'),
  p_coverage_start_date DATE DEFAULT CURRENT_DATE,
  p_coverage_end_date DATE DEFAULT (CURRENT_DATE + INTERVAL '30 days')::DATE,
  p_receipt_note TEXT DEFAULT 'Oylik to''lov',
  p_recorded_by_role TEXT DEFAULT 'main_teacher',
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_enrollment RECORD;
  v_group RECORD;
  v_teacher_id UUID;
  v_share_pct NUMERIC;
  v_expected BIGINT;
  v_payment_id UUID;
  v_receipt_no TEXT;
  v_gross BIGINT;
  v_refunded BIGINT;
  v_cnt INT;
  v_teacher_amt BIGINT;
BEGIN
  IF p_idempotency_key IS NOT NULL AND p_idempotency_key <> '' THEN
    SELECT payment_id, receipt_no INTO v_payment_id, v_receipt_no
    FROM public.student_tuition_payments
    WHERE idempotency_key = p_idempotency_key
    LIMIT 1;
    IF v_payment_id IS NOT NULL THEN
      RETURN jsonb_build_object(
        'ok', TRUE,
        'idempotent', TRUE,
        'payment_id', v_payment_id,
        'receipt_no', v_receipt_no
      );
    END IF;
  END IF;

  SELECT * INTO v_enrollment
  FROM public.group_enrollments
  WHERE student_id = p_student_id AND group_id = p_group_id
  ORDER BY created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'O''quvchi ushbu guruhga biriktirilmagan';
  END IF;

  SELECT g.*, COALESCE(g.teacher_share_pct, u.base_salary_share_pct, 50) AS eff_share_pct
  INTO v_group
  FROM public.groups g
  LEFT JOIN public.users u ON u.user_id = g.main_teacher_id
  WHERE g.group_id = p_group_id;

  v_teacher_id := COALESCE(v_group.main_teacher_id, p_recorded_by_user_id);
  v_share_pct := GREATEST(0, LEAST(100, COALESCE(v_group.eff_share_pct, 50)));
  v_expected := COALESCE(p_expected_amount_som, v_group.monthly_price_som, p_paid_amount_som);

  INSERT INTO public.student_tuition_payments (
    branch_id, student_id, group_id, enrollment_id, teacher_id,
    billing_month, expected_amount_som, discount_pct, paid_amount_som,
    payment_method, payment_status, coverage_start_date, coverage_end_date,
    receipt_note, recorded_by_user_id, recorded_by_role, idempotency_key
  ) VALUES (
    v_group.branch_id, p_student_id, p_group_id, v_enrollment.enrollment_id, v_teacher_id,
    p_billing_month, v_expected, COALESCE(p_discount_pct, 0), p_paid_amount_som,
    COALESCE(NULLIF(p_payment_method, ''), 'card'), 'paid',
    p_coverage_start_date, p_coverage_end_date,
    p_receipt_note, p_recorded_by_user_id, COALESCE(NULLIF(p_recorded_by_role, ''), 'main_teacher'),
    NULLIF(p_idempotency_key, '')
  )
  RETURNING payment_id, receipt_no INTO v_payment_id, v_receipt_no;

  UPDATE public.group_enrollments
  SET
    payment_status = 'paid',
    paid_until_date = p_coverage_end_date,
    last_payment_date = p_coverage_start_date,
    remaining_paid_lessons = GREATEST(COALESCE(monthly_lessons_quota, 12), 1),
    debt_amount_som = 0
  WHERE enrollment_id = v_enrollment.enrollment_id;

  SELECT
    COALESCE(SUM(paid_amount_som) FILTER (WHERE payment_status <> 'refunded'), 0),
    COALESCE(SUM(paid_amount_som) FILTER (WHERE payment_status = 'refunded'), 0),
    COUNT(*) FILTER (WHERE payment_status <> 'refunded')
  INTO v_gross, v_refunded, v_cnt
  FROM public.student_tuition_payments
  WHERE group_id = p_group_id AND billing_month = p_billing_month;

  v_teacher_amt := ROUND(GREATEST(v_gross - v_refunded, 0) * v_share_pct / 100.0);

  INSERT INTO public.teacher_monthly_payouts (
    teacher_id, group_id, branch_id, billing_month,
    applied_share_pct, gross_collected_som, refunded_som,
    payments_count, teacher_amount_som, status
  ) VALUES (
    v_teacher_id, p_group_id, v_group.branch_id, p_billing_month,
    v_share_pct, v_gross, v_refunded,
    v_cnt, v_teacher_amt, 'draft'
  )
  ON CONFLICT (teacher_id, group_id, billing_month) DO UPDATE SET
    applied_share_pct = EXCLUDED.applied_share_pct,
    gross_collected_som = EXCLUDED.gross_collected_som,
    refunded_som = EXCLUDED.refunded_som,
    payments_count = EXCLUDED.payments_count,
    teacher_amount_som = EXCLUDED.teacher_amount_som,
    updated_at = NOW();

  RETURN jsonb_build_object(
    'ok', TRUE,
    'payment_id', v_payment_id,
    'receipt_no', v_receipt_no,
    'teacher_amount_som', v_teacher_amt,
    'gross_collected_som', v_gross
  );
END;
$$;

-- 5. SUPABASE REALTIME PUBLICATION (idempotent registration for all live tables)
DO $$
DECLARE
  tbl TEXT;
  realtime_tables TEXT[] := ARRAY[
    'groups',
    'group_enrollments',
    'group_lesson_schedule',
    'lesson_student_records',
    'student_attendance_events',
    'group_contextual_messages',
    'direct_conversations',
    'direct_messages',
    'message_reactions',
    'message_read_receipts',
    'chat_user_settings',
    'user_online_status',
    'student_tuition_payments',
    'teacher_monthly_payouts',
    'teacher_payout_cards',
    'teacher_notifications',
    'support_and_reception_tickets',
    'library_materials',
    'library_material_likes',
    'coins_ledger',
    'support_slots'
  ];
BEGIN
  FOREACH tbl IN ARRAY realtime_tables LOOP
    IF EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = tbl
    ) AND NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = tbl
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', tbl);
    END IF;
  END LOOP;
END;
$$;
