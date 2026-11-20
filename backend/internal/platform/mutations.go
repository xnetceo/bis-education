package platform

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"fmt"
	"log/slog"
	"net/http"
	"net/url"
	"strings"
	"time"
)

// generateUUIDv4 generates a standards-compliant RFC 4122 UUID v4.
func generateUUIDv4() string {
	var b [16]byte
	_, _ = rand.Read(b[:])
	b[6] = (b[6] & 0x0f) | 0x40
	b[8] = (b[8] & 0x3f) | 0x80
	return fmt.Sprintf("%08x-%04x-%04x-%04x-%012x", b[0:4], b[4:6], b[6:8], b[8:10], b[10:16])
}

// ResolveGroupUUID resolves a group UUID or group_code strictly from Supabase (zero hardcoded fallback UUIDs).
func (s *Store) ResolveGroupUUID(ctx context.Context, idOrCode string) (string, map[string]any, error) {
	clean := strings.TrimSpace(idOrCode)
	if clean == "" {
		return "", nil, ErrNotFound
	}
	var rows []map[string]any
	var q string
	if IsUUID(clean) {
		q = "groups?group_id=eq." + url.QueryEscape(clean) + "&select=*&limit=1"
	} else {
		q = "groups?group_code=ilike." + url.QueryEscape(clean) + "&select=*&limit=1"
	}
	if err := s.DoREST(ctx, http.MethodGet, q, nil, "", &rows); err != nil {
		return "", nil, err
	}
	if len(rows) == 0 {
		return "", nil, ErrNotFound
	}
	return strVal(rows[0]["group_id"]), rows[0], nil
}

// ResolveStudentUUID resolves a student UUID or display_code strictly from Supabase.
func (s *Store) ResolveStudentUUID(ctx context.Context, idOrUUID string) (string, error) {
	clean := strings.TrimSpace(idOrUUID)
	if clean == "" {
		return "", ErrNotFound
	}
	if IsUUID(clean) {
		return clean, nil
	}
	var rows []map[string]any
	q := "users?display_code=ilike." + url.QueryEscape(clean) + "&select=user_id&limit=1"
	if err := s.DoREST(ctx, http.MethodGet, q, nil, "", &rows); err != nil {
		return "", err
	}
	if len(rows) > 0 {
		return strVal(rows[0]["user_id"]), nil
	}
	return "", ErrNotFound
}

// EnsureTodaySchedule finds or creates today's public.group_lesson_schedule row for a group.
func (s *Store) EnsureTodaySchedule(ctx context.Context, groupUUID string) (string, error) {
	today := GetTashkentTimeMeta(time.Now()).TashkentDateIso
	var existing []map[string]any
	q := fmt.Sprintf("group_lesson_schedule?group_id=eq.%s&lesson_date=eq.%s&select=schedule_id&limit=1",
		url.QueryEscape(groupUUID), url.QueryEscape(today))
	if err := s.DoREST(ctx, http.MethodGet, q, nil, "", &existing); err != nil {
		return "", err
	}
	if len(existing) > 0 {
		return strVal(existing[0]["schedule_id"]), nil
	}

	// Create today's schedule row
	var grpRows []map[string]any
	_ = s.DoREST(ctx, http.MethodGet, "groups?group_id=eq."+url.QueryEscape(groupUUID)+"&select=current_unit_id&limit=1", nil, "", &grpRows)

	body := map[string]any{
		"group_id":    groupUUID,
		"lesson_date": today,
	}
	if len(grpRows) > 0 && IsUUID(strVal(grpRows[0]["current_unit_id"])) {
		body["primary_unit_id"] = strVal(grpRows[0]["current_unit_id"])
	}
	var created []map[string]any
	if err := s.DoREST(ctx, http.MethodPost, "group_lesson_schedule", body, "return=representation", &created); err != nil {
		return "", err
	}
	if len(created) == 0 {
		return "", fmt.Errorf("bugungi dars jadvalini yaratib bo'lmadi")
	}
	return strVal(created[0]["schedule_id"]), nil
}

// ComputeGroupUnmarkedAttendance calculates which enrolled students in groupUUID do not yet have today's attendance marked.
func (s *Store) ComputeGroupUnmarkedAttendance(ctx context.Context, groupUUID string) (UnmarkedAttendanceSummary, error) {
	var enrolls []map[string]any
	if err := s.DoREST(ctx, http.MethodGet, "group_enrollments?group_id=eq."+url.QueryEscape(groupUUID)+"&status_tag=neq.black_list&select=student_id", nil, "", &enrolls); err != nil {
		return UnmarkedAttendanceSummary{}, err
	}
	if len(enrolls) == 0 {
		return BuildUnmarkedSummary(0, nil), nil
	}

	studentIDs := make([]string, 0, len(enrolls))
	for _, e := range enrolls {
		studentIDs = append(studentIDs, strVal(e["student_id"]))
	}

	var users []map[string]any
	_ = s.DoREST(ctx, http.MethodGet, "users?user_id=in.("+strings.Join(studentIDs, ",")+")&select=user_id,full_name", nil, "", &users)
	nameByID := make(map[string]string, len(users))
	for _, u := range users {
		nameByID[strVal(u["user_id"])] = FirstNonEmptyStr(strVal(u["full_name"]), "O'quvchi")
	}

	today := GetTashkentTimeMeta(time.Now()).TashkentDateIso
	var scheds []map[string]any
	_ = s.DoREST(ctx, http.MethodGet, fmt.Sprintf("group_lesson_schedule?group_id=eq.%s&lesson_date=eq.%s&select=schedule_id&limit=1",
		url.QueryEscape(groupUUID), url.QueryEscape(today)), nil, "", &scheds)

	markedSet := make(map[string]bool)
	if len(scheds) > 0 {
		schedID := strVal(scheds[0]["schedule_id"])
		var recs []map[string]any
		_ = s.DoREST(ctx, http.MethodGet, "lesson_student_records?schedule_id=eq."+url.QueryEscape(schedID)+"&select=student_id", nil, "", &recs)
		for _, r := range recs {
			markedSet[strVal(r["student_id"])] = true
		}
	}

	unmarked := make([]string, 0)
	for _, sid := range studentIDs {
		if !markedSet[sid] {
			unmarked = append(unmarked, FirstNonEmptyStr(nameByID[sid], "O'quvchi"))
		}
	}
	return BuildUnmarkedSummary(len(studentIDs), unmarked), nil
}

// =============================================================================
// TEACHER PROFILE, AVATAR (SUPABASE STORAGE), NOTIFICATIONS & CARDS
// =============================================================================

func (s *Store) UpdateTeacherProfile(ctx context.Context, teacherUUID string, patch map[string]any, meta ClientMeta) error {
	dbPatch := map[string]any{
		"updated_at": time.Now().UTC().Format(time.RFC3339),
	}
	if v, ok := patch["name"]; ok {
		dbPatch["full_name"] = strings.TrimSpace(strVal(v))
	}
	if v, ok := patch["phone"]; ok {
		dbPatch["phone"] = strings.TrimSpace(strVal(v))
	}
	if v, ok := patch["email"]; ok {
		dbPatch["email"] = strings.TrimSpace(strVal(v))
	}
	if v, ok := patch["branch"]; ok {
		dbPatch["branch_name"] = strings.TrimSpace(strVal(v))
	}
	if v, ok := patch["title"]; ok {
		dbPatch["title_badge"] = strings.TrimSpace(strVal(v))
	}
	if v, ok := patch["bio"]; ok {
		dbPatch["bio_text"] = strings.TrimSpace(strVal(v))
	}
	if v, ok := patch["avatarUrl"]; ok {
		dbPatch["avatar_gcs_url"] = strings.TrimSpace(strVal(v))
	} else if v, ok := patch["avatar"]; ok {
		dbPatch["avatar_gcs_url"] = strings.TrimSpace(strVal(v))
	}
	rawCard, hasCard := patch["payoutCardNumber"]
	if !hasCard {
		rawCard, hasCard = patch["cardNumber"]
	}
	if hasCard {
		digits := digitsOnly(strVal(rawCard))
		if len(digits) > 16 {
			digits = digits[:16]
		}
		var parts []string
		for i := 0; i < len(digits); i += 4 {
			end := i + 4
			if end > len(digits) {
				end = len(digits)
			}
			parts = append(parts, digits[i:end])
		}
		dbPatch["payout_card_number"] = FirstNonEmptyStr(strings.Join(parts, " "), strings.TrimSpace(strVal(rawCard)))
	}
	rawTg, hasTg := patch["telegramHandle"]
	if !hasTg {
		rawTg, hasTg = patch["telegram"]
	}
	if hasTg {
		dbPatch["telegram_handle"] = strings.TrimSpace(strVal(rawTg))
	}
	if v, ok := patch["notificationsEnabled"]; ok {
		dbPatch["notifications_enabled"] = boolVal(v, false)
	}
	if v, ok := patch["notifyBeforeMinutes"]; ok {
		m := int(numVal(v, 10))
		if m <= 0 {
			m = 10
		}
		dbPatch["notify_before_minutes"] = m
	}
	if v, ok := patch["uiThemeMode"]; ok {
		dbPatch["ui_theme_mode"] = strings.TrimSpace(strVal(v))
	}
	if v, ok := patch["uiLanguage"]; ok {
		dbPatch["ui_language"] = strings.TrimSpace(strVal(v))
	} else if v, ok := patch["appLanguage"]; ok {
		dbPatch["ui_language"] = strings.TrimSpace(strVal(v))
	}

	err := s.DoREST(ctx, http.MethodPatch, "users?user_id=eq."+url.QueryEscape(teacherUUID), dbPatch, "return=representation", nil)
	if err != nil && isMissingColumnErr(err) && dbPatch["ui_language"] != nil {
		// Retry without optional ui_language column if migration 002 not yet applied
		delete(dbPatch, "ui_language")
		err = s.DoREST(ctx, http.MethodPatch, "users?user_id=eq."+url.QueryEscape(teacherUUID), dbPatch, "return=representation", nil)
	}
	if err != nil {
		return err
	}

	s.WriteAuditLog(ctx, teacherUUID, meta, "teacher_profile_updated", "users", teacherUUID, "Ustoz profili yangilandi", dbPatch)
	return nil
}

// UploadTeacherAvatarDataURL decodes a base64 data URL and uploads it to Supabase Storage (bis-avatars),
// falling back to saving a clean URL if Storage bucket returns an error, and updates users.avatar_gcs_url.
func (s *Store) UploadTeacherAvatarDataURL(ctx context.Context, teacherUUID, dataURL string, meta ClientMeta) (string, error) {
	trimmed := strings.TrimSpace(dataURL)
	if trimmed == "" {
		return "", fmt.Errorf("%w: rasm ma'lumoti bo'sh", ErrInvalidInput)
	}

	finalURL := trimmed
	if strings.HasPrefix(trimmed, "data:") && strings.Contains(trimmed, ",") && s.storage != nil {
		parts := strings.SplitN(trimmed, ",", 2)
		header := parts[0] // e.g. data:image/jpeg;base64
		b64 := parts[1]
		contentType := "image/jpeg"
		if semi := strings.Index(header, ";"); semi > 5 {
			contentType = header[5:semi]
		}
		rawBytes, err := base64.StdEncoding.DecodeString(b64)
		if err != nil {
			return "", fmt.Errorf("%w: base64 rasm formati noto'g'ri", ErrInvalidInput)
		}
		if publicURL, upErr := s.storage.UploadAvatar(ctx, teacherUUID, contentType, rawBytes); upErr == nil && publicURL != "" {
			finalURL = publicURL
		} else if s.logger != nil {
			s.logger.Warn("supabase_storage_avatar_upload_fallback", slog.String("error", fmt.Sprintf("%v", upErr)))
		}
	}

	if err := s.DoREST(ctx, http.MethodPatch, "users?user_id=eq."+url.QueryEscape(teacherUUID), map[string]any{
		"avatar_gcs_url": finalURL,
		"updated_at":     time.Now().UTC().Format(time.RFC3339),
	}, "return=representation", nil); err != nil {
		return "", err
	}

	s.WriteAuditLog(ctx, teacherUUID, meta, "teacher_avatar_updated", "users", teacherUUID, "Ustoz profil rasmi yangilandi", nil)
	return finalURL, nil
}

func (s *Store) CreateExtraCard(ctx context.Context, teacherUUID, cardNumber, label string) (map[string]any, error) {
	digits := digitsOnly(cardNumber)
	if len(digits) < 16 {
		return nil, fmt.Errorf("%w: Karta raqami 16 ta raqamdan iborat bo'lishi kerak", ErrInvalidInput)
	}
	formatted := fmt.Sprintf("%s %s %s %s", digits[0:4], digits[4:8], digits[8:12], digits[12:16])
	var created []map[string]any
	err := s.DoREST(ctx, http.MethodPost, "teacher_payout_cards", map[string]any{
		"teacher_id":  teacherUUID,
		"card_number": formatted,
		"card_label":  FirstNonEmptyStr(label, "Qo'shimcha karta"),
		"is_primary":  false,
	}, "return=representation", &created)
	if err != nil {
		if isMissingTableErr(err) {
			return nil, ErrMissingTable
		}
		return nil, err
	}
	if len(created) == 0 {
		return nil, fmt.Errorf("karta bazaga yozilmadi")
	}
	return created[0], nil
}

func (s *Store) DeleteExtraCard(ctx context.Context, teacherUUID, cardID string) error {
	err := s.DoREST(ctx, http.MethodDelete, fmt.Sprintf("teacher_payout_cards?card_id=eq.%s&teacher_id=eq.%s",
		url.QueryEscape(cardID), url.QueryEscape(teacherUUID)), nil, "return=minimal", nil)
	if err != nil && isMissingTableErr(err) {
		return ErrMissingTable
	}
	return err
}

// =============================================================================
// GROUPS, CURRICULUM UNITS & SCHEDULE CRUD
// =============================================================================

func (s *Store) CreateGroup(ctx context.Context, teacherUUID string, payload map[string]any, meta ClientMeta) (string, error) {
	code := strings.TrimSpace(strVal(payload["name"]))
	if code == "" {
		return "", fmt.Errorf("%w: Guruh nomini kiriting", ErrInvalidInput)
	}
	customDays := stringSliceVal(payload["daysList"])
	schedInfo := MapScheduleInputToDB(FirstNonEmptyStr(strVal(payload["cat"]), strVal(payload["sched"]), strVal(payload["scheduleType"])), customDays)
	levelEnum, _ := MapLevelInputToDB(strVal(payload["level"]))
	startDB, _, endDB, durMin := ParseLessonTimeRange(strVal(payload["time"]), int(numVal(payload["durationMin"], 90)))
	price := numVal(payload["monthlyPrice"], numVal(payload["price"], 500000))
	if price <= 0 {
		price = 500000
	}

	body := map[string]any{
		"group_code":          code,
		"direction":           FirstNonEmptyStr(strVal(payload["direction"]), "General English"),
		"level":               levelEnum,
		"schedule_type":       schedInfo.DBEnum,
		"lesson_start_time":   startDB,
		"lesson_duration_min": durMin,
		"room_number":         FirstNonEmptyStr(strVal(payload["room"]), "1-xona"),
		"main_teacher_id":     teacherUUID,
		"monthly_price_som":   price,
		"is_pinned":           boolVal(payload["pinned"], boolVal(payload["isPinned"], false)),
		"is_live_now":         boolVal(payload["live"], boolVal(payload["isLive"], false)),
		"group_rating_pct":    0,
		"is_active":           true,
	}

	extBody := make(map[string]any, len(body)+5)
	for k, v := range body {
		extBody[k] = v
	}
	if len(customDays) > 0 {
		extBody["custom_days_list"] = customDays
	}
	extBody["lesson_end_time"] = endDB
	if uc := strings.TrimSpace(strVal(payload["unitCode"])); uc != "" {
		extBody["current_unit_code"] = uc
	}
	if ut := strings.TrimSpace(strVal(payload["unitTitle"])); ut != "" {
		extBody["current_unit_title"] = ut
	}
	if utp := strings.TrimSpace(strVal(payload["unitTopic"])); utp != "" {
		extBody["current_unit_topic"] = utp
	}

	var created []map[string]any
	err := s.DoREST(ctx, http.MethodPost, "groups", extBody, "return=representation", &created)
	if err != nil && isMissingColumnErr(err) {
		// Fallback to core columns if migration 002 hasn't been applied yet
		err = s.DoREST(ctx, http.MethodPost, "groups", body, "return=representation", &created)
	}
	if err != nil {
		return "", err
	}
	if len(created) == 0 {
		return "", fmt.Errorf("guruh bazaga yozilmadi")
	}
	newID := strVal(created[0]["group_id"])
	s.WriteAuditLog(ctx, teacherUUID, meta, "group_created", "groups", newID, "Yangi guruh yaratildi: "+code, body)
	if s.hub != nil {
		s.hub.Broadcast("platform:sync", "*", map[string]any{"entity": "groups", "action": "created", "groupId": newID})
	}
	return newID, nil
}

func (s *Store) UpdateGroup(ctx context.Context, teacherUUID, groupIDOrCode string, patch map[string]any, meta ClientMeta) (string, error) {
	groupUUID, _, err := s.ResolveGroupUUID(ctx, groupIDOrCode)
	if err != nil {
		return "", err
	}
	dbPatch := map[string]any{}
	if v, ok := patch["name"]; ok && strings.TrimSpace(strVal(v)) != "" {
		dbPatch["group_code"] = strings.TrimSpace(strVal(v))
	}
	if v, ok := patch["room"]; ok {
		dbPatch["room_number"] = strings.TrimSpace(strVal(v))
	}
	if v, ok := patch["level"]; ok && strings.TrimSpace(strVal(v)) != "" {
		lvlEnum, _ := MapLevelInputToDB(strVal(v))
		dbPatch["level"] = lvlEnum
	}
	if v, ok := patch["time"]; ok && strings.TrimSpace(strVal(v)) != "" {
		startDB, _, endDB, durMin := ParseLessonTimeRange(strVal(v), int(numVal(patch["durationMin"], 90)))
		dbPatch["lesson_start_time"] = startDB
		dbPatch["lesson_duration_min"] = durMin
		dbPatch["lesson_end_time"] = endDB
	}
	customDays := stringSliceVal(patch["daysList"])
	schedRaw := FirstNonEmptyStr(strVal(patch["cat"]), strVal(patch["sched"]), strVal(patch["scheduleType"]))
	if schedRaw != "" || len(customDays) > 0 {
		info := MapScheduleInputToDB(schedRaw, customDays)
		dbPatch["schedule_type"] = info.DBEnum
		if len(customDays) > 0 {
			dbPatch["custom_days_list"] = customDays
		}
	}
	if v, ok := patch["monthlyPrice"]; ok {
		dbPatch["monthly_price_som"] = numVal(v, 500000)
	} else if v, ok := patch["price"]; ok {
		dbPatch["monthly_price_som"] = numVal(v, 500000)
	}
	if v, ok := patch["pinned"]; ok {
		dbPatch["is_pinned"] = boolVal(v, false)
	} else if v, ok := patch["isPinned"]; ok {
		dbPatch["is_pinned"] = boolVal(v, false)
	}
	if v, ok := patch["live"]; ok {
		dbPatch["is_live_now"] = boolVal(v, false)
	} else if v, ok := patch["isLive"]; ok {
		dbPatch["is_live_now"] = boolVal(v, false)
	}

	if len(dbPatch) > 0 {
		err = s.DoREST(ctx, http.MethodPatch, "groups?group_id=eq."+url.QueryEscape(groupUUID), dbPatch, "return=representation", nil)
		if err != nil && isMissingColumnErr(err) {
			delete(dbPatch, "custom_days_list")
			delete(dbPatch, "lesson_end_time")
			err = s.DoREST(ctx, http.MethodPatch, "groups?group_id=eq."+url.QueryEscape(groupUUID), dbPatch, "return=representation", nil)
		}
		if err != nil {
			return "", err
		}
	}
	s.WriteAuditLog(ctx, teacherUUID, meta, "group_updated", "groups", groupUUID, "Guruh yangilandi: "+groupIDOrCode, dbPatch)
	if s.hub != nil {
		s.hub.Broadcast("platform:sync", "*", map[string]any{"entity": "groups", "action": "updated", "groupId": groupUUID})
	}
	return groupUUID, nil
}

// SaveGroupCurriculum saves the group's level, schedule days, time, room, and current/merged curriculum unit
// directly into Supabase (groups + curriculum_units + group_lesson_schedule).
func (s *Store) SaveGroupCurriculum(ctx context.Context, teacherUUID, groupIDOrCode string, payload map[string]any, meta ClientMeta) (string, error) {
	groupUUID, grpRow, err := s.ResolveGroupUUID(ctx, groupIDOrCode)
	if err != nil {
		return "", err
	}

	levelInput := FirstNonEmptyStr(strVal(payload["level"]), strVal(grpRow["level"]))
	levelEnum, _ := MapLevelInputToDB(levelInput)
	customDays := stringSliceVal(payload["daysList"])
	schedInfo := MapScheduleInputToDB(FirstNonEmptyStr(strVal(payload["scheduleType"]), strVal(payload["cat"]), strVal(payload["sched"]), strVal(grpRow["schedule_type"])), customDays)
	timeInput := FirstNonEmptyStr(strVal(payload["time"]), strVal(grpRow["lesson_start_time"]))
	startDB, _, endDB, durMin := ParseLessonTimeRange(timeInput, int(numVal(payload["durationMin"], numVal(grpRow["lesson_duration_min"], 90))))
	room := FirstNonEmptyStr(strVal(payload["room"]), strVal(grpRow["room_number"]), "1-xona")

	unitCode := strings.TrimSpace(strVal(payload["unitCode"]))
	unitTitle := strings.TrimSpace(strVal(payload["unitTitle"]))
	unitTopic := strings.TrimSpace(strVal(payload["unitTopic"]))
	mergedCodes := stringSliceVal(payload["mergedUnitCodes"])
	unitID := strings.TrimSpace(strVal(payload["unitId"]))

	// Upsert/find curriculum_units row in Supabase so unit persists even on base schema!
	if unitID == "" && (unitCode != "" || unitTitle != "") {
		cleanCode := unitCode
		if cleanCode == "" {
			cleanCode = unitTitle
		}
		var existingUnits []map[string]any
		_ = s.DoREST(ctx, http.MethodGet, fmt.Sprintf("curriculum_units?level=eq.%s&unit_code=eq.%s&select=unit_id&limit=1",
			url.QueryEscape(levelEnum), url.QueryEscape(cleanCode)), nil, "", &existingUnits)
		if len(existingUnits) > 0 {
			unitID = strVal(existingUnits[0]["unit_id"])
			unitPatch := map[string]any{
				"title": FirstNonEmptyStr(unitTitle, "Unit "+cleanCode),
			}
			if unitTopic != "" {
				unitPatch["ai_prompt_context"] = unitTopic
			}
			_ = s.DoREST(ctx, http.MethodPatch, "curriculum_units?unit_id=eq."+url.QueryEscape(unitID), unitPatch, "return=minimal", nil)
		} else {
			newUnitPayload := map[string]any{
				"level":     levelEnum,
				"unit_code": cleanCode,
				"title":     FirstNonEmptyStr(unitTitle, "Unit "+cleanCode),
			}
			if unitTopic != "" {
				newUnitPayload["ai_prompt_context"] = unitTopic
			}
			var insertedUnit []map[string]any
			if insErr := s.DoREST(ctx, http.MethodPost, "curriculum_units", newUnitPayload, "return=representation", &insertedUnit); insErr != nil && isMissingColumnErr(insErr) {
				minUnitPayload := map[string]any{
					"level":     levelEnum,
					"unit_code": cleanCode,
				}
				_ = s.DoREST(ctx, http.MethodPost, "curriculum_units", minUnitPayload, "return=representation", &insertedUnit)
			}
			if len(insertedUnit) > 0 {
				unitID = strVal(insertedUnit[0]["unit_id"])
			}
		}
	}

	corePatch := map[string]any{
		"level":               levelEnum,
		"schedule_type":       schedInfo.DBEnum,
		"lesson_start_time":   startDB,
		"lesson_duration_min": durMin,
		"room_number":         room,
	}
	if IsUUID(unitID) {
		corePatch["current_unit_id"] = unitID
	}

	extPatch := make(map[string]any, len(corePatch)+6)
	for k, v := range corePatch {
		extPatch[k] = v
	}
	extPatch["lesson_end_time"] = endDB
	if len(customDays) > 0 {
		extPatch["custom_days_list"] = customDays
	}
	if unitCode != "" {
		extPatch["current_unit_code"] = unitCode
	}
	if unitTitle != "" {
		extPatch["current_unit_title"] = unitTitle
	}
	if unitTopic != "" {
		extPatch["current_unit_topic"] = unitTopic
	}
	if len(mergedCodes) > 0 {
		extPatch["merged_unit_codes"] = mergedCodes
	} else if unitCode != "" {
		extPatch["merged_unit_codes"] = []string{unitCode}
	}

	err = s.DoREST(ctx, http.MethodPatch, "groups?group_id=eq."+url.QueryEscape(groupUUID), extPatch, "return=representation", nil)
	if err != nil && isMissingColumnErr(err) {
		err = s.DoREST(ctx, http.MethodPatch, "groups?group_id=eq."+url.QueryEscape(groupUUID), corePatch, "return=representation", nil)
	}
	if err != nil {
		return "", err
	}

	// Also update today's group_lesson_schedule row with primary_unit_id & merged_unit_codes
	if schedID, schErr := s.EnsureTodaySchedule(ctx, groupUUID); schErr == nil && schedID != "" {
		schPatch := map[string]any{}
		if IsUUID(unitID) {
			schPatch["primary_unit_id"] = unitID
		}
		if len(mergedCodes) > 0 {
			allCodes := append([]string{}, mergedCodes...)
			if unitCode != "" {
				found := false
				for _, c := range allCodes {
					if c == unitCode {
						found = true
						break
					}
				}
				if !found {
					allCodes = append([]string{unitCode}, allCodes...)
				}
			}
			schPatch["merged_unit_codes"] = allCodes
		} else if unitCode != "" {
			schPatch["merged_unit_codes"] = []string{unitCode}
		}
		if len(schPatch) > 0 {
			_ = s.DoREST(ctx, http.MethodPatch, "group_lesson_schedule?schedule_id=eq."+url.QueryEscape(schedID), schPatch, "return=minimal", nil)
		}
	}

	s.WriteAuditLog(ctx, teacherUUID, meta, "group_curriculum_updated", "groups", groupUUID,
		fmt.Sprintf("Guruh dars jadvali va mavzusi saqlandi: %s (%s)", strVal(grpRow["group_code"]), FirstNonEmptyStr(unitCode, unitTitle)), extPatch)
	if s.hub != nil {
		s.hub.Broadcast("platform:sync", "*", map[string]any{"entity": "curriculum", "groupId": groupUUID})
	}
	return groupUUID, nil
}

func (s *Store) UpsertCurriculumUnit(ctx context.Context, teacherUUID string, payload map[string]any) (map[string]any, error) {
	unitCode := strings.TrimSpace(strVal(payload["unitCode"]))
	title := strings.TrimSpace(strVal(payload["title"]))
	if unitCode == "" && title == "" {
		return nil, fmt.Errorf("%w: Unit kodi yoki mavzu nomini kiriting", ErrInvalidInput)
	}
	levelEnum, _ := MapLevelInputToDB(strVal(payload["level"]))
	body := map[string]any{
		"level":     levelEnum,
		"unit_code": FirstNonEmptyStr(unitCode, title),
		"title":     FirstNonEmptyStr(title, "Unit "+unitCode),
	}
	if topic := strings.TrimSpace(strVal(payload["topic"])); topic != "" {
		body["ai_prompt_context"] = topic
	}
	var res []map[string]any
	unitID := strings.TrimSpace(strVal(payload["id"]))
	var err error
	if IsUUID(unitID) {
		err = s.DoREST(ctx, http.MethodPatch, "curriculum_units?unit_id=eq."+url.QueryEscape(unitID), body, "return=representation", &res)
	} else {
		err = s.DoREST(ctx, http.MethodPost, "curriculum_units", body, "return=representation", &res)
	}
	if err != nil && isMissingColumnErr(err) {
		delete(body, "ai_prompt_context")
		if IsUUID(unitID) {
			err = s.DoREST(ctx, http.MethodPatch, "curriculum_units?unit_id=eq."+url.QueryEscape(unitID), body, "return=representation", &res)
		} else {
			err = s.DoREST(ctx, http.MethodPost, "curriculum_units", body, "return=representation", &res)
		}
	}
	if err != nil {
		return nil, err
	}
	if len(res) == 0 {
		return nil, fmt.Errorf("mavzu bazaga yozilmadi")
	}
	return res[0], nil
}

func (s *Store) DeleteGroup(ctx context.Context, teacherUUID, groupIDOrCode string, meta ClientMeta) error {
	groupUUID, _, err := s.ResolveGroupUUID(ctx, groupIDOrCode)
	if err != nil {
		return err
	}
	if err := s.DoREST(ctx, http.MethodDelete, "groups?group_id=eq."+url.QueryEscape(groupUUID), nil, "return=minimal", nil); err != nil {
		return err
	}
	s.WriteAuditLog(ctx, teacherUUID, meta, "group_deleted", "groups", groupUUID, "Guruh o'chirildi: "+groupIDOrCode, nil)
	return nil
}

func (s *Store) ToggleGroupPin(ctx context.Context, groupIDOrCode string) (bool, error) {
	groupUUID, grpRow, err := s.ResolveGroupUUID(ctx, groupIDOrCode)
	if err != nil {
		return false, err
	}
	nextPinned := !boolVal(grpRow["is_pinned"], false)
	if err := s.DoREST(ctx, http.MethodPatch, "groups?group_id=eq."+url.QueryEscape(groupUUID), map[string]any{"is_pinned": nextPinned}, "return=representation", nil); err != nil {
		return false, err
	}
	return nextPinned, nil
}

// ToggleGroupLive allows manual start/end anytime (no 15-min lockout), notifies group students on start,
// and returns unmarked attendance reminder info on end!
func (s *Store) ToggleGroupLive(ctx context.Context, teacherUUID, groupIDOrCode string, explicitLive *bool, source string, meta ClientMeta) (bool, UnmarkedAttendanceSummary, error) {
	groupUUID, grpRow, err := s.ResolveGroupUUID(ctx, groupIDOrCode)
	if err != nil {
		return false, UnmarkedAttendanceSummary{}, err
	}
	nextLive := !boolVal(grpRow["is_live_now"], false)
	if explicitLive != nil {
		nextLive = *explicitLive
	}

	if err := s.DoREST(ctx, http.MethodPatch, "groups?group_id=eq."+url.QueryEscape(groupUUID), map[string]any{"is_live_now": nextLive}, "return=representation", nil); err != nil {
		return false, UnmarkedAttendanceSummary{}, err
	}

	groupCode := strVal(grpRow["group_code"])
	room := FirstNonEmptyStr(strVal(grpRow["room_number"]), "1-xona")
	unmarked, _ := s.ComputeGroupUnmarkedAttendance(ctx, groupUUID)

	if nextLive {
		_, _ = s.EnsureTodaySchedule(ctx, groupUUID)
		// Notify group students via group_contextual_messages
		startText := fmt.Sprintf("🔔 %s guruhining darsi boshlandi (%s). Barcha o'quvchilar darsga kirishi mumkin!", groupCode, room)
		if source == "auto" {
			startText = fmt.Sprintf("⏰ %s guruhining darsi jadval bo'yicha avtomatik boshlandi (%s)!", groupCode, room)
		}
		_ = s.DoREST(ctx, http.MethodPost, "group_contextual_messages", map[string]any{
			"group_id":     groupUUID,
			"sender_id":    teacherUUID,
			"message_text": startText,
			"context_tag":  "Lesson Started",
		}, "return=minimal", nil)

		// Also notify teacher
		_ = s.DoREST(ctx, http.MethodPost, "teacher_notifications", map[string]any{
			"teacher_id":   teacherUUID,
			"group_id":     groupUUID,
			"category_tag": ternaryStr(source == "auto", "Avto-dars", "Jonli dars"),
			"title_text":   groupCode + " darsi boshlandi",
			"body_text":    startText,
			"is_read":      false,
		}, "return=minimal", nil)

		if s.hub != nil {
			s.hub.Broadcast(ternaryStr(source == "auto", "lesson:auto_started", "lesson:live_changed"), "*", map[string]any{
				"groupId":   groupCode,
				"groupUuid": groupUUID,
				"isLive":    true,
				"source":    source,
				"message":   startText,
				"unmarked":  unmarked,
			})
		}
	} else {
		// Lesson ended: if any students were unmarked, send a reminder notification!
		if unmarked.UnmarkedCount > 0 {
			_ = s.DoREST(ctx, http.MethodPost, "teacher_notifications", map[string]any{
				"teacher_id":   teacherUUID,
				"group_id":     groupUUID,
				"category_tag": "Davomat eslatmasi",
				"title_text":   groupCode + " — belgilanmagan davomat!",
				"body_text":    unmarked.ReminderText,
				"is_read":      false,
			}, "return=minimal", nil)
		}
		if s.hub != nil {
			s.hub.Broadcast(ternaryStr(source == "auto", "lesson:auto_ended", "lesson:live_changed"), "*", map[string]any{
				"groupId":   groupCode,
				"groupUuid": groupUUID,
				"isLive":    false,
				"source":    source,
				"unmarked":  unmarked,
			})
		}
	}

	s.WriteAuditLog(ctx, teacherUUID, meta, "group_live_toggled", "groups", groupUUID,
		fmt.Sprintf("%s jonli dars holati: %v (%s)", groupCode, nextLive, source), map[string]any{"isLive": nextLive, "unmarkedCount": unmarked.UnmarkedCount})
	return nextLive, unmarked, nil
}

func (s *Store) MarkAllPresent(ctx context.Context, teacherUUID, groupIDOrAll string) error {
	var groupUUIDs []string
	if groupIDOrAll == "all" {
		var grps []map[string]any
		if err := s.DoREST(ctx, http.MethodGet, "groups?main_teacher_id=eq."+url.QueryEscape(teacherUUID)+"&select=group_id", nil, "", &grps); err != nil {
			return err
		}
		for _, g := range grps {
			groupUUIDs = append(groupUUIDs, strVal(g["group_id"]))
		}
	} else {
		gid, _, err := s.ResolveGroupUUID(ctx, groupIDOrAll)
		if err != nil {
			return err
		}
		groupUUIDs = []string{gid}
	}

	nowStr := time.Now().UTC().Format(time.RFC3339)
	for _, gid := range groupUUIDs {
		schedID, err := s.EnsureTodaySchedule(ctx, gid)
		if err != nil {
			return err
		}
		var enrolls []map[string]any
		if err := s.DoREST(ctx, http.MethodGet, "group_enrollments?group_id=eq."+url.QueryEscape(gid)+"&status_tag=neq.black_list&select=student_id", nil, "", &enrolls); err != nil {
			return err
		}
		for _, enr := range enrolls {
			sid := strVal(enr["student_id"])
			var existing []map[string]any
			_ = s.DoREST(ctx, http.MethodGet, fmt.Sprintf("lesson_student_records?schedule_id=eq.%s&student_id=eq.%s&select=record_id&limit=1",
				url.QueryEscape(schedID), url.QueryEscape(sid)), nil, "", &existing)
			if len(existing) > 0 {
				if err := s.DoREST(ctx, http.MethodPatch, "lesson_student_records?record_id=eq."+url.QueryEscape(strVal(existing[0]["record_id"])), map[string]any{
					"attendance":           "present",
					"attendance_reason":    "",
					"marked_by_teacher_id": teacherUUID,
					"marked_at":            nowStr,
				}, "return=minimal", nil); err != nil {
					return err
				}
			} else {
				if err := s.DoREST(ctx, http.MethodPost, "lesson_student_records", map[string]any{
					"schedule_id":             schedID,
					"group_id":                gid,
					"student_id":              sid,
					"attendance":              "present",
					"attendance_reason":       "",
					"attendance_change_count": 1,
					"marked_by_teacher_id":    teacherUUID,
					"marked_at":               nowStr,
				}, "return=minimal", nil); err != nil {
					return err
				}
			}
		}
	}
	return nil
}

func (s *Store) CloseGroupLesson(ctx context.Context, teacherUUID, groupIDOrCode string, meta ClientMeta) (UnmarkedAttendanceSummary, error) {
	groupUUID, grpRow, err := s.ResolveGroupUUID(ctx, groupIDOrCode)
	if err != nil {
		return UnmarkedAttendanceSummary{}, err
	}
	unmarked, _ := s.ComputeGroupUnmarkedAttendance(ctx, groupUUID)

	if err := s.DoREST(ctx, http.MethodPatch, "groups?group_id=eq."+url.QueryEscape(groupUUID), map[string]any{"is_live_now": false}, "return=minimal", nil); err != nil {
		return unmarked, err
	}

	if schedID, err := s.EnsureTodaySchedule(ctx, groupUUID); err == nil && schedID != "" {
		_ = s.DoREST(ctx, http.MethodPatch, "group_lesson_schedule?schedule_id=eq."+url.QueryEscape(schedID), map[string]any{
			"attendance_locks_at": time.Now().UTC().Format(time.RFC3339),
		}, "return=minimal", nil)
	}

	var enrolls []map[string]any
	if err := s.DoREST(ctx, http.MethodGet, "group_enrollments?group_id=eq."+url.QueryEscape(groupUUID)+"&status_tag=neq.black_list&select=enrollment_id,remaining_paid_lessons", nil, "", &enrolls); err == nil {
		for _, enr := range enrolls {
			curRem := int(numVal(enr["remaining_paid_lessons"], 0))
			if curRem > 0 {
				nextRem := curRem - 1
				patch := map[string]any{"remaining_paid_lessons": nextRem}
				if nextRem == 0 {
					patch["payment_status"] = "overdue_locked"
				}
				_ = s.DoREST(ctx, http.MethodPatch, "group_enrollments?enrollment_id=eq."+url.QueryEscape(strVal(enr["enrollment_id"])), patch, "return=minimal", nil)
			}
		}
	}

	if unmarked.UnmarkedCount > 0 {
		_ = s.DoREST(ctx, http.MethodPost, "teacher_notifications", map[string]any{
			"teacher_id":   teacherUUID,
			"group_id":     groupUUID,
			"category_tag": "Davomat eslatmasi",
			"title_text":   strVal(grpRow["group_code"]) + " darsi yakunlandi (belgilanmagan davomat bor)",
			"body_text":    unmarked.ReminderText,
			"is_read":      false,
		}, "return=minimal", nil)
	}

	s.WriteAuditLog(ctx, teacherUUID, meta, "lesson_closed", "groups", groupUUID,
		fmt.Sprintf("%s darsi yakunlandi (belgilanmagan: %d)", strVal(grpRow["group_code"]), unmarked.UnmarkedCount), nil)
	if s.hub != nil {
		s.hub.Broadcast("lesson:live_changed", "*", map[string]any{"groupId": strVal(grpRow["group_code"]), "isLive": false, "unmarked": unmarked})
	}
	return unmarked, nil
}

// =============================================================================
// STUDENTS, ATTENDANCE, GRADES, SCORES, COINS, CONTACTS & PAYMENTS
// =============================================================================

func (s *Store) CreateStudent(ctx context.Context, teacherUUID string, payload map[string]any, meta ClientMeta) (string, error) {
	fullName := strings.TrimSpace(strVal(payload["name"]))
	if fullName == "" {
		return "", fmt.Errorf("%w: O'quvchi ismini kiriting", ErrInvalidInput)
	}
	groupRef := FirstNonEmptyStr(strVal(payload["groupId"]), strVal(payload["group"]))
	groupUUID, grpRow, err := s.ResolveGroupUUID(ctx, groupRef)
	if err != nil {
		return "", fmt.Errorf("%w: Guruh topilmadi (%s)", ErrNotFound, groupRef)
	}

	newUserID := generateUUIDv4()
	phone := FirstNonEmptyStr(strVal(payload["phone"]), "+998 90 000 00 00")

	if err := s.DoREST(ctx, http.MethodPost, "users", map[string]any{
		"user_id":   newUserID,
		"full_name": fullName,
		"role":      "student",
		"phone":     phone,
		"is_active": true,
	}, "return=representation", nil); err != nil {
		return "", fmt.Errorf("o'quvchini users jadvaliga yozib bo'lmadi: %w", err)
	}

	fatherName := strings.TrimSpace(FirstNonEmptyStr(strVal(payload["fatherName"]), strVal(payload["parentName"])))
	fatherPhone := strings.TrimSpace(FirstNonEmptyStr(strVal(payload["fatherPhone"]), strVal(payload["parentPhone"])))
	motherName := strings.TrimSpace(strVal(payload["motherName"]))
	motherPhone := strings.TrimSpace(strVal(payload["motherPhone"]))
	primaryRel := FirstNonEmptyStr(strVal(payload["primaryParentRelation"]), "father")
	parentTg := strings.TrimSpace(FirstNonEmptyStr(strVal(payload["parentTelegram"]), strVal(payload["parentTg"])))

	if fatherName != "" || fatherPhone != "" || motherName != "" || motherPhone != "" || parentTg != "" {
		_ = s.DoREST(ctx, http.MethodPost, "student_parent_contacts", map[string]any{
			"student_id":              newUserID,
			"father_name":             nullIfEmpty(fatherName),
			"father_phone":            nullIfEmpty(fatherPhone),
			"mother_name":             nullIfEmpty(motherName),
			"mother_phone":            nullIfEmpty(motherPhone),
			"primary_parent_relation": primaryRel,
			"parent_telegram":         nullIfEmpty(parentTg),
		}, "resolution=merge-duplicates,return=minimal", nil)
	}

	isTrial := boolVal(payload["isTrial"], false)
	statusTag := "active"
	if isTrial {
		statusTag = "trial_period"
	}
	isPaid := strVal(payload["pay"]) != "debt" && strVal(payload["finance"]) != "unpaid"
	quota := int(numVal(payload["monthlyLessonsQuota"], 12))
	if quota <= 0 {
		quota = 12
	}
	remLessons := 0
	if isPaid {
		remLessons = int(numVal(payload["remainingPaidLessons"], float64(quota)))
	}
	paidUntil := FirstNonEmptyStr(strVal(payload["paidUntil"]), time.Now().UTC().Add(30*24*time.Hour).Format("2006-01-02"))
	todayIso := GetTashkentTimeMeta(time.Now()).TashkentDateIso
	priceSom := numVal(grpRow["monthly_price_som"], 500000)

	enrBody := map[string]any{
		"group_id":               groupUUID,
		"student_id":             newUserID,
		"status_tag":             statusTag,
		"rolling_rating_pct":     numVal(payload["rating"], 0),
		"payment_status":         ternaryStr(isPaid, "paid", "overdue_locked"),
		"paid_until_date":        paidUntil,
		"last_payment_date":      todayIso,
		"remaining_paid_lessons": remLessons,
		"monthly_lessons_quota":  quota,
		"debt_amount_som":        ternaryFloat(isPaid, 0, numVal(payload["debtAmount"], priceSom)),
		"is_xavf_flagged":        boolVal(payload["flagged"], boolVal(payload["isXavfFlagged"], false)),
		"is_nazorat_flagged":     boolVal(payload["warned"], boolVal(payload["isNazoratFlagged"], false)),
		"main_weak_topic":        FirstNonEmptyStr(strVal(payload["weakTopic"]), strVal(payload["weak"]), "Belgilanmagan"),
	}

	if err := s.DoREST(ctx, http.MethodPost, "group_enrollments", enrBody, "return=representation", nil); err != nil {
		// Roll back created user row so DB stays consistent
		_ = s.DoREST(ctx, http.MethodDelete, "users?user_id=eq."+url.QueryEscape(newUserID), nil, "return=minimal", nil)
		return "", fmt.Errorf("o'quvchini guruhga yozib bo'lmadi: %w", err)
	}

	s.WriteAuditLog(ctx, teacherUUID, meta, "student_created", "users", newUserID, "Yangi o'quvchi qo'shildi: "+fullName, nil)
	if s.hub != nil {
		s.hub.Broadcast("platform:sync", "*", map[string]any{"entity": "students", "action": "created", "studentUuid": newUserID})
	}
	return newUserID, nil
}

func (s *Store) UpdateStudent(ctx context.Context, teacherUUID, studentIDOrUUID string, patch map[string]any, meta ClientMeta) (string, error) {
	stuUUID, err := s.ResolveStudentUUID(ctx, studentIDOrUUID)
	if err != nil {
		return "", err
	}

	userPatch := map[string]any{}
	if v, ok := patch["name"]; ok && strings.TrimSpace(strVal(v)) != "" {
		userPatch["full_name"] = strings.TrimSpace(strVal(v))
	}
	if v, ok := patch["phone"]; ok {
		userPatch["phone"] = strings.TrimSpace(strVal(v))
	}
	if len(userPatch) > 0 {
		if err := s.DoREST(ctx, http.MethodPatch, "users?user_id=eq."+url.QueryEscape(stuUUID), userPatch, "return=representation", nil); err != nil {
			return "", err
		}
	}

	enrPatch := map[string]any{}
	if v, ok := patch["isXavfFlagged"]; ok {
		enrPatch["is_xavf_flagged"] = boolVal(v, false)
	} else if v, ok := patch["flagged"]; ok {
		enrPatch["is_xavf_flagged"] = boolVal(v, false)
	}
	if v, ok := patch["isNazoratFlagged"]; ok {
		enrPatch["is_nazorat_flagged"] = boolVal(v, false)
	} else if v, ok := patch["warned"]; ok {
		enrPatch["is_nazorat_flagged"] = boolVal(v, false)
	}
	if v, ok := patch["rating"]; ok {
		enrPatch["rolling_rating_pct"] = numVal(v, 0)
	}
	if v, ok := patch["weakTopic"]; ok {
		enrPatch["main_weak_topic"] = strVal(v)
	} else if v, ok := patch["weak"]; ok {
		enrPatch["main_weak_topic"] = strVal(v)
	}
	if v, ok := patch["remainingPaidLessons"]; ok {
		enrPatch["remaining_paid_lessons"] = int(numVal(v, 0))
	}
	if v, ok := patch["paidUntil"]; ok {
		enrPatch["paid_until_date"] = strVal(v)
	}
	if v, ok := patch["pay"]; ok {
		enrPatch["payment_status"] = ternaryStr(strVal(v) == "paid", "paid", "overdue_locked")
	} else if v, ok := patch["finance"]; ok {
		enrPatch["payment_status"] = ternaryStr(strVal(v) == "paid", "paid", "overdue_locked")
	}
	if v, ok := patch["isTrial"]; ok {
		enrPatch["status_tag"] = ternaryStr(boolVal(v, false), "trial_period", "active")
	}
	if v, ok := patch["statusTag"]; ok && strings.TrimSpace(strVal(v)) != "" {
		enrPatch["status_tag"] = strings.TrimSpace(strVal(v))
	}

	if len(enrPatch) > 0 {
		if err := s.DoREST(ctx, http.MethodPatch, "group_enrollments?student_id=eq."+url.QueryEscape(stuUUID), enrPatch, "return=representation", nil); err != nil {
			return "", err
		}
	}

	s.WriteAuditLog(ctx, teacherUUID, meta, "student_updated", "group_enrollments", stuUUID, "O'quvchi ma'lumotlari yangilandi", enrPatch)
	return stuUUID, nil
}

func (s *Store) DeleteStudent(ctx context.Context, teacherUUID, studentIDOrUUID string, meta ClientMeta) error {
	stuUUID, err := s.ResolveStudentUUID(ctx, studentIDOrUUID)
	if err != nil {
		return err
	}
	// Mark enrollment as black_list (soft archive) OR delete enrollment cleanly; let's delete enrollment so student list updates immediately
	if err := s.DoREST(ctx, http.MethodPatch, "group_enrollments?student_id=eq."+url.QueryEscape(stuUUID), map[string]any{
		"status_tag":  "black_list",
		"lost_reason": "Ustoz tomonidan guruhdan chiqarildi",
	}, "return=representation", nil); err != nil {
		return err
	}
	s.WriteAuditLog(ctx, teacherUUID, meta, "student_removed", "group_enrollments", stuUUID, "O'quvchi guruhdan chiqarildi", nil)
	return nil
}

func (s *Store) RestoreStudent(ctx context.Context, teacherUUID, studentIDOrUUID string, meta ClientMeta) (string, error) {
	stuUUID, err := s.ResolveStudentUUID(ctx, studentIDOrUUID)
	if err != nil {
		return "", err
	}
	if err := s.DoREST(ctx, http.MethodPatch, "group_enrollments?student_id=eq."+url.QueryEscape(stuUUID), map[string]any{
		"status_tag":  "active",
		"lost_reason": "",
	}, "return=representation", nil); err != nil {
		return "", err
	}
	s.WriteAuditLog(ctx, teacherUUID, meta, "student_restored", "group_enrollments", stuUUID, "O'quvchi guruhga tiklandi", nil)
	return stuUUID, nil
}

func (s *Store) UpdateStudentFlags(ctx context.Context, teacherUUID, studentIDOrUUID string, payload map[string]any, meta ClientMeta) (string, error) {
	stuUUID, err := s.ResolveStudentUUID(ctx, studentIDOrUUID)
	if err != nil {
		return "", err
	}
	var enrolls []map[string]any
	if err := s.DoREST(ctx, http.MethodGet, "group_enrollments?student_id=eq."+url.QueryEscape(stuUUID)+"&select=*&limit=1", nil, "", &enrolls); err != nil {
		return "", err
	}
	if len(enrolls) == 0 {
		return "", ErrNotFound
	}
	cur := enrolls[0]
	nextXavf := boolVal(cur["is_xavf_flagged"], false)
	nextNazorat := boolVal(cur["is_nazorat_flagged"], false)

	switch strVal(payload["flagType"]) {
	case "xavf":
		nextXavf = !nextXavf
	case "nazorat":
		nextNazorat = !nextNazorat
	default:
		if v, ok := payload["isXavfFlagged"]; ok {
			nextXavf = boolVal(v, nextXavf)
		} else if v, ok := payload["flagged"]; ok {
			nextXavf = boolVal(v, nextXavf)
		}
		if v, ok := payload["isNazoratFlagged"]; ok {
			nextNazorat = boolVal(v, nextNazorat)
		} else if v, ok := payload["warned"]; ok {
			nextNazorat = boolVal(v, nextNazorat)
		}
	}

	rating := numVal(cur["rolling_rating_pct"], 0)
	nextTag := "active"
	if nextXavf {
		nextTag = "risk_group"
	} else if rating > 0 && rating < 60 {
		nextTag = "red_list"
	} else if rating >= 80 {
		nextTag = "excellent"
	}

	patch := map[string]any{
		"is_xavf_flagged":    nextXavf,
		"is_nazorat_flagged": nextNazorat,
		"status_tag":         nextTag,
	}
	if v, ok := payload["reason"]; ok {
		patch["lost_reason"] = strVal(v)
	}
	if err := s.DoREST(ctx, http.MethodPatch, "group_enrollments?student_id=eq."+url.QueryEscape(stuUUID), patch, "return=representation", nil); err != nil {
		return "", err
	}
	s.WriteAuditLog(ctx, teacherUUID, meta, "student_flags_updated", "group_enrollments", stuUUID,
		fmt.Sprintf("Xavf=%v, Nazorat=%v", nextXavf, nextNazorat), patch)
	return stuUUID, nil
}

// MarkStudentAttendance persists attendance with real marked_at, group_id, 2nd-click override check,
// and returns the remaining unmarked students reminder!
func (s *Store) MarkStudentAttendance(ctx context.Context, teacherUUID, studentIDOrUUID string, payload map[string]any, meta ClientMeta) (string, UnmarkedAttendanceSummary, error) {
	stuUUID, err := s.ResolveStudentUUID(ctx, studentIDOrUUID)
	if err != nil {
		return "", UnmarkedAttendanceSummary{}, err
	}
	targetAtt := NormalizeAttendanceForDB(FirstNonEmptyStr(strVal(payload["att"]), strVal(payload["attendance"]), "present"))
	reason := strings.TrimSpace(strVal(payload["reason"]))
	confirmOverride := boolVal(payload["confirmOverride"], boolVal(payload["confirmedOverride"], false))

	var enrolls []map[string]any
	if err := s.DoREST(ctx, http.MethodGet, "group_enrollments?student_id=eq."+url.QueryEscape(stuUUID)+"&select=group_id,rolling_rating_pct&limit=1", nil, "", &enrolls); err != nil {
		return "", UnmarkedAttendanceSummary{}, err
	}
	if len(enrolls) == 0 {
		return "", UnmarkedAttendanceSummary{}, ErrNotFound
	}
	groupUUID := strVal(enrolls[0]["group_id"])
	schedID, err := s.EnsureTodaySchedule(ctx, groupUUID)
	if err != nil {
		return "", UnmarkedAttendanceSummary{}, err
	}

	var existing []map[string]any
	if err := s.DoREST(ctx, http.MethodGet, fmt.Sprintf("lesson_student_records?schedule_id=eq.%s&student_id=eq.%s&select=*&limit=1",
		url.QueryEscape(schedID), url.QueryEscape(stuUUID)), nil, "", &existing); err != nil {
		return "", UnmarkedAttendanceSummary{}, err
	}

	nowStr := time.Now().UTC().Format(time.RFC3339)
	if len(existing) > 0 {
		cur := existing[0]
		curCount := int(numVal(cur["attendance_change_count"], 1))
		statusChanged := strVal(cur["attendance"]) != targetAtt
		if statusChanged && curCount >= 1 && !confirmOverride {
			return "", UnmarkedAttendanceSummary{}, &AttendanceOverrideError{
				CurrentAtt:   NormalizeAttendanceForUI(strVal(cur["attendance"])),
				RequestedAtt: NormalizeAttendanceForUI(targetAtt),
				ChangeCount:  curCount,
			}
		}
		nextCount := curCount
		if statusChanged {
			nextCount++
		}
		patch := map[string]any{
			"attendance":              targetAtt,
			"attendance_change_count": nextCount,
			"last_override_confirmed": confirmOverride || boolVal(cur["last_override_confirmed"], false),
			"marked_by_teacher_id":    teacherUUID,
			"marked_at":               nowStr,
		}
		if reason != "" || payload["reason"] != nil {
			patch["attendance_reason"] = reason
		}
		if err := s.DoREST(ctx, http.MethodPatch, "lesson_student_records?record_id=eq."+url.QueryEscape(strVal(cur["record_id"])), patch, "return=representation", nil); err != nil {
			return "", UnmarkedAttendanceSummary{}, err
		}
	} else {
		insertBody := map[string]any{
			"schedule_id":             schedID,
			"group_id":                groupUUID,
			"student_id":              stuUUID,
			"attendance":              targetAtt,
			"attendance_reason":       reason,
			"attendance_change_count": 1,
			"last_override_confirmed": confirmOverride,
			"marked_by_teacher_id":    teacherUUID,
			"marked_at":               nowStr,
		}
		if err := s.DoREST(ctx, http.MethodPost, "lesson_student_records", insertBody, "return=representation", nil); err != nil {
			return "", UnmarkedAttendanceSummary{}, err
		}
	}

	unmarked, _ := s.ComputeGroupUnmarkedAttendance(ctx, groupUUID)
	s.WriteAuditLog(ctx, teacherUUID, meta, "attendance_marked", "lesson_student_records", stuUUID,
		fmt.Sprintf("Davomat belgilandi: %s", targetAtt), map[string]any{"attendance": targetAtt, "unmarkedCount": unmarked.UnmarkedCount})
	return stuUUID, unmarked, nil
}

func (s *Store) UpdateStudentGrade(ctx context.Context, teacherUUID, studentIDOrUUID string, grade int) (string, error) {
	stuUUID, err := s.ResolveStudentUUID(ctx, studentIDOrUUID)
	if err != nil {
		return "", err
	}
	if grade < 1 {
		grade = 1
	}
	if grade > 5 {
		grade = 5
	}
	var enrolls []map[string]any
	if err := s.DoREST(ctx, http.MethodGet, "group_enrollments?student_id=eq."+url.QueryEscape(stuUUID)+"&select=group_id&limit=1", nil, "", &enrolls); err != nil || len(enrolls) == 0 {
		return "", ErrNotFound
	}
	groupUUID := strVal(enrolls[0]["group_id"])
	schedID, err := s.EnsureTodaySchedule(ctx, groupUUID)
	if err != nil {
		return "", err
	}

	var existing []map[string]any
	_ = s.DoREST(ctx, http.MethodGet, fmt.Sprintf("lesson_student_records?schedule_id=eq.%s&student_id=eq.%s&select=*&limit=1",
		url.QueryEscape(schedID), url.QueryEscape(stuUUID)), nil, "", &existing)
	nowStr := time.Now().UTC().Format(time.RFC3339)
	if len(existing) > 0 {
		curCoins := int(numVal(existing[0]["teacher_bonus_coins"], 0))
		patch := map[string]any{
			"activity_grade_1_5":   grade,
			"marked_by_teacher_id": teacherUUID,
			"marked_at":            nowStr,
		}
		if grade == 5 {
			patch["teacher_bonus_coins"] = curCoins + 5
		}
		if err := s.DoREST(ctx, http.MethodPatch, "lesson_student_records?record_id=eq."+url.QueryEscape(strVal(existing[0]["record_id"])), patch, "return=representation", nil); err != nil {
			return "", err
		}
	} else {
		bonus := 0
		if grade == 5 {
			bonus = 5
		}
		if err := s.DoREST(ctx, http.MethodPost, "lesson_student_records", map[string]any{
			"schedule_id":          schedID,
			"group_id":             groupUUID,
			"student_id":           stuUUID,
			"attendance":           "present",
			"activity_grade_1_5":   grade,
			"teacher_bonus_coins":  bonus,
			"marked_by_teacher_id": teacherUUID,
			"marked_at":            nowStr,
		}, "return=representation", nil); err != nil {
			return "", err
		}
	}
	return stuUUID, nil
}

// UpdateStudentScores saves real homework %, quiz %, mock exam %, main exam % into lesson_student_records & exams_and_quizzes.
func (s *Store) UpdateStudentScores(ctx context.Context, teacherUUID, studentIDOrUUID string, payload map[string]any) (string, error) {
	stuUUID, err := s.ResolveStudentUUID(ctx, studentIDOrUUID)
	if err != nil {
		return "", err
	}
	var enrolls []map[string]any
	if err := s.DoREST(ctx, http.MethodGet, "group_enrollments?student_id=eq."+url.QueryEscape(stuUUID)+"&select=group_id,rolling_rating_pct&limit=1", nil, "", &enrolls); err != nil || len(enrolls) == 0 {
		return "", ErrNotFound
	}
	groupUUID := strVal(enrolls[0]["group_id"])
	schedID, err := s.EnsureTodaySchedule(ctx, groupUUID)
	if err != nil {
		return "", err
	}

	if v, ok := payload["hwPct"]; ok {
		hwVal := numVal(v, 0)
		var existing []map[string]any
		_ = s.DoREST(ctx, http.MethodGet, fmt.Sprintf("lesson_student_records?schedule_id=eq.%s&student_id=eq.%s&select=record_id&limit=1",
			url.QueryEscape(schedID), url.QueryEscape(stuUUID)), nil, "", &existing)
		if len(existing) > 0 {
			if err := s.DoREST(ctx, http.MethodPatch, "lesson_student_records?record_id=eq."+url.QueryEscape(strVal(existing[0]["record_id"])), map[string]any{
				"ai_homework_score_pct":        hwVal,
				"daily_composite_circle_score": hwVal,
			}, "return=representation", nil); err != nil {
				return "", err
			}
		} else {
			if err := s.DoREST(ctx, http.MethodPost, "lesson_student_records", map[string]any{
				"schedule_id":                  schedID,
				"group_id":                     groupUUID,
				"student_id":                   stuUUID,
				"attendance":                   "present",
				"ai_homework_score_pct":        hwVal,
				"daily_composite_circle_score": hwVal,
				"marked_by_teacher_id":         teacherUUID,
				"marked_at":                    time.Now().UTC().Format(time.RFC3339),
			}, "return=representation", nil); err != nil {
				return "", err
			}
		}
	}

	insertExam := func(examType string, score float64) error {
		return s.DoREST(ctx, http.MethodPost, "exams_and_quizzes", map[string]any{
			"group_id":   groupUUID,
			"student_id": stuUUID,
			"exam_type":  examType,
			"score_pct":  score,
			"taken_at":   time.Now().UTC().Format(time.RFC3339),
		}, "return=representation", nil)
	}
	if v, ok := payload["lastQuizScore"]; ok {
		if err := insertExam("weekly_quiz", numVal(v, 0)); err != nil {
			return "", err
		}
	}
	if v, ok := payload["mockExamScore"]; ok {
		if err := insertExam("mock_exam", numVal(v, 0)); err != nil {
			return "", err
		}
	}
	if v, ok := payload["mainExamScore"]; ok {
		if err := insertExam("unit_end_main_exam", numVal(v, 0)); err != nil {
			return "", err
		}
	}
	if v, ok := payload["rating"]; ok {
		if err := s.DoREST(ctx, http.MethodPatch, "group_enrollments?student_id=eq."+url.QueryEscape(stuUUID), map[string]any{
			"rolling_rating_pct": numVal(v, 0),
		}, "return=representation", nil); err != nil {
			return "", err
		}
	}
	return stuUUID, nil
}

func (s *Store) AwardStudentCoins(ctx context.Context, teacherUUID, studentIDOrUUID string, delta int, reason string) (string, error) {
	stuUUID, err := s.ResolveStudentUUID(ctx, studentIDOrUUID)
	if err != nil {
		return "", err
	}
	var users []map[string]any
	if err := s.DoREST(ctx, http.MethodGet, "users?user_id=eq."+url.QueryEscape(stuUUID)+"&select=total_coins&limit=1", nil, "", &users); err != nil || len(users) == 0 {
		return "", ErrNotFound
	}
	nextTotal := int(numVal(users[0]["total_coins"], 0)) + delta
	if nextTotal < 0 {
		nextTotal = 0
	}
	if err := s.DoREST(ctx, http.MethodPatch, "users?user_id=eq."+url.QueryEscape(stuUUID), map[string]any{
		"total_coins": nextTotal,
		"updated_at":  time.Now().UTC().Format(time.RFC3339),
	}, "return=representation", nil); err != nil {
		return "", err
	}

	// Best-effort log to coins_ledger (if migration 002 applied)
	var enrolls []map[string]any
	_ = s.DoREST(ctx, http.MethodGet, "group_enrollments?student_id=eq."+url.QueryEscape(stuUUID)+"&select=group_id&limit=1", nil, "", &enrolls)
	ledger := map[string]any{
		"student_id":            stuUUID,
		"awarded_by_teacher_id": teacherUUID,
		"delta_coins":           delta,
		"reason_text":           FirstNonEmptyStr(reason, "Darsdagi faollik bonusi"),
	}
	if len(enrolls) > 0 {
		ledger["group_id"] = strVal(enrolls[0]["group_id"])
	}
	_ = s.DoREST(ctx, http.MethodPost, "coins_ledger", ledger, "return=minimal", nil)
	return stuUUID, nil
}

func (s *Store) UpdateStudentContact(ctx context.Context, teacherUUID, studentIDOrUUID string, payload map[string]any, meta ClientMeta) (string, error) {
	stuUUID, err := s.ResolveStudentUUID(ctx, studentIDOrUUID)
	if err != nil {
		return "", err
	}
	userPatch := map[string]any{}
	if v := strings.TrimSpace(strVal(payload["name"])); v != "" {
		userPatch["full_name"] = v
	}
	if v := strings.TrimSpace(strVal(payload["phone"])); v != "" {
		userPatch["phone"] = v
	}
	if len(userPatch) > 0 {
		if err := s.DoREST(ctx, http.MethodPatch, "users?user_id=eq."+url.QueryEscape(stuUUID), userPatch, "return=representation", nil); err != nil {
			return "", err
		}
	}

	var curContacts []map[string]any
	_ = s.DoREST(ctx, http.MethodGet, "student_parent_contacts?student_id=eq."+url.QueryEscape(stuUUID)+"&select=*&limit=1", nil, "", &curContacts)
	var cur map[string]any
	if len(curContacts) > 0 {
		cur = curContacts[0]
	}

	getField := func(key, fallbackKey, curKey string) string {
		if v, ok := payload[key]; ok {
			return strings.TrimSpace(strVal(v))
		}
		if fallbackKey != "" {
			if v, ok := payload[fallbackKey]; ok {
				return strings.TrimSpace(strVal(v))
			}
		}
		return strVal(cur[curKey])
	}

	fatherName := getField("fatherName", "parentName", "father_name")
	fatherPhone := getField("fatherPhone", "parentPhone", "father_phone")
	motherName := getField("motherName", "", "mother_name")
	motherPhone := getField("motherPhone", "", "mother_phone")
	primaryRel := FirstNonEmptyStr(getField("primaryParentRelation", "", "primary_parent_relation"), "father")
	parentTg := getField("parentTelegram", "parentTg", "parent_telegram")

	if err := s.DoREST(ctx, http.MethodPost, "student_parent_contacts", map[string]any{
		"student_id":              stuUUID,
		"father_name":             nullIfEmpty(fatherName),
		"father_phone":            nullIfEmpty(fatherPhone),
		"mother_name":             nullIfEmpty(motherName),
		"mother_phone":            nullIfEmpty(motherPhone),
		"primary_parent_relation": primaryRel,
		"parent_telegram":         nullIfEmpty(parentTg),
		"updated_at":              time.Now().UTC().Format(time.RFC3339),
	}, "resolution=merge-duplicates,return=representation", nil); err != nil {
		return "", err
	}

	s.WriteAuditLog(ctx, teacherUUID, meta, "student_contact_updated", "student_parent_contacts", stuUUID, "Ota-ona aloqa ma'lumotlari saqlandi", nil)
	return stuUUID, nil
}

func (s *Store) RecordTuitionPayment(ctx context.Context, teacherUUID, studentIDOrUUID string, payload map[string]any, meta ClientMeta) (string, error) {
	stuUUID, err := s.ResolveStudentUUID(ctx, studentIDOrUUID)
	if err != nil {
		return "", err
	}
	var enrolls []map[string]any
	if err := s.DoREST(ctx, http.MethodGet, "group_enrollments?student_id=eq."+url.QueryEscape(stuUUID)+"&select=*&limit=1", nil, "", &enrolls); err != nil || len(enrolls) == 0 {
		return "", ErrNotFound
	}
	enr := enrolls[0]
	groupUUID := strVal(enr["group_id"])
	var grps []map[string]any
	_ = s.DoREST(ctx, http.MethodGet, "groups?group_id=eq."+url.QueryEscape(groupUUID)+"&select=monthly_price_som,schedule_type&limit=1", nil, "", &grps)
	var grp map[string]any
	if len(grps) > 0 {
		grp = grps[0]
	}

	quota := int(numVal(enr["monthly_lessons_quota"], 12))
	if quota <= 0 {
		quota = ternaryInt(strVal(grp["schedule_type"]) == "daily_1h", 20, 12)
	}
	nextRem := int(numVal(payload["remainingPaidLessons"], float64(quota)))
	amount := numVal(payload["amount"], numVal(grp["monthly_price_som"], 500000))
	todayIso := GetTashkentTimeMeta(time.Now()).TashkentDateIso
	paidUntil := FirstNonEmptyStr(strVal(payload["paidUntil"]), time.Now().UTC().Add(30*24*time.Hour).Format("2006-01-02"))

	if err := s.DoREST(ctx, http.MethodPatch, "group_enrollments?student_id=eq."+url.QueryEscape(stuUUID), map[string]any{
		"payment_status":         "paid",
		"paid_until_date":        paidUntil,
		"last_payment_date":      todayIso,
		"remaining_paid_lessons": nextRem,
		"monthly_lessons_quota":  quota,
		"debt_amount_som":        0,
	}, "return=representation", nil); err != nil {
		return "", err
	}

	// Write ledger row to student_tuition_payments (if migration 002 applied)
	payErr := s.DoREST(ctx, http.MethodPost, "student_tuition_payments", map[string]any{
		"student_id":          stuUUID,
		"group_id":            groupUUID,
		"recorded_by_user_id": teacherUUID,
		"amount_uzs":          RoundFloat(amount),
		"payment_method":      FirstNonEmptyStr(strVal(payload["method"]), "card"),
		"coverage_start_date": todayIso,
		"coverage_end_date":   paidUntil,
		"note_text":           FirstNonEmptyStr(strVal(payload["note"]), "Oylik to'lov"),
	}, "return=minimal", nil)
	if payErr != nil && !isMissingTableErr(payErr) {
		return "", payErr
	}

	s.WriteAuditLog(ctx, teacherUUID, meta, "tuition_payment_recorded", "group_enrollments", stuUUID,
		fmt.Sprintf("Oylik to'lov qabul qilindi: %d so'm", RoundFloat(amount)), nil)
	return stuUUID, nil
}

// =============================================================================
// RECEPTION ALERTS, SUPPORT DISPATCH, NOTIFICATIONS, LIBRARY & REALTIME CHAT
// =============================================================================

func (s *Store) CreateReceptionAlert(ctx context.Context, teacherUUID string, payload map[string]any) error {
	if boolVal(payload["batchAllDebtors"], false) {
		var debtors []map[string]any
		if err := s.DoREST(ctx, http.MethodGet, "group_enrollments?payment_status=eq.overdue_locked&select=student_id,group_id", nil, "", &debtors); err != nil {
			return err
		}
		for _, d := range debtors {
			if err := s.DoREST(ctx, http.MethodPost, "support_and_reception_tickets", map[string]any{
				"ticket_type":          "debtor_notification",
				"student_id":           strVal(d["student_id"]),
				"group_id":             strVal(d["group_id"]),
				"from_main_teacher_id": teacherUUID,
				"from_room":            "Dars xonasi",
				"target_support_room":  "Reception Gate",
				"weak_topic_title":     "To'lov muddati o'tgan — Reception turniketida ogohlantirilsin",
				"status":               "pending_reception",
			}, "return=minimal", nil); err != nil {
				return err
			}
		}
		return nil
	}

	rawStu := FirstNonEmptyStr(strVal(payload["studentId"]))
	if rawStu == "" {
		if aMap, ok := payload["alert"].(map[string]any); ok {
			rawStu = strVal(aMap["studentId"])
		}
	}
	stuUUID, err := s.ResolveStudentUUID(ctx, rawStu)
	if err != nil {
		return fmt.Errorf("%w: o'quvchi topilmadi", ErrNotFound)
	}
	var enrolls []map[string]any
	if err := s.DoREST(ctx, http.MethodGet, "group_enrollments?student_id=eq."+url.QueryEscape(stuUUID)+"&select=group_id&limit=1", nil, "", &enrolls); err != nil || len(enrolls) == 0 {
		return ErrNotFound
	}
	reason := FirstNonEmptyStr(strVal(payload["reason"]), "To'lov muddati o'tgan — Reception turniketida ogohlantirilsin")
	return s.DoREST(ctx, http.MethodPost, "support_and_reception_tickets", map[string]any{
		"ticket_type":          "debtor_notification",
		"student_id":           stuUUID,
		"group_id":             strVal(enrolls[0]["group_id"]),
		"from_main_teacher_id": teacherUUID,
		"from_room":            "Dars xonasi",
		"target_support_room":  "Reception Gate",
		"weak_topic_title":     reason,
		"status":               "pending_reception",
	}, "return=representation", nil)
}

func (s *Store) CreateSupportTicket(ctx context.Context, teacherUUID string, payload map[string]any) error {
	stuUUID, err := s.ResolveStudentUUID(ctx, strVal(payload["studentId"]))
	if err != nil {
		return fmt.Errorf("%w: o'quvchi topilmadi", ErrNotFound)
	}
	var enrolls []map[string]any
	if err := s.DoREST(ctx, http.MethodGet, "group_enrollments?student_id=eq."+url.QueryEscape(stuUUID)+"&select=group_id,main_weak_topic&limit=1", nil, "", &enrolls); err != nil || len(enrolls) == 0 {
		return ErrNotFound
	}
	dispatchType := strVal(payload["dispatchType"])
	triggerType := strVal(payload["triggerType"])
	tkType := "after_class_support_booking"
	if dispatchType == "immediate" || triggerType == "xavf" {
		tkType = "send_to_support_now"
	} else if dispatchType == "ai_auto" {
		tkType = "ai_auto_support_booking"
	}
	body := map[string]any{
		"ticket_type":          tkType,
		"student_id":           stuUUID,
		"group_id":             strVal(enrolls[0]["group_id"]),
		"from_main_teacher_id": teacherUUID,
		"from_room":            FirstNonEmptyStr(strVal(payload["fromRoom"]), "1-xona"),
		"target_support_room":  FirstNonEmptyStr(strVal(payload["targetRoom"]), "Support xona"),
		"weak_topic_title":     FirstNonEmptyStr(strVal(payload["weakTopic"]), strVal(payload["reason"]), strVal(enrolls[0]["main_weak_topic"]), "Grammatika"),
		"status":               "pending_reception",
	}
	// Resolve real support teacher if one exists in DB
	var supUsers []map[string]any
	if err := s.DoREST(ctx, http.MethodGet, "users?role=eq.support_teacher&select=user_id&limit=1", nil, "", &supUsers); err == nil && len(supUsers) > 0 {
		body["assigned_support_teacher_id"] = strVal(supUsers[0]["user_id"])
	}
	return s.DoREST(ctx, http.MethodPost, "support_and_reception_tickets", body, "return=representation", nil)
}

func (s *Store) UpdateTicketStatus(ctx context.Context, ticketID, status string) error {
	dbStatus := "dispatched_to_corridor"
	switch strings.ToLower(strings.TrimSpace(status)) {
	case "resolved", "completed", "resolved_mastered":
		dbStatus = "resolved_mastered"
	case "unresolved_retake":
		dbStatus = "unresolved_retake"
	case "checked_in", "checked_in_support_room":
		dbStatus = "checked_in_support_room"
	case "pending", "pending_reception":
		dbStatus = "pending_reception"
	}
	patch := map[string]any{"status": dbStatus}
	if dbStatus == "resolved_mastered" || dbStatus == "unresolved_retake" {
		patch["resolved_at"] = time.Now().UTC().Format(time.RFC3339)
	}
	return s.DoREST(ctx, http.MethodPatch, "support_and_reception_tickets?ticket_id=eq."+url.QueryEscape(ticketID), patch, "return=representation", nil)
}

func (s *Store) MarkAllNotificationsRead(ctx context.Context, teacherUUID string) error {
	return s.DoREST(ctx, http.MethodPatch, "teacher_notifications?teacher_id=eq."+url.QueryEscape(teacherUUID), map[string]any{
		"is_read": true,
		"read_at": time.Now().UTC().Format(time.RFC3339),
	}, "return=minimal", nil)
}

func (s *Store) MarkNotificationRead(ctx context.Context, notifID string) error {
	return s.DoREST(ctx, http.MethodPatch, "teacher_notifications?notification_id=eq."+url.QueryEscape(notifID), map[string]any{
		"is_read": true,
		"read_at": time.Now().UTC().Format(time.RFC3339),
	}, "return=minimal", nil)
}

// Library Materials CRUD
func (s *Store) CreateLibraryMaterial(ctx context.Context, teacherUUID, authorName string, payload map[string]any) (map[string]any, error) {
	title := strings.TrimSpace(strVal(payload["title"]))
	if title == "" {
		return nil, fmt.Errorf("%w: Material nomini kiriting", ErrInvalidInput)
	}
	var created []map[string]any
	err := s.DoREST(ctx, http.MethodPost, "library_materials", map[string]any{
		"kind":             FirstNonEmptyStr(strVal(payload["kind"]), "book"),
		"source_type":      "teacher",
		"title":            title,
		"level_label":      FirstNonEmptyStr(strVal(payload["level"]), "Pre-Intermediate"),
		"author_user_id":   teacherUUID,
		"author_name":      FirstNonEmptyStr(authorName, "Ustoz"),
		"author_role":      "Ustoz tavsiyasi",
		"duration_label":   FirstNonEmptyStr(strVal(payload["duration"]), strVal(payload["pagesOrDuration"]), "PDF"),
		"pages_count":      int(numVal(payload["pagesCount"], 1)),
		"description_text": strings.TrimSpace(strVal(payload["desc"])),
		"cover_url":        nullIfEmpty(strVal(payload["cover"])),
		"file_url":         nullIfEmpty(strVal(payload["fileUrl"])),
		"is_recommended":   true,
	}, "return=representation", &created)
	if err != nil {
		if isMissingTableErr(err) {
			return nil, ErrMissingTable
		}
		return nil, err
	}
	if len(created) == 0 {
		return nil, fmt.Errorf("material bazaga yozilmadi")
	}
	return created[0], nil
}

func (s *Store) LikeLibraryMaterial(ctx context.Context, userUUID, materialID string) (int, error) {
	var mats []map[string]any
	err := s.DoREST(ctx, http.MethodGet, "library_materials?material_id=eq."+url.QueryEscape(materialID)+"&select=likes_count&limit=1", nil, "", &mats)
	if err != nil {
		if isMissingTableErr(err) {
			return 0, ErrMissingTable
		}
		return 0, err
	}
	if len(mats) == 0 {
		return 0, ErrNotFound
	}
	nextLikes := int(numVal(mats[0]["likes_count"], 0)) + 1
	_ = s.DoREST(ctx, http.MethodPost, "library_material_likes", map[string]any{
		"material_id": materialID,
		"user_id":     userUUID,
	}, "resolution=ignore-duplicates,return=minimal", nil)
	if err := s.DoREST(ctx, http.MethodPatch, "library_materials?material_id=eq."+url.QueryEscape(materialID), map[string]any{
		"likes_count": nextLikes,
	}, "return=representation", nil); err != nil {
		return 0, err
	}
	return nextLikes, nil
}

func (s *Store) DeleteLibraryMaterial(ctx context.Context, materialID string) error {
	err := s.DoREST(ctx, http.MethodDelete, "library_materials?material_id=eq."+url.QueryEscape(materialID), nil, "return=minimal", nil)
	if err != nil && isMissingTableErr(err) {
		return ErrMissingTable
	}
	return err
}

// =============================================================================
// REAL-TIME CHAT (group_contextual_messages + direct_messages + Go WS Broadcast)
// =============================================================================

func (s *Store) SendChatMessage(ctx context.Context, teacherUUID, teacherName, teacherAvatar, chatKey string, payload map[string]any) (map[string]any, error) {
	text := strings.TrimSpace(strVal(payload["text"]))
	msgType := FirstNonEmptyStr(strVal(payload["type"]), "text")
	if text == "" && strVal(payload["mediaUrl"]) == "" {
		return nil, fmt.Errorf("%w: Xabar matnini kiriting", ErrInvalidInput)
	}

	// Determine if chatKey refers to a real group
	groupUUID, grpRow, grpErr := s.ResolveGroupUUID(ctx, chatKey)
	if grpErr == nil && groupUUID != "" {
		body := map[string]any{
			"group_id":     groupUUID,
			"sender_id":    teacherUUID,
			"message_text": text,
			"context_tag":  FirstNonEmptyStr(strVal(payload["context"]), "Group Chat"),
		}
		extBody := make(map[string]any, len(body)+3)
		for k, v := range body {
			extBody[k] = v
		}
		extBody["message_type"] = msgType
		if mURL := strings.TrimSpace(strVal(payload["mediaUrl"])); mURL != "" {
			extBody["media_url"] = mURL
		}

		var created []map[string]any
		err := s.DoREST(ctx, http.MethodPost, "group_contextual_messages", extBody, "return=representation", &created)
		if err != nil && isMissingColumnErr(err) {
			err = s.DoREST(ctx, http.MethodPost, "group_contextual_messages", body, "return=representation", &created)
		}
		if err != nil {
			return nil, err
		}
		if len(created) == 0 {
			return nil, fmt.Errorf("xabar bazaga yozilmadi")
		}
		row := created[0]
		outMsg := map[string]any{
			"id":        strVal(row["message_id"]),
			"dbTable":   "group_contextual_messages",
			"chatKey":   FirstNonEmptyStr(strVal(grpRow["group_code"]), chatKey),
			"sender":    teacherName,
			"senderId":  teacherUUID,
			"role":      "O'qituvchi",
			"avatar":    teacherAvatar,
			"me":        true,
			"text":      text,
			"type":      msgType,
			"time":      extractHHMM(strVal(row["sent_at"])),
			"sentAt":    strVal(row["sent_at"]),
			"reactions": []any{},
		}
		if s.hub != nil {
			s.hub.Broadcast("chat:message", FirstNonEmptyStr(strVal(grpRow["group_code"]), chatKey), outMsg)
		}
		return outMsg, nil
	}

	// Otherwise persist to direct_messages (teacher <-> student / staff / saved)
	dmBody := map[string]any{
		"chat_key":     chatKey,
		"sender_id":    teacherUUID,
		"message_text": text,
		"message_type": msgType,
	}
	if IsUUID(chatKey) {
		dmBody["recipient_id"] = chatKey
	}
	if mURL := strings.TrimSpace(strVal(payload["mediaUrl"])); mURL != "" {
		dmBody["media_url"] = mURL
	}
	var created []map[string]any
	err := s.DoREST(ctx, http.MethodPost, "direct_messages", dmBody, "return=representation", &created)
	if err != nil {
		if isMissingTableErr(err) {
			return nil, ErrMissingTable
		}
		return nil, err
	}
	if len(created) == 0 {
		return nil, fmt.Errorf("shaxsiy xabar bazaga yozilmadi")
	}
	row := created[0]
	outMsg := map[string]any{
		"id":        strVal(row["message_id"]),
		"dbTable":   "direct_messages",
		"chatKey":   chatKey,
		"sender":    teacherName,
		"senderId":  teacherUUID,
		"role":      "O'qituvchi",
		"avatar":    teacherAvatar,
		"me":        true,
		"text":      text,
		"type":      msgType,
		"time":      extractHHMM(strVal(row["sent_at"])),
		"sentAt":    strVal(row["sent_at"]),
		"reactions": []any{},
	}
	if s.hub != nil {
		s.hub.Broadcast("chat:message", chatKey, outMsg)
	}
	return outMsg, nil
}

func (s *Store) EditChatMessage(ctx context.Context, chatKey, msgID, newText string) error {
	clean := strings.TrimSpace(newText)
	if clean == "" {
		return fmt.Errorf("%w: Xabar matni bo'sh bo'lishi mumkin emas", ErrInvalidInput)
	}
	if !IsUUID(msgID) {
		return ErrNotFound
	}
	table := "direct_messages"
	if _, _, err := s.ResolveGroupUUID(ctx, chatKey); err == nil {
		table = "group_contextual_messages"
	}
	patch := map[string]any{
		"message_text": clean,
		"is_edited":    true,
		"edited_at":    time.Now().UTC().Format(time.RFC3339),
	}
	err := s.DoREST(ctx, http.MethodPatch, table+"?message_id=eq."+url.QueryEscape(msgID), patch, "return=representation", nil)
	if err != nil && isMissingColumnErr(err) {
		err = s.DoREST(ctx, http.MethodPatch, table+"?message_id=eq."+url.QueryEscape(msgID), map[string]any{"message_text": clean}, "return=representation", nil)
	}
	if err != nil {
		if isMissingTableErr(err) {
			return ErrMissingTable
		}
		return err
	}
	if s.hub != nil {
		s.hub.Broadcast("chat:edited", chatKey, map[string]any{"chatKey": chatKey, "messageId": msgID, "text": clean})
	}
	return nil
}

func (s *Store) DeleteChatMessage(ctx context.Context, chatKey, msgID string) error {
	if !IsUUID(msgID) {
		return ErrNotFound
	}
	table := "direct_messages"
	if _, _, err := s.ResolveGroupUUID(ctx, chatKey); err == nil {
		table = "group_contextual_messages"
	}
	err := s.DoREST(ctx, http.MethodDelete, table+"?message_id=eq."+url.QueryEscape(msgID), nil, "return=minimal", nil)
	if err != nil {
		if isMissingTableErr(err) {
			return ErrMissingTable
		}
		return err
	}
	if s.hub != nil {
		s.hub.Broadcast("chat:deleted", chatKey, map[string]any{"chatKey": chatKey, "messageId": msgID})
	}
	return nil
}

func nullIfEmpty(s string) any {
	if strings.TrimSpace(s) == "" {
		return nil
	}
	return strings.TrimSpace(s)
}
