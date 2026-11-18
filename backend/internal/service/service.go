package service

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"strings"

	"bis-backend/internal/middleware"
	"bis-backend/internal/models"
	"bis-backend/internal/repository"
	"bis-backend/internal/storage"
)

var (
	ErrForbidden    = errors.New("forbidden: you do not have permission to access this resource")
	ErrInvalidInput = errors.New("invalid request parameters")
)

// Service encapsulates all business logic for the BIS Education Platform.
type Service struct {
	repo    repository.Repository
	storage *storage.SupabaseStorage
	logger  *slog.Logger
}

func NewService(repo repository.Repository, store *storage.SupabaseStorage, logger *slog.Logger) *Service {
	return &Service{
		repo:    repo,
		storage: store,
		logger:  logger,
	}
}

func (s *Service) HealthCheck(ctx context.Context) error {
	return s.repo.Ping(ctx)
}

func (s *Service) GetProfile(ctx context.Context, user middleware.AuthenticatedUser) (*models.User, error) {
	return s.repo.GetUserByID(ctx, user.UserID)
}

func (s *Service) UpdateNotifications(ctx context.Context, user middleware.AuthenticatedUser, input models.NotificationPreferencesInput) (*models.User, error) {
	if input.NotifyBeforeMinutes < 0 || input.NotifyBeforeMinutes > 180 {
		return nil, fmt.Errorf("%w: notify_before_minutes must be between 0 and 180", ErrInvalidInput)
	}
	return s.repo.UpdateNotificationPreferences(ctx, user.UserID, input)
}

func (s *Service) UploadAvatar(ctx context.Context, user middleware.AuthenticatedUser, contentType string, data []byte) (*models.User, string, error) {
	if s.storage == nil {
		return nil, "", errors.New("storage service is not configured")
	}
	publicURL, err := s.storage.UploadAvatar(ctx, user.UserID, contentType, data)
	if err != nil {
		return nil, "", err
	}
	updatedUser, err := s.repo.UpdateUserAvatar(ctx, user.UserID, publicURL)
	if err != nil {
		return nil, "", err
	}
	return updatedUser, publicURL, nil
}

func (s *Service) GetTeacherDashboard(ctx context.Context, user middleware.AuthenticatedUser, requestedTeacherID string) (*models.TeacherDashboardResponse, error) {
	targetID := user.UserID
	if requestedTeacherID != "" && middleware.IsPrivilegedCenterRole(user.Role) {
		targetID = requestedTeacherID
	}
	return s.repo.GetTeacherDashboard(ctx, targetID)
}

func (s *Service) ListGroups(ctx context.Context, user middleware.AuthenticatedUser) ([]models.GroupSummary, error) {
	includeAll := middleware.IsPrivilegedCenterRole(user.Role)
	return s.repo.ListGroups(ctx, user.UserID, includeAll)
}

func (s *Service) ListGroupStudents(ctx context.Context, user middleware.AuthenticatedUser, groupID string) ([]models.GroupStudentItem, error) {
	group, err := s.repo.GetGroupByID(ctx, groupID)
	if err != nil {
		return nil, err
	}

	// Enforce RBAC: main_teacher can only view their own group's students
	if !middleware.IsPrivilegedCenterRole(user.Role) {
		isMain := group.MainTeacherID == user.UserID
		isSupport := group.SupportTeacherID != nil && *group.SupportTeacherID == user.UserID
		if !isMain && !isSupport {
			return nil, ErrForbidden
		}
	}

	return s.repo.ListGroupStudents(ctx, groupID)
}

// MarkLessonAttendance validates input, verifies group ownership, executes the 2nd-change lock
// transaction, and auto-creates a reception ticket if a student is marked absent.
func (s *Service) MarkLessonAttendance(ctx context.Context, user middleware.AuthenticatedUser, scheduleID string, req models.AttendanceMarkRequest) (*models.AttendanceRecord, error) {
	req.StudentID = strings.TrimSpace(req.StudentID)
	req.Attendance = strings.ToLower(strings.TrimSpace(req.Attendance))

	if scheduleID == "" || req.StudentID == "" {
		return nil, fmt.Errorf("%w: scheduleId and studentId are required", ErrInvalidInput)
	}

	if req.LateMinutes < 0 {
		return nil, fmt.Errorf("%w: lateMinutes cannot be negative", ErrInvalidInput)
	}
	if req.TeacherBonusCoins < 0 || req.TeacherBonusCoins > 10 {
		return nil, fmt.Errorf("%w: teacherBonusCoins must be between 0 and 10", ErrInvalidInput)
	}
	if req.ActivityGrade1To5 != nil && (*req.ActivityGrade1To5 < 1 || *req.ActivityGrade1To5 > 5) {
		return nil, fmt.Errorf("%w: activityGrade1To5 must be between 1 and 5", ErrInvalidInput)
	}
	if req.VocabDictationScore10 != nil && (*req.VocabDictationScore10 < 0 || *req.VocabDictationScore10 > 10) {
		return nil, fmt.Errorf("%w: vocabDictationScore10 must be between 0 and 10", ErrInvalidInput)
	}

	switch req.Attendance {
	case "present", "absent", "late", "excused_support":
	case "excused":
		req.Attendance = "excused_support"
	default:
		return nil, fmt.Errorf("%w: attendance must be one of present, absent, late, excused_support", ErrInvalidInput)
	}

	sched, err := s.repo.GetScheduleByID(ctx, scheduleID)
	if err != nil {
		return nil, err
	}

	group, err := s.repo.GetGroupByID(ctx, sched.GroupID)
	if err != nil {
		return nil, err
	}

	if !middleware.IsPrivilegedCenterRole(user.Role) {
		isMain := group.MainTeacherID == user.UserID
		isSupport := group.SupportTeacherID != nil && *group.SupportTeacherID == user.UserID
		if !isMain && !isSupport {
			return nil, ErrForbidden
		}
	}

	rec, err := s.repo.UpsertLessonAttendance(ctx, scheduleID, user.UserID, req)
	if err != nil {
		return nil, err
	}

	// Automatically notify reception when a student is marked absent using canonical enum value.
	if req.Attendance == "absent" {
		reasonText := strings.TrimSpace(req.Reason)
		if reasonText == "" {
			reasonText = "O'quvchi darsga kelmadi (avtomatik davomat xabarnomasi)"
		}
		_, ticketErr := s.repo.CreateTicket(ctx, user.UserID, models.CreateTicketRequest{
			TicketType:     "debtor_notification",
			StudentID:      req.StudentID,
			GroupID:        sched.GroupID,
			WeakTopicTitle: reasonText,
			ReasonText:     reasonText,
		})
		if ticketErr != nil {
			s.logger.Warn("failed_to_auto_create_absence_ticket",
				slog.String("schedule_id", scheduleID),
				slog.String("student_id", req.StudentID),
				slog.String("error", ticketErr.Error()),
			)
		}
	}

	return rec, nil
}

func (s *Service) GetFinanceSummary(ctx context.Context, user middleware.AuthenticatedUser, requestedTeacherID string) (*models.FinanceSummaryResponse, error) {
	includeAll := middleware.IsPrivilegedCenterRole(user.Role) && requestedTeacherID == ""
	targetID := user.UserID
	if requestedTeacherID != "" && middleware.IsPrivilegedCenterRole(user.Role) {
		targetID = requestedTeacherID
		includeAll = false
	}
	return s.repo.GetFinanceSummary(ctx, targetID, includeAll)
}

func (s *Service) GetReceptionOverview(ctx context.Context, user middleware.AuthenticatedUser) (*models.ReceptionOverviewResponse, error) {
	if !middleware.IsPrivilegedCenterRole(user.Role) {
		return nil, ErrForbidden
	}
	return s.repo.GetReceptionOverview(ctx)
}

func normalizeTicketType(raw string) (string, bool) {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "debtor_notification", "absence_followup", "payment_reminder":
		return "debtor_notification", true
	case "send_to_support_now":
		return "send_to_support_now", true
	case "after_class_support_booking", "homework_debt_support", "low_kpi_intervention":
		return "after_class_support_booking", true
	case "ai_auto_support_booking":
		return "ai_auto_support_booking", true
	case "level_transfer_request":
		return "level_transfer_request", true
	default:
		return "", false
	}
}

func normalizeTicketStatus(raw string) (string, bool) {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "pending_reception", "open":
		return "pending_reception", true
	case "dispatched_to_corridor", "in_progress", "parent_contacted", "escalated_to_admin":
		return "dispatched_to_corridor", true
	case "checked_in_support_room", "booked":
		return "checked_in_support_room", true
	case "escaped_missing":
		return "escaped_missing", true
	case "resolved_mastered", "completed":
		return "resolved_mastered", true
	case "unresolved_retake":
		return "unresolved_retake", true
	default:
		return "", false
	}
}

func (s *Service) ListTickets(ctx context.Context, user middleware.AuthenticatedUser, statusFilter string, typeFilter string) ([]models.Ticket, error) {
	includeAll := middleware.IsPrivilegedCenterRole(user.Role) || user.Role == models.RoleSupportTeacher

	normStatus := ""
	if strings.TrimSpace(statusFilter) != "" {
		st, ok := normalizeTicketStatus(statusFilter)
		if !ok {
			return nil, fmt.Errorf("%w: invalid status filter", ErrInvalidInput)
		}
		normStatus = st
	}

	normType := ""
	if strings.TrimSpace(typeFilter) != "" {
		tt, ok := normalizeTicketType(typeFilter)
		if !ok {
			return nil, fmt.Errorf("%w: invalid type filter", ErrInvalidInput)
		}
		normType = tt
	}

	return s.repo.ListTickets(ctx, user.UserID, includeAll, normStatus, normType)
}

func (s *Service) CreateTicket(ctx context.Context, user middleware.AuthenticatedUser, req models.CreateTicketRequest) (*models.Ticket, error) {
	title := strings.TrimSpace(req.WeakTopicTitle)
	if title == "" {
		title = strings.TrimSpace(req.ReasonText)
	}
	if strings.TrimSpace(req.StudentID) == "" || strings.TrimSpace(req.GroupID) == "" || title == "" {
		return nil, fmt.Errorf("%w: student_id, group_id, and reason_text/weak_topic_title are required", ErrInvalidInput)
	}
	req.WeakTopicTitle = title

	canonicalType, ok := normalizeTicketType(req.TicketType)
	if !ok {
		return nil, fmt.Errorf("%w: invalid ticket_type", ErrInvalidInput)
	}
	req.TicketType = canonicalType

	return s.repo.CreateTicket(ctx, user.UserID, req)
}

func (s *Service) UpdateTicketStatus(ctx context.Context, user middleware.AuthenticatedUser, ticketID string, req models.UpdateTicketStatusRequest) (*models.Ticket, error) {
	canonicalStatus, ok := normalizeTicketStatus(req.Status)
	if !ok {
		return nil, fmt.Errorf("%w: invalid ticket status", ErrInvalidInput)
	}
	req.Status = canonicalStatus
	return s.repo.UpdateTicketStatus(ctx, ticketID, req)
}

func (s *Service) ListGroupWeeklyRatings(ctx context.Context, user middleware.AuthenticatedUser, groupID string) ([]models.StudentWeeklyRating, error) {
	group, err := s.repo.GetGroupByID(ctx, groupID)
	if err != nil {
		return nil, err
	}
	if !middleware.IsPrivilegedCenterRole(user.Role) {
		isMain := group.MainTeacherID == user.UserID
		isSupport := group.SupportTeacherID != nil && *group.SupportTeacherID == user.UserID
		if !isMain && !isSupport {
			return nil, ErrForbidden
		}
	}
	return s.repo.ListGroupWeeklyRatings(ctx, groupID)
}

func (s *Service) ListKPILeaderboard(ctx context.Context) ([]models.TeacherKPILeaderboard, error) {
	return s.repo.ListKPILeaderboard(ctx)
}
