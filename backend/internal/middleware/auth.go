package middleware

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"math/big"
	"net/http"
	"strings"
	"sync"
	"time"

	"bis-backend/internal/models"

	"github.com/golang-jwt/jwt/v5"
)

type ctxKey string

const userContextKey ctxKey = "authenticated_user"

// AuthenticatedUser holds the verified identity and RBAC role injected into request context.
type AuthenticatedUser struct {
	UserID  string          `json:"user_id"`
	AuthUID string          `json:"auth_uid"`
	Role    models.UserRole `json:"role"`
	Email   string          `json:"email"`
}

// UserResolver resolves a user from public.users by auth_uid, user_id, or email.
type UserResolver interface {
	ResolveUserForAuth(ctx context.Context, sub string, email string) (*models.User, error)
}

// WithAuthenticatedUser injects AuthenticatedUser into a context (also useful in tests).
func WithAuthenticatedUser(ctx context.Context, u AuthenticatedUser) context.Context {
	return context.WithValue(ctx, userContextKey, u)
}

// GetAuthenticatedUser retrieves the AuthenticatedUser from context.
func GetAuthenticatedUser(ctx context.Context) (AuthenticatedUser, bool) {
	u, ok := ctx.Value(userContextKey).(AuthenticatedUser)
	return u, ok
}

type jwksKey struct {
	Kty string `json:"kty"`
	Crv string `json:"crv"`
	X   string `json:"x"`
	Y   string `json:"y"`
	Kid string `json:"kid"`
	Alg string `json:"alg"`
}

type jwksResponse struct {
	Keys []jwksKey `json:"keys"`
}

// SessionVerifier verifies bis_at_* session tokens against auth_sessions_and_ip_logs.
type SessionVerifier func(ctx context.Context, token string) (*AuthenticatedUser, error)

// ParseUserRole maps a string role to models.UserRole without elevating unknown/empty roles.
func ParseUserRole(r string) models.UserRole {
	return models.UserRole(strings.TrimSpace(r))
}

// Authenticator verifies BIS session tokens (bis_at_*) or Supabase JWT tokens (HS256 / ES256)
// and resolves the corresponding row in public.users.
type Authenticator struct {
	jwtSecret       []byte
	supabaseURL     string
	resolver        UserResolver
	sessionVerifier SessionVerifier
	logger          *slog.Logger

	mu      sync.RWMutex
	ecKeys  map[string]*ecdsa.PublicKey
	fetched time.Time
	httpCl  *http.Client
}

func NewAuthenticator(jwtSecret string, supabaseURL string, resolver UserResolver, logger *slog.Logger) *Authenticator {
	return &Authenticator{
		jwtSecret:   []byte(jwtSecret),
		supabaseURL: strings.TrimRight(supabaseURL, "/"),
		resolver:    resolver,
		logger:      logger,
		ecKeys:      make(map[string]*ecdsa.PublicKey),
		httpCl:      &http.Client{Timeout: 8 * time.Second},
	}
}

func (a *Authenticator) SetSessionVerifier(v SessionVerifier) {
	a.sessionVerifier = v
}

func (a *Authenticator) Middleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		authHeader := strings.TrimSpace(r.Header.Get("Authorization"))
		if authHeader == "" || !strings.HasPrefix(strings.ToLower(authHeader), "bearer ") {
			writeAuthError(w, http.StatusUnauthorized, "missing or invalid Authorization Bearer header")
			return
		}

		rawToken := strings.TrimSpace(authHeader[7:])
		if rawToken == "" {
			writeAuthError(w, http.StatusUnauthorized, "empty Bearer token")
			return
		}

		// Support BIS session tokens (bis_at_*) verified against Supabase auth_sessions_and_ip_logs
		if strings.HasPrefix(rawToken, "bis_at_") && a.sessionVerifier != nil {
			authUser, err := a.sessionVerifier(r.Context(), rawToken)
			if err != nil || authUser == nil || strings.TrimSpace(authUser.UserID) == "" || authUser.Role == "" {
				writeAuthError(w, http.StatusUnauthorized, "invalid or expired session token")
				return
			}
			ctx := WithAuthenticatedUser(r.Context(), *authUser)
			next.ServeHTTP(w, r.WithContext(ctx))
			return
		}

		claims := jwt.MapClaims{}
		token, err := jwt.ParseWithClaims(rawToken, claims, func(t *jwt.Token) (any, error) {
			switch t.Method.(type) {
			case *jwt.SigningMethodHMAC:
				if len(a.jwtSecret) == 0 {
					return nil, errors.New("HMAC token received but SUPABASE_JWT_SECRET is not configured")
				}
				return a.jwtSecret, nil
			case *jwt.SigningMethodECDSA:
				kid, _ := t.Header["kid"].(string)
				return a.getECDSAPublicKey(r.Context(), kid)
			default:
				return nil, fmt.Errorf("unexpected signing method: %v", t.Header["alg"])
			}
		})

		if err != nil || !token.Valid {
			a.logger.Warn("jwt_verification_failed", slog.String("error", fmt.Sprintf("%v", err)))
			writeAuthError(w, http.StatusUnauthorized, "invalid or expired JWT token")
			return
		}

		sub, _ := claims["sub"].(string)
		email, _ := claims["email"].(string)
		userIDClaim, _ := claims["user_id"].(string)

		lookupID := strings.TrimSpace(sub)
		if strings.TrimSpace(userIDClaim) != "" {
			lookupID = strings.TrimSpace(userIDClaim)
		}
		if lookupID == "" && strings.TrimSpace(email) == "" {
			writeAuthError(w, http.StatusUnauthorized, "token missing sub/user_id claim")
			return
		}
		if a.resolver == nil {
			a.logger.Error("auth_resolver_missing")
			writeAuthError(w, http.StatusUnauthorized, "authentication profile resolver unavailable")
			return
		}

		dbUser, resolveErr := a.resolver.ResolveUserForAuth(r.Context(), lookupID, strings.TrimSpace(email))
		if resolveErr != nil || dbUser == nil || strings.TrimSpace(dbUser.UserID) == "" {
			a.logger.Warn("jwt_user_profile_not_found",
				slog.String("lookup_id", lookupID),
				slog.String("error", fmt.Sprintf("%v", resolveErr)),
			)
			writeAuthError(w, http.StatusForbidden, "user profile not found or access denied")
			return
		}
		if !dbUser.IsActive {
			writeAuthError(w, http.StatusForbidden, "user account is inactive")
			return
		}
		if dbUser.Role == "" || dbUser.Role == "authenticated" {
			writeAuthError(w, http.StatusForbidden, "user role is not assigned")
			return
		}

		authUID := sub
		if dbUser.AuthUID != nil && *dbUser.AuthUID != "" {
			authUID = *dbUser.AuthUID
		}
		userEmail := email
		if dbUser.Email != nil && *dbUser.Email != "" {
			userEmail = *dbUser.Email
		}
		authUser := AuthenticatedUser{
			UserID:  dbUser.UserID,
			AuthUID: authUID,
			Role:    dbUser.Role,
			Email:   userEmail,
		}

		ctx := WithAuthenticatedUser(r.Context(), authUser)
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

func (a *Authenticator) getECDSAPublicKey(ctx context.Context, kid string) (*ecdsa.PublicKey, error) {
	a.mu.RLock()
	if key, ok := a.ecKeys[kid]; ok && time.Since(a.fetched) < 30*time.Minute {
		a.mu.RUnlock()
		return key, nil
	}
	a.mu.RUnlock()

	if a.supabaseURL == "" {
		return nil, errors.New("SUPABASE_URL not configured for JWKS verification")
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, a.supabaseURL+"/auth/v1/.well-known/jwks.json", nil)
	if err != nil {
		return nil, err
	}

	resp, err := a.httpCl.Do(req)
	if err != nil {
		return nil, fmt.Errorf("failed to fetch Supabase JWKS: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("JWKS endpoint returned status %d", resp.StatusCode)
	}

	var jwks jwksResponse
	if err := json.NewDecoder(resp.Body).Decode(&jwks); err != nil {
		return nil, fmt.Errorf("failed to decode JWKS: %w", err)
	}

	a.mu.Lock()
	defer a.mu.Unlock()

	for _, k := range jwks.Keys {
		if k.Kty == "EC" && k.Crv == "P-256" {
			xBytes, errX := base64.RawURLEncoding.DecodeString(k.X)
			yBytes, errY := base64.RawURLEncoding.DecodeString(k.Y)
			if errX == nil && errY == nil {
				pub := &ecdsa.PublicKey{
					Curve: elliptic.P256(),
					X:     new(big.Int).SetBytes(xBytes),
					Y:     new(big.Int).SetBytes(yBytes),
				}
				a.ecKeys[k.Kid] = pub
			}
		}
	}
	a.fetched = time.Now()

	if key, ok := a.ecKeys[kid]; ok {
		return key, nil
	}
	// If kid wasn't specified, return first available key
	for _, key := range a.ecKeys {
		return key, nil
	}
	return nil, fmt.Errorf("matching JWK not found for kid=%s", kid)
}

func writeAuthError(w http.ResponseWriter, status int, msg string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(map[string]any{
		"ok":    false,
		"error": msg,
	})
}
