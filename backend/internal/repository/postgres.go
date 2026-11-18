package repository

import (
	"context"
	"errors"
	"fmt"
	"math"
	"strings"
	"time"

	"bis-backend/internal/models"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// PostgresRepository implements Repository using pgxpool and parameterized SQL queries ($1, $2, ...).
type PostgresRepository struct {
	pool *pgxpool.Pool
}

func NewPostgresRepository(pool *pgxpool.Pool) *PostgresRepository {
	return &PostgresRepository{pool: pool}
}

func (r *PostgresRepository) Ping(ctx context.Context) error {
	return r.pool.Ping(ctx)
}

const userSelectColumns = `
	user_id::text,
	auth_uid::text,
	role::text,
	full_name,
	phone,
	email,
	avatar_gcs_url,
	COALESCE(is_name_locked, true),
	work_hours_start::text,
	work_hours_end::text,
	COALESCE(base_salary_share_pct, 50.0)::float8,
	COALESCE(total_xp, 0),
	COALESCE(total_coins, 0),
	COALESCE(is_active, true),
	telegram_handle,
	payout_card_number,
	COALESCE(notifications_enabled, false),
	COALESCE(notify_before_minutes, 10),
	created_at,
	updated_at
`

func scanUser(row pgx.Row) (*models.User, error) {
	var u models.User
	var roleStr string
	err := row.Scan(
		&u.UserID,
		&u.AuthUID,
		&roleStr,
		&u.FullName,
		&u.Phone,
		&u.Email,
		&u.AvatarGCSURL,
		&u.IsNameLocked,
		&u.WorkHoursStart,
		&u.WorkHoursEnd,
		&u.BaseSalarySharePct,
		&u.TotalXP,
		&u.TotalCoins,
		&u.IsActive,
		&u.TelegramHandle,
		&u.PayoutCardNumber,
		&u.NotificationsEnabled,
		&u.NotifyBeforeMinutes,
		&u.CreatedAt,
		&u.UpdatedAt,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	u.Role = models.UserRole(roleStr)
	return &u, nil
}

func (r *PostgresRepository) ResolveUserForAuth(ctx context.Context, sub string, email string) (*models.User, error) {
	query := `
		SELECT ` + userSelectColumns + `
		FROM public.users
		WHERE (auth_uid::text = $1 OR user_id::text = $1 OR ($2 <> '' AND LOWER(email) = LOWER($2)))
		ORDER BY (auth_uid::text = $1) DESC, (user_id::text = $1) DESC
		LIMIT 1
	`
	return scanUser(r.pool.QueryRow(ctx, query, sub, email))
}

func (r *PostgresRepository) GetUserByID(ctx context.Context, userID string) (*models.User, error) {
	query := `
		SELECT ` + userSelectColumns + `
		FROM public.users
		WHERE user_id::text = $1
		LIMIT 1
	`
	return scanUser(r.pool.QueryRow(ctx, query, userID))
}

func (r *PostgresRepository) UpdateNotificationPreferences(ctx context.Context, userID string, input models.NotificationPreferencesInput) (*models.User, error) {
	if input.NotifyBeforeMinutes <= 0 {
		input.NotifyBeforeMinutes = 10
	}
	query := `
		UPDATE public.users
		SET notifications_enabled = $2,
		    notify_before_minutes = $3,
		    updated_at = NOW()
		WHERE user_id::text = $1
		RETURNING ` + userSelectColumns
	return scanUser(r.pool.QueryRow(ctx, query, userID, input.NotificationsEnabled, input.NotifyBeforeMinutes))
}

func (r *PostgresRepository) UpdateUserAvatar(ctx context.Context, userID string, avatarURL string) (*models.User, error) {
	query := `
		UPDATE public.users
		SET avatar_gcs_url = $2,
		    updated_at = NOW()
		WHERE user_id::text = $1
		RETURNING ` + userSelectColumns
	return scanUser(r.pool.QueryRow(ctx, query, userID, avatarURL))
}

func (r *PostgresRepository) GetTeacherDashboard(ctx context.Context, teacherID string) (*models.TeacherDashboardResponse, error) {
	var cards models.TeacherDashboardCard7
	cardQuery := `
		SELECT
			teacher_id::text,
			teacher_name,
			COALESCE(card_1_my_groups_count, 0),
			COALESCE(card_2_active_students_count, 0),
			COALESCE(card_3_lost_students_count, 0),
			COALESCE(card_4_debtors_count, 0),
			COALESCE(card_5_paid_count, 0),
			COALESCE(card_6_today_present, 0),
			COALESCE(card_6_today_absent, 0),
			COALESCE(card_7_today_homework_pct, 0)::float8
		FROM public.v_teacher_dashboard_7_cards
		WHERE teacher_id::text = $1
		LIMIT 1
	`
	err := r.pool.QueryRow(ctx, cardQuery, teacherID).Scan(
		&cards.TeacherID,
		&cards.TeacherName,
		&cards.Card1MyGroupsCount,
		&cards.Card2ActiveStudents,
		&cards.Card3LostStudents,
		&cards.Card4DebtorsCount,
		&cards.Card5PaidCount,
		&cards.Card6TodayPresent,
		&cards.Card6TodayAbsent,
		&cards.Card7TodayHomeworkPct,
	)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return nil, fmt.Errorf("failed to query v_teacher_dashboard_7_cards: %w", err)
	}

	schedQuery := `
		SELECT
			gls.schedule_id::text,
			gls.group_id::text,
			g.group_code,
			gls.primary_unit_id::text,
			COALESCE(gls.merged_unit_codes, ARRAY[]::text[]),
			gls.category::text,
			gls.lesson_date::text,
			g.lesson_start_time::text,
			g.room_number,
			gls.attendance_opens_at::text,
			gls.attendance_locks_at::text,
			COALESCE(gls.homework_activated, false),
			gls.homework_activated_at::text,
			gls.homework_deadline_at::text
		FROM public.group_lesson_schedule gls
		JOIN public.groups g ON g.group_id = gls.group_id
		WHERE g.main_teacher_id::text = $1
		  AND gls.lesson_date = CURRENT_DATE
		ORDER BY g.lesson_start_time ASC
	`
	rows, err := r.pool.Query(ctx, schedQuery, teacherID)
	if err != nil {
		return nil, fmt.Errorf("failed to query today's schedule: %w", err)
	}
	defer rows.Close()

	schedule := make([]models.LessonScheduleItem, 0)
	for rows.Next() {
		var item models.LessonScheduleItem
		if err := rows.Scan(
			&item.ScheduleID,
			&item.GroupID,
			&item.GroupCode,
			&item.PrimaryUnitID,
			&item.MergedUnitCodes,
			&item.Category,
			&item.LessonDate,
			&item.LessonStartTime,
			&item.RoomNumber,
			&item.AttendanceOpensAt,
			&item.AttendanceLocksAt,
			&item.HomeworkActivated,
			&item.HomeworkActivatedAt,
			&item.HomeworkDeadlineAt,
		); err != nil {
			return nil, err
		}
		schedule = append(schedule, item)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("failed iterating today's schedule: %w", err)
	}

	return &models.TeacherDashboardResponse{
		Cards:         cards,
		TodaySchedule: schedule,
	}, nil
}

func (r *PostgresRepository) ListGroups(ctx context.Context, teacherID string, includeAll bool) ([]models.GroupSummary, error) {
	query := `
		SELECT
			g.group_id::text,
			g.group_code,
			g.direction::text,
			g.level::text,
			g.main_teacher_id::text,
			COALESCE(u.full_name, ''),
			g.support_teacher_id::text,
			g.schedule_type::text,
			g.lesson_start_time::text,
			COALESCE(g.lesson_duration_min, 90),
			g.room_number,
			g.max_capacity,
			g.current_unit_id::text,
			COALESCE(g.group_progress_pct, 0)::float8,
			COALESCE(g.group_rating_pct, 0)::float8,
			COALESCE(g.monthly_price_som, 500000)::float8,
			COUNT(ge.enrollment_id) FILTER (WHERE ge.status_tag IN ('active', 'new_trial', 'red_list', 'potential_fail'))::int AS active_students_count,
			COUNT(ge.enrollment_id) FILTER (WHERE ge.status_tag <> 'black_list' AND ge.payment_status = 'paid' AND (ge.paid_until_date IS NULL OR ge.paid_until_date >= CURRENT_DATE))::int AS paid_students_count,
			COUNT(ge.enrollment_id) FILTER (WHERE ge.status_tag <> 'black_list' AND (ge.payment_status = 'overdue_locked' OR (ge.paid_until_date IS NOT NULL AND ge.paid_until_date < CURRENT_DATE)))::int AS debtor_students_count,
			COUNT(ge.enrollment_id) FILTER (WHERE ge.status_tag = 'black_list')::int AS dropped_students_count,
			COALESCE(g.is_active, true)
		FROM public.groups g
		LEFT JOIN public.users u ON u.user_id = g.main_teacher_id
		LEFT JOIN public.group_enrollments ge ON ge.group_id = g.group_id
		WHERE ($2::boolean = true OR g.main_teacher_id::text = $1)
		GROUP BY g.group_id, u.full_name
		ORDER BY g.lesson_start_time ASC, g.group_code ASC
	`
	rows, err := r.pool.Query(ctx, query, teacherID, includeAll)
	if err != nil {
		return nil, fmt.Errorf("failed to list groups: %w", err)
	}
	defer rows.Close()

	result := make([]models.GroupSummary, 0)
	for rows.Next() {
		var g models.GroupSummary
		if err := rows.Scan(
			&g.GroupID,
			&g.GroupCode,
			&g.Direction,
			&g.Level,
			&g.MainTeacherID,
			&g.MainTeacherName,
			&g.SupportTeacherID,
			&g.ScheduleType,
			&g.LessonStartTime,
			&g.LessonDurationMin,
			&g.RoomNumber,
			&g.MaxCapacity,
			&g.CurrentUnitID,
			&g.GroupProgressPct,
			&g.GroupRatingPct,
			&g.MonthlyPriceSom,
			&g.ActiveStudentsCount,
			&g.PaidStudentsCount,
			&g.DebtorStudentsCount,
			&g.DroppedStudentsCount,
			&g.IsActive,
		); err != nil {
			return nil, err
		}
		result = append(result, g)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("failed iterating groups: %w", err)
	}
	return result, nil
}

func (r *PostgresRepository) GetGroupByID(ctx context.Context, groupID string) (*models.GroupSummary, error) {
	query := `
		SELECT
			g.group_id::text,
			g.group_code,
			g.direction::text,
			g.level::text,
			g.main_teacher_id::text,
			COALESCE(u.full_name, ''),
			g.support_teacher_id::text,
			g.schedule_type::text,
			g.lesson_start_time::text,
			COALESCE(g.lesson_duration_min, 90),
			g.room_number,
			g.max_capacity,
			g.current_unit_id::text,
			COALESCE(g.group_progress_pct, 0)::float8,
			COALESCE(g.group_rating_pct, 0)::float8,
			COALESCE(g.monthly_price_som, 500000)::float8,
			COUNT(ge.enrollment_id) FILTER (WHERE ge.status_tag IN ('active', 'new_trial', 'red_list', 'potential_fail'))::int,
			COUNT(ge.enrollment_id) FILTER (WHERE ge.status_tag <> 'black_list' AND ge.payment_status = 'paid' AND (ge.paid_until_date IS NULL OR ge.paid_until_date >= CURRENT_DATE))::int,
			COUNT(ge.enrollment_id) FILTER (WHERE ge.status_tag <> 'black_list' AND (ge.payment_status = 'overdue_locked' OR (ge.paid_until_date IS NOT NULL AND ge.paid_until_date < CURRENT_DATE)))::int,
			COUNT(ge.enrollment_id) FILTER (WHERE ge.status_tag = 'black_list')::int,
			COALESCE(g.is_active, true)
		FROM public.groups g
		LEFT JOIN public.users u ON u.user_id = g.main_teacher_id
		LEFT JOIN public.group_enrollments ge ON ge.group_id = g.group_id
		WHERE g.group_id::text = $1
		GROUP BY g.group_id, u.full_name
		LIMIT 1
	`
	var g models.GroupSummary
	err := r.pool.QueryRow(ctx, query, groupID).Scan(
		&g.GroupID,
		&g.GroupCode,
		&g.Direction,
		&g.Level,
		&g.MainTeacherID,
		&g.MainTeacherName,
		&g.SupportTeacherID,
		&g.ScheduleType,
		&g.LessonStartTime,
		&g.LessonDurationMin,
		&g.RoomNumber,
		&g.MaxCapacity,
		&g.CurrentUnitID,
		&g.GroupProgressPct,
		&g.GroupRatingPct,
		&g.MonthlyPriceSom,
		&g.ActiveStudentsCount,
		&g.PaidStudentsCount,
		&g.DebtorStudentsCount,
		&g.DroppedStudentsCount,
		&g.IsActive,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	return &g, nil
}

func (r *PostgresRepository) ListGroupStudents(ctx context.Context, groupID string) ([]models.GroupStudentItem, error) {
	query := `
		SELECT
			u.user_id::text AS student_id,
			ge.enrollment_id::text,
			ge.group_id::text,
			u.full_name,
			u.phone,
			u.avatar_gcs_url,
			ge.status_tag::text,
			ge.payment_status::text,
			ge.paid_until_date::text,
			COALESCE(ge.rolling_rating_pct, 0)::float8,
			ge.main_weak_topic,
			COALESCE(g.monthly_price_som, 500000)::float8 AS monthly_fee_som,
			COALESCE(t.base_salary_share_pct, 50.0)::float8 AS teacher_share_pct,
			spc.father_name,
			spc.father_phone,
			spc.mother_name,
			spc.mother_phone,
			spc.parent_telegram,
			lsr.attendance::text,
			lsr.activity_grade_1_5,
			COALESCE(lsr.attendance_change_count, 0)
		FROM public.group_enrollments ge
		JOIN public.users u ON u.user_id = ge.student_id
		JOIN public.groups g ON g.group_id = ge.group_id
		LEFT JOIN public.users t ON t.user_id = g.main_teacher_id
		LEFT JOIN public.student_parent_contacts spc ON spc.student_id = ge.student_id
		LEFT JOIN LATERAL (
			SELECT l.attendance, l.activity_grade_1_5, l.attendance_change_count
			FROM public.lesson_student_records l
			JOIN public.group_lesson_schedule s ON s.schedule_id = l.schedule_id
			WHERE l.group_id = ge.group_id
			  AND l.student_id = ge.student_id
			  AND s.lesson_date = CURRENT_DATE
			ORDER BY l.marked_at DESC
			LIMIT 1
		) lsr ON true
		WHERE ge.group_id::text = $1
		ORDER BY u.full_name ASC
	`
	rows, err := r.pool.Query(ctx, query, groupID)
	if err != nil {
		return nil, fmt.Errorf("failed to list group students: %w", err)
	}
	defer rows.Close()

	now := time.Now()
	result := make([]models.GroupStudentItem, 0)
	for rows.Next() {
		var item models.GroupStudentItem
		var sharePct float64
		if err := rows.Scan(
			&item.StudentID,
			&item.EnrollmentID,
			&item.GroupID,
			&item.FullName,
			&item.Phone,
			&item.AvatarGCSURL,
			&item.StatusTag,
			&item.PaymentStatus,
			&item.PaidUntilDate,
			&item.RollingRatingPct,
			&item.MainWeakTopic,
			&item.MonthlyFeeSom,
			&sharePct,
			&item.FatherName,
			&item.FatherPhone,
			&item.MotherName,
			&item.MotherPhone,
			&item.ParentTelegram,
			&item.TodayAttendance,
			&item.ActivityGrade1To5,
			&item.AttendanceChangeCount,
		); err != nil {
			return nil, err
		}
		item.TeacherShareSom = math.Round(item.MonthlyFeeSom * (sharePct / 100.0))
		item.RemainingLessons, item.OverdueDays = CalculateLessonQuotaAndOverdue(item.PaidUntilDate, item.PaymentStatus, now)
		result = append(result, item)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("failed iterating group students: %w", err)
	}
	return result, nil
}

// CalculateLessonQuotaAndOverdue computes remaining lessons (out of 12 per month / 3 per week)
// and overdue days based on paid_until_date and payment_status.
func CalculateLessonQuotaAndOverdue(paidUntilDate *string, paymentStatus string, now time.Time) (int, int) {
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC)
	if paidUntilDate == nil || strings.TrimSpace(*paidUntilDate) == "" {
		if paymentStatus == "overdue_locked" {
			return 0, 1
		}
		return 12, 0
	}
	dateStr := strings.TrimSpace(*paidUntilDate)
	if len(dateStr) >= 10 {
		dateStr = dateStr[:10]
	}
	paidUntil, err := time.Parse("2006-01-02", dateStr)
	if err != nil {
		return 12, 0
	}
	diffDays := int(paidUntil.Sub(today).Hours() / 24)
	if diffDays < 0 || paymentStatus == "overdue_locked" {
		overdue := -diffDays
		if overdue < 0 {
			overdue = 0
		}
		return 0, overdue
	}
	remaining := int(math.Ceil(float64(diffDays) * 12.0 / 30.0))
	if remaining > 12 {
		remaining = 12
	}
	if remaining < 0 {
		remaining = 0
	}
	return remaining, 0
}

func (r *PostgresRepository) GetScheduleByID(ctx context.Context, scheduleID string) (*models.LessonScheduleItem, error) {
	query := `
		SELECT
			gls.schedule_id::text,
			gls.group_id::text,
			g.group_code,
			gls.primary_unit_id::text,
			COALESCE(gls.merged_unit_codes, ARRAY[]::text[]),
			gls.category::text,
			gls.lesson_date::text,
			g.lesson_start_time::text,
			g.room_number,
			gls.attendance_opens_at::text,
			gls.attendance_locks_at::text,
			COALESCE(gls.homework_activated, false),
			gls.homework_activated_at::text,
			gls.homework_deadline_at::text
		FROM public.group_lesson_schedule gls
		JOIN public.groups g ON g.group_id = gls.group_id
		WHERE gls.schedule_id::text = $1
		LIMIT 1
	`
	var item models.LessonScheduleItem
	err := r.pool.QueryRow(ctx, query, scheduleID).Scan(
		&item.ScheduleID,
		&item.GroupID,
		&item.GroupCode,
		&item.PrimaryUnitID,
		&item.MergedUnitCodes,
		&item.Category,
		&item.LessonDate,
		&item.LessonStartTime,
		&item.RoomNumber,
		&item.AttendanceOpensAt,
		&item.AttendanceLocksAt,
		&item.HomeworkActivated,
		&item.HomeworkActivatedAt,
		&item.HomeworkDeadlineAt,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	return &item, nil
}

// UpsertLessonAttendance enforces the 2nd-change lock inside a PostgreSQL transaction.
func (r *PostgresRepository) UpsertLessonAttendance(ctx context.Context, scheduleID string, actorUserID string, req models.AttendanceMarkRequest) (*models.AttendanceRecord, error) {
	tx, err := r.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return nil, fmt.Errorf("failed to begin transaction: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var groupID string
	err = tx.QueryRow(ctx, `SELECT group_id::text FROM public.group_lesson_schedule WHERE schedule_id::text = $1`, scheduleID).Scan(&groupID)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}

	var existingRecordID string
	var existingAttendance string
	var existingChangeCount int
	checkErr := tx.QueryRow(ctx, `
		SELECT record_id::text, attendance::text, COALESCE(attendance_change_count, 1)
		FROM public.lesson_student_records
		WHERE schedule_id::text = $1 AND student_id::text = $2
		FOR UPDATE
	`, scheduleID, req.StudentID).Scan(&existingRecordID, &existingAttendance, &existingChangeCount)

	dbAtt := req.Attendance
	if dbAtt == "excused" {
		dbAtt = "excused_support"
	}

	var rec models.AttendanceRecord
	if errors.Is(checkErr, pgx.ErrNoRows) {
		// 1st time marking attendance -> INSERT with attendance_change_count = 1
		insertQuery := `
			INSERT INTO public.lesson_student_records (
				schedule_id,
				group_id,
				student_id,
				attendance,
				late_minutes,
				activity_grade_1_5,
				vocab_dictation_score_10,
				teacher_bonus_coins,
				marked_by_teacher_id,
				marked_at,
				attendance_change_count,
				attendance_reason
			) VALUES ($1::uuid, $2::uuid, $3::uuid, $4::attendance_status, $5, $6, $7, $8, $9::uuid, NOW(), 1, NULLIF($10, ''))
			RETURNING
				record_id::text,
				schedule_id::text,
				group_id::text,
				student_id::text,
				attendance::text,
				COALESCE(late_minutes, 0),
				activity_grade_1_5,
				vocab_dictation_score_10::float8,
				daily_composite_circle_score::float8,
				COALESCE(teacher_bonus_coins, 0),
				marked_by_teacher_id::text,
				marked_at::text,
				COALESCE(attendance_change_count, 1),
				attendance_reason
		`
		err = tx.QueryRow(ctx, insertQuery,
			scheduleID,
			groupID,
			req.StudentID,
			dbAtt,
			req.LateMinutes,
			req.ActivityGrade1To5,
			req.VocabDictationScore10,
			req.TeacherBonusCoins,
			actorUserID,
			req.Reason,
		).Scan(
			&rec.RecordID,
			&rec.ScheduleID,
			&rec.GroupID,
			&rec.StudentID,
			&rec.Attendance,
			&rec.LateMinutes,
			&rec.ActivityGrade1To5,
			&rec.VocabDictationScore10,
			&rec.DailyCompositeCircleScore,
			&rec.TeacherBonusCoins,
			&rec.MarkedByTeacherID,
			&rec.MarkedAt,
			&rec.AttendanceChangeCount,
			&rec.AttendanceReason,
		)
		if err != nil {
			return nil, fmt.Errorf("failed to insert lesson_student_records: %w", err)
		}
	} else if checkErr != nil {
		return nil, fmt.Errorf("failed to query existing attendance record: %w", checkErr)
	} else {
		// Existing record found -> check 2nd-change lock
		if existingChangeCount >= 1 && !req.ConfirmedOverride {
			return nil, &AttendanceConflict{
				ChangeCount:       existingChangeCount,
				CurrentAttendance: existingAttendance,
			}
		}

		updateQuery := `
			UPDATE public.lesson_student_records
			SET attendance = $2::attendance_status,
			    late_minutes = $3,
			    activity_grade_1_5 = COALESCE($4, activity_grade_1_5),
			    vocab_dictation_score_10 = COALESCE($5, vocab_dictation_score_10),
			    teacher_bonus_coins = $6,
			    marked_by_teacher_id = $7::uuid,
			    marked_at = NOW(),
			    attendance_change_count = COALESCE(attendance_change_count, 1) + 1,
			    attendance_reason = COALESCE(NULLIF($8, ''), attendance_reason)
			WHERE record_id::text = $1
			RETURNING
				record_id::text,
				schedule_id::text,
				group_id::text,
				student_id::text,
				attendance::text,
				COALESCE(late_minutes, 0),
				activity_grade_1_5,
				vocab_dictation_score_10::float8,
				daily_composite_circle_score::float8,
				COALESCE(teacher_bonus_coins, 0),
				marked_by_teacher_id::text,
				marked_at::text,
				COALESCE(attendance_change_count, 2),
				attendance_reason
		`
		err = tx.QueryRow(ctx, updateQuery,
			existingRecordID,
			dbAtt,
			req.LateMinutes,
			req.ActivityGrade1To5,
			req.VocabDictationScore10,
			req.TeacherBonusCoins,
			actorUserID,
			req.Reason,
		).Scan(
			&rec.RecordID,
			&rec.ScheduleID,
			&rec.GroupID,
			&rec.StudentID,
			&rec.Attendance,
			&rec.LateMinutes,
			&rec.ActivityGrade1To5,
			&rec.VocabDictationScore10,
			&rec.DailyCompositeCircleScore,
			&rec.TeacherBonusCoins,
			&rec.MarkedByTeacherID,
			&rec.MarkedAt,
			&rec.AttendanceChangeCount,
			&rec.AttendanceReason,
		)
		if err != nil {
			return nil, fmt.Errorf("failed to update lesson_student_records: %w", err)
		}
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, fmt.Errorf("failed to commit attendance transaction: %w", err)
	}

	return &rec, nil
}

func (r *PostgresRepository) GetFinanceSummary(ctx context.Context, teacherID string, includeAll bool) (*models.FinanceSummaryResponse, error) {
	var teacherName string
	var sharePct float64 = 50.0

	if teacherID != "" {
		err := r.pool.QueryRow(ctx, `
			SELECT full_name, COALESCE(base_salary_share_pct, 50.0)::float8
			FROM public.users
			WHERE user_id::text = $1
			LIMIT 1
		`, teacherID).Scan(&teacherName, &sharePct)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return nil, fmt.Errorf("failed to query teacher profile for finance summary: %w", err)
		}
	}
	if sharePct <= 0 {
		sharePct = 50.0
	}

	query := `
		SELECT
			u.user_id::text AS student_id,
			u.full_name,
			u.phone,
			g.group_id::text,
			g.group_code,
			ge.payment_status::text,
			ge.paid_until_date::text,
			COALESCE(g.monthly_price_som, 500000)::float8 AS monthly_price_som,
			(ge.payment_status = 'overdue_locked' OR (ge.paid_until_date IS NOT NULL AND ge.paid_until_date < CURRENT_DATE)) AS is_debtor
		FROM public.group_enrollments ge
		JOIN public.groups g ON g.group_id = ge.group_id
		JOIN public.users u ON u.user_id = ge.student_id
		WHERE ge.status_tag <> 'black_list'
		  AND ($2::boolean = true OR g.main_teacher_id::text = $1)
		ORDER BY u.full_name ASC
	`
	rows, err := r.pool.Query(ctx, query, teacherID, includeAll)
	if err != nil {
		return nil, fmt.Errorf("failed to query finance enrollments: %w", err)
	}
	defer rows.Close()

	now := time.Now()
	summary := &models.FinanceSummaryResponse{
		TeacherID:      teacherID,
		TeacherName:    teacherName,
		SalarySharePct: sharePct,
		Debtors:        make([]models.DebtorItem, 0),
	}

	for rows.Next() {
		var studentID, fullName, groupID, groupCode, paymentStatus string
		var phone, paidUntilDate *string
		var priceSom float64
		var isDebtor bool
		if err := rows.Scan(
			&studentID,
			&fullName,
			&phone,
			&groupID,
			&groupCode,
			&paymentStatus,
			&paidUntilDate,
			&priceSom,
			&isDebtor,
		); err != nil {
			return nil, err
		}

		summary.TotalActiveStudents++
		if isDebtor {
			summary.DebtorsCount++
			summary.UncollectedDebtSom += priceSom
			_, overdueDays := CalculateLessonQuotaAndOverdue(paidUntilDate, paymentStatus, now)
			summary.Debtors = append(summary.Debtors, models.DebtorItem{
				StudentID:     studentID,
				FullName:      fullName,
				Phone:         phone,
				GroupID:       groupID,
				GroupCode:     groupCode,
				PaymentStatus: paymentStatus,
				PaidUntilDate: paidUntilDate,
				OverdueDays:   overdueDays,
				DebtAmountSom: priceSom,
			})
		} else if paymentStatus == "paid" || paymentStatus == "active_paid" {
			summary.PaidStudentsCount++
			summary.GrossRevenueSom += priceSom
		}
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("failed iterating finance enrollments: %w", err)
	}

	summary.TeacherShareSom = math.Round(summary.GrossRevenueSom * (sharePct / 100.0))
	summary.CenterShareSom = summary.GrossRevenueSom - summary.TeacherShareSom
	return summary, nil
}

func (r *PostgresRepository) GetReceptionOverview(ctx context.Context) (*models.ReceptionOverviewResponse, error) {
	teacherQuery := `
		SELECT
			u.user_id::text AS teacher_id,
			u.full_name AS teacher_name,
			COUNT(DISTINCT g.group_id)::int AS groups_count,
			COUNT(DISTINCT ge.enrollment_id) FILTER (WHERE ge.status_tag <> 'black_list')::int AS active_students_count,
			COUNT(DISTINCT lsr.record_id) FILTER (WHERE gls.lesson_date = CURRENT_DATE AND lsr.attendance = 'present')::int AS today_present_count,
			COUNT(DISTINCT lsr.record_id) FILTER (WHERE gls.lesson_date = CURRENT_DATE AND lsr.attendance = 'absent')::int AS today_absent_count,
			COUNT(DISTINCT lsr.record_id) FILTER (WHERE gls.lesson_date = CURRENT_DATE AND lsr.attendance = 'late')::int AS today_late_count,
			COUNT(DISTINCT ge.enrollment_id) FILTER (WHERE ge.status_tag <> 'black_list' AND (ge.payment_status = 'overdue_locked' OR (ge.paid_until_date IS NOT NULL AND ge.paid_until_date < CURRENT_DATE)))::int AS debtors_count,
			COUNT(DISTINCT t.ticket_id) FILTER (WHERE t.status NOT IN ('resolved_mastered', 'completed'))::int AS open_tickets_count,
			COALESCE(MAX(kpi.total_kpi_pct), 0)::float8 AS average_kpi_pct
		FROM public.users u
		LEFT JOIN public.groups g ON g.main_teacher_id = u.user_id AND g.is_active = true
		LEFT JOIN public.group_enrollments ge ON ge.group_id = g.group_id
		LEFT JOIN public.group_lesson_schedule gls ON gls.group_id = g.group_id AND gls.lesson_date = CURRENT_DATE
		LEFT JOIN public.lesson_student_records lsr ON lsr.schedule_id = gls.schedule_id
		LEFT JOIN public.support_and_reception_tickets t ON t.group_id = g.group_id
		LEFT JOIN public.teacher_kpi_and_leaderboard kpi ON kpi.teacher_id = u.user_id
		WHERE u.role = 'main_teacher' AND u.is_active = true
		GROUP BY u.user_id, u.full_name
		ORDER BY u.full_name ASC
	`
	rows, err := r.pool.Query(ctx, teacherQuery)
	if err != nil {
		return nil, fmt.Errorf("failed to query reception overview: %w", err)
	}
	defer rows.Close()

	resp := &models.ReceptionOverviewResponse{
		Teachers: make([]models.TeacherReceptionStat, 0),
	}

	for rows.Next() {
		var st models.TeacherReceptionStat
		if err := rows.Scan(
			&st.TeacherID,
			&st.TeacherName,
			&st.GroupsCount,
			&st.ActiveStudentsCount,
			&st.TodayPresentCount,
			&st.TodayAbsentCount,
			&st.TodayLateCount,
			&st.DebtorsCount,
			&st.OpenTicketsCount,
			&st.AverageKPIPct,
		); err != nil {
			return nil, err
		}
		resp.TotalGroups += st.GroupsCount
		resp.TotalActiveStudents += st.ActiveStudentsCount
		resp.TodayPresentTotal += st.TodayPresentCount
		resp.TodayAbsentTotal += st.TodayAbsentCount
		resp.TodayLateTotal += st.TodayLateCount
		resp.TotalDebtors += st.DebtorsCount
		resp.ActiveTicketsCount += st.OpenTicketsCount
		resp.Teachers = append(resp.Teachers, st)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("failed iterating reception overview: %w", err)
	}
	return resp, nil
}

func (r *PostgresRepository) ListTickets(ctx context.Context, teacherID string, includeAll bool, statusFilter string, typeFilter string) ([]models.Ticket, error) {
	query := `
		SELECT
			t.ticket_id::text,
			t.ticket_type::text,
			t.student_id::text,
			COALESCE(stu.full_name, ''),
			t.group_id::text,
			COALESCE(g.group_code, ''),
			t.from_main_teacher_id::text,
			t.assigned_support_teacher_id::text,
			t.reception_user_id::text,
			t.from_room,
			t.target_support_room,
			COALESCE(t.weak_topic_title, ''),
			t.parent_contacted_at::text,
			t.parent_response_note,
			t.status::text,
			t.resolved_at::text,
			t.created_at::text
		FROM public.support_and_reception_tickets t
		LEFT JOIN public.users stu ON stu.user_id = t.student_id
		LEFT JOIN public.groups g ON g.group_id = t.group_id
		WHERE ($2::boolean = true OR g.main_teacher_id::text = $1 OR t.from_main_teacher_id::text = $1 OR t.assigned_support_teacher_id::text = $1)
		  AND ($3 = '' OR t.status::text = $3)
		  AND ($4 = '' OR t.ticket_type::text = $4)
		ORDER BY t.created_at DESC
	`
	rows, err := r.pool.Query(ctx, query, teacherID, includeAll, statusFilter, typeFilter)
	if err != nil {
		return nil, fmt.Errorf("failed to list tickets: %w", err)
	}
	defer rows.Close()

	tickets := make([]models.Ticket, 0)
	for rows.Next() {
		var tk models.Ticket
		if err := rows.Scan(
			&tk.TicketID,
			&tk.TicketType,
			&tk.StudentID,
			&tk.StudentName,
			&tk.GroupID,
			&tk.GroupCode,
			&tk.FromMainTeacherID,
			&tk.AssignedSupportTeacherID,
			&tk.ReceptionUserID,
			&tk.FromRoom,
			&tk.TargetSupportRoom,
			&tk.WeakTopicTitle,
			&tk.ParentContactedAt,
			&tk.ParentResponseNote,
			&tk.Status,
			&tk.ResolvedAt,
			&tk.CreatedAt,
		); err != nil {
			return nil, err
		}
		tickets = append(tickets, tk)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("failed iterating tickets: %w", err)
	}
	return tickets, nil
}

func (r *PostgresRepository) CreateTicket(ctx context.Context, createdByUserID string, req models.CreateTicketRequest) (*models.Ticket, error) {
	title := strings.TrimSpace(req.WeakTopicTitle)
	if title == "" {
		title = strings.TrimSpace(req.ReasonText)
	}
	query := `
		INSERT INTO public.support_and_reception_tickets (
			ticket_type,
			student_id,
			group_id,
			from_main_teacher_id,
			assigned_support_teacher_id,
			from_room,
			target_support_room,
			weak_topic_title,
			status
		) VALUES (
			$1::ticket_type,
			$2::uuid,
			$3::uuid,
			$4::uuid,
			NULLIF($5, '')::uuid,
			COALESCE($6, '1-xona'),
			COALESCE($7, 'Reception Gate'),
			$8,
			'pending_reception'::ticket_status
		)
		RETURNING
			ticket_id::text,
			ticket_type::text,
			student_id::text,
			'' AS student_name,
			group_id::text,
			'' AS group_code,
			from_main_teacher_id::text,
			assigned_support_teacher_id::text,
			reception_user_id::text,
			from_room,
			target_support_room,
			COALESCE(weak_topic_title, ''),
			parent_contacted_at::text,
			parent_response_note,
			status::text,
			resolved_at::text,
			created_at::text
	`
	var assignedTo string
	if req.AssignedSupportTeacherID != nil {
		assignedTo = *req.AssignedSupportTeacherID
	}

	var tk models.Ticket
	err := r.pool.QueryRow(ctx, query,
		req.TicketType,
		req.StudentID,
		req.GroupID,
		createdByUserID,
		assignedTo,
		req.FromRoom,
		req.TargetSupportRoom,
		title,
	).Scan(
		&tk.TicketID,
		&tk.TicketType,
		&tk.StudentID,
		&tk.StudentName,
		&tk.GroupID,
		&tk.GroupCode,
		&tk.FromMainTeacherID,
		&tk.AssignedSupportTeacherID,
		&tk.ReceptionUserID,
		&tk.FromRoom,
		&tk.TargetSupportRoom,
		&tk.WeakTopicTitle,
		&tk.ParentContactedAt,
		&tk.ParentResponseNote,
		&tk.Status,
		&tk.ResolvedAt,
		&tk.CreatedAt,
	)
	if err != nil {
		return nil, fmt.Errorf("failed to create ticket: %w", err)
	}
	return &tk, nil
}

func (r *PostgresRepository) UpdateTicketStatus(ctx context.Context, ticketID string, req models.UpdateTicketStatusRequest) (*models.Ticket, error) {
	query := `
		UPDATE public.support_and_reception_tickets
		SET status = $2::ticket_status,
		    parent_response_note = COALESCE($3, parent_response_note),
		    parent_contacted_at = CASE WHEN $2 IN ('dispatched_to_corridor', 'checked_in_support_room', 'parent_contacted', 'in_progress') THEN COALESCE(parent_contacted_at, NOW()) ELSE parent_contacted_at END,
		    resolved_at = CASE WHEN $2 IN ('resolved_mastered', 'unresolved_retake', 'escaped_missing', 'completed') THEN COALESCE(resolved_at, NOW()) ELSE resolved_at END
		WHERE ticket_id::text = $1
		RETURNING
			ticket_id::text,
			ticket_type::text,
			student_id::text,
			'' AS student_name,
			group_id::text,
			'' AS group_code,
			from_main_teacher_id::text,
			assigned_support_teacher_id::text,
			reception_user_id::text,
			from_room,
			target_support_room,
			COALESCE(weak_topic_title, ''),
			parent_contacted_at::text,
			parent_response_note,
			status::text,
			resolved_at::text,
			created_at::text
	`
	var tk models.Ticket
	err := r.pool.QueryRow(ctx, query, ticketID, req.Status, req.ParentResponseNote).Scan(
		&tk.TicketID,
		&tk.TicketType,
		&tk.StudentID,
		&tk.StudentName,
		&tk.GroupID,
		&tk.GroupCode,
		&tk.FromMainTeacherID,
		&tk.AssignedSupportTeacherID,
		&tk.ReceptionUserID,
		&tk.FromRoom,
		&tk.TargetSupportRoom,
		&tk.WeakTopicTitle,
		&tk.ParentContactedAt,
		&tk.ParentResponseNote,
		&tk.Status,
		&tk.ResolvedAt,
		&tk.CreatedAt,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, fmt.Errorf("failed to update ticket status: %w", err)
	}
	return &tk, nil
}

func (r *PostgresRepository) ListGroupWeeklyRatings(ctx context.Context, groupID string) ([]models.StudentWeeklyRating, error) {
	query := `
		SELECT
			swr.rating_id::text,
			swr.group_id::text,
			swr.student_id::text,
			COALESCE(u.full_name, ''),
			swr.week_start_date::text,
			swr.week_end_date::text,
			COALESCE(swr.lessons_count, 3),
			COALESCE(swr.attendance_points_20, 0)::float8,
			COALESCE(swr.activity_points_10, 0)::float8,
			COALESCE(swr.ai_homework_points_40, 0)::float8,
			COALESCE(swr.weekly_quiz_points_30, 0)::float8,
			COALESCE(swr.total_weekly_score_100, 0)::float8,
			swr.rating_band::text,
			COALESCE(swr.auto_coins_awarded, 0)
		FROM public.student_weekly_ratings swr
		LEFT JOIN public.users u ON u.user_id = swr.student_id
		WHERE swr.group_id::text = $1
		ORDER BY swr.total_weekly_score_100 DESC
	`
	rows, err := r.pool.Query(ctx, query, groupID)
	if err != nil {
		return nil, fmt.Errorf("failed to list group weekly ratings: %w", err)
	}
	defer rows.Close()

	ratings := make([]models.StudentWeeklyRating, 0)
	for rows.Next() {
		var item models.StudentWeeklyRating
		if err := rows.Scan(
			&item.RatingID,
			&item.GroupID,
			&item.StudentID,
			&item.StudentName,
			&item.WeekStartDate,
			&item.WeekEndDate,
			&item.LessonsCount,
			&item.AttendancePoints20,
			&item.ActivityPoints10,
			&item.AIHomeworkPoints40,
			&item.WeeklyQuizPoints30,
			&item.TotalWeeklyScore100,
			&item.RatingBand,
			&item.AutoCoinsAwarded,
		); err != nil {
			return nil, err
		}
		ratings = append(ratings, item)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("failed iterating weekly ratings: %w", err)
	}
	return ratings, nil
}

func (r *PostgresRepository) ListKPILeaderboard(ctx context.Context) ([]models.TeacherKPILeaderboard, error) {
	query := `
		SELECT
			k.kpi_id::text,
			k.teacher_id::text,
			COALESCE(u.full_name, ''),
			k.period_month::text,
			COALESCE(k.active_paid_students_count, 0),
			COALESCE(k.new_trial_students_count, 0),
			COALESCE(k.trial_converted_count, 0),
			COALESCE(k.lost_students_count, 0),
			COALESCE(k.potential_fail_count, 0),
			COALESCE(k.red_list_count, 0),
			COALESCE(k.black_list_count, 0),
			COALESCE(k.academic_progress_pts_40, 0)::float8,
			COALESCE(k.retention_pts_30, 0)::float8,
			COALESCE(k.hw_completion_pts_20, 0)::float8,
			COALESCE(k.system_compliance_pts_10, 0)::float8,
			COALESCE(k.total_kpi_pct, 0)::float8,
			k.ranking_position,
			COALESCE(k.effective_salary_share_pct, 50.0)::float8
		FROM public.teacher_kpi_and_leaderboard k
		LEFT JOIN public.users u ON u.user_id = k.teacher_id
		ORDER BY k.total_kpi_pct DESC, k.ranking_position ASC NULLS LAST
	`
	rows, err := r.pool.Query(ctx, query)
	if err != nil {
		return nil, fmt.Errorf("failed to list KPI leaderboard: %w", err)
	}
	defer rows.Close()

	list := make([]models.TeacherKPILeaderboard, 0)
	for rows.Next() {
		var item models.TeacherKPILeaderboard
		if err := rows.Scan(
			&item.KPIID,
			&item.TeacherID,
			&item.TeacherName,
			&item.PeriodMonth,
			&item.ActivePaidStudentsCount,
			&item.NewTrialStudentsCount,
			&item.TrialConvertedCount,
			&item.LostStudentsCount,
			&item.PotentialFailCount,
			&item.RedListCount,
			&item.BlackListCount,
			&item.AcademicProgressPts40,
			&item.RetentionPts30,
			&item.HwCompletionPts20,
			&item.SystemCompliancePts10,
			&item.TotalKPIPct,
			&item.RankingPosition,
			&item.EffectiveSalarySharePct,
		); err != nil {
			return nil, err
		}
		list = append(list, item)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("failed iterating KPI leaderboard: %w", err)
	}
	return list, nil
}
