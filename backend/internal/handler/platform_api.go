package handler

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"bis-backend/internal/platform"

	"github.com/go-chi/chi/v5"
)

type authCtxKey string

const platformUserKey authCtxKey = "platform_auth_user"

// PlatformAPIHandler serves the complete BIS Teacher Platform REST + WebSocket API in Go.
type PlatformAPIHandler struct {
	store  *platform.Store
	logger *slog.Logger
}

func NewPlatformAPIHandler(store *platform.Store, logger *slog.Logger) *PlatformAPIHandler {
	return &PlatformAPIHandler{store: store, logger: logger}
}

func (p *PlatformAPIHandler) RegisterPlatformRoutes(r chi.Router) {
	// Public health, diagnostics & WebSocket upgrade
	r.Get("/api/health", p.handleHealth)
	r.Get("/api/supabase/diagnostics", p.handleDiagnostics)
	r.Get("/api/ws", p.handleWebSocket)

	// Public auth routes
	r.Post("/api/auth/login", p.handleLogin)
	r.Post("/api/auth/refresh", p.handleRefresh)
	r.Post("/api/auth/logout", p.handleLogout)

	// Strictly authenticated routes (Bearer session token verified against auth_sessions_and_ip_logs)
	r.Group(func(pr chi.Router) {
		pr.Use(p.requireSessionAuth)

		pr.Get("/api/auth/me", p.handleMe)
		pr.Post("/api/auth/change-password", p.handleChangePassword)

		pr.Get("/api/platform/state", p.handlePlatformState)

		// Teacher profile, avatar, notifications & extra payout cards
		pr.Put("/api/teacher", p.handleUpdateTeacher)
		pr.Post("/api/storage/avatar", p.handleUploadAvatar)
		pr.Post("/api/teacher/notifications", p.handleTeacherNotifications)
		pr.Post("/api/teacher/cards", p.handleCreateCard)
		pr.Delete("/api/teacher/cards/{cardId}", p.handleDeleteCard)

		// Groups, Curriculum Units & Lesson Schedule
		pr.Post("/api/groups", p.handleCreateGroup)
		pr.Put("/api/groups/{id}", p.handleUpdateGroup)
		pr.Delete("/api/groups/{id}", p.handleDeleteGroup)
		pr.Post("/api/groups/{id}/toggle-pin", p.handleToggleGroupPin)
		pr.Post("/api/groups/{id}/toggle-live", p.handleToggleGroupLive)
		pr.Put("/api/groups/{id}/curriculum", p.handleSaveGroupCurriculum)
		pr.Post("/api/groups/{id}/mark-all-present", p.handleMarkAllPresent)
		pr.Post("/api/groups/{id}/close-lesson", p.handleCloseLesson)

		pr.Post("/api/curriculum-units", p.handleUpsertCurriculumUnit)
		pr.Put("/api/curriculum-units/{id}", p.handleUpsertCurriculumUnit)

		// Students CRUD, Attendance (with 2nd-click confirmation & unmarked reminders), Grades, Scores, Coins, Contacts & Payments
		pr.Post("/api/students", p.handleCreateStudent)
		pr.Put("/api/students/{id}", p.handleUpdateStudent)
		pr.Delete("/api/students/{id}", p.handleDeleteStudent)
		pr.Post("/api/students/{id}/restore", p.handleRestoreStudent)
		pr.Put("/api/students/{id}/flags", p.handleStudentFlags)
		pr.Put("/api/students/{id}/attendance", p.handleStudentAttendance)
		pr.Put("/api/students/{id}/grade", p.handleStudentGrade)
		pr.Put("/api/students/{id}/activity", p.handleStudentGrade)
		pr.Put("/api/students/{id}/scores", p.handleStudentScores)
		pr.Post("/api/students/{id}/coins", p.handleStudentCoins)
		pr.Put("/api/students/{id}/contact", p.handleStudentContact)
		pr.Post("/api/students/{id}/payment", p.handleStudentPayment)

		// Reception Gate Alerts & Support Teacher Dispatch
		pr.Post("/api/reception-alerts", p.handleCreateReceptionAlert)
		pr.Put("/api/reception-alerts/{id}/status", p.handleUpdateTicketStatus)
		pr.Post("/api/support-dispatch", p.handleCreateSupportTicket)
		pr.Post("/api/support-queue", p.handleCreateSupportTicket)
		pr.Put("/api/support-dispatch/{id}/status", p.handleUpdateTicketStatus)
		pr.Patch("/api/support-queue/{id}", p.handleUpdateTicketStatus)

		// Notifications
		pr.Post("/api/notifications/mark-all-read", p.handleMarkAllNotifsRead)
		pr.Post("/api/notifications/{id}/read", p.handleMarkNotifRead)

		// Library Materials
		pr.Post("/api/library/materials", p.handleCreateLibraryMaterial)
		pr.Post("/api/library/materials/{id}/like", p.handleLikeLibraryMaterial)
		pr.Delete("/api/library/materials/{id}", p.handleDeleteLibraryMaterial)

		// Real-Time Chat Messages
		pr.Post("/api/chat/{chatKey}/messages", p.handleSendChatMessage)
		pr.Patch("/api/chat/{chatKey}/messages/{msgId}", p.handleEditChatMessage)
		pr.Delete("/api/chat/{chatKey}/messages/{msgId}", p.handleDeleteChatMessage)

		// AI Assistant (Server-side Gemini with live DB context)
		pr.Post("/api/ai/chat", p.handleAIChat)
	})
}

func (p *PlatformAPIHandler) writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func (p *PlatformAPIHandler) writeErr(w http.ResponseWriter, status int, msg string) {
	p.writeJSON(w, status, map[string]any{"ok": false, "error": msg, "message": msg})
}

func (p *PlatformAPIHandler) handlePlatformErr(w http.ResponseWriter, op string, err error) {
	var attOverride *platform.AttendanceOverrideError
	if errors.As(err, &attOverride) {
		p.writeJSON(w, http.StatusConflict, map[string]any{
			"ok":                           false,
			"requiresConfirmation":         true,
			"requiresOverrideConfirmation": true,
			"currentAtt":                   attOverride.CurrentAtt,
			"requestedAtt":                 attOverride.RequestedAtt,
			"changeCount":                  attOverride.ChangeCount,
			"message":                      attOverride.Error(),
			"error":                        attOverride.Error(),
		})
		return
	}
	if errors.Is(err, platform.ErrUnauthorized) {
		p.writeErr(w, http.StatusUnauthorized, err.Error())
		return
	}
	if errors.Is(err, platform.ErrInvalidInput) {
		p.writeErr(w, http.StatusBadRequest, err.Error())
		return
	}
	if errors.Is(err, platform.ErrNotFound) {
		p.writeErr(w, http.StatusNotFound, err.Error())
		return
	}
	if errors.Is(err, platform.ErrMissingTable) {
		p.writeErr(w, http.StatusServiceUnavailable, err.Error())
		return
	}
	if p.logger != nil {
		p.logger.Error("platform_api_error", slog.String("op", op), slog.String("error", err.Error()))
	}
	p.writeErr(w, http.StatusInternalServerError, err.Error())
}

func extractMeta(r *http.Request) platform.ClientMeta {
	ip := r.Header.Get("X-Forwarded-For")
	if idx := strings.Index(ip, ","); idx > 0 {
		ip = strings.TrimSpace(ip[:idx])
	}
	if ip == "" {
		ip = r.RemoteAddr
	}
	ua := r.Header.Get("User-Agent")
	mode := strings.TrimSpace(r.Header.Get("X-App-Mode"))
	if mode == "" {
		lowUA := strings.ToLower(ua)
		if strings.Contains(lowUA, "mobile") || strings.Contains(lowUA, "android") || strings.Contains(lowUA, "iphone") {
			mode = "web_mobile"
		} else {
			mode = "web_desktop"
		}
	}
	return platform.ClientMeta{IPAddress: ip, UserAgent: ua, AppMode: mode}
}

func extractBearer(r *http.Request) string {
	h := strings.TrimSpace(r.Header.Get("Authorization"))
	if len(h) > 7 && strings.EqualFold(h[:7], "bearer ") {
		return strings.TrimSpace(h[7:])
	}
	return ""
}

func (p *PlatformAPIHandler) requireSessionAuth(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		token := extractBearer(r)
		if token == "" {
			p.writeErr(w, http.StatusUnauthorized, "Avtorizatsiya talab qilinadi (Bearer token yo'q)")
			return
		}
		user, err := p.store.VerifySessionToken(r.Context(), token, extractMeta(r))
		if err != nil || user == nil {
			p.writeErr(w, http.StatusUnauthorized, "Sessiya muddati tugagan yoki noto'g'ri token")
			return
		}
		ctx := context.WithValue(r.Context(), platformUserKey, user)
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

func getPlatformUser(r *http.Request) (uuid string, name string, avatar string, userMap map[string]any) {
	u, _ := r.Context().Value(platformUserKey).(map[string]any)
	if u == nil {
		return "", "", "", nil
	}
	uuid, _ = u["uuid"].(string)
	name, _ = u["name"].(string)
	avatar, _ = u["avatar"].(string)
	return uuid, name, avatar, u
}

func decodeBodyMap(r *http.Request) map[string]any {
	var m map[string]any
	if err := json.NewDecoder(r.Body).Decode(&m); err != nil || m == nil {
		return map[string]any{}
	}
	return m
}

// =============================================================================
// HANDLERS
// =============================================================================

func (p *PlatformAPIHandler) handleHealth(w http.ResponseWriter, r *http.Request) {
	meta := platform.GetTashkentTimeMeta(time.Now())
	pingErr := p.store.Ping(r.Context())
	p.writeJSON(w, http.StatusOK, map[string]any{
		"ok":                pingErr == nil,
		"service":           "bis-go-backend",
		"supabaseConnected": pingErr == nil,
		"wsClients":         p.store.Hub().ConnectedCount(),
		"serverTimeMs":      meta.ServerTimeMs,
		"tashkentDateIso":   meta.TashkentDateIso,
		"tashkentTimeStr":   meta.TashkentTimeStr,
		"weekdayUz":         meta.WeekdayUz,
		"timezone":          meta.Timezone,
	})
}

func (p *PlatformAPIHandler) handleDiagnostics(w http.ResponseWriter, r *http.Request) {
	diag, err := p.store.GetDiagnostics(r.Context())
	if err != nil {
		p.handlePlatformErr(w, "GetDiagnostics", err)
		return
	}
	p.writeJSON(w, http.StatusOK, diag)
}

func (p *PlatformAPIHandler) handleWebSocket(w http.ResponseWriter, r *http.Request) {
	token := strings.TrimSpace(r.URL.Query().Get("token"))
	if token == "" {
		token = extractBearer(r)
	}
	userID := "guest"
	if token != "" {
		if u, err := p.store.VerifySessionToken(r.Context(), token, extractMeta(r)); err == nil && u != nil {
			if uid, ok := u["uuid"].(string); ok && uid != "" {
				userID = uid
			}
		}
	}
	p.store.Hub().ServeWS(w, r, userID)
}

func (p *PlatformAPIHandler) handleLogin(w http.ResponseWriter, r *http.Request) {
	body := decodeBodyMap(r)
	identifier, _ := body["identifier"].(string)
	password, _ := body["password"].(string)
	res, err := p.store.Login(r.Context(), identifier, password, extractMeta(r))
	if err != nil {
		p.handlePlatformErr(w, "Login", err)
		return
	}
	meta := platform.GetTashkentTimeMeta(time.Now())
	p.writeJSON(w, http.StatusOK, map[string]any{
		"ok":              true,
		"accessToken":     res.AccessToken,
		"refreshToken":    res.RefreshToken,
		"expiresAt":       res.ExpiresAt,
		"user":            res.User,
		"serverTimeMs":    meta.ServerTimeMs,
		"tashkentDateIso": meta.TashkentDateIso,
		"tashkentTimeStr": meta.TashkentTimeStr,
		"weekdayUz":       meta.WeekdayUz,
		"timezone":        meta.Timezone,
	})
}

func (p *PlatformAPIHandler) handleRefresh(w http.ResponseWriter, r *http.Request) {
	body := decodeBodyMap(r)
	refreshToken, _ := body["refreshToken"].(string)
	res, err := p.store.RefreshSession(r.Context(), refreshToken, extractMeta(r))
	if err != nil {
		p.handlePlatformErr(w, "RefreshSession", err)
		return
	}
	meta := platform.GetTashkentTimeMeta(time.Now())
	p.writeJSON(w, http.StatusOK, map[string]any{
		"ok":              true,
		"accessToken":     res.AccessToken,
		"refreshToken":    res.RefreshToken,
		"expiresAt":       res.ExpiresAt,
		"user":            res.User,
		"serverTimeMs":    meta.ServerTimeMs,
		"tashkentDateIso": meta.TashkentDateIso,
		"tashkentTimeStr": meta.TashkentTimeStr,
		"weekdayUz":       meta.WeekdayUz,
		"timezone":        meta.Timezone,
	})
}

func (p *PlatformAPIHandler) handleLogout(w http.ResponseWriter, r *http.Request) {
	body := decodeBodyMap(r)
	token := extractBearer(r)
	if token == "" {
		token, _ = body["accessToken"].(string)
	}
	_ = p.store.RevokeSession(r.Context(), token, extractMeta(r))
	p.writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (p *PlatformAPIHandler) handleMe(w http.ResponseWriter, r *http.Request) {
	_, _, _, userMap := getPlatformUser(r)
	meta := platform.GetTashkentTimeMeta(time.Now())
	p.writeJSON(w, http.StatusOK, map[string]any{
		"ok":              true,
		"user":            userMap,
		"serverTimeMs":    meta.ServerTimeMs,
		"tashkentDateIso": meta.TashkentDateIso,
		"tashkentTimeStr": meta.TashkentTimeStr,
		"weekdayUz":       meta.WeekdayUz,
		"timezone":        meta.Timezone,
	})
}

func (p *PlatformAPIHandler) handleChangePassword(w http.ResponseWriter, r *http.Request) {
	teacherUUID, _, _, _ := getPlatformUser(r)
	body := decodeBodyMap(r)
	curPwd, _ := body["currentPassword"].(string)
	newPwd, _ := body["newPassword"].(string)
	if err := p.store.ChangePassword(r.Context(), teacherUUID, curPwd, newPwd, extractMeta(r)); err != nil {
		p.handlePlatformErr(w, "ChangePassword", err)
		return
	}
	p.writeJSON(w, http.StatusOK, map[string]any{"ok": true, "message": "Parol xavfsiz (bcrypt) tarzda bazaga saqlandi"})
}

func (p *PlatformAPIHandler) handlePlatformState(w http.ResponseWriter, r *http.Request) {
	teacherUUID, _, _, _ := getPlatformUser(r)
	state, err := p.store.FetchPlatformState(r.Context(), teacherUUID)
	if err != nil {
		p.handlePlatformErr(w, "FetchPlatformState", err)
		return
	}
	out := map[string]any{"ok": true, "state": state}
	for k, v := range state {
		out[k] = v
	}
	p.writeJSON(w, http.StatusOK, out)
}

func (p *PlatformAPIHandler) respondWithFreshState(w http.ResponseWriter, r *http.Request, teacherUUID string, extra map[string]any) {
	state, err := p.store.FetchPlatformState(r.Context(), teacherUUID)
	if err != nil {
		p.handlePlatformErr(w, "FetchPlatformState", err)
		return
	}
	out := map[string]any{"ok": true, "state": state}
	for k, v := range extra {
		out[k] = v
	}
	if _, exists := out["teacher"]; !exists {
		out["teacher"] = state["teacher"]
	}
	if _, exists := out["groups"]; !exists {
		out["groups"] = state["groups"]
	}
	if _, exists := out["students"]; !exists {
		out["students"] = state["students"]
	}
	p.writeJSON(w, http.StatusOK, out)
}

func (p *PlatformAPIHandler) handleUpdateTeacher(w http.ResponseWriter, r *http.Request) {
	teacherUUID, _, _, _ := getPlatformUser(r)
	if err := p.store.UpdateTeacherProfile(r.Context(), teacherUUID, decodeBodyMap(r), extractMeta(r)); err != nil {
		p.handlePlatformErr(w, "UpdateTeacherProfile", err)
		return
	}
	p.respondWithFreshState(w, r, teacherUUID, map[string]any{"message": "Profil bazaga saqlandi"})
}

func (p *PlatformAPIHandler) handleUploadAvatar(w http.ResponseWriter, r *http.Request) {
	teacherUUID, _, _, _ := getPlatformUser(r)
	body := decodeBodyMap(r)
	dataURL, _ := body["dataUrl"].(string)
	publicURL, err := p.store.UploadTeacherAvatarDataURL(r.Context(), teacherUUID, dataURL, extractMeta(r))
	if err != nil {
		p.handlePlatformErr(w, "UploadAvatar", err)
		return
	}
	p.respondWithFreshState(w, r, teacherUUID, map[string]any{"avatarUrl": publicURL, "message": "Profil rasmi saqlandi"})
}

func (p *PlatformAPIHandler) handleTeacherNotifications(w http.ResponseWriter, r *http.Request) {
	teacherUUID, _, _, _ := getPlatformUser(r)
	body := decodeBodyMap(r)
	patch := map[string]any{}
	if v, ok := body["notificationsEnabled"]; ok {
		patch["notificationsEnabled"] = v
	} else if v, ok := body["enabled"]; ok {
		patch["notificationsEnabled"] = v
	} else {
		patch["notificationsEnabled"] = true
	}
	if v, ok := body["notifyBeforeMinutes"]; ok {
		patch["notifyBeforeMinutes"] = v
	}
	if err := p.store.UpdateTeacherProfile(r.Context(), teacherUUID, patch, extractMeta(r)); err != nil {
		p.handlePlatformErr(w, "TeacherNotifications", err)
		return
	}
	p.respondWithFreshState(w, r, teacherUUID, map[string]any{"message": "Bildirishnoma sozlamasi bazaga saqlandi"})
}

func (p *PlatformAPIHandler) handleCreateCard(w http.ResponseWriter, r *http.Request) {
	teacherUUID, _, _, _ := getPlatformUser(r)
	body := decodeBodyMap(r)
	cardNum, _ := body["number"].(string)
	label, _ := body["label"].(string)
	card, err := p.store.CreateExtraCard(r.Context(), teacherUUID, cardNum, label)
	if err != nil {
		p.handlePlatformErr(w, "CreateExtraCard", err)
		return
	}
	p.respondWithFreshState(w, r, teacherUUID, map[string]any{"card": card, "message": "Karta bazaga saqlandi"})
}

func (p *PlatformAPIHandler) handleDeleteCard(w http.ResponseWriter, r *http.Request) {
	teacherUUID, _, _, _ := getPlatformUser(r)
	if err := p.store.DeleteExtraCard(r.Context(), teacherUUID, chi.URLParam(r, "cardId")); err != nil {
		p.handlePlatformErr(w, "DeleteExtraCard", err)
		return
	}
	p.respondWithFreshState(w, r, teacherUUID, map[string]any{"message": "Karta bazadan o'chirildi"})
}

func (p *PlatformAPIHandler) handleCreateGroup(w http.ResponseWriter, r *http.Request) {
	teacherUUID, _, _, _ := getPlatformUser(r)
	newID, err := p.store.CreateGroup(r.Context(), teacherUUID, decodeBodyMap(r), extractMeta(r))
	if err != nil {
		p.handlePlatformErr(w, "CreateGroup", err)
		return
	}
	p.respondWithFreshState(w, r, teacherUUID, map[string]any{"groupUuid": newID, "message": "Yangi guruh bazaga saqlandi"})
}

func (p *PlatformAPIHandler) handleUpdateGroup(w http.ResponseWriter, r *http.Request) {
	teacherUUID, _, _, _ := getPlatformUser(r)
	gid, err := p.store.UpdateGroup(r.Context(), teacherUUID, chi.URLParam(r, "id"), decodeBodyMap(r), extractMeta(r))
	if err != nil {
		p.handlePlatformErr(w, "UpdateGroup", err)
		return
	}
	p.respondWithFreshState(w, r, teacherUUID, map[string]any{"groupUuid": gid, "message": "Guruh bazaga saqlandi"})
}

func (p *PlatformAPIHandler) handleSaveGroupCurriculum(w http.ResponseWriter, r *http.Request) {
	teacherUUID, _, _, _ := getPlatformUser(r)
	gid, err := p.store.SaveGroupCurriculum(r.Context(), teacherUUID, chi.URLParam(r, "id"), decodeBodyMap(r), extractMeta(r))
	if err != nil {
		p.handlePlatformErr(w, "SaveGroupCurriculum", err)
		return
	}
	p.respondWithFreshState(w, r, teacherUUID, map[string]any{"groupUuid": gid, "message": "Dars jadvali va mavzu Supabase bazasiga saqlandi"})
}

func (p *PlatformAPIHandler) handleUpsertCurriculumUnit(w http.ResponseWriter, r *http.Request) {
	teacherUUID, _, _, _ := getPlatformUser(r)
	body := decodeBodyMap(r)
	if idParam := chi.URLParam(r, "id"); idParam != "" {
		body["id"] = idParam
	}
	unit, err := p.store.UpsertCurriculumUnit(r.Context(), teacherUUID, body)
	if err != nil {
		p.handlePlatformErr(w, "UpsertCurriculumUnit", err)
		return
	}
	p.respondWithFreshState(w, r, teacherUUID, map[string]any{"unit": unit, "message": "O'quv mavzusi bazaga saqlandi"})
}

func (p *PlatformAPIHandler) handleDeleteGroup(w http.ResponseWriter, r *http.Request) {
	teacherUUID, _, _, _ := getPlatformUser(r)
	if err := p.store.DeleteGroup(r.Context(), teacherUUID, chi.URLParam(r, "id"), extractMeta(r)); err != nil {
		p.handlePlatformErr(w, "DeleteGroup", err)
		return
	}
	p.respondWithFreshState(w, r, teacherUUID, map[string]any{"message": "Guruh bazadan o'chirildi"})
}

func (p *PlatformAPIHandler) handleToggleGroupPin(w http.ResponseWriter, r *http.Request) {
	teacherUUID, _, _, _ := getPlatformUser(r)
	pinned, err := p.store.ToggleGroupPin(r.Context(), chi.URLParam(r, "id"))
	if err != nil {
		p.handlePlatformErr(w, "ToggleGroupPin", err)
		return
	}
	p.respondWithFreshState(w, r, teacherUUID, map[string]any{"pinned": pinned})
}

func (p *PlatformAPIHandler) handleToggleGroupLive(w http.ResponseWriter, r *http.Request) {
	teacherUUID, _, _, _ := getPlatformUser(r)
	body := decodeBodyMap(r)
	var explicit *bool
	if v, ok := body["live"].(bool); ok {
		explicit = &v
	}
	isLive, unmarked, err := p.store.ToggleGroupLive(r.Context(), teacherUUID, chi.URLParam(r, "id"), explicit, "manual", extractMeta(r))
	if err != nil {
		p.handlePlatformErr(w, "ToggleGroupLive", err)
		return
	}
	msg := "Dars jonli rejimda boshlandi va o'quvchilarga bildirishnoma yuborildi"
	if !isLive {
		msg = "Dars yakunlandi"
		if unmarked.UnmarkedCount > 0 {
			msg = unmarked.ReminderText
		}
	}
	p.respondWithFreshState(w, r, teacherUUID, map[string]any{
		"isLive":   isLive,
		"unmarked": unmarked,
		"message":  msg,
	})
}

func (p *PlatformAPIHandler) handleMarkAllPresent(w http.ResponseWriter, r *http.Request) {
	teacherUUID, _, _, _ := getPlatformUser(r)
	if err := p.store.MarkAllPresent(r.Context(), teacherUUID, chi.URLParam(r, "id")); err != nil {
		p.handlePlatformErr(w, "MarkAllPresent", err)
		return
	}
	p.respondWithFreshState(w, r, teacherUUID, map[string]any{"message": "Barcha o'quvchilar keldi deb bazaga yozildi"})
}

func (p *PlatformAPIHandler) handleCloseLesson(w http.ResponseWriter, r *http.Request) {
	teacherUUID, _, _, _ := getPlatformUser(r)
	unmarked, err := p.store.CloseGroupLesson(r.Context(), teacherUUID, chi.URLParam(r, "id"), extractMeta(r))
	if err != nil {
		p.handlePlatformErr(w, "CloseLesson", err)
		return
	}
	msg := "Dars muvaffaqiyatli yakunlandi va saqlandi"
	if unmarked.UnmarkedCount > 0 {
		msg = "Dars yakunlandi. " + unmarked.ReminderText
	}
	p.respondWithFreshState(w, r, teacherUUID, map[string]any{"unmarked": unmarked, "message": msg})
}

func (p *PlatformAPIHandler) handleCreateStudent(w http.ResponseWriter, r *http.Request) {
	teacherUUID, _, _, _ := getPlatformUser(r)
	stuUUID, err := p.store.CreateStudent(r.Context(), teacherUUID, decodeBodyMap(r), extractMeta(r))
	if err != nil {
		p.handlePlatformErr(w, "CreateStudent", err)
		return
	}
	p.respondWithFreshState(w, r, teacherUUID, map[string]any{"studentUuid": stuUUID, "message": "O'quvchi bazaga saqlandi"})
}

func (p *PlatformAPIHandler) handleUpdateStudent(w http.ResponseWriter, r *http.Request) {
	teacherUUID, _, _, _ := getPlatformUser(r)
	stuUUID, err := p.store.UpdateStudent(r.Context(), teacherUUID, chi.URLParam(r, "id"), decodeBodyMap(r), extractMeta(r))
	if err != nil {
		p.handlePlatformErr(w, "UpdateStudent", err)
		return
	}
	p.respondWithFreshState(w, r, teacherUUID, map[string]any{"studentUuid": stuUUID, "message": "O'quvchi ma'lumotlari saqlandi"})
}

func (p *PlatformAPIHandler) handleDeleteStudent(w http.ResponseWriter, r *http.Request) {
	teacherUUID, _, _, _ := getPlatformUser(r)
	if err := p.store.DeleteStudent(r.Context(), teacherUUID, chi.URLParam(r, "id"), extractMeta(r)); err != nil {
		p.handlePlatformErr(w, "DeleteStudent", err)
		return
	}
	p.respondWithFreshState(w, r, teacherUUID, map[string]any{"message": "O'quvchi guruhdan chiqarildi"})
}

func (p *PlatformAPIHandler) handleRestoreStudent(w http.ResponseWriter, r *http.Request) {
	teacherUUID, _, _, _ := getPlatformUser(r)
	stuUUID, err := p.store.RestoreStudent(r.Context(), teacherUUID, chi.URLParam(r, "id"), extractMeta(r))
	if err != nil {
		p.handlePlatformErr(w, "RestoreStudent", err)
		return
	}
	p.respondWithFreshState(w, r, teacherUUID, map[string]any{"studentUuid": stuUUID, "message": "O'quvchi guruhga tiklandi"})
}

func (p *PlatformAPIHandler) handleStudentFlags(w http.ResponseWriter, r *http.Request) {
	teacherUUID, _, _, _ := getPlatformUser(r)
	stuUUID, err := p.store.UpdateStudentFlags(r.Context(), teacherUUID, chi.URLParam(r, "id"), decodeBodyMap(r), extractMeta(r))
	if err != nil {
		p.handlePlatformErr(w, "UpdateStudentFlags", err)
		return
	}
	p.respondWithFreshState(w, r, teacherUUID, map[string]any{"studentUuid": stuUUID, "message": "Holat bazaga saqlandi"})
}

func (p *PlatformAPIHandler) handleStudentAttendance(w http.ResponseWriter, r *http.Request) {
	teacherUUID, _, _, _ := getPlatformUser(r)
	stuUUID, unmarked, err := p.store.MarkStudentAttendance(r.Context(), teacherUUID, chi.URLParam(r, "id"), decodeBodyMap(r), extractMeta(r))
	if err != nil {
		p.handlePlatformErr(w, "MarkStudentAttendance", err)
		return
	}
	p.respondWithFreshState(w, r, teacherUUID, map[string]any{
		"studentUuid": stuUUID,
		"unmarked":    unmarked,
		"message":     "Davomat bazaga saqlandi",
	})
}

func (p *PlatformAPIHandler) handleStudentGrade(w http.ResponseWriter, r *http.Request) {
	teacherUUID, _, _, _ := getPlatformUser(r)
	body := decodeBodyMap(r)
	grade := 5
	if v, ok := body["act"].(float64); ok {
		grade = int(v)
	} else if v, ok := body["grade"].(float64); ok {
		grade = int(v)
	}
	stuUUID, err := p.store.UpdateStudentGrade(r.Context(), teacherUUID, chi.URLParam(r, "id"), grade)
	if err != nil {
		p.handlePlatformErr(w, "UpdateStudentGrade", err)
		return
	}
	p.respondWithFreshState(w, r, teacherUUID, map[string]any{"studentUuid": stuUUID, "message": "Baho bazaga saqlandi"})
}

func (p *PlatformAPIHandler) handleStudentScores(w http.ResponseWriter, r *http.Request) {
	teacherUUID, _, _, _ := getPlatformUser(r)
	stuUUID, err := p.store.UpdateStudentScores(r.Context(), teacherUUID, chi.URLParam(r, "id"), decodeBodyMap(r))
	if err != nil {
		p.handlePlatformErr(w, "UpdateStudentScores", err)
		return
	}
	p.respondWithFreshState(w, r, teacherUUID, map[string]any{"studentUuid": stuUUID, "message": "Ballar bazaga saqlandi"})
}

func (p *PlatformAPIHandler) handleStudentCoins(w http.ResponseWriter, r *http.Request) {
	teacherUUID, _, _, _ := getPlatformUser(r)
	body := decodeBodyMap(r)
	delta := 5
	if v, ok := body["delta"].(float64); ok {
		delta = int(v)
	}
	reason, _ := body["reason"].(string)
	stuUUID, err := p.store.AwardStudentCoins(r.Context(), teacherUUID, chi.URLParam(r, "id"), delta, reason)
	if err != nil {
		p.handlePlatformErr(w, "AwardStudentCoins", err)
		return
	}
	p.respondWithFreshState(w, r, teacherUUID, map[string]any{"studentUuid": stuUUID, "message": "Coin bazaga saqlandi"})
}

func (p *PlatformAPIHandler) handleStudentContact(w http.ResponseWriter, r *http.Request) {
	teacherUUID, _, _, _ := getPlatformUser(r)
	stuUUID, err := p.store.UpdateStudentContact(r.Context(), teacherUUID, chi.URLParam(r, "id"), decodeBodyMap(r), extractMeta(r))
	if err != nil {
		p.handlePlatformErr(w, "UpdateStudentContact", err)
		return
	}
	p.respondWithFreshState(w, r, teacherUUID, map[string]any{"studentUuid": stuUUID, "message": "Aloqa ma'lumotlari bazaga saqlandi"})
}

func (p *PlatformAPIHandler) handleStudentPayment(w http.ResponseWriter, r *http.Request) {
	teacherUUID, _, _, _ := getPlatformUser(r)
	stuUUID, err := p.store.RecordTuitionPayment(r.Context(), teacherUUID, chi.URLParam(r, "id"), decodeBodyMap(r), extractMeta(r))
	if err != nil {
		p.handlePlatformErr(w, "RecordTuitionPayment", err)
		return
	}
	p.respondWithFreshState(w, r, teacherUUID, map[string]any{"studentUuid": stuUUID, "message": "To'lov bazaga saqlandi"})
}

func (p *PlatformAPIHandler) handleCreateReceptionAlert(w http.ResponseWriter, r *http.Request) {
	teacherUUID, _, _, _ := getPlatformUser(r)
	if err := p.store.CreateReceptionAlert(r.Context(), teacherUUID, decodeBodyMap(r)); err != nil {
		p.handlePlatformErr(w, "CreateReceptionAlert", err)
		return
	}
	p.respondWithFreshState(w, r, teacherUUID, map[string]any{"message": "Receptionga ogohlantirish yuborildi"})
}

func (p *PlatformAPIHandler) handleCreateSupportTicket(w http.ResponseWriter, r *http.Request) {
	teacherUUID, _, _, _ := getPlatformUser(r)
	if err := p.store.CreateSupportTicket(r.Context(), teacherUUID, decodeBodyMap(r)); err != nil {
		p.handlePlatformErr(w, "CreateSupportTicket", err)
		return
	}
	p.respondWithFreshState(w, r, teacherUUID, map[string]any{"message": "Support ustozga yo'naltirildi"})
}

func (p *PlatformAPIHandler) handleUpdateTicketStatus(w http.ResponseWriter, r *http.Request) {
	teacherUUID, _, _, _ := getPlatformUser(r)
	body := decodeBodyMap(r)
	status, _ := body["status"].(string)
	if err := p.store.UpdateTicketStatus(r.Context(), chi.URLParam(r, "id"), status); err != nil {
		p.handlePlatformErr(w, "UpdateTicketStatus", err)
		return
	}
	p.respondWithFreshState(w, r, teacherUUID, map[string]any{"message": "Holat bazaga saqlandi"})
}

func (p *PlatformAPIHandler) handleMarkAllNotifsRead(w http.ResponseWriter, r *http.Request) {
	teacherUUID, _, _, _ := getPlatformUser(r)
	if err := p.store.MarkAllNotificationsRead(r.Context(), teacherUUID); err != nil {
		p.handlePlatformErr(w, "MarkAllNotificationsRead", err)
		return
	}
	p.respondWithFreshState(w, r, teacherUUID, nil)
}

func (p *PlatformAPIHandler) handleMarkNotifRead(w http.ResponseWriter, r *http.Request) {
	teacherUUID, _, _, _ := getPlatformUser(r)
	if err := p.store.MarkNotificationRead(r.Context(), chi.URLParam(r, "id")); err != nil {
		p.handlePlatformErr(w, "MarkNotificationRead", err)
		return
	}
	p.respondWithFreshState(w, r, teacherUUID, nil)
}

func (p *PlatformAPIHandler) handleCreateLibraryMaterial(w http.ResponseWriter, r *http.Request) {
	teacherUUID, teacherName, _, _ := getPlatformUser(r)
	mat, err := p.store.CreateLibraryMaterial(r.Context(), teacherUUID, teacherName, decodeBodyMap(r))
	if err != nil {
		p.handlePlatformErr(w, "CreateLibraryMaterial", err)
		return
	}
	p.respondWithFreshState(w, r, teacherUUID, map[string]any{"material": mat, "message": "Material kutubxona bazasiga saqlandi"})
}

func (p *PlatformAPIHandler) handleLikeLibraryMaterial(w http.ResponseWriter, r *http.Request) {
	teacherUUID, _, _, _ := getPlatformUser(r)
	likes, err := p.store.LikeLibraryMaterial(r.Context(), teacherUUID, chi.URLParam(r, "id"))
	if err != nil {
		p.handlePlatformErr(w, "LikeLibraryMaterial", err)
		return
	}
	p.respondWithFreshState(w, r, teacherUUID, map[string]any{"likes": likes, "message": "Ovoz bazaga saqlandi"})
}

func (p *PlatformAPIHandler) handleDeleteLibraryMaterial(w http.ResponseWriter, r *http.Request) {
	teacherUUID, _, _, _ := getPlatformUser(r)
	if err := p.store.DeleteLibraryMaterial(r.Context(), chi.URLParam(r, "id")); err != nil {
		p.handlePlatformErr(w, "DeleteLibraryMaterial", err)
		return
	}
	p.respondWithFreshState(w, r, teacherUUID, map[string]any{"message": "Material bazadan o'chirildi"})
}

func (p *PlatformAPIHandler) handleSendChatMessage(w http.ResponseWriter, r *http.Request) {
	teacherUUID, teacherName, teacherAvatar, _ := getPlatformUser(r)
	chatKey := chi.URLParam(r, "chatKey")
	msg, err := p.store.SendChatMessage(r.Context(), teacherUUID, teacherName, teacherAvatar, chatKey, decodeBodyMap(r))
	if err != nil {
		p.handlePlatformErr(w, "SendChatMessage", err)
		return
	}
	p.respondWithFreshState(w, r, teacherUUID, map[string]any{"sentMessage": msg, "message": "Xabar bazaga yozildi"})
}

func (p *PlatformAPIHandler) handleEditChatMessage(w http.ResponseWriter, r *http.Request) {
	teacherUUID, _, _, _ := getPlatformUser(r)
	body := decodeBodyMap(r)
	text, _ := body["text"].(string)
	if err := p.store.EditChatMessage(r.Context(), chi.URLParam(r, "chatKey"), chi.URLParam(r, "msgId"), text); err != nil {
		p.handlePlatformErr(w, "EditChatMessage", err)
		return
	}
	p.respondWithFreshState(w, r, teacherUUID, map[string]any{"message": "Xabar tahrirlandi"})
}

func (p *PlatformAPIHandler) handleDeleteChatMessage(w http.ResponseWriter, r *http.Request) {
	teacherUUID, _, _, _ := getPlatformUser(r)
	if err := p.store.DeleteChatMessage(r.Context(), chi.URLParam(r, "chatKey"), chi.URLParam(r, "msgId")); err != nil {
		p.handlePlatformErr(w, "DeleteChatMessage", err)
		return
	}
	p.respondWithFreshState(w, r, teacherUUID, map[string]any{"message": "Xabar o'chirildi"})
}

func (p *PlatformAPIHandler) handleAIChat(w http.ResponseWriter, r *http.Request) {
	teacherUUID, _, _, _ := getPlatformUser(r)
	body := decodeBodyMap(r)
	prompt, _ := body["prompt"].(string)
	if prompt == "" {
		prompt, _ = body["message"].(string)
	}
	reply, err := p.store.ChatWithAI(r.Context(), teacherUUID, prompt)
	if err != nil {
		p.handlePlatformErr(w, "ChatWithAI", err)
		return
	}
	p.writeJSON(w, http.StatusOK, map[string]any{"ok": true, "reply": reply})
}
