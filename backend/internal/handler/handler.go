package handler

import (
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"

	"bis-backend/internal/middleware"
	"bis-backend/internal/models"
	"bis-backend/internal/repository"
	"bis-backend/internal/service"
	"bis-backend/internal/storage"

	"github.com/go-chi/chi/v5"
)

// Handler serves all /api/v1/* HTTP endpoints.
type Handler struct {
	svc    *service.Service
	auth   *middleware.Authenticator
	logger *slog.Logger
}

func NewHandler(svc *service.Service, auth *middleware.Authenticator, logger *slog.Logger) *Handler {
	return &Handler{
		svc:    svc,
		auth:   auth,
		logger: logger,
	}
}

// RegisterRoutes mounts all /api/v1 endpoints onto the provided chi.Router.
func (h *Handler) RegisterRoutes(r chi.Router) {
	r.Route("/api/v1", func(v1 chi.Router) {
		v1.Get("/health", h.HandleHealth)

		v1.Group(func(protected chi.Router) {
			if h.auth != nil {
				protected.Use(h.auth.Middleware)
			}

			protected.Get("/me", h.HandleGetMe)
			protected.Patch("/me/notifications", h.HandleUpdateNotifications)
			protected.Post("/me/avatar", h.HandleUploadAvatar)

			protected.With(middleware.RequireRoles(
				models.RoleMainTeacher,
				models.RoleSupportTeacher,
				models.RoleReception,
				models.RoleAdmin,
				models.RoleDirector,
			)).Group(func(staff chi.Router) {
				staff.Get("/teacher/dashboard", h.HandleTeacherDashboard)
				staff.Get("/groups", h.HandleListGroups)
				staff.Get("/groups/{groupId}/students", h.HandleListGroupStudents)
				staff.Post("/lessons/{scheduleId}/attendance", h.HandleMarkAttendance)
				staff.Get("/finance/summary", h.HandleFinanceSummary)
				staff.Get("/tickets", h.HandleListTickets)
				staff.Post("/tickets", h.HandleCreateTicket)
				staff.Patch("/tickets/{ticketId}/status", h.HandleUpdateTicketStatus)
				staff.Get("/groups/{groupId}/weekly-ratings", h.HandleGroupWeeklyRatings)
				staff.Get("/kpi/leaderboard", h.HandleKPILeaderboard)
			})

			protected.With(middleware.RequireRoles(
				models.RoleReception,
				models.RoleAdmin,
				models.RoleDirector,
			)).Get("/reception/overview", h.HandleReceptionOverview)
		})
	})
}

func (h *Handler) writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(payload); err != nil && h.logger != nil {
		h.logger.Error("json_encode_failed", slog.String("error", err.Error()))
	}
}

func (h *Handler) writeSuccess(w http.ResponseWriter, status int, data any) {
	h.writeJSON(w, status, map[string]any{
		"ok":   true,
		"data": data,
	})
}

func (h *Handler) writeError(w http.ResponseWriter, status int, msg string) {
	h.writeJSON(w, status, map[string]any{
		"ok":    false,
		"error": msg,
	})
}

func (h *Handler) handleServiceError(w http.ResponseWriter, op string, err error) {
	var conflictErr *repository.AttendanceConflict
	if errors.As(err, &conflictErr) {
		h.writeJSON(w, http.StatusConflict, models.AttendanceConflictError{
			OK:                   false,
			RequiresConfirmation: true,
			ChangeCount:          conflictErr.ChangeCount,
			CurrentAttendance:    conflictErr.CurrentAttendance,
			Message:              "Davomat avval belgilangan. O'zgartirishni tasdiqlaysizmi?",
		})
		return
	}

	if errors.Is(err, service.ErrForbidden) {
		h.writeError(w, http.StatusForbidden, err.Error())
		return
	}
	if errors.Is(err, service.ErrInvalidInput) || errors.Is(err, storage.ErrFileTooLarge) || errors.Is(err, storage.ErrUnsupportedMimeType) {
		h.writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if errors.Is(err, repository.ErrNotFound) {
		h.writeError(w, http.StatusNotFound, err.Error())
		return
	}

	h.logger.Error("service_operation_failed", slog.String("operation", op), slog.String("error", err.Error()))
	h.writeError(w, http.StatusInternalServerError, err.Error())
}

// HandleHealth checks PostgreSQL / Supabase connectivity.
func (h *Handler) HandleHealth(w http.ResponseWriter, r *http.Request) {
	if err := h.svc.HealthCheck(r.Context()); err != nil {
		h.logger.Error("healthcheck_failed", slog.String("error", err.Error()))
		h.writeJSON(w, http.StatusServiceUnavailable, map[string]any{
			"ok":     false,
			"status": "unhealthy",
			"error":  err.Error(),
		})
		return
	}

	h.writeSuccess(w, http.StatusOK, map[string]any{
		"status":  "healthy",
		"service": "bis-go-backend",
	})
}

// HandleGetMe returns the authenticated user's profile from public.users.
func (h *Handler) HandleGetMe(w http.ResponseWriter, r *http.Request) {
	user, ok := middleware.GetAuthenticatedUser(r.Context())
	if !ok {
		h.writeError(w, http.StatusUnauthorized, "unauthorized")
		return
	}

	profile, err := h.svc.GetProfile(r.Context(), user)
	if err != nil {
		h.handleServiceError(w, "GetProfile", err)
		return
	}
	h.writeSuccess(w, http.StatusOK, profile)
}

// HandleUpdateNotifications updates notifications_enabled and notify_before_minutes on public.users.
func (h *Handler) HandleUpdateNotifications(w http.ResponseWriter, r *http.Request) {
	user, ok := middleware.GetAuthenticatedUser(r.Context())
	if !ok {
		h.writeError(w, http.StatusUnauthorized, "unauthorized")
		return
	}

	var input models.NotificationPreferencesInput
	if err := json.NewDecoder(r.Body).Decode(&input); err != nil {
		h.writeError(w, http.StatusBadRequest, "invalid JSON payload")
		return
	}

	updated, err := h.svc.UpdateNotifications(r.Context(), user, input)
	if err != nil {
		h.handleServiceError(w, "UpdateNotifications", err)
		return
	}
	h.writeSuccess(w, http.StatusOK, updated)
}

// HandleUploadAvatar validates and uploads a multipart avatar file to Supabase Storage (bis-avatars).
func (h *Handler) HandleUploadAvatar(w http.ResponseWriter, r *http.Request) {
	user, ok := middleware.GetAuthenticatedUser(r.Context())
	if !ok {
		h.writeError(w, http.StatusUnauthorized, "unauthorized")
		return
	}

	r.Body = http.MaxBytesReader(w, r.Body, storage.MaxAvatarBytes+1024*64)
	if err := r.ParseMultipartForm(storage.MaxAvatarBytes); err != nil {
		h.writeError(w, http.StatusBadRequest, "failed to parse multipart form or file exceeds 5MB")
		return
	}

	file, header, err := r.FormFile("avatar")
	if err != nil {
		file, header, err = r.FormFile("file")
		if err != nil {
			h.writeError(w, http.StatusBadRequest, "missing 'avatar' file in multipart form")
			return
		}
	}
	defer file.Close()

	data, err := io.ReadAll(file)
	if err != nil {
		h.writeError(w, http.StatusBadRequest, "failed to read uploaded file")
		return
	}

	contentType := header.Header.Get("Content-Type")
	if contentType == "" {
		contentType = http.DetectContentType(data)
	}

	updatedUser, publicURL, err := h.svc.UploadAvatar(r.Context(), user, contentType, data)
	if err != nil {
		h.handleServiceError(w, "UploadAvatar", err)
		return
	}

	h.writeSuccess(w, http.StatusOK, map[string]any{
		"avatar_url": publicURL,
		"user":       updatedUser,
	})
}

// HandleTeacherDashboard returns the 7 KPI cards view + today's lesson schedule.
func (h *Handler) HandleTeacherDashboard(w http.ResponseWriter, r *http.Request) {
	user, ok := middleware.GetAuthenticatedUser(r.Context())
	if !ok {
		h.writeError(w, http.StatusUnauthorized, "unauthorized")
		return
	}

	requestedTeacherID := r.URL.Query().Get("teacherId")
	dash, err := h.svc.GetTeacherDashboard(r.Context(), user, requestedTeacherID)
	if err != nil {
		h.handleServiceError(w, "GetTeacherDashboard", err)
		return
	}
	h.writeSuccess(w, http.StatusOK, dash)
}

// HandleListGroups returns groups scoped by RBAC role.
func (h *Handler) HandleListGroups(w http.ResponseWriter, r *http.Request) {
	user, ok := middleware.GetAuthenticatedUser(r.Context())
	if !ok {
		h.writeError(w, http.StatusUnauthorized, "unauthorized")
		return
	}

	groups, err := h.svc.ListGroups(r.Context(), user)
	if err != nil {
		h.handleServiceError(w, "ListGroups", err)
		return
	}
	h.writeSuccess(w, http.StatusOK, groups)
}

// HandleListGroupStudents returns students in a specific group (enforcing RBAC ownership).
func (h *Handler) HandleListGroupStudents(w http.ResponseWriter, r *http.Request) {
	user, ok := middleware.GetAuthenticatedUser(r.Context())
	if !ok {
		h.writeError(w, http.StatusUnauthorized, "unauthorized")
		return
	}

	groupID := chi.URLParam(r, "groupId")
	students, err := h.svc.ListGroupStudents(r.Context(), user, groupID)
	if err != nil {
		h.handleServiceError(w, "ListGroupStudents", err)
		return
	}
	h.writeSuccess(w, http.StatusOK, students)
}

// HandleMarkAttendance handles POST /api/v1/lessons/{scheduleId}/attendance with the 2nd-change lock.
func (h *Handler) HandleMarkAttendance(w http.ResponseWriter, r *http.Request) {
	user, ok := middleware.GetAuthenticatedUser(r.Context())
	if !ok {
		h.writeError(w, http.StatusUnauthorized, "unauthorized")
		return
	}

	scheduleID := chi.URLParam(r, "scheduleId")
	var req models.AttendanceMarkRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		h.writeError(w, http.StatusBadRequest, "invalid JSON payload")
		return
	}

	rec, err := h.svc.MarkLessonAttendance(r.Context(), user, scheduleID, req)
	if err != nil {
		h.handleServiceError(w, "MarkLessonAttendance", err)
		return
	}
	h.writeSuccess(w, http.StatusOK, rec)
}

// HandleFinanceSummary returns revenue, 50% teacher share, center share, and debtors list.
func (h *Handler) HandleFinanceSummary(w http.ResponseWriter, r *http.Request) {
	user, ok := middleware.GetAuthenticatedUser(r.Context())
	if !ok {
		h.writeError(w, http.StatusUnauthorized, "unauthorized")
		return
	}

	requestedTeacherID := r.URL.Query().Get("teacherId")
	summary, err := h.svc.GetFinanceSummary(r.Context(), user, requestedTeacherID)
	if err != nil {
		h.handleServiceError(w, "GetFinanceSummary", err)
		return
	}
	h.writeSuccess(w, http.StatusOK, summary)
}

// HandleReceptionOverview returns center-wide metrics and per-teacher statistics.
func (h *Handler) HandleReceptionOverview(w http.ResponseWriter, r *http.Request) {
	user, ok := middleware.GetAuthenticatedUser(r.Context())
	if !ok {
		h.writeError(w, http.StatusUnauthorized, "unauthorized")
		return
	}

	overview, err := h.svc.GetReceptionOverview(r.Context(), user)
	if err != nil {
		h.handleServiceError(w, "GetReceptionOverview", err)
		return
	}
	h.writeSuccess(w, http.StatusOK, overview)
}

// HandleListTickets lists support and reception tickets with optional status and type query filters.
func (h *Handler) HandleListTickets(w http.ResponseWriter, r *http.Request) {
	user, ok := middleware.GetAuthenticatedUser(r.Context())
	if !ok {
		h.writeError(w, http.StatusUnauthorized, "unauthorized")
		return
	}

	statusFilter := r.URL.Query().Get("status")
	typeFilter := r.URL.Query().Get("type")
	tickets, err := h.svc.ListTickets(r.Context(), user, statusFilter, typeFilter)
	if err != nil {
		h.handleServiceError(w, "ListTickets", err)
		return
	}
	h.writeSuccess(w, http.StatusOK, tickets)
}

// HandleCreateTicket creates a new support/reception ticket.
func (h *Handler) HandleCreateTicket(w http.ResponseWriter, r *http.Request) {
	user, ok := middleware.GetAuthenticatedUser(r.Context())
	if !ok {
		h.writeError(w, http.StatusUnauthorized, "unauthorized")
		return
	}

	var req models.CreateTicketRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		h.writeError(w, http.StatusBadRequest, "invalid JSON payload")
		return
	}

	tk, err := h.svc.CreateTicket(r.Context(), user, req)
	if err != nil {
		h.handleServiceError(w, "CreateTicket", err)
		return
	}
	h.writeSuccess(w, http.StatusCreated, tk)
}

// HandleUpdateTicketStatus updates a ticket's status and timestamps.
func (h *Handler) HandleUpdateTicketStatus(w http.ResponseWriter, r *http.Request) {
	user, ok := middleware.GetAuthenticatedUser(r.Context())
	if !ok {
		h.writeError(w, http.StatusUnauthorized, "unauthorized")
		return
	}

	ticketID := chi.URLParam(r, "ticketId")
	var req models.UpdateTicketStatusRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		h.writeError(w, http.StatusBadRequest, "invalid JSON payload")
		return
	}

	tk, err := h.svc.UpdateTicketStatus(r.Context(), user, ticketID, req)
	if err != nil {
		h.handleServiceError(w, "UpdateTicketStatus", err)
		return
	}
	h.writeSuccess(w, http.StatusOK, tk)
}

// HandleGroupWeeklyRatings returns student weekly ratings for a group.
func (h *Handler) HandleGroupWeeklyRatings(w http.ResponseWriter, r *http.Request) {
	user, ok := middleware.GetAuthenticatedUser(r.Context())
	if !ok {
		h.writeError(w, http.StatusUnauthorized, "unauthorized")
		return
	}

	groupID := chi.URLParam(r, "groupId")
	ratings, err := h.svc.ListGroupWeeklyRatings(r.Context(), user, groupID)
	if err != nil {
		h.handleServiceError(w, "ListGroupWeeklyRatings", err)
		return
	}
	h.writeSuccess(w, http.StatusOK, ratings)
}

// HandleKPILeaderboard returns the teacher KPI leaderboard.
func (h *Handler) HandleKPILeaderboard(w http.ResponseWriter, r *http.Request) {
	list, err := h.svc.ListKPILeaderboard(r.Context())
	if err != nil {
		h.handleServiceError(w, "ListKPILeaderboard", err)
		return
	}
	h.writeSuccess(w, http.StatusOK, list)
}
