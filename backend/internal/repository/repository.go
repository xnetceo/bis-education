package repository

import (
	"context"
	"errors"

	"bis-backend/internal/models"
)

var (
	ErrNotFound = errors.New("record not found")
)

// AttendanceConflict represents a 2nd-change lock conflict when confirmedOverride is false.
type AttendanceConflict struct {
	ChangeCount       int
	CurrentAttendance string
}

func (e *AttendanceConflict) Error() string {
	return "attendance already recorded; confirmation required to override"
}

// Repository defines all data access operations against Supabase PostgreSQL.
type Repository interface {
	Ping(ctx context.Context) error
	ResolveUserForAuth(ctx context.Context, sub string, email string) (*models.User, error)
	GetUserByID(ctx context.Context, userID string) (*models.User, error)
	UpdateNotificationPreferences(ctx context.Context, userID string, input models.NotificationPreferencesInput) (*models.User, error)
	UpdateUserAvatar(ctx context.Context, userID string, avatarURL string) (*models.User, error)
	GetTeacherDashboard(ctx context.Context, teacherID string) (*models.TeacherDashboardResponse, error)
	ListGroups(ctx context.Context, teacherID string, includeAll bool) ([]models.GroupSummary, error)
	GetGroupByID(ctx context.Context, groupID string) (*models.GroupSummary, error)
	ListGroupStudents(ctx context.Context, groupID string) ([]models.GroupStudentItem, error)
	GetScheduleByID(ctx context.Context, scheduleID string) (*models.LessonScheduleItem, error)
	UpsertLessonAttendance(ctx context.Context, scheduleID string, actorUserID string, req models.AttendanceMarkRequest) (*models.AttendanceRecord, error)
	GetFinanceSummary(ctx context.Context, teacherID string, includeAll bool) (*models.FinanceSummaryResponse, error)
	GetReceptionOverview(ctx context.Context) (*models.ReceptionOverviewResponse, error)
	ListTickets(ctx context.Context, teacherID string, includeAll bool, statusFilter string, typeFilter string) ([]models.Ticket, error)
	CreateTicket(ctx context.Context, createdByUserID string, req models.CreateTicketRequest) (*models.Ticket, error)
	UpdateTicketStatus(ctx context.Context, ticketID string, req models.UpdateTicketStatusRequest) (*models.Ticket, error)
	ListGroupWeeklyRatings(ctx context.Context, groupID string) ([]models.StudentWeeklyRating, error)
	ListKPILeaderboard(ctx context.Context) ([]models.TeacherKPILeaderboard, error)
}
