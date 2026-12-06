package middleware_test

import (
	"context"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"bis-backend/internal/middleware"
	"bis-backend/internal/models"

	"github.com/golang-jwt/jwt/v5"
)

const testAuthSecret = "test-jwt-secret-bis-auth-hardening-2026"

type stubResolver struct {
	users map[string]*models.User
}

func (s *stubResolver) ResolveUserForAuth(_ context.Context, authUIDOrUserID, _ string) (*models.User, error) {
	if u, ok := s.users[authUIDOrUserID]; ok {
		return u, nil
	}
	return nil, errors.New("not found")
}

func makeSignedJWT(t *testing.T, claims jwt.MapClaims) string {
	t.Helper()
	tok := jwt.NewWithClaims(jwt.SigningMethodHS256, claims)
	signed, err := tok.SignedString([]byte(testAuthSecret))
	if err != nil {
		t.Fatalf("sign jwt: %v", err)
	}
	return signed
}

func TestAuthMiddlewareRejectsUnknownJWTWithoutRoleFallback(t *testing.T) {
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	resolver := &stubResolver{
		users: map[string]*models.User{
			"teacher-1": {
				UserID:   "teacher-1",
				Role:     models.RoleMainTeacher,
				IsActive: true,
			},
			"inactive-1": {
				UserID:   "inactive-1",
				Role:     models.RoleMainTeacher,
				IsActive: false,
			},
		},
	}

	auth := middleware.NewAuthenticator(testAuthSecret, "", resolver, logger)
	protected := auth.Middleware(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		u, ok := middleware.GetAuthenticatedUser(r.Context())
		if !ok {
			w.WriteHeader(http.StatusInternalServerError)
			return
		}
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(string(u.Role)))
	}))

	t.Run("rejects unknown JWT even with authenticated role claim", func(t *testing.T) {
		tok := makeSignedJWT(t, jwt.MapClaims{
			"sub":  "stranger-999",
			"role": "authenticated",
			"exp":  time.Now().Add(time.Hour).Unix(),
		})
		req := httptest.NewRequest(http.MethodGet, "/api/v1/protected", nil)
		req.Header.Set("Authorization", "Bearer "+tok)
		rec := httptest.NewRecorder()

		protected.ServeHTTP(rec, req)
		if rec.Code != http.StatusForbidden {
			t.Fatalf("expected 403 for unknown user profile, got %d (%s)", rec.Code, rec.Body.String())
		}
	})

	t.Run("rejects inactive DB user profile", func(t *testing.T) {
		tok := makeSignedJWT(t, jwt.MapClaims{
			"sub": "inactive-1",
			"exp": time.Now().Add(time.Hour).Unix(),
		})
		req := httptest.NewRequest(http.MethodGet, "/api/v1/protected", nil)
		req.Header.Set("Authorization", "Bearer "+tok)
		rec := httptest.NewRecorder()

		protected.ServeHTTP(rec, req)
		if rec.Code != http.StatusForbidden {
			t.Fatalf("expected 403 for inactive user, got %d", rec.Code)
		}
	})

	t.Run("rejects JWT missing sub and email", func(t *testing.T) {
		tok := makeSignedJWT(t, jwt.MapClaims{
			"role": "authenticated",
			"exp":  time.Now().Add(time.Hour).Unix(),
		})
		req := httptest.NewRequest(http.MethodGet, "/api/v1/protected", nil)
		req.Header.Set("Authorization", "Bearer "+tok)
		rec := httptest.NewRecorder()

		protected.ServeHTTP(rec, req)
		if rec.Code != http.StatusUnauthorized {
			t.Fatalf("expected 401 for missing subject claim, got %d", rec.Code)
		}
	})

	t.Run("allows verified active DB user profile", func(t *testing.T) {
		tok := makeSignedJWT(t, jwt.MapClaims{
			"sub": "teacher-1",
			"exp": time.Now().Add(time.Hour).Unix(),
		})
		req := httptest.NewRequest(http.MethodGet, "/api/v1/protected", nil)
		req.Header.Set("Authorization", "Bearer "+tok)
		rec := httptest.NewRecorder()

		protected.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("expected 200 for verified teacher, got %d (%s)", rec.Code, rec.Body.String())
		}
		if rec.Body.String() != string(models.RoleMainTeacher) {
			t.Fatalf("expected role %s, got %s", models.RoleMainTeacher, rec.Body.String())
		}
	})

	t.Run("ParseUserRole never defaults empty string to main_teacher", func(t *testing.T) {
		if got := middleware.ParseUserRole(""); got != "" {
			t.Fatalf("expected empty role, got %q", got)
		}
	})
}
