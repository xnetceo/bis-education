package platform

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"
)

// ChatWithAI answers teacher questions using real Supabase platform context via Gemini API (server-side),
// and persists history to ai_conversations/ai_messages when available. Never fabricates fake students.
func (s *Store) ChatWithAI(ctx context.Context, teacherUUID, prompt string) (string, error) {
	cleanPrompt := strings.TrimSpace(prompt)
	if cleanPrompt == "" {
		return "", fmt.Errorf("%w: Savol matnini kiriting", ErrInvalidInput)
	}

	state, err := s.FetchPlatformState(ctx, teacherUUID)
	if err != nil {
		return "", err
	}

	teacherMap, _ := state["teacher"].(map[string]any)
	groupsList, _ := state["groups"].([]map[string]any)
	studentsList, _ := state["students"].([]map[string]any)

	var ctxBuilder strings.Builder
	ctxBuilder.WriteString("Sen BIS Teacher Platform uchun professional o'zbek tilidagi AI yordamchisan.\n")
	ctxBuilder.WriteString("QAT'IY QOIDA: Faqat quyidagi REAL Supabase bazasi ma'lumotlariga tayan! Agar o'quvchilar soni 0 bo'lsa, hech qachon soxta o'quvchi ismlarini to'qima, aksincha hozirda 0 nafar o'quvchi borligini va Reception qo'shishi bilanoq bazadan ko'rinishini ayt.\n")
	ctxBuilder.WriteString(fmt.Sprintf("Ustoz: %s (%s)\n", strVal(teacherMap["name"]), strVal(teacherMap["branch"])))
	ctxBuilder.WriteString(fmt.Sprintf("Guruhlar soni: %d\n", len(groupsList)))
	for _, g := range groupsList {
		ctxBuilder.WriteString(fmt.Sprintf("- %s | %s | %s | %s | %s | Mavzu: %s | O'quvchilar: %d | Jonli: %v\n",
			strVal(g["name"]), strVal(g["level"]), strVal(g["daysUz"]), strVal(g["time"]),
			strVal(g["room"]), strVal(g["unit"]), int(numVal(g["students"], 0)), boolVal(g["isLive"], false)))
	}
	ctxBuilder.WriteString(fmt.Sprintf("O'quvchilar soni: %d\n", len(studentsList)))
	for i, st := range studentsList {
		if i >= 30 {
			break
		}
		ctxBuilder.WriteString(fmt.Sprintf("- %s (%s) | Reyting: %d%% | Davomat: %s | To'lov: %s | Qarz: %d so'm\n",
			strVal(st["name"]), strVal(st["group"]), int(numVal(st["rating"], 0)),
			strVal(st["att"]), strVal(st["pay"]), int(numVal(st["debtAmount"], 0))))
	}

	reply := ""
	if s.geminiAPIKey != "" {
		apiReply, apiErr := s.callGeminiGenerate(ctx, ctxBuilder.String(), cleanPrompt)
		if apiErr == nil && strings.TrimSpace(apiReply) != "" {
			reply = strings.TrimSpace(apiReply)
		}
	}

	if reply == "" {
		// Deterministic real-DB summary answer when Gemini API key is unavailable or rate-limited
		reply = fmt.Sprintf(
			"Hozirgi real Supabase holati (%s):\n• Guruhlaringiz soni: %d ta\n• Ro'yxatdan o'tgan o'quvchilar soni: %d nafar\n\n%s",
			strVal(state["tashkentDateIso"]),
			len(groupsList),
			len(studentsList),
			ternaryStr(len(studentsList) == 0,
				"Hozirda bazada o'quvchilar soni 0 ta. Reception o'quvchilarni kiritishi bilan ular real vaqtda tizimda paydo bo'ladi.",
				"Aniqroq tahlil uchun qaysi guruh yoki o'quvchi haqida so'ramoqchi ekaningizni yozing."),
		)
	}

	// Best-effort persist to ai_conversations & ai_messages if migration 002 applied
	go s.persistAIConversation(teacherUUID, cleanPrompt, reply)

	return reply, nil
}

func (s *Store) callGeminiGenerate(ctx context.Context, systemContext, userPrompt string) (string, error) {
	endpoint := "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=" + s.geminiAPIKey
	reqBody := map[string]any{
		"system_instruction": map[string]any{
			"parts": []map[string]string{{"text": systemContext}},
		},
		"contents": []map[string]any{
			{
				"role":  "user",
				"parts": []map[string]string{{"text": userPrompt}},
			},
		},
	}
	b, _ := json.Marshal(reqBody)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(b))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := s.httpClient.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(resp.Body)
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return "", fmt.Errorf("gemini status %d: %s", resp.StatusCode, string(raw))
	}
	var parsed struct {
		Candidates []struct {
			Content struct {
				Parts []struct {
					Text string `json:"text"`
				} `json:"parts"`
			} `json:"content"`
		} `json:"candidates"`
	}
	if err := json.Unmarshal(raw, &parsed); err != nil {
		return "", err
	}
	if len(parsed.Candidates) > 0 && len(parsed.Candidates[0].Content.Parts) > 0 {
		return parsed.Candidates[0].Content.Parts[0].Text, nil
	}
	return "", fmt.Errorf("empty gemini response")
}

func (s *Store) persistAIConversation(teacherUUID, userText, assistantText string) {
	ctx, cancel := context.WithTimeout(context.Background(), 6*time.Second)
	defer cancel()
	var convs []map[string]any
	if err := s.DoREST(ctx, http.MethodGet, "ai_conversations?user_id=eq."+teacherUUID+"&order=updated_at.desc&limit=1", nil, "", &convs); err != nil {
		return
	}
	convID := ""
	if len(convs) > 0 {
		convID = strVal(convs[0]["conversation_id"])
	} else {
		var created []map[string]any
		if err := s.DoREST(ctx, http.MethodPost, "ai_conversations", map[string]any{
			"user_id": teacherUUID,
			"title":   "BIS AI Yordamchi",
		}, "return=representation", &created); err != nil || len(created) == 0 {
			return
		}
		convID = strVal(created[0]["conversation_id"])
	}
	_ = s.DoREST(ctx, http.MethodPost, "ai_messages", []map[string]any{
		{"conversation_id": convID, "sender_role": "user", "content_text": userText},
		{"conversation_id": convID, "sender_role": "assistant", "content_text": assistantText},
	}, "return=minimal", nil)
}
