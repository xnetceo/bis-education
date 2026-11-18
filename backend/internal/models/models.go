package models

import "time"

// UserRole represents the ENUM user_role in public.users.
type UserRole string

const (
	RoleStudent        UserRole = "student"
	RoleParent         UserRole = "parent"
	RoleMainTeacher    UserRole = "main_teacher"
	RoleSupportTeacher UserRole = "support_teacher"
	RoleReception      UserRole = "reception"
	RoleAdmin          UserRole = "admin"
	RoleDirector       UserRole = "director"
)

// User maps to public.users.
type User struct {
	UserID               string     `json:"user_id"`
	AuthUID              *string    `json:"auth_uid,omitempty"`
	DisplayCode          *string    `json:"display_code,omitempty"`
	Role                 UserRole   `json:"role"`
	FullName             string     `json:"full_name"`
	BranchName           *string    `json:"branch_name,omitempty"`
	TitleBadge           *string    `json:"title_badge,omitempty"`
	BioText              *string    `json:"bio_text,omitempty"`
	Phone                *string    `json:"phone,omitempty"`
	Email                *string    `json:"email,omitempty"`
	AvatarGCSURL         *string    `json:"avatar_gcs_url,omitempty"`
	IsNameLocked         bool       `json:"is_name_locked"`
	WorkHoursStart       *string    `json:"work_hours_start,omitempty"`
	WorkHoursEnd         *string    `json:"work_hours_end,omitempty"`
	BaseSalarySharePct   float64    `json:"base_salary_share_pct"`
	TotalXP              int        `json:"total_xp"`
	TotalCoins           int        `json:"total_coins"`
	IsActive             bool       `json:"is_active"`
	TelegramHandle       *string    `json:"telegram_handle,omitempty"`
	PayoutCardNumber     *string    `json:"payout_card_number,omitempty"`
	NotificationsEnabled bool       `json:"notifications_enabled"`
	NotifyBeforeMinutes  int        `json:"notify_before_minutes"`
	UIThemeMode          *string    `json:"ui_theme_mode,omitempty"`
	CreatedAt            *time.Time `json:"created_at,omitempty"`
	UpdatedAt            *time.Time `json:"updated_at,omitempty"`
}

// NotificationPreferencesInput is the payload for PATCH /api/v1/me/notifications.
type NotificationPreferencesInput struct {
	NotificationsEnabled bool `json:"notifications_enabled"`
	NotifyBeforeMinutes  int  `json:"notify_before_minutes"`
}

// TeacherDashboardCard7 maps to public.v_teacher_dashboard_7_cards.
type TeacherDashboardCard7 struct {
	TeacherID             string  `json:"teacher_id"`
	TeacherName           string  `json:"teacher_name"`
	Card1MyGroupsCount    int     `json:"card_1_my_groups_count"`
	Card2ActiveStudents   int     `json:"card_2_active_students_count"`
	Card3LostStudents     int     `json:"card_3_lost_students_count"`
	Card4DebtorsCount     int     `json:"card_4_debtors_count"`
	Card5PaidCount        int     `json:"card_5_paid_count"`
	Card6TodayPresent     int     `json:"card_6_today_present"`
	Card6TodayAbsent      int     `json:"card_6_today_absent"`
	Card7TodayHomeworkPct float64 `json:"card_7_today_homework_pct"`
}

// LessonScheduleItem maps to public.group_lesson_schedule joined with group & unit info.
type LessonScheduleItem struct {
	ScheduleID          string   `json:"schedule_id"`
	GroupID             string   `json:"group_id"`
	GroupCode           string   `json:"group_code"`
	GroupName           string   `json:"group_name,omitempty"`
	PrimaryUnitID       *string  `json:"primary_unit_id,omitempty"`
	MergedUnitCodes     []string `json:"merged_unit_codes,omitempty"`
	Category            string   `json:"category,omitempty"`
	LessonDate          string   `json:"lesson_date"`
	LessonStartTime     string   `json:"lesson_start_time,omitempty"`
	RoomNumber          string   `json:"room_number,omitempty"`
	AttendanceOpensAt   *string  `json:"attendance_opens_at,omitempty"`
	AttendanceLocksAt   *string  `json:"attendance_locks_at,omitempty"`
	HomeworkActivated   bool     `json:"homework_activated"`
	HomeworkActivatedAt *string  `json:"homework_activated_at,omitempty"`
	HomeworkDeadlineAt  *string  `json:"homework_deadline_at,omitempty"`
}

// TeacherDashboardResponse is returned by GET /api/v1/teacher/dashboard.
type TeacherDashboardResponse struct {
	Cards         TeacherDashboardCard7 `json:"cards"`
	TodaySchedule []LessonScheduleItem  `json:"today_schedule"`
}

// GroupSummary maps to public.groups with aggregated enrollment statistics.
type GroupSummary struct {
	GroupID              string  `json:"group_id"`
	GroupCode            string  `json:"group_code"`
	Direction            string  `json:"direction"`
	Level                string  `json:"level"`
	MainTeacherID        string  `json:"main_teacher_id"`
	MainTeacherName      string  `json:"main_teacher_name,omitempty"`
	SupportTeacherID     *string `json:"support_teacher_id,omitempty"`
	ScheduleType         string  `json:"schedule_type"`
	LessonStartTime      string  `json:"lesson_start_time"`
	LessonDurationMin    int     `json:"lesson_duration_min"`
	RoomNumber           string  `json:"room_number"`
	MaxCapacity          int     `json:"max_capacity"`
	CurrentUnitID        *string `json:"current_unit_id,omitempty"`
	GroupProgressPct     float64 `json:"group_progress_pct"`
	GroupRatingPct       float64 `json:"group_rating_pct"`
	MonthlyPriceSom      float64 `json:"monthly_price_som"`
	IsPinned             bool    `json:"is_pinned"`
	IsLiveNow            bool    `json:"is_live_now"`
	ActiveStudentsCount  int     `json:"active_students_count"`
	PaidStudentsCount    int     `json:"paid_students_count"`
	DebtorStudentsCount  int     `json:"debtor_students_count"`
	DroppedStudentsCount int     `json:"dropped_students_count"`
	IsActive             bool    `json:"is_active"`
}

// GroupStudentItem represents an enrolled student in a group with parent contacts & today's attendance.
type GroupStudentItem struct {
	StudentID             string   `json:"student_id"`
	EnrollmentID          string   `json:"enrollment_id"`
	GroupID               string   `json:"group_id"`
	FullName              string   `json:"full_name"`
	Phone                 *string  `json:"phone,omitempty"`
	AvatarGCSURL          *string  `json:"avatar_gcs_url,omitempty"`
	StatusTag             string   `json:"status_tag"`
	PaymentStatus         string   `json:"payment_status"`
	PaidUntilDate         *string  `json:"paid_until_date,omitempty"`
	LastPaymentDate       *string  `json:"last_payment_date,omitempty"`
	RollingRatingPct      float64  `json:"rolling_rating_pct"`
	MainWeakTopic         *string  `json:"main_weak_topic,omitempty"`
	RemainingLessons      int      `json:"remaining_lessons"`
	RemainingPaidLessons  int      `json:"remaining_paid_lessons"`
	MonthlyLessonsQuota   int      `json:"monthly_lessons_quota"`
	DebtAmountSom         float64  `json:"debt_amount_som"`
	IsXavfFlagged         bool     `json:"is_xavf_flagged"`
	IsNazoratFlagged      bool     `json:"is_nazorat_flagged"`
	OverdueDays           int      `json:"overdue_days"`
	MonthlyFeeSom         float64  `json:"monthly_fee_som"`
	TeacherShareSom       float64  `json:"teacher_share_som"`
	FatherName            *string  `json:"father_name,omitempty"`
	FatherPhone           *string  `json:"father_phone,omitempty"`
	MotherName            *string  `json:"mother_name,omitempty"`
	MotherPhone           *string  `json:"mother_phone,omitempty"`
	PrimaryParentRelation *string  `json:"primary_parent_relation,omitempty"`
	ParentTelegram        *string  `json:"parent_telegram,omitempty"`
	ParentTelegramChatID  *string  `json:"parent_telegram_chat_id,omitempty"`
	TodayAttendance       *string  `json:"today_attendance,omitempty"`
	ActivityGrade1To5     *int     `json:"activity_grade_1_5,omitempty"`
	AttendanceChangeCount int      `json:"attendance_change_count"`
}

// AttendanceMarkRequest is the payload for POST /api/v1/lessons/{scheduleId}/attendance.
type AttendanceMarkRequest struct {
	StudentID                string   `json:"studentId"`
	Attendance               string   `json:"attendance"` // present, absent, late, excused_support, excused
	LateMinutes              int      `json:"lateMinutes,omitempty"`
	ActivityGrade1To5        *int     `json:"activityGrade1To5,omitempty"`
	VocabDictationScore10    *float64 `json:"vocabDictationScore10,omitempty"`
	TeacherBonusCoins        int      `json:"teacherBonusCoins,omitempty"`
	Reason                   string   `json:"reason,omitempty"`
	ConfirmedOverride        bool     `json:"confirmedOverride"`
}

// AttendanceRecord maps to public.lesson_student_records.
type AttendanceRecord struct {
	RecordID                  string   `json:"record_id"`
	ScheduleID                string   `json:"schedule_id"`
	GroupID                   string   `json:"group_id"`
	StudentID                 string   `json:"student_id"`
	Attendance                string   `json:"attendance"`
	LateMinutes               int      `json:"late_minutes"`
	ActivityGrade1To5         *int     `json:"activity_grade_1_5,omitempty"`
	VocabDictationScore10     *float64 `json:"vocab_dictation_score_10,omitempty"`
	DailyCompositeCircleScore *float64 `json:"daily_composite_circle_score,omitempty"`
	TeacherBonusCoins         int      `json:"teacher_bonus_coins"`
	MarkedByTeacherID         *string  `json:"marked_by_teacher_id,omitempty"`
	MarkedAt                  *string  `json:"marked_at,omitempty"`
	AttendanceChangeCount     int      `json:"attendance_change_count"`
	AttendanceReason          *string  `json:"attendance_reason,omitempty"`
	LastOverrideConfirmed     bool     `json:"last_override_confirmed"`
}

// AttendanceConflictError is returned on 409 Conflict when a 2nd change is attempted without confirmation.
type AttendanceConflictError struct {
	OK                   bool   `json:"ok"`
	RequiresConfirmation bool   `json:"requiresConfirmation"`
	ChangeCount          int    `json:"changeCount"`
	CurrentAttendance    string `json:"currentAttendance,omitempty"`
	Message              string `json:"message"`
}

// DebtorItem represents a student whose payment is overdue or locked.
type DebtorItem struct {
	StudentID     string  `json:"student_id"`
	FullName      string  `json:"full_name"`
	Phone         *string `json:"phone,omitempty"`
	GroupID       string  `json:"group_id"`
	GroupCode     string  `json:"group_code"`
	PaymentStatus string  `json:"payment_status"`
	PaidUntilDate *string `json:"paid_until_date,omitempty"`
	OverdueDays   int     `json:"overdue_days"`
	DebtAmountSom float64 `json:"debt_amount_som"`
}

// FinanceSummaryResponse is returned by GET /api/v1/finance/summary.
type FinanceSummaryResponse struct {
	TeacherID           string       `json:"teacher_id"`
	TeacherName         string       `json:"teacher_name"`
	SalarySharePct      float64      `json:"salary_share_pct"`
	TotalActiveStudents int          `json:"total_active_students"`
	PaidStudentsCount   int          `json:"paid_students_count"`
	DebtorsCount        int          `json:"debtors_count"`
	GrossRevenueSom     float64      `json:"gross_revenue_som"`
	TeacherShareSom     float64      `json:"teacher_share_som"`
	CenterShareSom      float64      `json:"center_share_som"`
	UncollectedDebtSom  float64      `json:"uncollected_debt_som"`
	Debtors             []DebtorItem `json:"debtors"`
}

// TeacherReceptionStat breaks down reception metrics per teacher.
type TeacherReceptionStat struct {
	TeacherID           string  `json:"teacher_id"`
	TeacherName         string  `json:"teacher_name"`
	GroupsCount         int     `json:"groups_count"`
	ActiveStudentsCount int     `json:"active_students_count"`
	TodayPresentCount   int     `json:"today_present_count"`
	TodayAbsentCount    int     `json:"today_absent_count"`
	TodayLateCount      int     `json:"today_late_count"`
	DebtorsCount        int     `json:"debtors_count"`
	OpenTicketsCount    int     `json:"open_tickets_count"`
	AverageKPIPct       float64 `json:"average_kpi_pct"`
}

// ReceptionOverviewResponse is returned by GET /api/v1/reception/overview.
type ReceptionOverviewResponse struct {
	TotalGroups         int                    `json:"total_groups"`
	TotalActiveStudents int                    `json:"total_active_students"`
	TodayPresentTotal   int                    `json:"today_present_total"`
	TodayAbsentTotal    int                    `json:"today_absent_total"`
	TodayLateTotal      int                    `json:"today_late_total"`
	TotalDebtors        int                    `json:"total_debtors"`
	ActiveTicketsCount  int                    `json:"active_tickets_count"`
	Teachers            []TeacherReceptionStat `json:"teachers"`
}

// Ticket maps to public.support_and_reception_tickets.
type Ticket struct {
	TicketID                 string  `json:"ticket_id"`
	TicketType               string  `json:"ticket_type"`
	StudentID                string  `json:"student_id"`
	StudentName              string  `json:"student_name,omitempty"`
	GroupID                  string  `json:"group_id"`
	GroupCode                string  `json:"group_code,omitempty"`
	FromMainTeacherID        *string `json:"from_main_teacher_id,omitempty"`
	AssignedSupportTeacherID *string `json:"assigned_support_teacher_id,omitempty"`
	ReceptionUserID          *string `json:"reception_user_id,omitempty"`
	FromRoom                 *string `json:"from_room,omitempty"`
	TargetSupportRoom        *string `json:"target_support_room,omitempty"`
	WeakTopicTitle           string  `json:"weak_topic_title"`
	ParentContactedAt        *string `json:"parent_contacted_at,omitempty"`
	ParentResponseNote       *string `json:"parent_response_note,omitempty"`
	Status                   string  `json:"status"`
	ResolvedAt               *string `json:"resolved_at,omitempty"`
	CreatedAt                string  `json:"created_at"`
}

// CreateTicketRequest is the payload for POST /api/v1/tickets.
type CreateTicketRequest struct {
	TicketType               string  `json:"ticket_type"`
	StudentID                string  `json:"student_id"`
	GroupID                  string  `json:"group_id"`
	AssignedSupportTeacherID *string `json:"assigned_support_teacher_id,omitempty"`
	FromRoom                 *string `json:"from_room,omitempty"`
	TargetSupportRoom        *string `json:"target_support_room,omitempty"`
	WeakTopicTitle           string  `json:"weak_topic_title,omitempty"`
	ReasonText               string  `json:"reason_text,omitempty"`
}

// UpdateTicketStatusRequest is the payload for PATCH /api/v1/tickets/{ticketId}/status.
type UpdateTicketStatusRequest struct {
	Status             string  `json:"status"`
	ParentResponseNote *string `json:"parent_response_note,omitempty"`
}

// StudentWeeklyRating maps to public.student_weekly_ratings.
type StudentWeeklyRating struct {
	RatingID             string  `json:"rating_id"`
	GroupID              string  `json:"group_id"`
	StudentID            string  `json:"student_id"`
	StudentName          string  `json:"student_name,omitempty"`
	WeekStartDate        string  `json:"week_start_date"`
	WeekEndDate          string  `json:"week_end_date"`
	LessonsCount         int     `json:"lessons_count"`
	AttendancePoints20   float64 `json:"attendance_points_20"`
	ActivityPoints10     float64 `json:"activity_points_10"`
	AIHomeworkPoints40   float64 `json:"ai_homework_points_40"`
	WeeklyQuizPoints30   float64 `json:"weekly_quiz_points_30"`
	TotalWeeklyScore100  float64 `json:"total_weekly_score_100"`
	RatingBand           string  `json:"rating_band"`
	AutoCoinsAwarded     int     `json:"auto_coins_awarded"`
}

// TeacherKPILeaderboard maps to public.teacher_kpi_and_leaderboard.
type TeacherKPILeaderboard struct {
	KPIID                    string  `json:"kpi_id"`
	TeacherID                string  `json:"teacher_id"`
	TeacherName              string  `json:"teacher_name,omitempty"`
	PeriodMonth              string  `json:"period_month"`
	ActivePaidStudentsCount  int     `json:"active_paid_students_count"`
	NewTrialStudentsCount    int     `json:"new_trial_students_count"`
	TrialConvertedCount      int     `json:"trial_converted_count"`
	LostStudentsCount        int     `json:"lost_students_count"`
	PotentialFailCount       int     `json:"potential_fail_count"`
	RedListCount             int     `json:"red_list_count"`
	BlackListCount           int     `json:"black_list_count"`
	AcademicProgressPts40    float64 `json:"academic_progress_pts_40"`
	RetentionPts30           float64 `json:"retention_pts_30"`
	HwCompletionPts20        float64 `json:"hw_completion_pts_20"`
	SystemCompliancePts10    float64 `json:"system_compliance_pts_10"`
	TotalKPIPct              float64 `json:"total_kpi_pct"`
	RankingPosition          *int    `json:"ranking_position,omitempty"`
	EffectiveSalarySharePct  float64 `json:"effective_salary_share_pct"`
}
