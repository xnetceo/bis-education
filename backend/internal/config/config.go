package config

import (
	"bufio"
	"fmt"
	"os"
	"strings"
)

// Config holds all environment-driven configuration for the BIS Go Backend.
type Config struct {
	Port                   string
	DatabaseURL            string
	SupabaseURL            string
	SupabaseAnonKey        string
	SupabaseServiceRoleKey string
	SupabaseJWTSecret      string
	GeminiAPIKey           string
	NvidiaAPIKey           string
	InitialTeacherPassword string
	AllowedOrigins         []string
}

// Load reads optional .env files and standard environment variables via os.Getenv,
// validating required fields before returning Config.
func Load() (*Config, error) {
	loadDotEnvIfExists(".env")
	loadDotEnvIfExists("../.env")
	loadDotEnvIfExists(".env.local")
	loadDotEnvIfExists("../.env.local")

	port := strings.TrimSpace(firstNonEmpty(os.Getenv("GO_PORT"), os.Getenv("GO_BACKEND_PORT"), os.Getenv("PORT")))
	if port == "" {
		port = "4080"
	}

	dbURL := strings.TrimSpace(firstNonEmpty(os.Getenv("DATABASE_URL"), os.Getenv("SUPABASE_DB_URL")))

	supabaseURL := normalizeSupabaseURL(firstNonEmpty(
		os.Getenv("SUPABASE_URL"),
		os.Getenv("VITE_SUPABASE_URL"),
		os.Getenv("NEXT_PUBLIC_SUPABASE_URL"),
	))

	anonKey := strings.TrimSpace(firstNonEmpty(
		os.Getenv("SUPABASE_ANON_KEY"),
		os.Getenv("VITE_SUPABASE_ANON_KEY"),
		os.Getenv("NEXT_PUBLIC_SUPABASE_ANON_KEY"),
	))

	serviceRoleKey := strings.TrimSpace(firstNonEmpty(
		os.Getenv("SUPABASE_SERVICE_ROLE_KEY"),
		os.Getenv("SUPABASE_SECRET_KEY"),
		os.Getenv("SUPABASE_KEY"),
	))

	jwtSecret := strings.TrimSpace(os.Getenv("SUPABASE_JWT_SECRET"))
	geminiKey := strings.TrimSpace(firstNonEmpty(os.Getenv("GEMINI_API_KEY"), os.Getenv("GOOGLE_API_KEY")))
	nvidiaKey := strings.TrimSpace(firstNonEmpty(os.Getenv("NVIDIA_API_KEY"), os.Getenv("VITE_NVIDIA_API_KEY")))
	initPwd := strings.TrimSpace(os.Getenv("INITIAL_TEACHER_PASSWORD"))

	originsRaw := strings.TrimSpace(os.Getenv("ALLOWED_ORIGINS"))
	var allowedOrigins []string
	if originsRaw == "" {
		allowedOrigins = []string{"http://localhost:3000", "http://localhost:5173", "*"}
	} else {
		for _, o := range strings.Split(originsRaw, ",") {
			trimmed := strings.TrimSpace(o)
			if trimmed != "" {
				allowedOrigins = append(allowedOrigins, trimmed)
			}
		}
	}

	cfg := &Config{
		Port:                   port,
		DatabaseURL:            dbURL,
		SupabaseURL:            supabaseURL,
		SupabaseAnonKey:        anonKey,
		SupabaseServiceRoleKey: serviceRoleKey,
		SupabaseJWTSecret:      jwtSecret,
		GeminiAPIKey:           geminiKey,
		NvidiaAPIKey:           nvidiaKey,
		InitialTeacherPassword: initPwd,
		AllowedOrigins:         allowedOrigins,
	}

	if err := cfg.Validate(); err != nil {
		return nil, err
	}

	return cfg, nil
}

// Validate ensures the required Supabase / PostgreSQL connection parameters are configured.
func (c *Config) Validate() error {
	if c.DatabaseURL == "" && (c.SupabaseURL == "" || c.SupabaseServiceRoleKey == "") {
		return fmt.Errorf("missing database configuration: set DATABASE_URL or SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY")
	}
	if c.SupabaseURL == "" {
		return fmt.Errorf("missing required environment variable: SUPABASE_URL")
	}
	return nil
}

func firstNonEmpty(values ...string) string {
	for _, v := range values {
		if strings.TrimSpace(v) != "" {
			return v
		}
	}
	return ""
}

func normalizeSupabaseURL(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return ""
	}
	if strings.HasPrefix(trimmed, "//") {
		trimmed = "https:" + trimmed
	} else if !strings.HasPrefix(trimmed, "http://") && !strings.HasPrefix(trimmed, "https://") {
		trimmed = "https://" + trimmed
	}
	trimmed = strings.TrimRight(trimmed, "/")
	if idx := strings.Index(trimmed, ".supabase.co"); idx != -1 {
		return trimmed[:idx+len(".supabase.co")]
	}
	return trimmed
}

func loadDotEnvIfExists(path string) {
	f, err := os.Open(path)
	if err != nil {
		return
	}
	defer f.Close()

	scanner := bufio.NewScanner(f)
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		idx := strings.IndexByte(line, '=')
		if idx <= 0 {
			continue
		}
		key := strings.TrimSpace(line[:idx])
		val := strings.TrimSpace(line[idx+1:])
		val = strings.Trim(val, `"'`)
		if key != "" && os.Getenv(key) == "" {
			_ = os.Setenv(key, val)
		}
	}
}
