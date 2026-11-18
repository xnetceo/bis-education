package handler_test

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"math"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"bis-backend/internal/handler"
	"bis-backend/internal/middleware"
	"bis-backend/internal/models"
	"bis-backend/internal/repository"
	"bis-backend/internal/service"

	"github.com/go-chi/chi/v5"
	"github.com/golang-jwt/jwt/v5"
)

const testJWTSecret = "unit-test-supabase-jwt-secret-key-2026"

// mockRepo is an isolated test double implementing repository.Repository for unit testing.
type mockRepo struct {
	users       map[string]models.User
	groups      map[string]models.GroupSummary
	schedules   map[string]models.LessonScheduleItem
	records     map[string]models.AttendanceRecord
	enrollments []struct {
		StudentID     string
		FullName      string
		GroupID       string
		GroupCode     string
		PaymentStatus string
		PaidUntilDate *string
		MonthlyPrice  float64
	}
	tickets []models.Ticket
}

func newMockRepo() *mockRepo {
	pastDate := time.Now().AddDate(0, 0, -5).Format("2006-01-02")
	futureDate := time.Now().AddDate(0, 0, 20).Format("2006-01-02")

	return &mockRepo{
		users: map[string]models.User{
			"teacher-1": {
				UserID:             "teacher-1",
				Role:               models.RoleMainTeacher,
				FullName:           "Diyor Axunov",
				BaseSalarySharePct: 50.0,
				IsActive:           true,
			},
			"teacher-2": {
				UserID:             "teacher-2",
				Role:               models.RoleMainTeacher,
				FullName:           "Malika Karimova",
				BaseSalarySharePct: 50.0,
				IsActive:           true,
			},
			"reception-1": {
				UserID:   "reception-1",
				Role:     models.RoleReception,
				FullName: "Reception Admin",
				IsActive: true,
			},
		},
		groups: map[string]models.GroupSummary{
			"group-1": {
				GroupID:         "group-1",
				GroupCode:       "ENG-512",
				Direction:       "general_english",
				Level:           "B1_pre_intermediate",
				MainTeacherID:   "teacher-1",
				MonthlyPriceSom: 500000,
				IsActive:        true,
			},
			"group-2": {
				GroupID:         "group-2",
				GroupCode:       "IELTS-701",
				Direction:       "ielts",
				Level:           "IELTS_band_7_plus",
				MainTeacherID:   "teacher-2",
				MonthlyPriceSom: 500000,
				IsActive:        true,
			},
		},
		schedules: map[string]models.LessonScheduleItem{
			"sched-1": {
				ScheduleID: "sched-1",
				GroupID:    "group-1",
				GroupCode:  "ENG-512",
				LessonDate: time.Now().Format("2006-01-02"),
			},
			"sched-2": {
				ScheduleID: "sched-2",
				GroupID:    "group-2",
				GroupCode:  "IELTS-701",
				LessonDate: time.Now().Format("2006-01-02"),
			},
		},
		records: make(map[string]models.AttendanceRecord),
		enrollments: []struct {
			StudentID     string
			FullName      string
			GroupID       string
			GroupCode     string
			PaymentStatus string
			PaidUntilDate *string
			MonthlyPrice  float64
		}{
			{
				StudentID:     "student-1",
				FullName:      "Aliyev Sardor",
				GroupID:       "group-1",
				GroupCode:     "ENG-512",
				PaymentStatus: "paid",
				PaidUntilDate: &futureDate,
				MonthlyPrice:  500000,
			},
			{
				StudentID:     "student-2",
				FullName:      "Baxtiyorov Sardor",
				GroupID:       "group-1",
				GroupCode:     "ENG-512",
				PaymentStatus: "paid",
				PaidUntilDate: &futureDate,
				MonthlyPrice:  500000,
			},
			{
				StudentID:     "student-3",
				FullName:      "Qodirov Ulug'bek",
				GroupID:       "group-1",
				GroupCode:     "ENG-512",
				PaymentStatus: "overdue_locked",
				PaidUntilDate: &pastDate,
				MonthlyPrice:  500000,
			},
		},
	}
}

func (m *mockRepo) Ping(ctx context.Context) error { return nil }

func (m *mockRepo) ResolveUserForAuth(ctx context.Context, sub string, email string) (*models.User, error) {
	if u, ok := m.users[sub]; ok {
		return &u, nil
	}
	return nil, repository.ErrNotFound
}

func (m *mockRepo) GetUserByID(ctx context.Context, userID string) (*models.User, error) {
	if u, ok := m.users[userID]; ok {
		return &u, nil
	}
	return nil, repository.ErrNotFound
}

func (m *mockRepo) UpdateNotificationPreferences(ctx context.Context, userID string, input models.NotificationPreferencesInput) (*models.User, error) {
	u, ok := m.users[userID]
	if !ok {
		return nil, repository.ErrNotFound
	}
	u.NotificationsEnabled = input.NotificationsEnabled
	u.NotifyBeforeMinutes = input.NotifyBeforeMinutes
	m.users[userID] = u
	return &u, nil
}

func (m *mockRepo) UpdateUserAvatar(ctx context.Context, userID string, avatarURL string) (*models.User, error) {
	u, ok := m.users[userID]
	if !ok {
		return nil, repository.ErrNotFound
	}
	u.AvatarGCSURL = &avatarURL
	m.users[userID] = u
	return &u, nil
}

func (m *mockRepo) GetTeacherDashboard(ctx context.Context, teacherID string) (*models.TeacherDashboardResponse, error) {
	return &models.TeacherDashboardResponse{
		Cards: models.TeacherDashboardCard7{
			TeacherID:   teacherID,
			TeacherName: "Diyor Axunov",
		},
	}, nil
}

func (m *mockRepo) ListGroups(ctx context.Context, teacherID string, includeAll bool) ([]models.GroupSummary, error) {
	var out []models.GroupSummary
	for _, g := range m.groups {
		if includeAll || g.MainTeacherID == teacherID {
			out = append(out, g)
		}
	}
	return out, nil
}

func (m *mockRepo) GetGroupByID(ctx context.Context, groupID string) (*models.GroupSummary, error) {
	g, ok := m.groups[groupID]
	if !ok {
		return nil, repository.ErrNotFound
	}
	return &g, nil
}

func (m *mockRepo) ListGroupStudents(ctx context.Context, groupID string) ([]models.GroupStudentItem, error) {
	var out []models.GroupStudentItem
	for _, e := range m.enrollments {
		if e.GroupID == groupID {
			out = append(out, models.GroupStudentItem{
				StudentID:     e.StudentID,
				GroupID:       e.GroupID,
				FullName:      e.FullName,
				PaymentStatus: e.PaymentStatus,
				MonthlyFeeSom: e.MonthlyPrice,
			})
		}
	}
	return out, nil
}

func (m *mockRepo) GetScheduleByID(ctx context.Context, scheduleID string) (*models.LessonScheduleItem, error) {
	s, ok := m.schedules[scheduleID]
	if !ok {
		return nil, repository.ErrNotFound
	}
	return &s, nil
}

func (m *mockRepo) UpsertLessonAttendance(ctx context.Context, scheduleID string, actorUserID string, req models.AttendanceMarkRequest) (*models.AttendanceRecord, error) {
	sched, ok := m.schedules[scheduleID]
	if !ok {
		return nil, repository.ErrNotFound
	}
	key := scheduleID + ":" + req.StudentID
	existing, exists := m.records[key]
	if !exists {
		rec := models.AttendanceRecord{
			RecordID:              "rec-1",
			ScheduleID:            scheduleID,
			GroupID:               sched.GroupID,
			StudentID:             req.StudentID,
			Attendance:            req.Attendance,
			AttendanceChangeCount: 1,
		}
		m.records[key] = rec
		return &rec, nil
	}

	if existing.AttendanceChangeCount >= 1 && !req.ConfirmedOverride {
		return nil, &repository.AttendanceConflict{
			ChangeCount:       existing.AttendanceChangeCount,
			CurrentAttendance: existing.Attendance,
		}
	}

	existing.Attendance = req.Attendance
	existing.AttendanceChangeCount++
	m.records[key] = existing
	return &existing, nil
}

func (m *mockRepo) GetFinanceSummary(ctx context.Context, teacherID string, includeAll bool) (*models.FinanceSummaryResponse, error) {
	u := m.users[teacherID]
	sharePct := u.BaseSalarySharePct
	if sharePct <= 0 {
		sharePct = 50.0
	}

	summary := &models.FinanceSummaryResponse{
		TeacherID:      teacherID,
		TeacherName:    u.FullName,
		SalarySharePct: sharePct,
		Debtors:        make([]models.DebtorItem, 0),
	}

	now := time.Now()
	today := now.Format("2006-01-02")

	for _, e := range m.enrollments {
		grp := m.groups[e.GroupID]
		if !includeAll && grp.MainTeacherID != teacherID {
			continue
		}
		summary.TotalActiveStudents++
		isDebtor := e.PaymentStatus == "overdue_locked" || (e.PaidUntilDate != nil && (*e.PaidUntilDate)[:10] < today)
		if isDebtor {
			summary.DebtorsCount++
			summary.UncollectedDebtSom += e.MonthlyPrice
			_, overdueDays := repository.CalculateLessonQuotaAndOverdue(e.PaidUntilDate, e.PaymentStatus, now)
			summary.Debtors = append(summary.Debtors, models.DebtorItem{
				StudentID:     e.StudentID,
				FullName:      e.FullName,
				GroupID:       e.GroupID,
				GroupCode:     e.GroupCode,
				PaymentStatus: e.PaymentStatus,
				PaidUntilDate: e.PaidUntilDate,
				OverdueDays:   overdueDays,
				DebtAmountSom: e.MonthlyPrice,
			})
		} else if e.PaymentStatus == "paid" || e.PaymentStatus == "active_paid" {
			summary.PaidStudentsCount++
			summary.GrossRevenueSom += e.MonthlyPrice
		}
	}

	summary.TeacherShareSom = math.Round(summary.GrossRevenueSom * (sharePct / 100.0))
	summary.CenterShareSom = summary.GrossRevenueSom - summary.TeacherShareSom
	return summary, nil
}

func (m *mockRepo) GetReceptionOverview(ctx context.Context) (*models.ReceptionOverviewResponse, error) {
	return &models.ReceptionOverviewResponse{
		TotalGroups:         len(m.groups),
		TotalActiveStudents: len(m.enrollments),
		ActiveTicketsCount:  len(m.tickets),
	}, nil
}

func (m *mockRepo) ListTickets(ctx context.Context, teacherID string, includeAll bool, statusFilter string, typeFilter string) ([]models.Ticket, error) {
	out := make([]models.Ticket, 0, len(m.tickets))
	for _, tk := range m.tickets {
		if statusFilter != "" && tk.Status != statusFilter {
			continue
		}
		if typeFilter != "" && tk.TicketType != typeFilter {
			continue
		}
		out = append(out, tk)
	}
	return out, nil
}

func (m *mockRepo) CreateTicket(ctx context.Context, createdByUserID string, req models.CreateTicketRequest) (*models.Ticket, error) {
	tk := models.Ticket{
		TicketID:          "ticket-1",
		TicketType:        req.TicketType,
		StudentID:         req.StudentID,
		GroupID:           req.GroupID,
		FromMainTeacherID: &createdByUserID,
		WeakTopicTitle:    req.WeakTopicTitle,
		Status:            "pending_reception",
	}
	m.tickets = append(m.tickets, tk)
	return &tk, nil
}

func (m *mockRepo) UpdateTicketStatus(ctx context.Context, ticketID string, req models.UpdateTicketStatusRequest) (*models.Ticket, error) {
	for i := range m.tickets {
		if m.tickets[i].TicketID == ticketID {
			m.tickets[i].Status = req.Status
			return &m.tickets[i], nil
		}
	}
	return nil, repository.ErrNotFound
}

func (m *mockRepo) ListGroupWeeklyRatings(ctx context.Context, groupID string) ([]models.StudentWeeklyRating, error) {
	return []models.StudentWeeklyRating{}, nil
}

func (m *mockRepo) ListKPILeaderboard(ctx context.Context) ([]models.TeacherKPILeaderboard, error) {
	return []models.TeacherKPILeaderboard{}, nil
}

func setupTestRouter(repo repository.Repository) http.Handler {
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	svc := service.NewService(repo, nil, logger)
	auth := middleware.NewAuthenticator(testJWTSecret, "", repo, logger)
	h := handler.NewHandler(svc, auth, logger)

	r := chi.NewRouter()
	h.RegisterRoutes(r)
	return r
}

func signTestJWT(t *testing.T, userID string, role models.UserRole) string {
	t.Helper()
	tok := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{
		"sub":       userID,
		"user_role": string(role),
		"exp":       time.Now().Add(time.Hour).Unix(),
	})
	signed, err := tok.SignedString([]byte(testJWTSecret))
	if err != nil {
		t.Fatalf("failed to sign test JWT: %v", err)
	}
	return signed
}

func TestAttendanceSecondChangeLock(t *testing.T) {
	repo := newMockRepo()
	router := setupTestRouter(repo)
	token := signTestJWT(t, "teacher-1", models.RoleMainTeacher)

	// 1. First attendance submission -> 200 OK (changeCount = 1)
	body1, _ := json.Marshal(models.AttendanceMarkRequest{
		StudentID:         "student-1",
		Attendance:        "present",
		ConfirmedOverride: false,
	})
	req1 := httptest.NewRequest(http.MethodPost, "/api/v1/lessons/sched-1/attendance", bytes.NewReader(body1))
	req1.Header.Set("Authorization", "Bearer "+token)
	req1.Header.Set("Content-Type", "application/json")
	rec1 := httptest.NewRecorder()
	router.ServeHTTP(rec1, req1)

	if rec1.Code != http.StatusOK {
		t.Fatalf("expected 1st attendance call to return 200 OK, got %d: %s", rec1.Code, rec1.Body.String())
	}

	var resp1 struct {
		OK   bool                    `json:"ok"`
		Data models.AttendanceRecord `json:"data"`
	}
	if err := json.Unmarshal(rec1.Body.Bytes(), &resp1); err != nil {
		t.Fatalf("failed to decode 1st response: %v", err)
	}
	if !resp1.OK || resp1.Data.AttendanceChangeCount != 1 || resp1.Data.Attendance != "present" {
		t.Fatalf("unexpected 1st attendance record: %+v", resp1.Data)
	}

	// 2. Second attendance submission with confirmedOverride: false -> 409 Conflict
	body2, _ := json.Marshal(models.AttendanceMarkRequest{
		StudentID:         "student-1",
		Attendance:        "absent",
		ConfirmedOverride: false,
	})
	req2 := httptest.NewRequest(http.MethodPost, "/api/v1/lessons/sched-1/attendance", bytes.NewReader(body2))
	req2.Header.Set("Authorization", "Bearer "+token)
	req2.Header.Set("Content-Type", "application/json")
	rec2 := httptest.NewRecorder()
	router.ServeHTTP(rec2, req2)

	if rec2.Code != http.StatusConflict {
		t.Fatalf("expected 2nd attendance call without confirmation to return 409 Conflict, got %d: %s", rec2.Code, rec2.Body.String())
	}

	var conflictResp models.AttendanceConflictError
	if err := json.Unmarshal(rec2.Body.Bytes(), &conflictResp); err != nil {
		t.Fatalf("failed to decode 409 response: %v", err)
	}
	if !conflictResp.RequiresConfirmation || conflictResp.ChangeCount != 1 {
		t.Fatalf("expected requiresConfirmation=true and changeCount=1, got %+v", conflictResp)
	}

	// 3. Second attendance submission with confirmedOverride: true -> 200 OK (changeCount = 2) + auto ticket for absent
	body3, _ := json.Marshal(models.AttendanceMarkRequest{
		StudentID:         "student-1",
		Attendance:        "absent",
		Reason:            "Adashib keldi bosilgan edi",
		ConfirmedOverride: true,
	})
	req3 := httptest.NewRequest(http.MethodPost, "/api/v1/lessons/sched-1/attendance", bytes.NewReader(body3))
	req3.Header.Set("Authorization", "Bearer "+token)
	req3.Header.Set("Content-Type", "application/json")
	rec3 := httptest.NewRecorder()
	router.ServeHTTP(rec3, req3)

	if rec3.Code != http.StatusOK {
		t.Fatalf("expected confirmed override call to return 200 OK, got %d: %s", rec3.Code, rec3.Body.String())
	}

	var resp3 struct {
		OK   bool                    `json:"ok"`
		Data models.AttendanceRecord `json:"data"`
	}
	if err := json.Unmarshal(rec3.Body.Bytes(), &resp3); err != nil {
		t.Fatalf("failed to decode 3rd response: %v", err)
	}
	if resp3.Data.AttendanceChangeCount != 2 || resp3.Data.Attendance != "absent" {
		t.Fatalf("expected changeCount=2 and attendance=absent, got %+v", resp3.Data)
	}
	if len(repo.tickets) != 1 || repo.tickets[0].TicketType != "debtor_notification" {
		t.Fatalf("expected automatic debtor_notification ticket to be created for reception, got %+v", repo.tickets)
	}

	// 4. Bonus coins > 10 -> 400 Bad Request (enforcing CHECK constraint 0..10)
	badCoinsBody, _ := json.Marshal(models.AttendanceMarkRequest{
		StudentID:         "student-2",
		Attendance:        "present",
		TeacherBonusCoins: 15,
	})
	reqBadCoins := httptest.NewRequest(http.MethodPost, "/api/v1/lessons/sched-1/attendance", bytes.NewReader(badCoinsBody))
	reqBadCoins.Header.Set("Authorization", "Bearer "+token)
	reqBadCoins.Header.Set("Content-Type", "application/json")
	recBadCoins := httptest.NewRecorder()
	router.ServeHTTP(recBadCoins, reqBadCoins)
	if recBadCoins.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 Bad Request for teacherBonusCoins=15, got %d", recBadCoins.Code)
	}
}

func TestFinanceSummaryCalculation(t *testing.T) {
	repo := newMockRepo()
	router := setupTestRouter(repo)
	token := signTestJWT(t, "teacher-1", models.RoleMainTeacher)

	req := httptest.NewRequest(http.MethodGet, "/api/v1/finance/summary", nil)
	req.Header.Set("Authorization", "Bearer "+token)
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 OK from /api/v1/finance/summary, got %d: %s", rec.Code, rec.Body.String())
	}

	var resp struct {
		OK   bool                          `json:"ok"`
		Data models.FinanceSummaryResponse `json:"data"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatalf("failed to decode finance response: %v", err)
	}

	// 2 paid students * 500,000 = 1,000,000 gross; 50% teacher share = 500,000; 1 debtor = 500,000 uncollected
	if resp.Data.PaidStudentsCount != 2 {
		t.Fatalf("expected 2 paid students, got %d", resp.Data.PaidStudentsCount)
	}
	if resp.Data.DebtorsCount != 1 || len(resp.Data.Debtors) != 1 {
		t.Fatalf("expected 1 debtor, got %d", resp.Data.DebtorsCount)
	}
	if resp.Data.GrossRevenueSom != 1000000 {
		t.Fatalf("expected gross revenue 1,000,000, got %.2f", resp.Data.GrossRevenueSom)
	}
	if resp.Data.TeacherShareSom != 500000 || resp.Data.CenterShareSom != 500000 {
		t.Fatalf("expected 50/50 split (500,000 / 500,000), got teacher=%.2f center=%.2f",
			resp.Data.TeacherShareSom, resp.Data.CenterShareSom)
	}
	if resp.Data.Debtors[0].StudentID != "student-3" || resp.Data.Debtors[0].OverdueDays < 5 {
		t.Fatalf("unexpected debtor details: %+v", resp.Data.Debtors[0])
	}
}

func TestRBACGroupOwnershipAndReceptionOverview(t *testing.T) {
	repo := newMockRepo()
	router := setupTestRouter(repo)

	teacher1Token := signTestJWT(t, "teacher-1", models.RoleMainTeacher)
	receptionToken := signTestJWT(t, "reception-1", models.RoleReception)

	// 1. teacher-1 accessing group-2 (owned by teacher-2) -> 403 Forbidden
	reqOtherGroup := httptest.NewRequest(http.MethodGet, "/api/v1/groups/group-2/students", nil)
	reqOtherGroup.Header.Set("Authorization", "Bearer "+teacher1Token)
	recOtherGroup := httptest.NewRecorder()
	router.ServeHTTP(recOtherGroup, reqOtherGroup)

	if recOtherGroup.Code != http.StatusForbidden {
		t.Fatalf("expected 403 Forbidden when main_teacher accesses another teacher's group, got %d", recOtherGroup.Code)
	}

	// 2. teacher-1 accessing own group-1 -> 200 OK
	reqOwnGroup := httptest.NewRequest(http.MethodGet, "/api/v1/groups/group-1/students", nil)
	reqOwnGroup.Header.Set("Authorization", "Bearer "+teacher1Token)
	recOwnGroup := httptest.NewRecorder()
	router.ServeHTTP(recOwnGroup, reqOwnGroup)

	if recOwnGroup.Code != http.StatusOK {
		t.Fatalf("expected 200 OK when main_teacher accesses own group, got %d", recOwnGroup.Code)
	}

	// 3. teacher-1 accessing /api/v1/reception/overview -> 403 Forbidden
	reqReceptionDenied := httptest.NewRequest(http.MethodGet, "/api/v1/reception/overview", nil)
	reqReceptionDenied.Header.Set("Authorization", "Bearer "+teacher1Token)
	recReceptionDenied := httptest.NewRecorder()
	router.ServeHTTP(recReceptionDenied, reqReceptionDenied)

	if recReceptionDenied.Code != http.StatusForbidden {
		t.Fatalf("expected 403 Forbidden when main_teacher accesses /api/v1/reception/overview, got %d", recReceptionDenied.Code)
	}

	// 4. reception-1 accessing /api/v1/reception/overview -> 200 OK
	reqReceptionAllowed := httptest.NewRequest(http.MethodGet, "/api/v1/reception/overview", nil)
	reqReceptionAllowed.Header.Set("Authorization", "Bearer "+receptionToken)
	recReceptionAllowed := httptest.NewRecorder()
	router.ServeHTTP(recReceptionAllowed, reqReceptionAllowed)

	if recReceptionAllowed.Code != http.StatusOK {
		t.Fatalf("expected 200 OK when reception accesses /api/v1/reception/overview, got %d", recReceptionAllowed.Code)
	}

	// 5. Unauthenticated request -> 401 Unauthorized
	reqNoAuth := httptest.NewRequest(http.MethodGet, "/api/v1/me", nil)
	recNoAuth := httptest.NewRecorder()
	router.ServeHTTP(recNoAuth, reqNoAuth)
	if recNoAuth.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 Unauthorized without Bearer token, got %d", recNoAuth.Code)
	}
}

func TestTicketsFilterAndLifecycle(t *testing.T) {
	repo := newMockRepo()
	router := setupTestRouter(repo)
	teacherToken := signTestJWT(t, "teacher-1", models.RoleMainTeacher)
	receptionToken := signTestJWT(t, "reception-1", models.RoleReception)

	// 1. Create canonical send_to_support_now ticket -> 201 Created
	createBody, _ := json.Marshal(models.CreateTicketRequest{
		TicketType:     "send_to_support_now",
		StudentID:      "student-1",
		GroupID:        "group-1",
		WeakTopicTitle: "Past Continuous",
	})
	reqCreate := httptest.NewRequest(http.MethodPost, "/api/v1/tickets", bytes.NewReader(createBody))
	reqCreate.Header.Set("Authorization", "Bearer "+teacherToken)
	reqCreate.Header.Set("Content-Type", "application/json")
	recCreate := httptest.NewRecorder()
	router.ServeHTTP(recCreate, reqCreate)
	if recCreate.Code != http.StatusCreated {
		t.Fatalf("expected 201 Created, got %d: %s", recCreate.Code, recCreate.Body.String())
	}

	// 2. Filter tickets by status and type -> returns 1 ticket
	reqFilter := httptest.NewRequest(http.MethodGet, "/api/v1/tickets?status=pending_reception&type=send_to_support_now", nil)
	reqFilter.Header.Set("Authorization", "Bearer "+teacherToken)
	recFilter := httptest.NewRecorder()
	router.ServeHTTP(recFilter, reqFilter)
	if recFilter.Code != http.StatusOK {
		t.Fatalf("expected 200 OK on filtered tickets, got %d", recFilter.Code)
	}
	var listResp struct {
		OK   bool            `json:"ok"`
		Data []models.Ticket `json:"data"`
	}
	if err := json.Unmarshal(recFilter.Body.Bytes(), &listResp); err != nil {
		t.Fatalf("failed to decode ticket list: %v", err)
	}
	if len(listResp.Data) != 1 || listResp.Data[0].TicketType != "send_to_support_now" {
		t.Fatalf("expected 1 send_to_support_now ticket, got %+v", listResp.Data)
	}

	// 3. Reception transitions ticket status to checked_in_support_room -> 200 OK
	statusBody, _ := json.Marshal(models.UpdateTicketStatusRequest{
		Status: "checked_in_support_room",
	})
	reqPatch := httptest.NewRequest(http.MethodPatch, "/api/v1/tickets/ticket-1/status", bytes.NewReader(statusBody))
	reqPatch.Header.Set("Authorization", "Bearer "+receptionToken)
	reqPatch.Header.Set("Content-Type", "application/json")
	recPatch := httptest.NewRecorder()
	router.ServeHTTP(recPatch, reqPatch)
	if recPatch.Code != http.StatusOK {
		t.Fatalf("expected 200 OK updating ticket status, got %d: %s", recPatch.Code, recPatch.Body.String())
	}
}
