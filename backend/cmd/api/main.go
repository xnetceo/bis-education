package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"bis-backend/internal/config"
	"bis-backend/internal/database"
	"bis-backend/internal/handler"
	"bis-backend/internal/middleware"
	"bis-backend/internal/platform"
	"bis-backend/internal/realtime"
	"bis-backend/internal/repository"
	"bis-backend/internal/service"
	"bis-backend/internal/storage"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

func main() {
	logger := slog.New(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{
		Level: slog.LevelInfo,
	}))

	cfg, err := config.Load()
	if err != nil {
		logger.Error("configuration_validation_failed", slog.String("error", err.Error()))
		os.Exit(1)
	}

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	var repo repository.Repository
	var pgPool *pgxpool.Pool

	if cfg.DatabaseURL != "" {
		pool, err := database.ConnectPool(ctx, cfg.DatabaseURL)
		if err != nil {
			logger.Error("postgres_pool_connection_failed", slog.String("error", err.Error()))
			os.Exit(1)
		}
		pgPool = pool
		repo = repository.NewPostgresRepository(pgPool)
		logger.Info("connected_to_supabase_postgresql_via_pgxpool")
	} else {
		repo = repository.NewSupabaseRestRepository(cfg.SupabaseURL, cfg.SupabaseServiceRoleKey)
		if err := repo.Ping(ctx); err != nil {
			logger.Error("supabase_database_ping_failed", slog.String("error", err.Error()))
			os.Exit(1)
		}
		logger.Info("connected_to_supabase_postgresql_via_rest_driver")
	}

	if pgPool != nil {
		defer pgPool.Close()
	}

	storeStorage := storage.NewSupabaseStorage(cfg.SupabaseURL, cfg.SupabaseServiceRoleKey)
	wsHub := realtime.NewHub(logger)
	platformStore := platform.NewStore(
		cfg.SupabaseURL,
		cfg.SupabaseServiceRoleKey,
		cfg.SupabaseAnonKey,
		cfg.GeminiAPIKey,
		cfg.InitialTeacherPassword,
		storeStorage,
		wsHub,
		logger,
	)

	// Persist real-time online/offline presence changes to Supabase user_online_status
	wsHub.SetPresenceCallback(func(userID string, online bool, activeConnections int, appMode string) {
		pCtx, pCancel := context.WithTimeout(context.Background(), 6*time.Second)
		defer pCancel()
		if err := platformStore.UpdateUserPresence(pCtx, userID, online, activeConnections, appMode); err != nil {
			logger.Warn("presence_db_sync_failed", slog.String("userId", userID), slog.String("error", err.Error()))
		}
	})

	// Start background Asia/Tashkent auto-lesson scheduler (auto-starts & auto-ends scheduled lessons)
	lessonScheduler := platform.NewLessonScheduler(platformStore, logger)
	lessonScheduler.Start(ctx)

	svc := service.NewService(repo, storeStorage, logger)
	auth := middleware.NewAuthenticator(cfg.SupabaseJWTSecret, cfg.SupabaseURL, repo, logger)
	auth.SetSessionVerifier(func(reqCtx context.Context, token string) (*middleware.AuthenticatedUser, error) {
		u, err := platformStore.VerifySessionToken(reqCtx, token, platform.ClientMeta{})
		if err != nil || u == nil {
			return nil, err
		}
		uid, _ := u["uuid"].(string)
		email, _ := u["email"].(string)
		dbRole, _ := u["dbRole"].(string)
		dbRole = strings.TrimSpace(dbRole)
		if strings.TrimSpace(uid) == "" || dbRole == "" {
			return nil, errors.New("session profile missing user_id or role")
		}
		return &middleware.AuthenticatedUser{
			UserID: uid,
			Email:  email,
			Role:   middleware.ParseUserRole(dbRole),
		}, nil
	})

	v1Handler := handler.NewHandler(svc, auth, logger)
	platformHandler := handler.NewPlatformAPIHandler(platformStore, logger)

	r := chi.NewRouter()
	r.Use(middleware.Recoverer(logger))
	r.Use(middleware.StructuredLogger(logger))
	r.Use(corsMiddleware(cfg.AllowedOrigins))

	v1Handler.RegisterRoutes(r)
	platformHandler.RegisterPlatformRoutes(r)

	srv := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           r,
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      60 * time.Second,
		IdleTimeout:       120 * time.Second,
	}

	sigCh := make(chan os.Signal, 1)
	signal.Notify(sigCh, syscall.SIGINT, syscall.SIGTERM)

	go func() {
		logger.Info("bis_go_backend_listening", slog.String("port", cfg.Port))
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			logger.Error("http_server_failed", slog.String("error", err.Error()))
			os.Exit(1)
		}
	}()

	sig := <-sigCh
	logger.Info("shutting_down_server", slog.String("signal", sig.String()))
	cancel()

	shutdownCtx, shutdownCancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer shutdownCancel()

	if err := srv.Shutdown(shutdownCtx); err != nil {
		logger.Error("graceful_shutdown_error", slog.String("error", err.Error()))
	}
	logger.Info("server_stopped_cleanly")
}

func corsMiddleware(allowedOrigins []string) func(http.Handler) http.Handler {
	allowAll := false
	originMap := make(map[string]struct{}, len(allowedOrigins))
	for _, o := range allowedOrigins {
		if o == "*" {
			allowAll = true
		}
		originMap[strings.ToLower(o)] = struct{}{}
	}

	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			origin := r.Header.Get("Origin")
			if origin != "" {
				if allowAll {
					w.Header().Set("Access-Control-Allow-Origin", origin)
				} else if _, ok := originMap[strings.ToLower(origin)]; ok {
					w.Header().Set("Access-Control-Allow-Origin", origin)
				}
			}
			w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PATCH, PUT, DELETE, OPTIONS")
			w.Header().Set("Access-Control-Allow-Headers", "Accept, Authorization, Content-Type, X-CSRF-Token, X-App-Mode")
			w.Header().Set("Access-Control-Allow-Credentials", "true")

			if r.Method == http.MethodOptions {
				w.WriteHeader(http.StatusNoContent)
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}
