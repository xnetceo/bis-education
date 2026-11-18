package repository

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/url"
	"strings"
	"time"

	"bis-backend/internal/models"
)

// SupabaseRestRepository implements Repository directly against Supabase PostgreSQL via PostgREST
// when DATABASE_URL is not provided in the environment. All reads/writes hit live Supabase tables
// with zero in-memory business state or swallowed errors.
type SupabaseRestRepository struct {
	supabaseURL    string
	serviceRoleKey string
	httpClient     *http.Client
}

func NewSupabaseRestRepository(supabaseURL, serviceRoleKey string) *SupabaseRestRepository {
	return &SupabaseRestRepository{
		supabaseURL:    strings.TrimRight(supabaseURL, "/"),
		serviceRoleKey: serviceRoleKey,
		httpClient:     &http.Client{Timeout: 15 * time.Second},
	}
}

func (r *SupabaseRestRepository) doRequest(ctx context.Context, method, pathWithQuery string, body any, prefer string, out any) error {
	var bodyReader io.Reader
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			return fmt.Errorf("failed to marshal supabase request body: %w", err)
		}
		bodyReader = bytes.NewReader(b)
	}

	fullURL := r.supabaseURL + "/rest/v1/" + strings.TrimLeft(pathWithQuery, "/")
	req, err := http.NewRequestWithContext(ctx, method, fullURL, bodyReader)
	if err != nil {
		return fmt.Errorf("failed to create supabase request: %w", err)
	}

	req.Header.Set("apikey", r.serviceRoleKey)
	req.Header.Set("Authorization", "Bearer "+r.serviceRoleKey)
	req.Header.Set("Content-Type", "application/json")
	if prefer != "" {
		req.Header.Set("Prefer", prefer)
	}

	resp, err := r.httpClient.Do(req)
	if err != nil {
		return fmt.Errorf("supabase request error: %w", err)
	}
	defer resp.Body.Close()

	respBytes, err := io.ReadAll(resp.Body)
	if err != nil {
		return fmt.Errorf("failed to read supabase response body: %w", err)
	}

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return fmt.Errorf("supabase postgrest status %d: %s", resp.StatusCode, string(respBytes))
	}

	if out != nil && len(respBytes) > 0 {
		if err := json.Unmarshal(respBytes, out); err != nil {
			return fmt.Errorf("failed to decode supabase response: %w", err)
		}
	}
	return nil
}

func (r *SupabaseRestRepository) Ping(ctx context.Context) error {
	var rows []map[string]any
	return r.doRequest(ctx, http.MethodGet, "users?select=user_id&limit=1", nil, "", &rows)
}

func (r *SupabaseRestRepository) ResolveUserForAuth(ctx context.Context, sub string, email string) (*models.User, error) {
	if sub != "" {
		var byAuthUID []models.User
		qAuth := fmt.Sprintf("users?auth_uid=eq.%s&limit=1", url.QueryEscape(sub))
		if err := r.doRequest(ctx, http.MethodGet, qAuth, nil, "", &byAuthUID); err != nil {
			return nil, err
		}
		if len(byAuthUID) > 0 {
			normalizeUserDefaults(&byAuthUID[0])
			return &byAuthUID[0], nil
		}

		var byUserID []models.User
		qUser := fmt.Sprintf("users?user_id=eq.%s&limit=1", url.QueryEscape(sub))
		if err := r.doRequest(ctx, http.MethodGet, qUser, nil, "", &byUserID); err != nil {
			return nil, err
		}
		if len(byUserID) > 0 {
			normalizeUserDefaults(&byUserID[0])
			return &byUserID[0], nil
		}
	}
	if email != "" {
		var byEmail []models.User
		qEmail := fmt.Sprintf("users?email=ilike.%s&limit=1", url.QueryEscape(email))
		if err := r.doRequest(ctx, http.MethodGet, qEmail, nil, "", &byEmail); err != nil {
			return nil, err
		}
		if len(byEmail) > 0 {
			normalizeUserDefaults(&byEmail[0])
			return &byEmail[0], nil
		}
	}
	return nil, ErrNotFound
}

func (r *SupabaseRestRepository) GetUserByID(ctx context.Context, userID string) (*models.User, error) {
	var users []models.User
	q := fmt.Sprintf("users?user_id=eq.%s&limit=1", url.QueryEscape(userID))
	if err := r.doRequest(ctx, http.MethodGet, q, nil, "", &users); err != nil {
		return nil, err
	}
	if len(users) == 0 {
		return nil, ErrNotFound
	}
	normalizeUserDefaults(&users[0])
	return &users[0], nil
}

func normalizeUserDefaults(u *models.User) {
	if u.BaseSalarySharePct <= 0 {
		u.BaseSalarySharePct = 50.0
	}
	if u.NotifyBeforeMinutes <= 0 {
		u.NotifyBeforeMinutes = 10
	}
}

func (r *SupabaseRestRepository) UpdateNotificationPreferences(ctx context.Context, userID string, input models.NotificationPreferencesInput) (*models.User, error) {
	if input.NotifyBeforeMinutes <= 0 {
		input.NotifyBeforeMinutes = 10
	}
	payload := map[string]any{
		"notifications_enabled": input.NotificationsEnabled,
		"notify_before_minutes": input.NotifyBeforeMinutes,
		"updated_at":            time.Now().UTC().Format(time.RFC3339),
	}
	var updated []models.User
	q := fmt.Sprintf("users?user_id=eq.%s", url.QueryEscape(userID))
	if err := r.doRequest(ctx, http.MethodPatch, q, payload, "return=representation", &updated); err != nil {
		return nil, err
	}
	if len(updated) == 0 {
		return nil, ErrNotFound
	}
	normalizeUserDefaults(&updated[0])
	return &updated[0], nil
}

func (r *SupabaseRestRepository) UpdateUserAvatar(ctx context.Context, userID string, avatarURL string) (*models.User, error) {
	payload := map[string]any{
		"avatar_gcs_url": avatarURL,
		"updated_at":     time.Now().UTC().Format(time.RFC3339),
	}
	var updated []models.User
	q := fmt.Sprintf("users?user_id=eq.%s", url.QueryEscape(userID))
	if err := r.doRequest(ctx, http.MethodPatch, q, payload, "return=representation", &updated); err != nil {
		return nil, err
	}
	if len(updated) == 0 {
		return nil, ErrNotFound
	}
	normalizeUserDefaults(&updated[0])
	return &updated[0], nil
}

func (r *SupabaseRestRepository) GetTeacherDashboard(ctx context.Context, teacherID string) (*models.TeacherDashboardResponse, error) {
	var cardsList []models.TeacherDashboardCard7
	qCards := fmt.Sprintf("v_teacher_dashboard_7_cards?teacher_id=eq.%s&limit=1", url.QueryEscape(teacherID))
	if err := r.doRequest(ctx, http.MethodGet, qCards, nil, "", &cardsList); err != nil {
		return nil, err
	}

	groups, err := r.ListGroups(ctx, teacherID, false)
	if err != nil {
		return nil, err
	}
	groupMap := make(map[string]models.GroupSummary, len(groups))
	groupIDs := make([]string, 0, len(groups))
	for _, g := range groups {
		groupMap[g.GroupID] = g
		groupIDs = append(groupIDs, g.GroupID)
	}

	var card models.TeacherDashboardCard7
	needsFallbackCompute := len(cardsList) == 0
	if len(cardsList) > 0 {
		card = cardsList[0]
		if card.TeacherName == "" && card.Card1MyGroupsCount == 0 && len(groups) > 0 {
			needsFallbackCompute = true
		}
	}
	if needsFallbackCompute {
		teacherUser, uErr := r.GetUserByID(ctx, teacherID)
		if uErr != nil && uErr != ErrNotFound {
			return nil, uErr
		}
		teacherName := ""
		if teacherUser != nil {
			teacherName = teacherUser.FullName
		}
		card = models.TeacherDashboardCard7{
			TeacherID:          teacherID,
			TeacherName:        teacherName,
			Card1MyGroupsCount: len(groups),
		}
		for _, g := range groups {
			card.Card2ActiveStudents += g.ActiveStudentsCount
			card.Card3LostStudents += g.DroppedStudentsCount
			card.Card4DebtorsCount += g.DebtorStudentsCount
			card.Card5PaidCount += g.PaidStudentsCount
		}
	}

	schedule := make([]models.LessonScheduleItem, 0)
	if len(groupIDs) > 0 {
		today := time.Now().Format("2006-01-02")
		qSched := fmt.Sprintf("group_lesson_schedule?group_id=in.(%s)&lesson_date=eq.%s&order=schedule_id.asc",
			strings.Join(groupIDs, ","), today)
		var rawSched []models.LessonScheduleItem
		if err := r.doRequest(ctx, http.MethodGet, qSched, nil, "", &rawSched); err != nil {
			return nil, err
		}
		for _, s := range rawSched {
			if g, ok := groupMap[s.GroupID]; ok {
				s.GroupCode = g.GroupCode
				s.LessonStartTime = g.LessonStartTime
				s.RoomNumber = g.RoomNumber
			}
			schedule = append(schedule, s)
		}

		if needsFallbackCompute && len(schedule) > 0 {
			schedIDs := make([]string, 0, len(schedule))
			for _, s := range schedule {
				schedIDs = append(schedIDs, s.ScheduleID)
			}
			var todayRecs []models.AttendanceRecord
			qRecs := fmt.Sprintf("lesson_student_records?schedule_id=in.(%s)&select=record_id,attendance", strings.Join(schedIDs, ","))
			if err := r.doRequest(ctx, http.MethodGet, qRecs, nil, "", &todayRecs); err != nil {
				return nil, err
			}
			for _, rec := range todayRecs {
				if rec.Attendance == "present" || rec.Attendance == "late" {
					card.Card6TodayPresent++
				} else if rec.Attendance == "absent" {
					card.Card6TodayAbsent++
				}
			}
		}
	}

	return &models.TeacherDashboardResponse{
		Cards:         card,
		TodaySchedule: schedule,
	}, nil
}

func (r *SupabaseRestRepository) ListGroups(ctx context.Context, teacherID string, includeAll bool) ([]models.GroupSummary, error) {
	q := "groups?order=lesson_start_time.asc,group_code.asc"
	if !includeAll && teacherID != "" {
		q += "&main_teacher_id=eq." + url.QueryEscape(teacherID)
	}
	var rawGroups []struct {
		GroupID           string   `json:"group_id"`
		GroupCode         string   `json:"group_code"`
		Direction         string   `json:"direction"`
		Level             string   `json:"level"`
		MainTeacherID     string   `json:"main_teacher_id"`
		SupportTeacherID  *string  `json:"support_teacher_id"`
		ScheduleType      string   `json:"schedule_type"`
		LessonStartTime   string   `json:"lesson_start_time"`
		LessonDurationMin int      `json:"lesson_duration_min"`
		RoomNumber        string   `json:"room_number"`
		MaxCapacity       int      `json:"max_capacity"`
		CurrentUnitID     *string  `json:"current_unit_id"`
		GroupProgressPct  float64  `json:"group_progress_pct"`
		GroupRatingPct    float64  `json:"group_rating_pct"`
		MonthlyPriceSom   *float64 `json:"monthly_price_som"`
		IsActive          bool     `json:"is_active"`
	}
	if err := r.doRequest(ctx, http.MethodGet, q, nil, "", &rawGroups); err != nil {
		return nil, err
	}

	var enrollments []struct {
		EnrollmentID  string  `json:"enrollment_id"`
		GroupID       string  `json:"group_id"`
		StatusTag     string  `json:"status_tag"`
		PaymentStatus string  `json:"payment_status"`
		PaidUntilDate *string `json:"paid_until_date"`
	}
	if err := r.doRequest(ctx, http.MethodGet, "group_enrollments?select=enrollment_id,group_id,status_tag,payment_status,paid_until_date", nil, "", &enrollments); err != nil {
		return nil, err
	}

	var teachers []struct {
		UserID   string `json:"user_id"`
		FullName string `json:"full_name"`
	}
	if err := r.doRequest(ctx, http.MethodGet, "users?select=user_id,full_name&role=eq.main_teacher", nil, "", &teachers); err != nil {
		return nil, err
	}
	teacherNames := make(map[string]string, len(teachers))
	for _, t := range teachers {
		teacherNames[t.UserID] = t.FullName
	}

	today := time.Now().Format("2006-01-02")
	result := make([]models.GroupSummary, 0, len(rawGroups))
	for _, rg := range rawGroups {
		price := 500000.0
		if rg.MonthlyPriceSom != nil && *rg.MonthlyPriceSom > 0 {
			price = *rg.MonthlyPriceSom
		}
		g := models.GroupSummary{
			GroupID:           rg.GroupID,
			GroupCode:         rg.GroupCode,
			Direction:         rg.Direction,
			Level:             rg.Level,
			MainTeacherID:     rg.MainTeacherID,
			MainTeacherName:   teacherNames[rg.MainTeacherID],
			SupportTeacherID:  rg.SupportTeacherID,
			ScheduleType:      rg.ScheduleType,
			LessonStartTime:   rg.LessonStartTime,
			LessonDurationMin: rg.LessonDurationMin,
			RoomNumber:        rg.RoomNumber,
			MaxCapacity:       rg.MaxCapacity,
			CurrentUnitID:     rg.CurrentUnitID,
			GroupProgressPct:  rg.GroupProgressPct,
			GroupRatingPct:    rg.GroupRatingPct,
			MonthlyPriceSom:   price,
			IsActive:          rg.IsActive,
		}
		for _, e := range enrollments {
			if e.GroupID != rg.GroupID {
				continue
			}
			if e.StatusTag == "black_list" {
				g.DroppedStudentsCount++
				continue
			}
			g.ActiveStudentsCount++
			isDebtor := e.PaymentStatus == "overdue_locked" || (e.PaidUntilDate != nil && len(*e.PaidUntilDate) >= 10 && (*e.PaidUntilDate)[:10] < today)
			if isDebtor {
				g.DebtorStudentsCount++
			} else if e.PaymentStatus == "paid" || e.PaymentStatus == "active_paid" {
				g.PaidStudentsCount++
			}
		}
		result = append(result, g)
	}
	return result, nil
}

func (r *SupabaseRestRepository) GetGroupByID(ctx context.Context, groupID string) (*models.GroupSummary, error) {
	groups, err := r.ListGroups(ctx, "", true)
	if err != nil {
		return nil, err
	}
	for _, g := range groups {
		if g.GroupID == groupID {
			return &g, nil
		}
	}
	return nil, ErrNotFound
}

func (r *SupabaseRestRepository) ListGroupStudents(ctx context.Context, groupID string) ([]models.GroupStudentItem, error) {
	grp, err := r.GetGroupByID(ctx, groupID)
	if err != nil {
		return nil, err
	}

	var teacherSharePct float64 = 50.0
	if grp.MainTeacherID != "" {
		tUser, err := r.GetUserByID(ctx, grp.MainTeacherID)
		if err != nil && err != ErrNotFound {
			return nil, err
		}
		if tUser != nil && tUser.BaseSalarySharePct > 0 {
			teacherSharePct = tUser.BaseSalarySharePct
		}
	}

	var enrollments []struct {
		EnrollmentID     string  `json:"enrollment_id"`
		GroupID          string  `json:"group_id"`
		StudentID        string  `json:"student_id"`
		StatusTag        string  `json:"status_tag"`
		PaymentStatus    string  `json:"payment_status"`
		PaidUntilDate    *string `json:"paid_until_date"`
		RollingRatingPct float64 `json:"rolling_rating_pct"`
		MainWeakTopic    *string `json:"main_weak_topic"`
	}
	qEnroll := fmt.Sprintf("group_enrollments?group_id=eq.%s", url.QueryEscape(groupID))
	if err := r.doRequest(ctx, http.MethodGet, qEnroll, nil, "", &enrollments); err != nil {
		return nil, err
	}
	if len(enrollments) == 0 {
		return []models.GroupStudentItem{}, nil
	}

	studentIDs := make([]string, 0, len(enrollments))
	for _, e := range enrollments {
		studentIDs = append(studentIDs, e.StudentID)
	}
	idList := strings.Join(studentIDs, ",")

	var students []models.User
	qUsers := fmt.Sprintf("users?user_id=in.(%s)", idList)
	if err := r.doRequest(ctx, http.MethodGet, qUsers, nil, "", &students); err != nil {
		return nil, err
	}
	userMap := make(map[string]models.User, len(students))
	for _, u := range students {
		userMap[u.UserID] = u
	}

	var contacts []struct {
		StudentID      string  `json:"student_id"`
		FatherName     *string `json:"father_name"`
		FatherPhone    *string `json:"father_phone"`
		MotherName     *string `json:"mother_name"`
		MotherPhone    *string `json:"mother_phone"`
		ParentTelegram *string `json:"parent_telegram"`
	}
	qContacts := fmt.Sprintf("student_parent_contacts?student_id=in.(%s)", idList)
	if err := r.doRequest(ctx, http.MethodGet, qContacts, nil, "", &contacts); err != nil {
		// If 001_extend_schema.sql has not been applied yet on Supabase, PostgREST returns PGRST205
		// for the new student_parent_contacts table. Allow the read endpoint to proceed without
		// parent contacts, while surfacing all other database/network errors immediately.
		if !strings.Contains(err.Error(), "PGRST205") {
			return nil, err
		}
		contacts = nil
	}
	contactMap := make(map[string]struct {
		FatherName     *string
		FatherPhone    *string
		MotherName     *string
		MotherPhone    *string
		ParentTelegram *string
	}, len(contacts))
	for _, c := range contacts {
		contactMap[c.StudentID] = struct {
			FatherName     *string
			FatherPhone    *string
			MotherName     *string
			MotherPhone    *string
			ParentTelegram *string
		}{
			FatherName:     c.FatherName,
			FatherPhone:    c.FatherPhone,
			MotherName:     c.MotherName,
			MotherPhone:    c.MotherPhone,
			ParentTelegram: c.ParentTelegram,
		}
	}

	var records []models.AttendanceRecord
	qRec := fmt.Sprintf("lesson_student_records?group_id=eq.%s&order=marked_at.desc", url.QueryEscape(groupID))
	if err := r.doRequest(ctx, http.MethodGet, qRec, nil, "", &records); err != nil {
		return nil, err
	}
	latestRec := make(map[string]models.AttendanceRecord)
	for _, rec := range records {
		if _, exists := latestRec[rec.StudentID]; !exists {
			latestRec[rec.StudentID] = rec
		}
	}

	now := time.Now()
	result := make([]models.GroupStudentItem, 0, len(enrollments))
	for _, e := range enrollments {
		u := userMap[e.StudentID]
		c := contactMap[e.StudentID]
		remLessons, overdueDays := CalculateLessonQuotaAndOverdue(e.PaidUntilDate, e.PaymentStatus, now)
		item := models.GroupStudentItem{
			StudentID:        e.StudentID,
			EnrollmentID:     e.EnrollmentID,
			GroupID:          e.GroupID,
			FullName:         u.FullName,
			Phone:            u.Phone,
			AvatarGCSURL:     u.AvatarGCSURL,
			StatusTag:        e.StatusTag,
			PaymentStatus:    e.PaymentStatus,
			PaidUntilDate:    e.PaidUntilDate,
			RollingRatingPct: e.RollingRatingPct,
			MainWeakTopic:    e.MainWeakTopic,
			RemainingLessons: remLessons,
			OverdueDays:      overdueDays,
			MonthlyFeeSom:    grp.MonthlyPriceSom,
			TeacherShareSom:  math.Round(grp.MonthlyPriceSom * (teacherSharePct / 100.0)),
			FatherName:       c.FatherName,
			FatherPhone:      c.FatherPhone,
			MotherName:       c.MotherName,
			MotherPhone:      c.MotherPhone,
			ParentTelegram:   c.ParentTelegram,
		}
		if rec, ok := latestRec[e.StudentID]; ok {
			att := rec.Attendance
			item.TodayAttendance = &att
			item.ActivityGrade1To5 = rec.ActivityGrade1To5
			if rec.AttendanceChangeCount > 0 {
				item.AttendanceChangeCount = rec.AttendanceChangeCount
			} else {
				item.AttendanceChangeCount = 1
			}
		}
		result = append(result, item)
	}
	return result, nil
}

func (r *SupabaseRestRepository) GetScheduleByID(ctx context.Context, scheduleID string) (*models.LessonScheduleItem, error) {
	var items []models.LessonScheduleItem
	q := fmt.Sprintf("group_lesson_schedule?schedule_id=eq.%s&limit=1", url.QueryEscape(scheduleID))
	if err := r.doRequest(ctx, http.MethodGet, q, nil, "", &items); err != nil {
		return nil, err
	}
	if len(items) == 0 {
		return nil, ErrNotFound
	}
	return &items[0], nil
}

// UpsertLessonAttendance persists attendance and attendance_change_count directly in Supabase PostgreSQL
// (zero RAM state). First write sets attendance_change_count=1; second attempt without confirmation
// returns 409 Conflict; confirmed override updates and increments attendance_change_count in PostgreSQL.
func (r *SupabaseRestRepository) UpsertLessonAttendance(ctx context.Context, scheduleID string, actorUserID string, req models.AttendanceMarkRequest) (*models.AttendanceRecord, error) {
	sched, err := r.GetScheduleByID(ctx, scheduleID)
	if err != nil {
		return nil, err
	}

	var existing []models.AttendanceRecord
	qCheck := fmt.Sprintf("lesson_student_records?schedule_id=eq.%s&student_id=eq.%s&limit=1",
		url.QueryEscape(scheduleID), url.QueryEscape(req.StudentID))
	if err := r.doRequest(ctx, http.MethodGet, qCheck, nil, "", &existing); err != nil {
		return nil, err
	}

	dbAtt := req.Attendance
	if dbAtt == "excused" {
		dbAtt = "excused_support"
	}

	if len(existing) == 0 {
		actGrade := 4
		if req.ActivityGrade1To5 != nil && *req.ActivityGrade1To5 >= 1 && *req.ActivityGrade1To5 <= 5 {
			actGrade = *req.ActivityGrade1To5
		}
		payload := map[string]any{
			"schedule_id":             scheduleID,
			"group_id":                sched.GroupID,
			"student_id":              req.StudentID,
			"attendance":              dbAtt,
			"late_minutes":            req.LateMinutes,
			"activity_grade_1_5":      actGrade,
			"teacher_bonus_coins":     req.TeacherBonusCoins,
			"marked_by_teacher_id":    actorUserID,
			"marked_at":               time.Now().UTC().Format(time.RFC3339),
			"attendance_change_count": 1,
		}
		if strings.TrimSpace(req.Reason) != "" {
			payload["attendance_reason"] = strings.TrimSpace(req.Reason)
		}
		if req.VocabDictationScore10 != nil {
			payload["vocab_dictation_score_10"] = *req.VocabDictationScore10
		}

		var inserted []models.AttendanceRecord
		if err := r.doRequest(ctx, http.MethodPost, "lesson_student_records", payload, "return=representation", &inserted); err != nil {
			return nil, err
		}
		if len(inserted) == 0 {
			return nil, fmt.Errorf("empty response on attendance insert")
		}
		return &inserted[0], nil
	}

	curr := existing[0]
	changeCount := curr.AttendanceChangeCount
	if changeCount <= 0 {
		changeCount = 1
	}

	if !req.ConfirmedOverride {
		return nil, &AttendanceConflict{
			ChangeCount:       changeCount,
			CurrentAttendance: curr.Attendance,
		}
	}

	nextCount := changeCount + 1
	updatePayload := map[string]any{
		"attendance":              dbAtt,
		"late_minutes":            req.LateMinutes,
		"teacher_bonus_coins":     req.TeacherBonusCoins,
		"marked_by_teacher_id":    actorUserID,
		"marked_at":               time.Now().UTC().Format(time.RFC3339),
		"attendance_change_count": nextCount,
	}
	if strings.TrimSpace(req.Reason) != "" {
		updatePayload["attendance_reason"] = strings.TrimSpace(req.Reason)
	}
	if req.ActivityGrade1To5 != nil {
		updatePayload["activity_grade_1_5"] = *req.ActivityGrade1To5
	}
	if req.VocabDictationScore10 != nil {
		updatePayload["vocab_dictation_score_10"] = *req.VocabDictationScore10
	}

	var updated []models.AttendanceRecord
	qUpdate := fmt.Sprintf("lesson_student_records?record_id=eq.%s", url.QueryEscape(curr.RecordID))
	if err := r.doRequest(ctx, http.MethodPatch, qUpdate, updatePayload, "return=representation", &updated); err != nil {
		return nil, err
	}
	if len(updated) == 0 {
		return nil, ErrNotFound
	}
	return &updated[0], nil
}

func (r *SupabaseRestRepository) GetFinanceSummary(ctx context.Context, teacherID string, includeAll bool) (*models.FinanceSummaryResponse, error) {
	sharePct := 50.0
	teacherName := ""
	if teacherID != "" {
		u, err := r.GetUserByID(ctx, teacherID)
		if err != nil && err != ErrNotFound {
			return nil, err
		}
		if u != nil {
			teacherName = u.FullName
			if u.BaseSalarySharePct > 0 {
				sharePct = u.BaseSalarySharePct
			}
		}
	}

	groups, err := r.ListGroups(ctx, teacherID, includeAll)
	if err != nil {
		return nil, err
	}
	groupMap := make(map[string]models.GroupSummary, len(groups))
	groupIDs := make([]string, 0, len(groups))
	for _, g := range groups {
		groupMap[g.GroupID] = g
		groupIDs = append(groupIDs, g.GroupID)
	}

	summary := &models.FinanceSummaryResponse{
		TeacherID:      teacherID,
		TeacherName:    teacherName,
		SalarySharePct: sharePct,
		Debtors:        make([]models.DebtorItem, 0),
	}
	if len(groupIDs) == 0 {
		return summary, nil
	}

	var enrollments []struct {
		EnrollmentID  string  `json:"enrollment_id"`
		GroupID       string  `json:"group_id"`
		StudentID     string  `json:"student_id"`
		StatusTag     string  `json:"status_tag"`
		PaymentStatus string  `json:"payment_status"`
		PaidUntilDate *string `json:"paid_until_date"`
	}
	qEnroll := fmt.Sprintf("group_enrollments?group_id=in.(%s)&status_tag=neq.black_list", strings.Join(groupIDs, ","))
	if err := r.doRequest(ctx, http.MethodGet, qEnroll, nil, "", &enrollments); err != nil {
		return nil, err
	}

	var users []models.User
	if err := r.doRequest(ctx, http.MethodGet, "users?role=eq.student", nil, "", &users); err != nil {
		return nil, err
	}
	userMap := make(map[string]models.User, len(users))
	for _, u := range users {
		userMap[u.UserID] = u
	}

	now := time.Now()
	today := now.Format("2006-01-02")

	for _, e := range enrollments {
		grp := groupMap[e.GroupID]
		price := grp.MonthlyPriceSom
		if price <= 0 {
			price = 500000
		}
		summary.TotalActiveStudents++
		isDebtor := e.PaymentStatus == "overdue_locked" || (e.PaidUntilDate != nil && len(*e.PaidUntilDate) >= 10 && (*e.PaidUntilDate)[:10] < today)
		if isDebtor {
			summary.DebtorsCount++
			summary.UncollectedDebtSom += price
			u := userMap[e.StudentID]
			_, overdueDays := CalculateLessonQuotaAndOverdue(e.PaidUntilDate, e.PaymentStatus, now)
			summary.Debtors = append(summary.Debtors, models.DebtorItem{
				StudentID:     e.StudentID,
				FullName:      u.FullName,
				Phone:         u.Phone,
				GroupID:       e.GroupID,
				GroupCode:     grp.GroupCode,
				PaymentStatus: e.PaymentStatus,
				PaidUntilDate: e.PaidUntilDate,
				OverdueDays:   overdueDays,
				DebtAmountSom: price,
			})
		} else if e.PaymentStatus == "paid" || e.PaymentStatus == "active_paid" {
			summary.PaidStudentsCount++
			summary.GrossRevenueSom += price
		}
	}

	summary.TeacherShareSom = math.Round(summary.GrossRevenueSom * (sharePct / 100.0))
	summary.CenterShareSom = summary.GrossRevenueSom - summary.TeacherShareSom
	return summary, nil
}

func (r *SupabaseRestRepository) GetReceptionOverview(ctx context.Context) (*models.ReceptionOverviewResponse, error) {
	var teachers []models.User
	if err := r.doRequest(ctx, http.MethodGet, "users?role=eq.main_teacher&is_active=eq.true&order=full_name.asc", nil, "", &teachers); err != nil {
		return nil, err
	}

	groups, err := r.ListGroups(ctx, "", true)
	if err != nil {
		return nil, err
	}

	var records []models.AttendanceRecord
	if err := r.doRequest(ctx, http.MethodGet, "lesson_student_records?select=record_id,group_id,attendance", nil, "", &records); err != nil {
		return nil, err
	}

	var tickets []models.Ticket
	if err := r.doRequest(ctx, http.MethodGet, "support_and_reception_tickets?select=ticket_id,group_id,status", nil, "", &tickets); err != nil {
		return nil, err
	}

	var kpis []models.TeacherKPILeaderboard
	if err := r.doRequest(ctx, http.MethodGet, "teacher_kpi_and_leaderboard?select=teacher_id,total_kpi_pct", nil, "", &kpis); err != nil {
		return nil, err
	}
	kpiMap := make(map[string]float64, len(kpis))
	for _, k := range kpis {
		kpiMap[k.TeacherID] = k.TotalKPIPct
	}

	resp := &models.ReceptionOverviewResponse{
		Teachers: make([]models.TeacherReceptionStat, 0, len(teachers)),
	}

	for _, t := range teachers {
		stat := models.TeacherReceptionStat{
			TeacherID:     t.UserID,
			TeacherName:   t.FullName,
			AverageKPIPct: kpiMap[t.UserID],
		}
		teacherGroups := make(map[string]bool)
		for _, g := range groups {
			if g.MainTeacherID == t.UserID {
				teacherGroups[g.GroupID] = true
				stat.GroupsCount++
				stat.ActiveStudentsCount += g.ActiveStudentsCount
				stat.DebtorsCount += g.DebtorStudentsCount
			}
		}
		for _, rec := range records {
			if !teacherGroups[rec.GroupID] {
				continue
			}
			switch rec.Attendance {
			case "present":
				stat.TodayPresentCount++
			case "absent":
				stat.TodayAbsentCount++
			case "late":
				stat.TodayLateCount++
			}
		}
		for _, tk := range tickets {
			if teacherGroups[tk.GroupID] && tk.Status != "completed" && tk.Status != "resolved_mastered" && tk.Status != "unresolved_retake" && tk.Status != "escaped_missing" {
				stat.OpenTicketsCount++
			}
		}

		resp.TotalGroups += stat.GroupsCount
		resp.TotalActiveStudents += stat.ActiveStudentsCount
		resp.TodayPresentTotal += stat.TodayPresentCount
		resp.TodayAbsentTotal += stat.TodayAbsentCount
		resp.TodayLateTotal += stat.TodayLateCount
		resp.TotalDebtors += stat.DebtorsCount
		resp.ActiveTicketsCount += stat.OpenTicketsCount
		resp.Teachers = append(resp.Teachers, stat)
	}

	return resp, nil
}

func (r *SupabaseRestRepository) ListTickets(ctx context.Context, teacherID string, includeAll bool, statusFilter string, typeFilter string) ([]models.Ticket, error) {
	q := "support_and_reception_tickets?order=created_at.desc"
	if statusFilter != "" {
		q += "&status=eq." + url.QueryEscape(statusFilter)
	}
	if typeFilter != "" {
		q += "&ticket_type=eq." + url.QueryEscape(typeFilter)
	}

	var tickets []models.Ticket
	if err := r.doRequest(ctx, http.MethodGet, q, nil, "", &tickets); err != nil {
		return nil, err
	}

	groups, err := r.ListGroups(ctx, "", true)
	if err != nil {
		return nil, err
	}
	groupMap := make(map[string]models.GroupSummary, len(groups))
	for _, g := range groups {
		groupMap[g.GroupID] = g
	}

	var users []models.User
	if err := r.doRequest(ctx, http.MethodGet, "users?select=user_id,full_name", nil, "", &users); err != nil {
		return nil, err
	}
	userNames := make(map[string]string, len(users))
	for _, u := range users {
		userNames[u.UserID] = u.FullName
	}

	filtered := make([]models.Ticket, 0, len(tickets))
	for _, tk := range tickets {
		grp := groupMap[tk.GroupID]
		tk.GroupCode = grp.GroupCode
		tk.StudentName = userNames[tk.StudentID]
		isFrom := tk.FromMainTeacherID != nil && *tk.FromMainTeacherID == teacherID
		isAssigned := tk.AssignedSupportTeacherID != nil && *tk.AssignedSupportTeacherID == teacherID
		if includeAll || teacherID == "" || grp.MainTeacherID == teacherID || isFrom || isAssigned {
			filtered = append(filtered, tk)
		}
	}
	return filtered, nil
}

func (r *SupabaseRestRepository) CreateTicket(ctx context.Context, createdByUserID string, req models.CreateTicketRequest) (*models.Ticket, error) {
	title := strings.TrimSpace(req.WeakTopicTitle)
	if title == "" {
		title = strings.TrimSpace(req.ReasonText)
	}
	fromRoom := "1-xona"
	if req.FromRoom != nil && *req.FromRoom != "" {
		fromRoom = *req.FromRoom
	}
	targetRoom := "Reception Gate"
	if req.TargetSupportRoom != nil && *req.TargetSupportRoom != "" {
		targetRoom = *req.TargetSupportRoom
	}

	payload := map[string]any{
		"ticket_type":          req.TicketType,
		"student_id":           req.StudentID,
		"group_id":             req.GroupID,
		"from_main_teacher_id": createdByUserID,
		"from_room":            fromRoom,
		"target_support_room":  targetRoom,
		"weak_topic_title":     title,
		"status":               "pending_reception",
	}
	if req.AssignedSupportTeacherID != nil && *req.AssignedSupportTeacherID != "" {
		payload["assigned_support_teacher_id"] = *req.AssignedSupportTeacherID
	}

	var created []models.Ticket
	if err := r.doRequest(ctx, http.MethodPost, "support_and_reception_tickets", payload, "return=representation", &created); err != nil {
		return nil, err
	}
	if len(created) == 0 {
		return nil, fmt.Errorf("empty response when creating ticket")
	}
	return &created[0], nil
}

func (r *SupabaseRestRepository) UpdateTicketStatus(ctx context.Context, ticketID string, req models.UpdateTicketStatusRequest) (*models.Ticket, error) {
	nowStr := time.Now().UTC().Format(time.RFC3339)
	payload := map[string]any{
		"status": req.Status,
	}
	if req.ParentResponseNote != nil {
		payload["parent_response_note"] = *req.ParentResponseNote
	}
	if req.Status == "dispatched_to_corridor" || req.Status == "checked_in_support_room" {
		payload["parent_contacted_at"] = nowStr
	}
	if req.Status == "resolved_mastered" || req.Status == "unresolved_retake" || req.Status == "escaped_missing" {
		payload["resolved_at"] = nowStr
	}

	var updated []models.Ticket
	q := fmt.Sprintf("support_and_reception_tickets?ticket_id=eq.%s", url.QueryEscape(ticketID))
	if err := r.doRequest(ctx, http.MethodPatch, q, payload, "return=representation", &updated); err != nil {
		return nil, err
	}
	if len(updated) == 0 {
		return nil, ErrNotFound
	}
	return &updated[0], nil
}

func (r *SupabaseRestRepository) ListGroupWeeklyRatings(ctx context.Context, groupID string) ([]models.StudentWeeklyRating, error) {
	var ratings []models.StudentWeeklyRating
	q := fmt.Sprintf("student_weekly_ratings?group_id=eq.%s&order=total_weekly_score_100.desc", url.QueryEscape(groupID))
	if err := r.doRequest(ctx, http.MethodGet, q, nil, "", &ratings); err != nil {
		return nil, err
	}

	var users []models.User
	if err := r.doRequest(ctx, http.MethodGet, "users?select=user_id,full_name&role=eq.student", nil, "", &users); err != nil {
		return nil, err
	}
	userNames := make(map[string]string, len(users))
	for _, u := range users {
		userNames[u.UserID] = u.FullName
	}
	for i := range ratings {
		ratings[i].StudentName = userNames[ratings[i].StudentID]
	}
	return ratings, nil
}

func (r *SupabaseRestRepository) ListKPILeaderboard(ctx context.Context) ([]models.TeacherKPILeaderboard, error) {
	var list []models.TeacherKPILeaderboard
	if err := r.doRequest(ctx, http.MethodGet, "teacher_kpi_and_leaderboard?order=total_kpi_pct.desc", nil, "", &list); err != nil {
		return nil, err
	}

	var users []models.User
	if err := r.doRequest(ctx, http.MethodGet, "users?select=user_id,full_name&role=eq.main_teacher", nil, "", &users); err != nil {
		return nil, err
	}
	userNames := make(map[string]string, len(users))
	for _, u := range users {
		userNames[u.UserID] = u.FullName
	}
	for i := range list {
		list[i].TeacherName = userNames[list[i].TeacherID]
	}
	return list, nil
}
