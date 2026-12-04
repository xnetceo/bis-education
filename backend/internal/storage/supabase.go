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
	"sync"
	"time"
)

const MaxAvatarBytes = 5 * 1024 * 1024 // 5 MB

var ErrFileTooLarge = errors.New("file exceeds maximum allowed size of 5MB")
var ErrUnsupportedMimeType = errors.New("unsupported file type: only image/png, image/jpeg, and image/webp are allowed")

// SupabaseStorage handles file uploads to Supabase Storage buckets (bis-avatars, bis-media).
type SupabaseStorage struct {
	supabaseURL     string
	serviceRoleKey  string
	httpClient      *http.Client
	ensuredBuckets  sync.Map
	hydrateOnce     sync.Once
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

func (s *SupabaseStorage) hydrateExistingBucketsOnce(ctx context.Context) {
	s.hydrateOnce.Do(func() {
		if s.supabaseURL == "" || s.serviceRoleKey == "" {
			return
		}
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, s.supabaseURL+"/storage/v1/bucket", nil)
		if err != nil {
			return
		}
		req.Header.Set("Authorization", "Bearer "+s.serviceRoleKey)
		req.Header.Set("apikey", s.serviceRoleKey)
		resp, err := s.httpClient.Do(req)
		if err != nil {
			return
		}
		defer resp.Body.Close()
		if resp.StatusCode < 200 || resp.StatusCode >= 300 {
			return
		}
		var list []struct {
			ID   string `json:"id"`
			Name string `json:"name"`
		}
		if err := json.NewDecoder(resp.Body).Decode(&list); err == nil {
			for _, b := range list {
				if id := strings.TrimSpace(b.ID); id != "" {
					s.ensuredBuckets.Store(id, true)
				}
				if name := strings.TrimSpace(b.Name); name != "" {
					s.ensuredBuckets.Store(name, true)
				}
			}
		}
	})
}

// EnsureBucket creates the bucket in Supabase Storage only if it does not already exist.
func (s *SupabaseStorage) EnsureBucket(ctx context.Context, bucket string) error {
	if s.supabaseURL == "" || s.serviceRoleKey == "" {
		return errors.New("supabase storage credentials not configured")
	}
	if _, ok := s.ensuredBuckets.Load(bucket); ok {
		return nil
	}
	s.hydrateExistingBucketsOnce(ctx)
	if _, ok := s.ensuredBuckets.Load(bucket); ok {
		return nil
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
		s.ensuredBuckets.Store(bucket, true)
		return nil
	}

	body, err := io.ReadAll(resp.Body)
	if err != nil {
		return fmt.Errorf("failed to ensure storage bucket %s: status=%d read_err=%w", bucket, resp.StatusCode, err)
	}
	if resp.StatusCode == http.StatusBadRequest && strings.Contains(strings.ToLower(string(body)), "already exists") {
		s.ensuredBuckets.Store(bucket, true)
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

// EnsureDefaultBuckets caches existing bucket IDs via a single GET without posting duplicates.
// Buckets are provisioned via SQL migrations; primary storage uses Cloudflare R2.
func (s *SupabaseStorage) EnsureDefaultBuckets(ctx context.Context) {
	s.hydrateExistingBucketsOnce(ctx)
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

// SignedUploadInfo holds a direct browser-to-Supabase Storage signed upload target.
type SignedUploadInfo struct {
	UploadURL  string `json:"uploadUrl"`
	Token      string `json:"token"`
	Bucket     string `json:"bucket"`
	ObjectPath string `json:"objectPath"`
	PublicURL  string `json:"publicUrl"`
}

// CreateSignedUploadURL asks Supabase Storage for a direct pre-signed upload URL so 25MB+ files
// never pass through Go server RAM.
func (s *SupabaseStorage) CreateSignedUploadURL(ctx context.Context, bucket, objectPath string) (*SignedUploadInfo, error) {
	if s.supabaseURL == "" || s.serviceRoleKey == "" {
		return nil, errors.New("supabase storage credentials not configured")
	}
	if err := s.EnsureBucket(ctx, bucket); err != nil {
		return nil, err
	}
	cleanPath := strings.TrimLeft(objectPath, "/")
	endpoint := fmt.Sprintf("%s/storage/v1/object/upload/sign/%s/%s", s.supabaseURL, bucket, cleanPath)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader([]byte(`{}`)))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+s.serviceRoleKey)
	req.Header.Set("apikey", s.serviceRoleKey)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("x-upsert", "true")

	resp, err := s.httpClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("create signed upload url failed: %w", err)
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("create signed upload url status %d: %s", resp.StatusCode, string(body))
	}
	var parsed map[string]any
	if err := json.Unmarshal(body, &parsed); err != nil {
		return nil, err
	}
	relURL, _ := parsed["url"].(string)
	token, _ := parsed["token"].(string)
	fullUploadURL := relURL
	if strings.HasPrefix(relURL, "/") {
		if strings.HasPrefix(relURL, "/storage/v1/") {
			fullUploadURL = s.supabaseURL + relURL
		} else {
			fullUploadURL = s.supabaseURL + "/storage/v1" + relURL
		}
	}
	return &SignedUploadInfo{
		UploadURL:  fullUploadURL,
		Token:      token,
		Bucket:     bucket,
		ObjectPath: cleanPath,
		PublicURL:  fmt.Sprintf("%s/storage/v1/object/public/%s/%s", s.supabaseURL, bucket, cleanPath),
	}, nil
}

// CreateSignedAccessURL generates a time-limited Signed URL for reading (inline, 4h TTL) or
// downloading (attachment with filename via Supabase ?download= query).
func (s *SupabaseStorage) CreateSignedAccessURL(ctx context.Context, bucket, objectPath string, expiresInSec int, downloadFilename string) (string, error) {
	if s.supabaseURL == "" || s.serviceRoleKey == "" {
		return "", errors.New("supabase storage credentials not configured")
	}
	if expiresInSec <= 0 {
		expiresInSec = 14400 // 4 hours default so reader never expires mid-book
	}
	cleanPath := strings.TrimLeft(objectPath, "/")
	payload, _ := json.Marshal(map[string]any{"expiresIn": expiresInSec})
	endpoint := fmt.Sprintf("%s/storage/v1/object/sign/%s/%s", s.supabaseURL, bucket, cleanPath)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(payload))
	if err != nil {
		return "", err
	}
	req.Header.Set("Authorization", "Bearer "+s.serviceRoleKey)
	req.Header.Set("apikey", s.serviceRoleKey)
	req.Header.Set("Content-Type", "application/json")

	resp, err := s.httpClient.Do(req)
	if err != nil {
		return "", fmt.Errorf("create signed access url failed: %w", err)
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return "", fmt.Errorf("create signed access url status %d: %s", resp.StatusCode, string(body))
	}
	var parsed map[string]any
	if err := json.Unmarshal(body, &parsed); err != nil {
		return "", err
	}
	signedRel, _ := parsed["signedURL"].(string)
	if signedRel == "" {
		signedRel, _ = parsed["signedUrl"].(string)
	}
	if signedRel == "" {
		return fmt.Sprintf("%s/storage/v1/object/public/%s/%s", s.supabaseURL, bucket, cleanPath), nil
	}
	fullURL := signedRel
	if strings.HasPrefix(signedRel, "/") {
		if strings.HasPrefix(signedRel, "/storage/v1/") {
			fullURL = s.supabaseURL + signedRel
		} else {
			fullURL = s.supabaseURL + "/storage/v1" + signedRel
		}
	}
	if strings.TrimSpace(downloadFilename) != "" {
		sep := "?"
		if strings.Contains(fullURL, "?") {
			sep = "&"
		}
		safeName := strings.NewReplacer("\"", "", "\n", "", "\r", "", "/", "_", "\\", "_").Replace(strings.TrimSpace(downloadFilename))
		fullURL += sep + "download=" + strings.ReplaceAll(safeName, " ", "_")
	}
	return fullURL, nil
}

// DeleteObject removes a stored file from a Supabase Storage bucket.
func (s *SupabaseStorage) DeleteObject(ctx context.Context, bucket, objectPath string) error {
	if s.supabaseURL == "" || s.serviceRoleKey == "" || bucket == "" || objectPath == "" {
		return nil
	}
	cleanPath := strings.TrimLeft(objectPath, "/")
	endpoint := fmt.Sprintf("%s/storage/v1/object/%s/%s", s.supabaseURL, bucket, cleanPath)
	req, err := http.NewRequestWithContext(ctx, http.MethodDelete, endpoint, nil)
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+s.serviceRoleKey)
	req.Header.Set("apikey", s.serviceRoleKey)

	resp, err := s.httpClient.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 200 && resp.StatusCode < 300 || resp.StatusCode == http.StatusNotFound {
		return nil
	}
	body, _ := io.ReadAll(resp.Body)
	return fmt.Errorf("storage delete status %d: %s", resp.StatusCode, string(body))
}

// ExtractBucketAndPathFromURL parses a Supabase Storage public or signed URL into (bucket, objectPath).
func ExtractBucketAndPathFromURL(rawURL string) (bucket string, objectPath string, ok bool) {
	u := strings.TrimSpace(rawURL)
	if u == "" {
		return "", "", false
	}
	if qIdx := strings.Index(u, "?"); qIdx >= 0 {
		u = u[:qIdx]
	}
	for _, marker := range []string{"/storage/v1/object/public/", "/storage/v1/object/sign/", "/storage/v1/object/"} {
		if idx := strings.Index(u, marker); idx >= 0 {
			rest := strings.TrimLeft(u[idx+len(marker):], "/")
			slash := strings.Index(rest, "/")
			if slash > 0 && slash+1 < len(rest) {
				return rest[:slash], rest[slash+1:], true
			}
		}
	}
	return "", "", false
}


