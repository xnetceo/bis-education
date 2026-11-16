package middleware

import (
	"encoding/json"
	"net/http"

	"bis-backend/internal/models"
)

// RequireRoles restricts an endpoint to users whose role is in allowedRoles.
func RequireRoles(allowedRoles ...models.UserRole) func(http.Handler) http.Handler {
	allowed := make(map[models.UserRole]struct{}, len(allowedRoles))
	for _, r := range allowedRoles {
		allowed[r] = struct{}{}
	}

	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			user, ok := GetAuthenticatedUser(r.Context())
			if !ok || user.UserID == "" {
				w.Header().Set("Content-Type", "application/json")
				w.WriteHeader(http.StatusUnauthorized)
				_ = json.NewEncoder(w).Encode(map[string]any{
					"ok":    false,
					"error": "authentication required",
				})
				return
			}

			if _, ok := allowed[user.Role]; !ok {
				w.Header().Set("Content-Type", "application/json")
				w.WriteHeader(http.StatusForbidden)
				_ = json.NewEncoder(w).Encode(map[string]any{
					"ok":    false,
					"error": "forbidden: insufficient role permissions",
				})
				return
			}

			next.ServeHTTP(w, r)
		})
	}
}

// IsPrivilegedCenterRole returns true if the role can view all groups/teachers across the center.
func IsPrivilegedCenterRole(role models.UserRole) bool {
	return role == models.RoleAdmin || role == models.RoleReception || role == models.RoleDirector
}
