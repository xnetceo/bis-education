package platform

import (
	"context"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"
)

// ListAIConversations returns the teacher's saved AI chat conversations along with their messages.
func (s *Store) ListAIConversations(ctx context.Context, teacherUUID string) ([]map[string]any, error) {
	var convs []map[string]any
	if err := s.DoREST(ctx, http.MethodGet,
		"ai_conversations?user_id=eq."+url.QueryEscape(teacherUUID)+"&order=updated_at.desc&limit=30",
		nil, "", &convs); err != nil {
		if isMissingTableErr(err) {
			return []map[string]any{}, nil
		}
		return nil, err
	}

	result := make([]map[string]any, 0, len(convs))
	for _, c := range convs {
		cid := strVal(c["conversation_id"])
		if cid == "" {
			continue
		}
		var msgs []map[string]any
		_ = s.DoREST(ctx, http.MethodGet,
			"ai_messages?conversation_id=eq."+url.QueryEscape(cid)+"&order=created_at.asc&limit=100",
			nil, "", &msgs)
		formattedMsgs := make([]map[string]any, 0, len(msgs))
		for _, m := range msgs {
			formattedMsgs = append(formattedMsgs, map[string]any{
				"id":        strVal(m["message_id"]),
				"role":      FirstNonEmptyStr(strVal(m["sender_role"]), "user"),
				"content":   strVal(m["content_text"]),
				"createdAt": strVal(m["created_at"]),
				"time":      extractHHMM(strVal(m["created_at"])),
			})
		}
		result = append(result, map[string]any{
			"id":        cid,
			"title":     FirstNonEmptyStr(strVal(c["title"]), "BIS AI Suhbat"),
			"createdAt": strVal(c["created_at"]),
			"updatedAt": strVal(c["updated_at"]),
			"messages":  formattedMsgs,
		})
	}
	return result, nil
}

// PersistAIMessagePair creates (or appends to) an ai_conversations thread and stores both user & assistant messages.
func (s *Store) PersistAIMessagePair(ctx context.Context, teacherUUID, conversationID, title, userText, assistantText string) (string, error) {
	convID := strings.TrimSpace(conversationID)
	nowStr := time.Now().UTC().Format(time.RFC3339)
	cleanTitle := strings.TrimSpace(title)
	if cleanTitle == "" {
		cleanTitle = "BIS AI Suhbat"
	}
	if len([]rune(cleanTitle)) > 64 {
		cleanTitle = string([]rune(cleanTitle)[:64])
	}

	if convID == "" || !IsUUID(convID) {
		var created []map[string]any
		if err := s.DoREST(ctx, http.MethodPost, "ai_conversations", map[string]any{
			"user_id":    teacherUUID,
			"title":      cleanTitle,
			"updated_at": nowStr,
		}, "return=representation", &created); err != nil {
			if isMissingTableErr(err) {
				return "", nil
			}
			return "", err
		}
		if len(created) == 0 {
			return "", fmt.Errorf("suhbat saqlanmadi")
		}
		convID = strVal(created[0]["conversation_id"])
	} else {
		_ = s.DoREST(ctx, http.MethodPatch,
			"ai_conversations?conversation_id=eq."+url.QueryEscape(convID)+"&user_id=eq."+url.QueryEscape(teacherUUID),
			map[string]any{"updated_at": nowStr}, "return=minimal", nil)
	}

	rows := make([]map[string]any, 0, 2)
	if strings.TrimSpace(userText) != "" {
		rows = append(rows, map[string]any{
			"conversation_id": convID,
			"sender_role":     "user",
			"content_text":    userText,
		})
	}
	if strings.TrimSpace(assistantText) != "" {
		rows = append(rows, map[string]any{
			"conversation_id": convID,
			"sender_role":     "assistant",
			"content_text":    assistantText,
		})
	}
	if len(rows) > 0 {
		_ = s.DoREST(ctx, http.MethodPost, "ai_messages", rows, "return=minimal", nil)
	}
	return convID, nil
}

// RenameAIConversation updates the title of a teacher's saved AI conversation.
func (s *Store) RenameAIConversation(ctx context.Context, teacherUUID, conversationID, newTitle string) error {
	if !IsUUID(conversationID) {
		return fmt.Errorf("%w: Suhbat topilmadi", ErrInvalidInput)
	}
	clean := strings.TrimSpace(newTitle)
	if clean == "" {
		return fmt.Errorf("%w: Suhbat nomini kiriting", ErrInvalidInput)
	}
	if len([]rune(clean)) > 80 {
		clean = string([]rune(clean)[:80])
	}
	err := s.DoREST(ctx, http.MethodPatch,
		fmt.Sprintf("ai_conversations?conversation_id=eq.%s&user_id=eq.%s",
			url.QueryEscape(conversationID), url.QueryEscape(teacherUUID)),
		map[string]any{"title": clean, "updated_at": time.Now().UTC().Format(time.RFC3339)},
		"return=minimal", nil)
	if err != nil && isMissingTableErr(err) {
		return nil
	}
	return err
}

// DeleteAIConversation removes a teacher's saved AI conversation and its messages.
func (s *Store) DeleteAIConversation(ctx context.Context, teacherUUID, conversationID string) error {
	if !IsUUID(conversationID) {
		return fmt.Errorf("%w: Suhbat topilmadi", ErrInvalidInput)
	}
	_ = s.DoREST(ctx, http.MethodDelete, "ai_messages?conversation_id=eq."+url.QueryEscape(conversationID), nil, "return=minimal", nil)
	err := s.DoREST(ctx, http.MethodDelete,
		fmt.Sprintf("ai_conversations?conversation_id=eq.%s&user_id=eq.%s",
			url.QueryEscape(conversationID), url.QueryEscape(teacherUUID)),
		nil, "return=minimal", nil)
	if err != nil && isMissingTableErr(err) {
		return nil
	}
	return err
}

// ChatWithAI fallback inside Go if called directly without Express gateway.
func (s *Store) ChatWithAI(ctx context.Context, teacherUUID, prompt string) (string, error) {
	cleanPrompt := strings.TrimSpace(prompt)
	if cleanPrompt == "" {
		return "", fmt.Errorf("%w: Savol matnini kiriting", ErrInvalidInput)
	}
	return "AI xizmati asosiy shlyuz orqali ishlaydi.", nil
}

// RetentionPolicyConfig returns the configured hot-DB retention window (default 30 days) and cold GCS archive bucket.
type RetentionPolicyConfig struct {
	RetentionDays    int    `json:"retentionDays"`
	GCSArchiveBucket string `json:"gcsArchiveBucket"`
	CutoffIso        string `json:"cutoffIso"`
}

func GetRetentionPolicyConfig() RetentionPolicyConfig {
	days := 30
	if raw := strings.TrimSpace(os.Getenv("RETENTION_DAYS")); raw != "" {
		if parsed, err := strconv.Atoi(raw); err == nil && parsed >= 7 && parsed <= 365 {
			days = parsed
		}
	}
	bucket := strings.TrimSpace(os.Getenv("GCS_ARCHIVE_BUCKET"))
	cutoff := time.Now().UTC().AddDate(0, 0, -days).Format(time.RFC3339)
	return RetentionPolicyConfig{
		RetentionDays:    days,
		GCSArchiveBucket: bucket,
		CutoffIso:        cutoff,
	}
}
