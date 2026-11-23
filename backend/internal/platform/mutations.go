package platform

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"net/url"
	"strconv"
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

// ResolveStudentUUID resolves a student UUID or student display_code strictly from Supabase.
func (s *Store) ResolveStudentUUID(ctx context.Context, idOrUUID string) (string, error) {
	clean := strings.TrimSpace(idOrUUID)
	if clean == "" {
		return "", ErrNotFound
	}
	if IsUUID(clean) {
		return clean, nil
	}
	var rows []map[string]any
	q := "users?display_code=ilike." + url.QueryEscape(clean) + "&role=eq.student&select=user_id&limit=1"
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
		incomingName := strings.TrimSpace(strVal(v))
		if incomingName != "" {
			var existingRows []map[string]any
			_ = s.DoREST(ctx, http.MethodGet, "users?user_id=eq."+url.QueryEscape(teacherUUID)+"&select=full_name,role&limit=1", nil, "", &existingRows)
			if len(existingRows) > 0 {
				existingName := strings.TrimSpace(strVal(existingRows[0]["full_name"]))
				role := strings.TrimSpace(strVal(existingRows[0]["role"]))
				if role == "main_teacher" && existingName != "" && !strings.EqualFold(incomingName, existingName) {
					return fmt.Errorf("%w: Ism-familiyani o'zgartirib bo'lmaydi. O'zgartirish uchun ma'muriyatga murojaat qiling.", ErrInvalidInput)
				}
			}
			dbPatch["full_name"] = incomingName
		}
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

func (s *Store) CreateExtraCard(ctx context.Context, teacherUUID, cardNumber, label string, setAsPrimary bool) (map[string]any, error) {
	digits := digitsOnly(cardNumber)
	if len(digits) != 16 {
		return nil, fmt.Errorf("%w: Karta raqami 16 ta raqamdan iborat bo'lishi kerak", ErrInvalidInput)
	}
	formatted := fmt.Sprintf("%s %s %s %s", digits[0:4], digits[4:8], digits[8:12], digits[12:16])
	network := DetectCardNetwork(formatted)
	cleanLabel := strings.TrimSpace(label)
	if cleanLabel == "" || strings.EqualFold(cleanLabel, "Qo'shimcha karta") {
		cleanLabel = network + " karta"
	}

	// Load existing cards & current primary payout card on users table
	var existingCards []map[string]any
	_ = s.DoREST(ctx, http.MethodGet, "teacher_payout_cards?teacher_id=eq."+url.QueryEscape(teacherUUID)+"&select=*", nil, "", &existingCards)

	var userRows []map[string]any
	_ = s.DoREST(ctx, http.MethodGet, "users?user_id=eq."+url.QueryEscape(teacherUUID)+"&select=payout_card_number&limit=1", nil, "", &userRows)
	currentPrimaryDigits := ""
	currentPrimaryFormatted := ""
	if len(userRows) > 0 {
		currentPrimaryFormatted = strings.TrimSpace(strVal(userRows[0]["payout_card_number"]))
		currentPrimaryDigits = digitsOnly(currentPrimaryFormatted)
	}

	// Preserve existing users.payout_card_number inside teacher_payout_cards if not yet listed
	if len(currentPrimaryDigits) == 16 && currentPrimaryDigits != digits {
		foundCur := false
		for _, c := range existingCards {
			if digitsOnly(strVal(c["card_number"])) == currentPrimaryDigits {
				foundCur = true
				break
			}
		}
		if !foundCur {
			curFmt := fmt.Sprintf("%s %s %s %s", currentPrimaryDigits[0:4], currentPrimaryDigits[4:8], currentPrimaryDigits[8:12], currentPrimaryDigits[12:16])
			_ = s.DoREST(ctx, http.MethodPost, "teacher_payout_cards", map[string]any{
				"teacher_id":  teacherUUID,
				"card_number": curFmt,
				"card_label":  DetectCardNetwork(curFmt) + " karta",
				"is_primary":  !setAsPrimary,
			}, "return=minimal", nil)
		}
	}

	// Prevent duplicates; if already exists and setAsPrimary requested, just activate it
	for _, c := range existingCards {
		if digitsOnly(strVal(c["card_number"])) == digits {
			if setAsPrimary {
				cid := strVal(c["card_id"])
				if err := s.SetPrimaryCard(ctx, teacherUUID, cid); err != nil {
					return nil, err
				}
				return c, nil
			}
			return nil, fmt.Errorf("%w: Bu plastik karta allaqachon qo'shilgan", ErrInvalidInput)
		}
	}

	shouldBePrimary := setAsPrimary || len(currentPrimaryDigits) < 16
	if shouldBePrimary {
		_ = s.DoREST(ctx, http.MethodPatch, "teacher_payout_cards?teacher_id=eq."+url.QueryEscape(teacherUUID), map[string]any{
			"is_primary": false,
		}, "return=minimal", nil)
	}

	var created []map[string]any
	err := s.DoREST(ctx, http.MethodPost, "teacher_payout_cards", map[string]any{
		"teacher_id":  teacherUUID,
		"card_number": formatted,
		"card_label":  cleanLabel,
		"is_primary":  shouldBePrimary,
	}, "return=representation", &created)
	if err != nil {
		if isMissingTableErr(err) {
			return nil, ErrMissingTable
		}
		return nil, err
	}
	if len(created) == 0 {
		return nil, fmt.Errorf("karta saqlanmadi, qayta urinib ko'ring")
	}

	if shouldBePrimary {
		_ = s.DoREST(ctx, http.MethodPatch, "users?user_id=eq."+url.QueryEscape(teacherUUID), map[string]any{
			"payout_card_number": formatted,
			"updated_at":         time.Now().UTC().Format(time.RFC3339),
		}, "return=minimal", nil)
	}
	return created[0], nil
}

func (s *Store) SetPrimaryCard(ctx context.Context, teacherUUID, cardID string) error {
	var rows []map[string]any
	if err := s.DoREST(ctx, http.MethodGet, fmt.Sprintf("teacher_payout_cards?card_id=eq.%s&teacher_id=eq.%s&select=*&limit=1",
		url.QueryEscape(cardID), url.QueryEscape(teacherUUID)), nil, "", &rows); err != nil {
		return err
	}
	if len(rows) == 0 {
		return fmt.Errorf("%w: Tanlangan karta topilmadi", ErrNotFound)
	}
	cardNum := strings.TrimSpace(strVal(rows[0]["card_number"]))
	if len(digitsOnly(cardNum)) < 16 {
		return fmt.Errorf("%w: Karta raqami noto'g'ri", ErrInvalidInput)
	}

	_ = s.DoREST(ctx, http.MethodPatch, "teacher_payout_cards?teacher_id=eq."+url.QueryEscape(teacherUUID), map[string]any{
		"is_primary": false,
	}, "return=minimal", nil)

	if err := s.DoREST(ctx, http.MethodPatch, fmt.Sprintf("teacher_payout_cards?card_id=eq.%s&teacher_id=eq.%s",
		url.QueryEscape(cardID), url.QueryEscape(teacherUUID)), map[string]any{
		"is_primary": true,
	}, "return=minimal", nil); err != nil {
		return err
	}

	return s.DoREST(ctx, http.MethodPatch, "users?user_id=eq."+url.QueryEscape(teacherUUID), map[string]any{
		"payout_card_number": cardNum,
		"updated_at":         time.Now().UTC().Format(time.RFC3339),
	}, "return=minimal", nil)
}

func (s *Store) DeleteExtraCard(ctx context.Context, teacherUUID, cardID string) error {
	var targetRows []map[string]any
	_ = s.DoREST(ctx, http.MethodGet, fmt.Sprintf("teacher_payout_cards?card_id=eq.%s&teacher_id=eq.%s&select=*&limit=1",
		url.QueryEscape(cardID), url.QueryEscape(teacherUUID)), nil, "", &targetRows)
	wasPrimary := len(targetRows) > 0 && boolVal(targetRows[0]["is_primary"], false)

	err := s.DoREST(ctx, http.MethodDelete, fmt.Sprintf("teacher_payout_cards?card_id=eq.%s&teacher_id=eq.%s",
		url.QueryEscape(cardID), url.QueryEscape(teacherUUID)), nil, "return=minimal", nil)
	if err != nil {
		if isMissingTableErr(err) {
			return ErrMissingTable
		}
		return err
	}

	if wasPrimary {
		var remaining []map[string]any
		_ = s.DoREST(ctx, http.MethodGet, "teacher_payout_cards?teacher_id=eq."+url.QueryEscape(teacherUUID)+"&order=created_at.desc&limit=1", nil, "", &remaining)
		if len(remaining) > 0 {
			_ = s.SetPrimaryCard(ctx, teacherUUID, strVal(remaining[0]["card_id"]))
		} else {
			_ = s.DoREST(ctx, http.MethodPatch, "users?user_id=eq."+url.QueryEscape(teacherUUID), map[string]any{
				"payout_card_number": "",
				"updated_at":         time.Now().UTC().Format(time.RFC3339),
			}, "return=minimal", nil)
		}
	}
	return nil
}

// =============================================================================
// GROUPS, CURRICULUM UNITS & SCHEDULE CRUD
// =============================================================================

func parseHHMMToMinutes(t string) int {
	clean := strings.TrimSpace(t)
	if len(clean) >= 5 {
		parts := strings.Split(clean[:5], ":")
		if len(parts) == 2 {
			h, err1 := strconv.Atoi(parts[0])
			m, err2 := strconv.Atoi(parts[1])
			if err1 == nil && err2 == nil {
				return h*60 + m
			}
		}
	}
	return 480
}

func resolveGroupWeekdaysFromRow(row map[string]any) []string {
	custom := stringSliceVal(row["custom_days_list"])
	return MapScheduleInputToDB(strVal(row["schedule_type"]), custom).DaysList
}

func (s *Store) CreateGroup(ctx context.Context, teacherUUID string, payload map[string]any, meta ClientMeta) (string, error) {
	code := strings.TrimSpace(strVal(payload["name"]))
	if code == "" {
		return "", fmt.Errorf("%w: Guruh nomini kiriting", ErrInvalidInput)
	}
	customDays := stringSliceVal(payload["daysList"])
	schedInfo := MapScheduleInputToDB(FirstNonEmptyStr(strVal(payload["cat"]), strVal(payload["sched"]), strVal(payload["scheduleType"]), strVal(payload["days"])), customDays)
	levelEnum, _ := MapLevelInputToDB(strVal(payload["level"]))
	startDB, _, endDB, durMin := ParseLessonTimeRange(strVal(payload["time"]), int(numVal(payload["durationMin"], 90)))
	price := numVal(payload["monthlyPrice"], numVal(payload["price"], 500000))
	if price <= 0 {
		price = 500000
	}

	// Enforce teacher's fixed assigned room & prevent overlapping time slots on shared weekdays
	var existingGroups []map[string]any
	_ = s.DoREST(ctx, http.MethodGet,
		"groups?main_teacher_id=eq."+url.QueryEscape(teacherUUID)+"&is_active=eq.true&select=*",
		nil, "", &existingGroups)

	fixedRoom := ""
	branchID := ""
	newStartMin := parseHHMMToMinutes(startDB)
	newEndMin := newStartMin + durMin
	newDaysSet := make(map[string]bool, len(schedInfo.DaysList))
	for _, d := range schedInfo.DaysList {
		newDaysSet[strings.ToLower(strings.TrimSpace(d))] = true
	}

	for _, eg := range existingGroups {
		if rm := strings.TrimSpace(strVal(eg["room_number"])); rm != "" && fixedRoom == "" {
			fixedRoom = rm
		}
		if br := strings.TrimSpace(strVal(eg["branch_id"])); br != "" && branchID == "" {
			branchID = br
		}
		egDays := resolveGroupWeekdaysFromRow(eg)
		sharedDay := ""
		for _, d := range egDays {
			if newDaysSet[strings.ToLower(strings.TrimSpace(d))] {
				sharedDay = d
				break
			}
		}
		if sharedDay == "" {
			continue
		}
		egStart := parseHHMMToMinutes(strVal(eg["lesson_start_time"]))
		egDur := int(numVal(eg["lesson_duration_min"], 90))
		if egDur <= 0 {
			egDur = 90
		}
		egEnd := egStart + egDur
		if endStr := strings.TrimSpace(strVal(eg["lesson_end_time"])); endStr != "" {
			if parsedEnd := parseHHMMToMinutes(endStr); parsedEnd > egStart {
				egEnd = parsedEnd
			}
		}
		if newStartMin < egEnd && egStart < newEndMin {
			return "", fmt.Errorf("%w: %s kuni %s vaqtda sizning %s guruhingiz darsi bor. Bo'sh vaqtni tanlang",
				ErrInvalidInput, sharedDay, strings.TrimSpace(strVal(payload["time"])), FirstNonEmptyStr(strVal(eg["group_code"]), "mavjud"))
		}
	}

	assignedRoom := FirstNonEmptyStr(fixedRoom, strVal(payload["room"]), "1-xona")

	// Resolve exact live PostgreSQL ENUM value for `direction` from existing groups (avoiding case/enum mismatch)
	rawDir := strings.ToLower(strings.TrimSpace(strVal(payload["direction"])))
	rawLvl := strings.ToLower(strings.TrimSpace(strVal(payload["level"])))
	wantIELTS := strings.Contains(rawDir, "ielts") || strings.Contains(rawLvl, "ielts")
	directionEnum := ""
	fallbackGenDir := ""
	fallbackIeltsDir := ""
	sampleCurrentUnitID := ""
	sampleSupportTeacherID := ""
	sampleMaxCap := 15
	for _, eg := range existingGroups {
		if d := strings.TrimSpace(strVal(eg["direction"])); d != "" {
			if strings.Contains(strings.ToLower(d), "ielts") {
				if fallbackIeltsDir == "" {
					fallbackIeltsDir = d
				}
			} else if fallbackGenDir == "" {
				fallbackGenDir = d
			}
		}
		if sampleCurrentUnitID == "" {
			if cu := strings.TrimSpace(strVal(eg["current_unit_id"])); IsUUID(cu) {
				sampleCurrentUnitID = cu
			}
		}
		if sampleSupportTeacherID == "" {
			if st := strings.TrimSpace(strVal(eg["support_teacher_id"])); IsUUID(st) {
				sampleSupportTeacherID = st
			}
		}
		if mc := int(numVal(eg["max_capacity"], 0)); mc > 0 {
			sampleMaxCap = mc
		}
	}
	if wantIELTS {
		directionEnum = FirstNonEmptyStr(fallbackIeltsDir, fallbackGenDir, "IELTS")
	} else {
		directionEnum = FirstNonEmptyStr(fallbackGenDir, fallbackIeltsDir, "General English")
	}

	body := map[string]any{
		"group_code":          code,
		"direction":           directionEnum,
		"level":               levelEnum,
		"schedule_type":       schedInfo.DBEnum,
		"lesson_start_time":   startDB,
		"lesson_duration_min": durMin,
		"room_number":         assignedRoom,
		"main_teacher_id":     teacherUUID,
		"monthly_price_som":   price,
		"is_pinned":           boolVal(payload["pinned"], boolVal(payload["isPinned"], false)),
		"is_live_now":         boolVal(payload["live"], boolVal(payload["isLive"], false)),
		"group_rating_pct":    0,
		"max_capacity":        sampleMaxCap,
		"is_active":           true,
	}
	if branchID != "" {
		body["branch_id"] = branchID
	}

	extBody := make(map[string]any, len(body)+6)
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

	activeBody := extBody
	var created []map[string]any
	err := s.DoREST(ctx, http.MethodPost, "groups", activeBody, "return=representation", &created)
	if err != nil && isMissingColumnErr(err) {
		// Fallback to core columns if migration 002 hasn't been applied yet
		delete(body, "max_capacity")
		activeBody = body
		err = s.DoREST(ctx, http.MethodPost, "groups", activeBody, "return=representation", &created)
	}
	if err != nil && strings.Contains(err.Error(), "23502") {
		// Retry with optional NOT NULL foreign keys resolved from existing teacher groups
		if strings.Contains(err.Error(), "current_unit_id") && sampleCurrentUnitID != "" {
			activeBody["current_unit_id"] = sampleCurrentUnitID
		}
		if strings.Contains(err.Error(), "support_teacher_id") && sampleSupportTeacherID != "" {
			activeBody["support_teacher_id"] = sampleSupportTeacherID
		}
		err = s.DoREST(ctx, http.MethodPost, "groups", activeBody, "return=representation", &created)
	}
	if err != nil && strings.Contains(err.Error(), "23505") {
		return "", fmt.Errorf("%w: '%s' nomli guruh allaqachon mavjud. Boshqa nom kiriting.", ErrInvalidInput, code)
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
		return nil, fmt.Errorf("mavzu saqlanmadi")
	}
	return res[0], nil
}

// CreateGroupLessonPlan saves a pre-planned or extra lesson for a group into group_lesson_schedule (with best-effort curriculum_units link).
func (s *Store) CreateGroupLessonPlan(ctx context.Context, teacherUUID, groupIDOrCode string, payload map[string]any, meta ClientMeta) (map[string]any, error) {
	groupUUID, grpRow, err := s.ResolveGroupUUID(ctx, groupIDOrCode)
	if err != nil {
		return nil, err
	}

	lessonDate := strings.TrimSpace(strVal(payload["lessonDate"]))
	if len(lessonDate) < 10 {
		lessonDate = GetTashkentTimeMeta(time.Now()).TashkentDateIso
	} else {
		lessonDate = lessonDate[:10]
	}

	unitCode := strings.TrimSpace(strVal(payload["unitCode"]))
	topic := strings.TrimSpace(strVal(payload["topic"]))
	bookTitle := strings.TrimSpace(strVal(payload["bookTitle"]))
	pagesRange := strings.TrimSpace(strVal(payload["pagesRange"]))
	homework := strings.TrimSpace(FirstNonEmptyStr(strVal(payload["homework"]), strVal(payload["homeworkNote"])))
	lessonTime := strings.TrimSpace(strVal(payload["lessonTime"]))
	notes := strings.TrimSpace(strVal(payload["notes"]))
	vocabCount := int(numVal(payload["vocabCount"], 0))
	isExtra := boolVal(payload["isExtra"], false)

	if unitCode == "" && topic == "" && bookTitle == "" {
		return nil, fmt.Errorf("%w: Kamida mavzu nomi, Unit yoki kitob nomini kiriting", ErrInvalidInput)
	}
	if unitCode == "" {
		if isExtra {
			unitCode = "Qo'shimcha dars"
		} else {
			unitCode = "Dars rejasi"
		}
	}

	levelEnum, _ := MapLevelInputToDB(FirstNonEmptyStr(strVal(payload["level"]), strVal(grpRow["level"])))
	planMeta := LessonPlanMeta{
		UnitCode:   unitCode,
		Topic:      topic,
		BookTitle:  bookTitle,
		PagesRange: pagesRange,
		VocabCount: vocabCount,
		Homework:   homework,
		LessonTime: lessonTime,
		Notes:      notes,
		IsExtra:    isExtra,
	}
	encodedCtx := EncodeLessonPlanContext(planMeta)
	unitTitle := FirstNonEmptyStr(topic, unitCode)

	// Best-effort lookup/create curriculum_units row (never fail lesson plan if schema lacks optional columns or has unique constraint)
	unitID := ""
	var existingUnits []map[string]any
	_ = s.DoREST(ctx, http.MethodGet, fmt.Sprintf("curriculum_units?level=eq.%s&unit_code=eq.%s&select=unit_id&limit=1",
		url.QueryEscape(levelEnum), url.QueryEscape(unitCode)), nil, "", &existingUnits)
	if len(existingUnits) > 0 {
		unitID = strVal(existingUnits[0]["unit_id"])
	} else {
		var createdUnit []map[string]any
		fullPayload := map[string]any{
			"level":             levelEnum,
			"unit_code":         unitCode,
			"title":             unitTitle,
			"ai_prompt_context": encodedCtx,
		}
		if insErr := s.DoREST(ctx, http.MethodPost, "curriculum_units", fullPayload, "return=representation", &createdUnit); insErr != nil && isMissingColumnErr(insErr) {
			minPayload := map[string]any{
				"level":     levelEnum,
				"unit_code": unitCode,
			}
			_ = s.DoREST(ctx, http.MethodPost, "curriculum_units", minPayload, "return=representation", &createdUnit)
		}
		if len(createdUnit) > 0 {
			unitID = strVal(createdUnit[0]["unit_id"])
		}
	}
	if unitID == "" {
		if curUID := strVal(grpRow["current_unit_id"]); IsUUID(curUID) {
			unitID = curUID
		}
	}

	// Read an existing schedule row as schema/enum template (e.g., category enum & fallback primary_unit_id)
	var sampleSched []map[string]any
	_ = s.DoREST(ctx, http.MethodGet, "group_lesson_schedule?select=category,primary_unit_id&limit=1", nil, "", &sampleSched)
	if unitID == "" && len(sampleSched) > 0 {
		if sampleUID := strVal(sampleSched[0]["primary_unit_id"]); IsUUID(sampleUID) {
			unitID = sampleUID
		}
	}

	// Check if a schedule row already exists on that exact date for this group
	var existingSched []map[string]any
	if !isExtra {
		_ = s.DoREST(ctx, http.MethodGet, fmt.Sprintf("group_lesson_schedule?group_id=eq.%s&lesson_date=eq.%s&select=schedule_id&limit=1",
			url.QueryEscape(groupUUID), url.QueryEscape(lessonDate)), nil, "", &existingSched)
	}

	startTimeRaw := FirstNonEmptyStr(strVal(grpRow["lesson_start_time"]), "09:00:00")
	if len(startTimeRaw) == 5 {
		startTimeRaw += ":00"
	}
	durMin := int(numVal(grpRow["lesson_duration_min"], 90))
	if durMin <= 0 {
		durMin = 90
	}
	tashkentLoc := time.FixedZone("Asia/Tashkent", 5*3600)
	opensAt := lessonDate + "T" + startTimeRaw + "+05:00"
	locksAt := opensAt
	if parsedStart, pErr := time.ParseInLocation("2006-01-02T15:04:05", lessonDate+"T"+startTimeRaw, tashkentLoc); pErr == nil {
		opensAt = parsedStart.Add(-15 * time.Minute).Format(time.RFC3339)
		locksAt = parsedStart.Add(time.Duration(durMin) * time.Minute).Format(time.RFC3339)
	}

	schedRow := map[string]any{
		"group_id":            groupUUID,
		"lesson_date":         lessonDate,
		"merged_unit_codes":   []string{unitCode, PlanMetaPrefix + encodedCtx},
		"attendance_opens_at": opensAt,
		"attendance_locks_at": locksAt,
	}
	if IsUUID(unitID) {
		schedRow["primary_unit_id"] = unitID
	}
	if len(sampleSched) > 0 {
		if cat := strings.TrimSpace(strVal(sampleSched[0]["category"])); cat != "" {
			schedRow["category"] = cat
		}
	}

	var savedSched []map[string]any
	if len(existingSched) > 0 {
		existingID := strVal(existingSched[0]["schedule_id"])
		if err := s.DoREST(ctx, http.MethodPatch, "group_lesson_schedule?schedule_id=eq."+url.QueryEscape(existingID), schedRow, "return=representation", &savedSched); err != nil {
			return nil, err
		}
	} else {
		if err := s.DoREST(ctx, http.MethodPost, "group_lesson_schedule", schedRow, "return=representation", &savedSched); err != nil {
			// If unique(group_id, lesson_date) constraint hit, update existing row cleanly
			var fallbackSched []map[string]any
			_ = s.DoREST(ctx, http.MethodGet, fmt.Sprintf("group_lesson_schedule?group_id=eq.%s&lesson_date=eq.%s&select=schedule_id&limit=1",
				url.QueryEscape(groupUUID), url.QueryEscape(lessonDate)), nil, "", &fallbackSched)
			if len(fallbackSched) > 0 {
				fid := strVal(fallbackSched[0]["schedule_id"])
				if uErr := s.DoREST(ctx, http.MethodPatch, "group_lesson_schedule?schedule_id=eq."+url.QueryEscape(fid), schedRow, "return=representation", &savedSched); uErr != nil {
					return nil, uErr
				}
			} else {
				return nil, err
			}
		}
	}

	s.WriteAuditLog(ctx, teacherUUID, meta, "group_lesson_plan_saved", "group_lesson_schedule", groupUUID,
		fmt.Sprintf("Dars rejasi saqlandi: %s (%s • %s)", strVal(grpRow["group_code"]), lessonDate, unitCode), schedRow)
	if s.hub != nil {
		s.hub.Broadcast("platform:sync", "*", map[string]any{"entity": "lesson_plans", "groupId": groupUUID})
	}
	if len(savedSched) > 0 {
		return savedSched[0], nil
	}
	return schedRow, nil
}

// DeleteGroupLessonPlan deletes a pre-planned or extra lesson row from group_lesson_schedule.
func (s *Store) DeleteGroupLessonPlan(ctx context.Context, teacherUUID, groupIDOrCode, scheduleID string, meta ClientMeta) error {
	groupUUID, _, err := s.ResolveGroupUUID(ctx, groupIDOrCode)
	if err != nil {
		return err
	}
	if !IsUUID(scheduleID) {
		return fmt.Errorf("%w: Dars rejasi identifikatori noto'g'ri", ErrInvalidInput)
	}
	if err := s.DoREST(ctx, http.MethodDelete, fmt.Sprintf("group_lesson_schedule?schedule_id=eq.%s&group_id=eq.%s",
		url.QueryEscape(scheduleID), url.QueryEscape(groupUUID)), nil, "return=minimal", nil); err != nil {
		return err
	}
	s.WriteAuditLog(ctx, teacherUUID, meta, "group_lesson_plan_deleted", "group_lesson_schedule", scheduleID, "Dars rejasi o'chirildi", nil)
	if s.hub != nil {
		s.hub.Broadcast("platform:sync", "*", map[string]any{"entity": "lesson_plans", "groupId": groupUUID})
	}
	return nil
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
			"group_id":       groupUUID,
			"sender_user_id": teacherUUID,
			"message_text":   startText,
			"message_type":   "system",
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

func (s *Store) CreateStudent(ctx context.Context, teacherUUID string, payload map[string]any, meta ClientMeta) (string, string, error) {
	fullName := strings.TrimSpace(strVal(payload["name"]))
	if fullName == "" {
		return "", "", fmt.Errorf("%w: O'quvchi ismini kiriting", ErrInvalidInput)
	}
	groupRef := FirstNonEmptyStr(strVal(payload["groupId"]), strVal(payload["group"]))
	groupUUID, grpRow, err := s.ResolveGroupUUID(ctx, groupRef)
	if err != nil {
		return "", "", fmt.Errorf("%w: Guruh topilmadi (%s)", ErrNotFound, groupRef)
	}

	studentCode, codeErr := s.GenerateUniqueDisplayCode(ctx, "student")
	if codeErr != nil || !IsStudentDisplayCode(studentCode) {
		studentCode = fmt.Sprintf("S-%04d", 1001+int(time.Now().Unix()%8900))
	}

	newUserID := generateUUIDv4()
	rawPhone := strings.TrimSpace(strVal(payload["phone"]))
	dbPhone := rawPhone
	if dbPhone == "" {
		dbPhone = "no-phone:" + studentCode
	}

	userPayload := map[string]any{
		"user_id":      newUserID,
		"display_code": studentCode,
		"full_name":    fullName,
		"role":         "student",
		"phone":        dbPhone,
		"is_active":    true,
	}
	if err := s.DoREST(ctx, http.MethodPost, "users", userPayload, "return=representation", nil); err != nil {
		lowerErr := strings.ToLower(err.Error())
		if strings.Contains(lowerErr, "phone") && (strings.Contains(lowerErr, "duplicate") || strings.Contains(lowerErr, "23505")) {
			// Check if an inactive student with this phone can be cleanly reactivated with their bound ID
			var existingPhoneRows []map[string]any
			_ = s.DoREST(ctx, http.MethodGet, "users?phone=eq."+url.QueryEscape(rawPhone)+"&select=user_id,role,display_code,is_active&limit=1", nil, "", &existingPhoneRows)
			if len(existingPhoneRows) > 0 && strVal(existingPhoneRows[0]["role"]) == "student" && !boolVal(existingPhoneRows[0]["is_active"], true) {
				newUserID = strVal(existingPhoneRows[0]["user_id"])
				if existingCode := strings.TrimSpace(strVal(existingPhoneRows[0]["display_code"])); IsStudentDisplayCode(existingCode) {
					studentCode = existingCode
				}
				reactivatePatch := map[string]any{
					"full_name":    fullName,
					"display_code": studentCode,
					"is_active":    true,
				}
				err = s.DoREST(ctx, http.MethodPatch, "users?user_id=eq."+url.QueryEscape(newUserID), reactivatePatch, "return=minimal", nil)
			} else {
				return "", "", fmt.Errorf("%w: Bu telefon raqamli foydalanuvchi allaqachon ro'yxatda bor. Boshqa raqam kiriting", ErrInvalidInput)
			}
		} else if strings.Contains(lowerErr, "display_code") || strings.Contains(lowerErr, "duplicate") {
			if retryCode, rErr := s.GenerateUniqueDisplayCode(ctx, "student"); rErr == nil && IsStudentDisplayCode(retryCode) {
				studentCode = retryCode
				userPayload["display_code"] = studentCode
				err = s.DoREST(ctx, http.MethodPost, "users", userPayload, "return=representation", nil)
			}
		}
		if err != nil {
			return "", "", fmt.Errorf("o'quvchini saqlab bo'lmadi: %w", err)
		}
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

	// New students default to Trial Period ("Sinov darsidagilar") and are NEVER marked as debtors initially
	isTrial := boolVal(payload["isTrial"], true)
	statusTag := "active"
	if isTrial {
		statusTag = "new_trial"
	}
	isPaid := true
	if !isTrial {
		isPaid = strVal(payload["pay"]) != "debt" && strVal(payload["finance"]) != "unpaid"
	}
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
		return "", "", fmt.Errorf("o'quvchini guruhga yozib bo'lmadi: %w", err)
	}

	s.WriteAuditLog(ctx, teacherUUID, meta, "student_created", "users", studentCode,
		fmt.Sprintf("Yangi o'quvchi qo'shildi: %s (%s)", fullName, studentCode), map[string]any{"studentId": studentCode})
	if s.hub != nil {
		s.hub.Broadcast("platform:sync", "*", map[string]any{"entity": "students", "action": "created", "studentUuid": newUserID, "studentId": studentCode})
	}
	return newUserID, studentCode, nil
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
		enrPatch["status_tag"] = ternaryStr(boolVal(v, false), "new_trial", "active")
	}
	if v, ok := patch["statusTag"]; ok && strings.TrimSpace(strVal(v)) != "" {
		st := strings.TrimSpace(strVal(v))
		if st == "trial_period" {
			st = "new_trial"
		}
		enrPatch["status_tag"] = st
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

	// Log keldi-ketdi event to student_attendance_events (004 schema)
	eventType := "entered"
	switch targetAtt {
	case "absent":
		eventType = "absent"
	case "late":
		eventType = "late"
	case "excused":
		eventType = "excused"
	}
	_ = s.DoREST(ctx, http.MethodPost, "student_attendance_events", map[string]any{
		"student_id":          stuUUID,
		"group_id":            groupUUID,
		"schedule_id":         schedID,
		"event_type":          eventType,
		"event_at":            nowStr,
		"source":              "teacher",
		"recorded_by_user_id": teacherUUID,
		"note":                nullIfEmpty(reason),
	}, "return=minimal", nil)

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
	// Record grade history (006 schema)
	_ = s.DoREST(ctx, http.MethodPost, "student_grade_history", map[string]any{
		"student_id":          stuUUID,
		"group_id":            groupUUID,
		"recorded_by_user_id": teacherUUID,
		"grade_kind":          "lesson_activity",
		"grade_1_5":           grade,
		"score_pct":           grade * 20,
		"source_table":        "lesson_student_records",
		"recorded_at":         nowStr,
	}, "return=minimal", nil)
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
	_ = s.DoREST(ctx, http.MethodGet, "groups?group_id=eq."+url.QueryEscape(groupUUID)+"&select=monthly_price_som,schedule_type,main_teacher_id,teacher_share_pct,branch_id&limit=1", nil, "", &grps)
	var grp map[string]any
	if len(grps) > 0 {
		grp = grps[0]
	}

	quota := int(numVal(enr["monthly_lessons_quota"], 12))
	if quota <= 0 {
		quota = ternaryInt(strVal(grp["schedule_type"]) == "daily_1h", 20, 12)
	}
	nextRem := int(numVal(payload["remainingPaidLessons"], float64(quota)))
	expectedAmount := numVal(payload["expectedAmount"], numVal(grp["monthly_price_som"], 500000))
	amount := numVal(payload["amount"], expectedAmount)
	discountPct := numVal(payload["discountPct"], 0)
	if discountPct <= 0 && expectedAmount > 0 && amount < expectedAmount {
		discountPct = float64(RoundFloat(((expectedAmount - amount) / expectedAmount) * 100))
	}
	todayIso := GetTashkentTimeMeta(time.Now()).TashkentDateIso
	billingMonth := FirstNonEmptyStr(strVal(payload["billingMonth"]), todayIso[:7])
	paidUntil := FirstNonEmptyStr(strVal(payload["paidUntil"]), time.Now().UTC().Add(30*24*time.Hour).Format("2006-01-02"))
	groupTeacherUUID := FirstNonEmptyStr(strVal(grp["main_teacher_id"]), teacherUUID)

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

	// Write ledger row to student_tuition_payments (005_finance_tables.sql exact columns)
	payBody := map[string]any{
		"student_id":          stuUUID,
		"group_id":            groupUUID,
		"teacher_id":          groupTeacherUUID,
		"billing_month":       billingMonth,
		"expected_amount_som": RoundFloat(expectedAmount),
		"discount_pct":        discountPct,
		"paid_amount_som":     RoundFloat(amount),
		"payment_method":      FirstNonEmptyStr(strVal(payload["method"]), "card"),
		"payment_status":      "paid",
		"coverage_start_date": todayIso,
		"coverage_end_date":   paidUntil,
		"receipt_note":        FirstNonEmptyStr(strVal(payload["note"]), "Oylik to'lov"),
		"recorded_by_user_id": teacherUUID,
		"recorded_by_role":    "main_teacher",
	}
	if enrID := strVal(enr["enrollment_id"]); enrID != "" {
		payBody["enrollment_id"] = enrID
	}
	if branchID := strVal(grp["branch_id"]); branchID != "" {
		payBody["branch_id"] = branchID
	}
	payErr := s.DoREST(ctx, http.MethodPost, "student_tuition_payments", payBody, "return=minimal", nil)
	if payErr != nil && !isMissingTableErr(payErr) {
		return "", payErr
	}

	// Recalculate & upsert teacher_monthly_payouts for (teacher_id, group_id, billing_month)
	sharePct := numVal(grp["teacher_share_pct"], 0)
	if sharePct <= 0 {
		var tRows []map[string]any
		_ = s.DoREST(ctx, http.MethodGet, "users?user_id=eq."+url.QueryEscape(groupTeacherUUID)+"&select=base_salary_share_pct&limit=1", nil, "", &tRows)
		if len(tRows) > 0 {
			sharePct = numVal(tRows[0]["base_salary_share_pct"], 50)
		} else {
			sharePct = 50
		}
	}
	var monthPayments []map[string]any
	if err := s.DoREST(ctx, http.MethodGet, fmt.Sprintf("student_tuition_payments?group_id=eq.%s&billing_month=eq.%s&select=paid_amount_som,payment_status",
		url.QueryEscape(groupUUID), url.QueryEscape(billingMonth)), nil, "", &monthPayments); err == nil {
		gross := 0.0
		refunded := 0.0
		payCount := 0
		for _, mp := range monthPayments {
			amt := numVal(mp["paid_amount_som"], 0)
			if strVal(mp["payment_status"]) == "refunded" {
				refunded += amt
			} else {
				gross += amt
				payCount++
			}
		}
		teacherAmt := ComputeTeacherPayoutAmount(gross, refunded, sharePct)
		var existingPayout []map[string]any
		_ = s.DoREST(ctx, http.MethodGet, fmt.Sprintf("teacher_monthly_payouts?teacher_id=eq.%s&group_id=eq.%s&billing_month=eq.%s&select=payout_id&limit=1",
			url.QueryEscape(groupTeacherUUID), url.QueryEscape(groupUUID), url.QueryEscape(billingMonth)), nil, "", &existingPayout)
		payoutPayload := map[string]any{
			"teacher_id":          groupTeacherUUID,
			"group_id":            groupUUID,
			"billing_month":       billingMonth,
			"applied_share_pct":   sharePct,
			"gross_collected_som": RoundFloat(gross),
			"refunded_som":        RoundFloat(refunded),
			"payments_count":      payCount,
			"teacher_amount_som":  teacherAmt,
			"updated_at":          time.Now().UTC().Format(time.RFC3339),
		}
		if branchID := strVal(grp["branch_id"]); branchID != "" {
			payoutPayload["branch_id"] = branchID
		}
		if len(existingPayout) > 0 {
			_ = s.DoREST(ctx, http.MethodPatch, "teacher_monthly_payouts?payout_id=eq."+url.QueryEscape(strVal(existingPayout[0]["payout_id"])), payoutPayload, "return=minimal", nil)
		} else {
			payoutPayload["status"] = "draft"
			_ = s.DoREST(ctx, http.MethodPost, "teacher_monthly_payouts", payoutPayload, "return=minimal", nil)
		}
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

func (s *Store) DeleteNotification(ctx context.Context, teacherUUID, notifID string) error {
	if !IsUUID(notifID) {
		return fmt.Errorf("%w: Bildirishnoma identifikatori noto'g'ri", ErrInvalidInput)
	}
	return s.DoREST(ctx, http.MethodDelete, fmt.Sprintf("teacher_notifications?notification_id=eq.%s&teacher_id=eq.%s",
		url.QueryEscape(notifID), url.QueryEscape(teacherUUID)), nil, "return=minimal", nil)
}

func (s *Store) ClearReadNotifications(ctx context.Context, teacherUUID string) error {
	return s.DoREST(ctx, http.MethodDelete, fmt.Sprintf("teacher_notifications?teacher_id=eq.%s&is_read=eq.true",
		url.QueryEscape(teacherUUID)), nil, "return=minimal", nil)
}

const libraryMetaMarker = "\n<!--BIS_LIB_META:"

func encodeLibraryDescriptionWithMeta(cleanDesc string, meta map[string]any) string {
	hasMeta := false
	for _, v := range meta {
		if v != nil && fmt.Sprintf("%v", v) != "" {
			hasMeta = true
			break
		}
	}
	if !hasMeta {
		return cleanDesc
	}
	b, err := json.Marshal(meta)
	if err != nil {
		return cleanDesc
	}
	return strings.TrimSpace(cleanDesc) + libraryMetaMarker + string(b) + "-->"
}

func decodeLibraryDescriptionAndMeta(raw string) (string, map[string]any) {
	idx := strings.Index(raw, libraryMetaMarker)
	if idx < 0 {
		return raw, map[string]any{}
	}
	cleanDesc := strings.TrimSpace(raw[:idx])
	tail := raw[idx+len(libraryMetaMarker):]
	endIdx := strings.LastIndex(tail, "-->")
	if endIdx > 0 {
		tail = tail[:endIdx]
	}
	var meta map[string]any
	if err := json.Unmarshal([]byte(tail), &meta); err != nil || meta == nil {
		return cleanDesc, map[string]any{}
	}
	return cleanDesc, meta
}

// Library Materials CRUD
func (s *Store) CreateLibraryMaterial(ctx context.Context, teacherUUID, authorName string, payload map[string]any) (map[string]any, error) {
	title := strings.TrimSpace(strVal(payload["title"]))
	if title == "" {
		return nil, fmt.Errorf("%w: Material nomini kiriting", ErrInvalidInput)
	}
	kind := FirstNonEmptyStr(strVal(payload["kind"]), "book")
	isPrimary := boolVal(payload["isPrimary"], boolVal(payload["isRecommended"], false))
	metaObj := map[string]any{}
	if fn := strings.TrimSpace(strVal(payload["fileName"])); fn != "" {
		metaObj["fileName"] = fn
	}
	if fs := strings.TrimSpace(strVal(payload["fileSize"])); fs != "" {
		metaObj["fileSize"] = fs
	}
	if vu := strings.TrimSpace(strVal(payload["videoUrl"])); vu != "" {
		metaObj["videoUrl"] = vu
	}
	if qq, ok := payload["quizQuestions"]; ok && qq != nil {
		metaObj["quizQuestions"] = qq
	}
	if subj := strings.TrimSpace(strVal(payload["subject"])); subj != "" {
		metaObj["subject"] = subj
	}
	if tl := int(numVal(payload["timeLimitMin"], 0)); tl > 0 {
		metaObj["timeLimitMin"] = tl
	}
	if ps := int(numVal(payload["passScorePct"], 0)); ps > 0 {
		metaObj["passScorePct"] = ps
	}
	if tm := strings.TrimSpace(strVal(payload["testMode"])); tm != "" {
		metaObj["testMode"] = tm
	}
	if ak, ok := payload["answerKey"]; ok && ak != nil {
		metaObj["answerKey"] = ak
	}
	if tq := int(numVal(payload["totalQuestions"], 0)); tq > 0 {
		metaObj["totalQuestions"] = tq
	}
	fullDesc := encodeLibraryDescriptionWithMeta(strings.TrimSpace(strVal(payload["desc"])), metaObj)

	var created []map[string]any
	err := s.DoREST(ctx, http.MethodPost, "library_materials", map[string]any{
		"kind":             kind,
		"source_type":      "teacher",
		"title":            title,
		"level_label":      FirstNonEmptyStr(strVal(payload["level"]), "Pre-Intermediate"),
		"author_user_id":   teacherUUID,
		"author_name":      FirstNonEmptyStr(authorName, "Ustoz"),
		"author_role":      "Ustoz tavsiyasi",
		"duration_label":   FirstNonEmptyStr(strVal(payload["duration"]), strVal(payload["pagesOrDuration"]), "PDF"),
		"pages_count":      int(numVal(payload["pagesCount"], 1)),
		"description_text": fullDesc,
		"cover_url":        nullIfEmpty(strVal(payload["cover"])),
		"file_url":         nullIfEmpty(FirstNonEmptyStr(strVal(payload["fileUrl"]), strVal(payload["videoUrl"]))),
		"is_recommended":   isPrimary,
	}, "return=representation", &created)
	if err != nil {
		if isMissingTableErr(err) {
			return nil, ErrMissingTable
		}
		return nil, err
	}
	if len(created) == 0 {
		return nil, fmt.Errorf("material saqlanmadi")
	}
	return created[0], nil
}

func (s *Store) SetLibraryMaterialPrimary(ctx context.Context, materialID string, isPrimary bool) error {
	err := s.DoREST(ctx, http.MethodPatch, "library_materials?material_id=eq."+url.QueryEscape(materialID), map[string]any{
		"is_recommended": isPrimary,
	}, "return=representation", nil)
	if err != nil && isMissingTableErr(err) {
		return ErrMissingTable
	}
	return err
}

func (s *Store) LikeLibraryMaterial(ctx context.Context, userUUID, materialID string) (int, bool, error) {
	var mats []map[string]any
	err := s.DoREST(ctx, http.MethodGet, "library_materials?material_id=eq."+url.QueryEscape(materialID)+"&select=likes_count&limit=1", nil, "", &mats)
	if err != nil {
		if isMissingTableErr(err) {
			return 0, false, ErrMissingTable
		}
		return 0, false, err
	}
	if len(mats) == 0 {
		return 0, false, ErrNotFound
	}
	currentCount := int(numVal(mats[0]["likes_count"], 0))

	// Instagram-style strict 1-like-per-user toggle backed by library_material_likes
	var existingLike []map[string]any
	likeCheckErr := s.DoREST(ctx, http.MethodGet,
		fmt.Sprintf("library_material_likes?material_id=eq.%s&user_id=eq.%s&select=material_id&limit=1",
			url.QueryEscape(materialID), url.QueryEscape(userUUID)),
		nil, "", &existingLike)

	likedByMe := true
	if likeCheckErr == nil {
		if len(existingLike) > 0 {
			// User already liked -> toggle OFF (unlike)
			likedByMe = false
			_ = s.DoREST(ctx, http.MethodDelete,
				fmt.Sprintf("library_material_likes?material_id=eq.%s&user_id=eq.%s",
					url.QueryEscape(materialID), url.QueryEscape(userUUID)),
				nil, "return=minimal", nil)
		} else {
			// User hasn't liked yet -> insert 1 like
			likedByMe = true
			_ = s.DoREST(ctx, http.MethodPost, "library_material_likes", map[string]any{
				"material_id": materialID,
				"user_id":     userUUID,
			}, "resolution=ignore-duplicates,return=minimal", nil)
		}
		var allMatLikes []map[string]any
		if cntErr := s.DoREST(ctx, http.MethodGet,
			"library_material_likes?material_id=eq."+url.QueryEscape(materialID)+"&select=user_id",
			nil, "", &allMatLikes); cntErr == nil {
			currentCount = len(allMatLikes)
		} else if likedByMe {
			currentCount++
		} else if currentCount > 0 {
			currentCount--
		}
	} else {
		currentCount++
	}

	if err := s.DoREST(ctx, http.MethodPatch, "library_materials?material_id=eq."+url.QueryEscape(materialID), map[string]any{
		"likes_count": currentCount,
	}, "return=representation", nil); err != nil {
		return 0, false, err
	}
	return currentCount, likedByMe, nil
}

func (s *Store) DeleteLibraryMaterial(ctx context.Context, materialID string) error {
	err := s.DoREST(ctx, http.MethodDelete, "library_materials?material_id=eq."+url.QueryEscape(materialID), nil, "return=minimal", nil)
	if err != nil && isMissingTableErr(err) {
		return ErrMissingTable
	}
	return err
}

// =============================================================================
// REAL-TIME CHAT (group_contextual_messages + direct_conversations/direct_messages +
// message_reactions + message_read_receipts + chat_user_settings + user_online_status)
// =============================================================================

func (s *Store) EnsureDirectConversation(ctx context.Context, userA, userB string) (string, error) {
	lowID, highID := CanonicalConversationPair(userA, userB)
	if !IsUUID(lowID) || !IsUUID(highID) {
		return "", fmt.Errorf("%w: Suhbatdosh UUID topilmadi", ErrInvalidInput)
	}
	var existing []map[string]any
	err := s.DoREST(ctx, http.MethodGet, fmt.Sprintf("direct_conversations?user_low_id=eq.%s&user_high_id=eq.%s&select=conversation_id&limit=1",
		url.QueryEscape(lowID), url.QueryEscape(highID)), nil, "", &existing)
	if err != nil {
		return "", err
	}
	nowStr := time.Now().UTC().Format(time.RFC3339)
	if len(existing) > 0 {
		convID := strVal(existing[0]["conversation_id"])
		_ = s.DoREST(ctx, http.MethodPatch, "direct_conversations?conversation_id=eq."+url.QueryEscape(convID), map[string]any{
			"last_message_at": nowStr,
		}, "return=minimal", nil)
		return convID, nil
	}
	var created []map[string]any
	if err := s.DoREST(ctx, http.MethodPost, "direct_conversations", map[string]any{
		"user_low_id":     lowID,
		"user_high_id":    highID,
		"last_message_at": nowStr,
	}, "return=representation", &created); err != nil {
		// Handle concurrent creation race gracefully by re-fetching
		var retry []map[string]any
		if rErr := s.DoREST(ctx, http.MethodGet, fmt.Sprintf("direct_conversations?user_low_id=eq.%s&user_high_id=eq.%s&select=conversation_id&limit=1",
			url.QueryEscape(lowID), url.QueryEscape(highID)), nil, "", &retry); rErr == nil && len(retry) > 0 {
			return strVal(retry[0]["conversation_id"]), nil
		}
		return "", err
	}
	if len(created) == 0 {
		return "", fmt.Errorf("suhbat yaratilmadi")
	}
	return strVal(created[0]["conversation_id"]), nil
}

func (s *Store) resolveChatPeerUUID(ctx context.Context, currentUserUUID, chatKey string) (peerUUID string, isSaved bool, err error) {
	trimmed := strings.TrimSpace(chatKey)
	if trimmed == "" || strings.EqualFold(trimmed, "saved") {
		return currentUserUUID, true, nil
	}
	if IsUUID(trimmed) {
		return trimmed, trimmed == currentUserUUID, nil
	}
	if stuUUID, sErr := s.ResolveStudentUUID(ctx, trimmed); sErr == nil && stuUUID != "" {
		return stuUUID, false, nil
	}
	var users []map[string]any
	if uErr := s.DoREST(ctx, http.MethodGet, "users?display_code=eq."+url.QueryEscape(trimmed)+"&select=user_id&limit=1", nil, "", &users); uErr == nil && len(users) > 0 {
		uid := strVal(users[0]["user_id"])
		return uid, uid == currentUserUUID, nil
	}
	return "", false, fmt.Errorf("%w: Chat foydalanuvchisi topilmadi (%s)", ErrNotFound, trimmed)
}

func enrichChatMediaFields(out map[string]any, msgType, mediaURL string, rawMeta any) {
	meta, _ := rawMeta.(map[string]any)
	if meta == nil {
		meta = map[string]any{}
	}
	t := strings.ToLower(strings.TrimSpace(msgType))
	switch t {
	case "photo", "image":
		out["isPhoto"] = true
		out["photoUrl"] = mediaURL
		out["photoRevealed"] = true
		if title := strVal(meta["photoTitle"]); title != "" {
			out["photoTitle"] = title
		}
	case "video":
		out["isVideo"] = true
		out["videoUrl"] = mediaURL
		if title := strVal(meta["videoTitle"]); title != "" {
			out["videoTitle"] = title
		}
	case "document", "file":
		out["isDoc"] = true
		out["docUrl"] = mediaURL
		out["docName"] = FirstNonEmptyStr(strVal(meta["docName"]), "Hujjat")
		out["docSize"] = FirstNonEmptyStr(strVal(meta["docSize"]), "Fayl")
	case "voice", "audio":
		out["isVoice"] = true
		out["voiceSrc"] = mediaURL
		out["voiceDur"] = FirstNonEmptyStr(strVal(meta["voiceDur"]), "0:03")
		out["voiceSeconds"] = int(numVal(meta["voiceSeconds"], 3))
	}
}

func (s *Store) SendChatMessage(ctx context.Context, teacherUUID, teacherName, teacherAvatar, chatKey string, payload map[string]any) (map[string]any, error) {
	text := strings.TrimSpace(strVal(payload["text"]))
	msgType := FirstNonEmptyStr(strVal(payload["type"]), "text")
	mediaURL := strings.TrimSpace(FirstNonEmptyStr(
		strVal(payload["mediaUrl"]),
		strVal(payload["photoUrl"]),
		strVal(payload["videoUrl"]),
		strVal(payload["docUrl"]),
		strVal(payload["voiceSrc"]),
	))
	replyToID := strings.TrimSpace(strVal(payload["replyToId"]))
	clientMsgID := strings.TrimSpace(strVal(payload["clientMsgId"]))
	if text == "" && mediaURL == "" {
		return nil, fmt.Errorf("%w: Xabar matnini kiriting", ErrInvalidInput)
	}

	mediaMeta := map[string]any{}
	if existingMeta, ok := payload["mediaMeta"].(map[string]any); ok {
		for k, v := range existingMeta {
			mediaMeta[k] = v
		}
	}
	if v := strings.TrimSpace(strVal(payload["docName"])); v != "" {
		mediaMeta["docName"] = v
	}
	if v := strings.TrimSpace(strVal(payload["docSize"])); v != "" {
		mediaMeta["docSize"] = v
	}
	if v := strings.TrimSpace(strVal(payload["photoTitle"])); v != "" {
		mediaMeta["photoTitle"] = v
	}
	if v := strings.TrimSpace(strVal(payload["videoTitle"])); v != "" {
		mediaMeta["videoTitle"] = v
	}
	if v := strings.TrimSpace(strVal(payload["voiceDur"])); v != "" {
		mediaMeta["voiceDur"] = v
	}
	if v := int(numVal(payload["voiceSeconds"], 0)); v > 0 {
		mediaMeta["voiceSeconds"] = v
	}

	// Determine if chatKey refers to a real group
	groupUUID, grpRow, grpErr := s.ResolveGroupUUID(ctx, chatKey)
	if grpErr == nil && groupUUID != "" {
		body := map[string]any{
			"group_id":       groupUUID,
			"sender_user_id": teacherUUID,
			"message_text":   text,
			"message_type":   msgType,
		}
		if mediaURL != "" {
			body["media_url"] = mediaURL
		}
		if IsUUID(replyToID) {
			body["reply_to_message_id"] = replyToID
		}
		if IsUUID(clientMsgID) {
			body["client_msg_id"] = clientMsgID
		}
		if len(mediaMeta) > 0 {
			body["media_meta"] = mediaMeta
		}

		var created []map[string]any
		err := s.DoREST(ctx, http.MethodPost, "group_contextual_messages", body, "return=representation", &created)
		if err != nil && isMissingColumnErr(err) {
			delete(body, "media_meta")
			err = s.DoREST(ctx, http.MethodPost, "group_contextual_messages", body, "return=representation", &created)
		}
		if err != nil {
			return nil, err
		}
		if len(created) == 0 {
			return nil, fmt.Errorf("xabar saqlanmadi")
		}
		row := created[0]
		ts := FirstNonEmptyStr(strVal(row["created_at"]), time.Now().UTC().Format(time.RFC3339))
		resolvedChatKey := FirstNonEmptyStr(strVal(grpRow["group_code"]), chatKey)
		outMsg := map[string]any{
			"id":          strVal(row["message_id"]),
			"dbTable":     "group_contextual_messages",
			"chatKey":     resolvedChatKey,
			"sender":      teacherName,
			"senderId":    teacherUUID,
			"role":        "O'qituvchi",
			"avatar":      teacherAvatar,
			"me":          true,
			"mine":        true,
			"text":        text,
			"type":        msgType,
			"mediaUrl":    mediaURL,
			"mediaMeta":   mediaMeta,
			"replyToId":   replyToID,
			"clientMsgId": clientMsgID,
			"time":        extractHHMM(ts),
			"sentAt":      ts,
			"status":      "sent",
			"reactions":   []any{},
		}
		enrichChatMediaFields(outMsg, msgType, mediaURL, mediaMeta)
		if s.hub != nil {
			s.hub.Broadcast("chat:message", resolvedChatKey, outMsg)
		}
		return outMsg, nil
	}

	// Otherwise persist to normalized direct_conversations + direct_messages (004 schema)
	peerUUID, isSaved, peerErr := s.resolveChatPeerUUID(ctx, teacherUUID, chatKey)
	if peerErr != nil {
		return nil, peerErr
	}
	convID, convErr := s.EnsureDirectConversation(ctx, teacherUUID, peerUUID)
	if convErr != nil {
		if isMissingTableErr(convErr) {
			return nil, ErrMissingTable
		}
		return nil, convErr
	}
	dmBody := map[string]any{
		"conversation_id": convID,
		"sender_user_id":  teacherUUID,
		"message_text":    text,
		"message_type":    msgType,
	}
	if mediaURL != "" {
		dmBody["media_url"] = mediaURL
	}
	if IsUUID(replyToID) {
		dmBody["reply_to_message_id"] = replyToID
	}
	if IsUUID(clientMsgID) {
		dmBody["client_msg_id"] = clientMsgID
	}
	if len(mediaMeta) > 0 {
		dmBody["media_meta"] = mediaMeta
	}
	var created []map[string]any
	err := s.DoREST(ctx, http.MethodPost, "direct_messages", dmBody, "return=representation", &created)
	if err != nil && isMissingColumnErr(err) {
		delete(dmBody, "media_meta")
		err = s.DoREST(ctx, http.MethodPost, "direct_messages", dmBody, "return=representation", &created)
	}
	if err != nil {
		if isMissingTableErr(err) {
			return nil, ErrMissingTable
		}
		return nil, err
	}
	if len(created) == 0 {
		return nil, fmt.Errorf("shaxsiy xabar saqlanmadi")
	}
	row := created[0]
	msgID := strVal(row["message_id"])
	ts := FirstNonEmptyStr(strVal(row["created_at"]), time.Now().UTC().Format(time.RFC3339))

	// Compute initial delivery status (read for saved, delivered if peer is currently online, else sent)
	initialStatus := "sent"
	if isSaved {
		initialStatus = "read"
	} else if s.hub != nil && s.hub.IsUserOnline(peerUUID) {
		initialStatus = "delivered"
		_ = s.DoREST(ctx, http.MethodPost, "message_read_receipts", map[string]any{
			"direct_message_id": msgID,
			"user_id":           peerUUID,
			"delivered_at":      time.Now().UTC().Format(time.RFC3339),
		}, "return=minimal", nil)
	}

	outMsg := map[string]any{
		"id":             msgID,
		"conversationId": convID,
		"dbTable":        "direct_messages",
		"chatKey":        chatKey,
		"sender":         teacherName,
		"senderId":       teacherUUID,
		"role":           "O'qituvchi",
		"avatar":         teacherAvatar,
		"me":             true,
		"mine":           true,
		"text":           text,
		"type":           msgType,
		"mediaUrl":       mediaURL,
		"mediaMeta":      mediaMeta,
		"replyToId":      replyToID,
		"clientMsgId":    clientMsgID,
		"time":           extractHHMM(ts),
		"sentAt":         ts,
		"status":         initialStatus,
		"reactions":      []any{},
	}
	enrichChatMediaFields(outMsg, msgType, mediaURL, mediaMeta)
	if s.hub != nil {
		s.hub.Broadcast("chat:message", chatKey, outMsg)
	}
	return outMsg, nil
}

func (s *Store) ToggleMessageReaction(ctx context.Context, userUUID, userName, userAvatar, chatKey, msgID, reactionVal, reactionKind string) (bool, error) {
	val := strings.TrimSpace(reactionVal)
	if val == "" || !IsUUID(msgID) {
		return false, fmt.Errorf("%w: Reaksiya yoki xabar ID noto'g'ri", ErrInvalidInput)
	}
	kind := FirstNonEmptyStr(reactionKind, "emoji")
	msgCol := "direct_message_id"
	if _, _, err := s.ResolveGroupUUID(ctx, chatKey); err == nil {
		msgCol = "group_message_id"
	}

	// Fetch ALL existing reactions by this user on this message (Telegram single-reaction semantics)
	var existing []map[string]any
	q := fmt.Sprintf("message_reactions?%s=eq.%s&user_id=eq.%s&select=reaction_id,reaction_value",
		msgCol, url.QueryEscape(msgID), url.QueryEscape(userUUID))
	if err := s.DoREST(ctx, http.MethodGet, q, nil, "", &existing); err != nil {
		if isMissingTableErr(err) {
			return false, ErrMissingTable
		}
		return false, err
	}

	sameClicked := false
	previousEmoji := ""
	for _, row := range existing {
		prevVal := strings.TrimSpace(strVal(row["reaction_value"]))
		if prevVal == val {
			sameClicked = true
		} else if previousEmoji == "" && prevVal != "" {
			previousEmoji = prevVal
		}
	}

	// Always remove any previous reaction(s) from this user on this message first
	if len(existing) > 0 {
		delQ := fmt.Sprintf("message_reactions?%s=eq.%s&user_id=eq.%s",
			msgCol, url.QueryEscape(msgID), url.QueryEscape(userUUID))
		if err := s.DoREST(ctx, http.MethodDelete, delQ, nil, "return=minimal", nil); err != nil {
			return false, err
		}
	}

	added := false
	if sameClicked {
		// Clicking the exact same reaction toggles it OFF
		added = false
		previousEmoji = val
	} else {
		// Selecting a new reaction replaces any previous one
		body := map[string]any{
			msgCol:           msgID,
			"user_id":        userUUID,
			"reaction_kind":  kind,
			"reaction_value": val,
		}
		if err := s.DoREST(ctx, http.MethodPost, "message_reactions", body, "return=minimal", nil); err != nil {
			return false, err
		}
		added = true
	}

	if s.hub != nil {
		s.hub.Broadcast("chat:reaction", chatKey, map[string]any{
			"chatKey":       chatKey,
			"messageId":     msgID,
			"emoji":         val,
			"previousEmoji": previousEmoji,
			"kind":          kind,
			"added":         added,
			"user": map[string]any{
				"id":     userUUID,
				"name":   userName,
				"avatar": userAvatar,
			},
		})
	}
	return added, nil
}

func (s *Store) MarkChatMessagesRead(ctx context.Context, userUUID, chatKey string, msgIDs []string) (int, error) {
	if !IsUUID(userUUID) {
		return 0, ErrUnauthorized
	}
	isGroup := false
	if _, _, err := s.ResolveGroupUUID(ctx, chatKey); err == nil {
		isGroup = true
	}
	msgCol := "direct_message_id"
	if isGroup {
		msgCol = "group_message_id"
	}
	nowStr := time.Now().UTC().Format(time.RFC3339)
	marked := make([]string, 0, len(msgIDs))
	for _, rawID := range msgIDs {
		mid := strings.TrimSpace(rawID)
		if !IsUUID(mid) {
			continue
		}
		var existing []map[string]any
		q := fmt.Sprintf("message_read_receipts?%s=eq.%s&user_id=eq.%s&select=receipt_id,read_at&limit=1",
			msgCol, url.QueryEscape(mid), url.QueryEscape(userUUID))
		if err := s.DoREST(ctx, http.MethodGet, q, nil, "", &existing); err != nil {
			if isMissingTableErr(err) {
				return 0, ErrMissingTable
			}
			continue
		}
		if len(existing) > 0 {
			if strVal(existing[0]["read_at"]) != "" {
				continue
			}
			_ = s.DoREST(ctx, http.MethodPatch, "message_read_receipts?receipt_id=eq."+url.QueryEscape(strVal(existing[0]["receipt_id"])), map[string]any{
				"read_at": nowStr,
			}, "return=minimal", nil)
			marked = append(marked, mid)
		} else {
			if err := s.DoREST(ctx, http.MethodPost, "message_read_receipts", map[string]any{
				msgCol:         mid,
				"user_id":      userUUID,
				"delivered_at": nowStr,
				"read_at":      nowStr,
			}, "return=minimal", nil); err == nil {
				marked = append(marked, mid)
			}
		}
	}

	// Best-effort update chat_user_settings.last_read_at
	_ = s.UpdateChatSettings(ctx, userUUID, chatKey, map[string]any{"lastReadAt": nowStr})

	if len(marked) > 0 && s.hub != nil {
		s.hub.Broadcast("chat:read", chatKey, map[string]any{
			"chatKey":    chatKey,
			"readerId":   userUUID,
			"messageIds": marked,
			"readAt":     nowStr,
		})
	}
	return len(marked), nil
}

func (s *Store) UpdateChatSettings(ctx context.Context, userUUID, chatKey string, payload map[string]any) error {
	if !IsUUID(userUUID) || strings.TrimSpace(chatKey) == "" {
		return ErrInvalidInput
	}
	nowStr := time.Now().UTC().Format(time.RFC3339)
	var existing []map[string]any
	q := fmt.Sprintf("chat_user_settings?user_id=eq.%s&chat_key=eq.%s&select=user_id&limit=1",
		url.QueryEscape(userUUID), url.QueryEscape(chatKey))
	if err := s.DoREST(ctx, http.MethodGet, q, nil, "", &existing); err != nil {
		if isMissingTableErr(err) {
			return nil
		}
		return err
	}
	patch := map[string]any{"updated_at": nowStr}
	if v, ok := payload["isPinned"]; ok {
		patch["is_pinned"] = boolVal(v, false)
	}
	if v, ok := payload["isMuted"]; ok {
		patch["is_muted"] = boolVal(v, false)
	}
	if v, ok := payload["isArchived"]; ok {
		patch["is_archived"] = boolVal(v, false)
	}
	if v, ok := payload["chatTheme"]; ok {
		patch["chat_theme"] = strVal(v)
	}
	if v, ok := payload["lastReadAt"]; ok {
		patch["last_read_at"] = strVal(v)
	}
	if len(existing) > 0 {
		return s.DoREST(ctx, http.MethodPatch, fmt.Sprintf("chat_user_settings?user_id=eq.%s&chat_key=eq.%s",
			url.QueryEscape(userUUID), url.QueryEscape(chatKey)), patch, "return=minimal", nil)
	}
	patch["user_id"] = userUUID
	patch["chat_key"] = chatKey
	return s.DoREST(ctx, http.MethodPost, "chat_user_settings", patch, "return=minimal", nil)
}

func (s *Store) UpdateUserPresence(ctx context.Context, userUUID string, isOnline bool, activeConns int, appMode string) error {
	if !IsUUID(userUUID) {
		return nil
	}
	nowStr := time.Now().UTC().Format(time.RFC3339)
	body := map[string]any{
		"user_id":            userUUID,
		"is_online":          isOnline,
		"active_connections": activeConns,
		"current_app_mode":   FirstNonEmptyStr(appMode, "web_desktop"),
		"last_seen_at":       nowStr,
		"updated_at":         nowStr,
	}
	return s.DoREST(ctx, http.MethodPost, "user_online_status?on_conflict=user_id", body, "resolution=merge-duplicates,return=minimal", nil)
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
	nowStr := time.Now().UTC().Format(time.RFC3339)
	err := s.DoREST(ctx, http.MethodPatch, table+"?message_id=eq."+url.QueryEscape(msgID), map[string]any{
		"is_deleted": true,
		"deleted_at": nowStr,
	}, "return=minimal", nil)
	if err != nil && isMissingColumnErr(err) {
		err = s.DoREST(ctx, http.MethodDelete, table+"?message_id=eq."+url.QueryEscape(msgID), nil, "return=minimal", nil)
	}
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
