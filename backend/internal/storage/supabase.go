package storage

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"
)

const MaxAvatarBytes = 5 * 1024 * 1024 // 5 MB

var ErrFileTooLarge = errors.New("file exceeds maximum allowed size of 5MB")
var ErrUnsupportedMimeType = errors.New("unsupported file type: only image/png, image/jpeg, and image/webp are allowed")

// SupabaseStorage handles file uploads to Supabase Storage buckets (bis-avatars, bis-media).
type SupabaseStorage struct {
	supabaseURL    string
	serviceRoleKey string
	httpClient     *http.Client
}

func NewSupabaseStorage(supabaseURL, serviceRoleKey string) *SupabaseStorage {
	return &SupabaseStorage{
		supabaseURL:    strings.TrimRight(supabaseURL, "/"),
		serviceRoleKey: serviceRoleKey,
		httpClient:     &http.Client{Timeout: 20 * time.Second},
	}
}

// ValidateImage checks the MIME type and size of an uploaded avatar/media file.
func ValidateImage(contentType string, size int64) (string, error) {
	if size > MaxAvatarBytes {
		return "", ErrFileTooLarge
	}
	switch strings.ToLower(strings.TrimSpace(contentType)) {
	case "image/png":
		return "png", nil
	case "image/jpeg", "image/jpg":
		return "jpg", nil
	case "image/webp":
		return "webp", nil
	default:
		return "", ErrUnsupportedMimeType
	}
}

// EnsureBucket creates the bucket in Supabase Storage if it does not already exist.
func (s *SupabaseStorage) EnsureBucket(ctx context.Context, bucket string) error {
	if s.supabaseURL == "" || s.serviceRoleKey == "" {
		return errors.New("supabase storage credentials not configured")
	}

	payload, err := json.Marshal(map[string]any{
		"id":     bucket,
		"name":   bucket,
		"public": true,
	})
	if err != nil {
		return fmt.Errorf("failed to marshal bucket payload: %w", err)
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, s.supabaseURL+"/storage/v1/bucket", bytes.NewReader(payload))
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+s.serviceRoleKey)
	req.Header.Set("apikey", s.serviceRoleKey)
	req.Header.Set("Content-Type", "application/json")

	resp, err := s.httpClient.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()

	// 200 OK or 409 Conflict (already exists) are both valid
	if (resp.StatusCode >= 200 && resp.StatusCode < 300) || resp.StatusCode == http.StatusConflict {
		return nil
	}

	body, err := io.ReadAll(resp.Body)
	if err != nil {
		return fmt.Errorf("failed to ensure storage bucket %s: status=%d read_err=%w", bucket, resp.StatusCode, err)
	}
	if resp.StatusCode == http.StatusBadRequest && strings.Contains(strings.ToLower(string(body)), "already exists") {
		return nil
	}
	return fmt.Errorf("failed to ensure storage bucket %s: status=%d body=%s", bucket, resp.StatusCode, string(body))
}

// UploadAvatar validates and uploads a user's avatar to bis-avatars/{user_id}/avatar.{ext}
// and returns the public URL.
func (s *SupabaseStorage) UploadAvatar(ctx context.Context, userID string, contentType string, data []byte) (string, error) {
	ext, err := ValidateImage(contentType, int64(len(data)))
	if err != nil {
		return "", err
	}

	bucket := "bis-avatars"
	if err := s.EnsureBucket(ctx, bucket); err != nil {
		return "", err
	}

	objectPath := fmt.Sprintf("%s/avatar.%s", userID, ext)
	uploadURL := fmt.Sprintf("%s/storage/v1/object/%s/%s", s.supabaseURL, bucket, objectPath)

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, uploadURL, bytes.NewReader(data))
	if err != nil {
		return "", err
	}
	req.Header.Set("Authorization", "Bearer "+s.serviceRoleKey)
	req.Header.Set("apikey", s.serviceRoleKey)
	req.Header.Set("Content-Type", contentType)
	req.Header.Set("x-upsert", "true")

	resp, err := s.httpClient.Do(req)
	if err != nil {
		return "", fmt.Errorf("storage upload failed: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		body, _ := io.ReadAll(resp.Body)
		return "", fmt.Errorf("storage upload returned status %d: %s", resp.StatusCode, string(body))
	}

	publicURL := fmt.Sprintf("%s/storage/v1/object/public/%s/%s?t=%d", s.supabaseURL, bucket, objectPath, time.Now().Unix())
	return publicURL, nil
}

// EnsureDefaultBuckets provisions the core BIS Storage buckets (bis-avatars, bis-chat-media, bis-library, bis-archive).
func (s *SupabaseStorage) EnsureDefaultBuckets(ctx context.Context) {
	if s.supabaseURL == "" || s.serviceRoleKey == "" {
		return
	}
	for _, b := range []string{"bis-avatars", "bis-chat-media", "bis-library", "bis-archive"} {
		_ = s.EnsureBucket(ctx, b)
	}
}

// UploadObject uploads any validated file (chat media, voice, PDF, video, cover) to the specified Supabase Storage bucket.
func (s *SupabaseStorage) UploadObject(ctx context.Context, bucket, objectPath, contentType string, data []byte) (string, error) {
	if s.supabaseURL == "" || s.serviceRoleKey == "" {
		return "", errors.New("supabase storage credentials not configured")
	}
	if err := s.EnsureBucket(ctx, bucket); err != nil {
		return "", err
	}
	uploadURL := fmt.Sprintf("%s/storage/v1/object/%s/%s", s.supabaseURL, bucket, strings.TrimLeft(objectPath, "/"))
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, uploadURL, bytes.NewReader(data))
	if err != nil {
		return "", err
	}
	req.Header.Set("Authorization", "Bearer "+s.serviceRoleKey)
	req.Header.Set("apikey", s.serviceRoleKey)
	if strings.TrimSpace(contentType) == "" {
		contentType = "application/octet-stream"
	}
	req.Header.Set("Content-Type", contentType)
	req.Header.Set("x-upsert", "true")

	resp, err := s.httpClient.Do(req)
	if err != nil {
		return "", fmt.Errorf("storage upload failed: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		body, _ := io.ReadAll(resp.Body)
		return "", fmt.Errorf("storage upload returned status %d: %s", resp.StatusCode, string(body))
	}
	return fmt.Sprintf("%s/storage/v1/object/public/%s/%s", s.supabaseURL, bucket, strings.TrimLeft(objectPath, "/")), nil
}

