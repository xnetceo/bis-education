package platform

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"math"
	"regexp"
	"strconv"
	"strings"
	"time"

	"golang.org/x/crypto/bcrypt"
)

// TashkentTimeMeta provides authoritative Asia/Tashkent (UTC+5) timestamps.
type TashkentTimeMeta struct {
	ServerTimeMs    int64  `json:"serverTimeMs"`
	TashkentDateIso string `json:"tashkentDateIso"`
	TashkentTimeStr string `json:"tashkentTimeStr"`
	WeekdayUz       string `json:"weekdayUz"`
	WeekdayNum      int    `json:"weekdayNum"` // 0=Sunday, 1=Monday..6=Saturday
	Timezone        string `json:"timezone"`
}

var uzWeekdays = []string{
	"Yakshanba",
	"Dushanba",
	"Seshanba",
	"Chorshanba",
	"Payshanba",
	"Juma",
	"Shanba",
}

var uzMonthsShort = []string{
	"Yan", "Fev", "Mar", "Apr", "May", "Iyn",
	"Iyl", "Avg", "Sen", "Okt", "Noy", "Dek",
}

var uzMonthsFull = []string{
	"Yanvar", "Fevral", "Mart", "Aprel", "May", "Iyun",
	"Iyul", "Avgust", "Sentabr", "Oktabr", "Noyabr", "Dekabr",
}

var uuidRegex = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

func IsUUID(s string) bool {
	return uuidRegex.MatchString(strings.TrimSpace(s))
}

func SHA256Hex(s string) string {
	sum := sha256.Sum256([]byte(s))
	return hex.EncodeToString(sum[:])
}

func HashPasswordBcrypt(plain string) (string, error) {
	b, err := bcrypt.GenerateFromPassword([]byte(plain), bcrypt.DefaultCost)
	if err != nil {
		return "", err
	}
	return string(b), nil
}

func VerifyPasswordHash(storedHash, plain string) (matched bool, needsRehash bool) {
	stored := strings.TrimSpace(storedHash)
	if stored == "" || plain == "" {
		return false, false
	}
	if strings.HasPrefix(stored, "$2a$") || strings.HasPrefix(stored, "$2b$") || strings.HasPrefix(stored, "$2y$") {
		return bcrypt.CompareHashAndPassword([]byte(stored), []byte(plain)) == nil, false
	}
	// Legacy plaintext password stored before bcrypt migration
	if stored == plain {
		return true, true
	}
	return false, false
}

// GetTashkentTimeMeta computes UTC+5 (Asia/Tashkent, no DST) metadata.
func GetTashkentTimeMeta(now time.Time) TashkentTimeMeta {
	utcMs := now.UTC().UnixMilli()
	t := now.UTC().Add(5 * time.Hour)
	wd := int(t.Weekday())
	return TashkentTimeMeta{
		ServerTimeMs:    utcMs,
		TashkentDateIso: t.Format("2006-01-02"),
		TashkentTimeStr: t.Format("15:04:05"),
		WeekdayUz:       uzWeekdays[wd],
		WeekdayNum:      wd,
		Timezone:        "Asia/Tashkent",
	}
}

// ParseLessonTimeRange parses inputs like "09:00", "09:00:00", or "09:00 – 10:30"
// into DB TIME ("09:00:00"), display start ("09:00"), end time ("10:30:00"), and durationMin (90).
func ParseLessonTimeRange(raw string, defaultDurationMin int) (startDB string, startHHMM string, endDB string, durationMin int) {
	if defaultDurationMin <= 0 {
		defaultDurationMin = 90
	}
	re := regexp.MustCompile(`(\d{1,2}):(\d{2})`)
	matches := re.FindAllStringSubmatch(strings.TrimSpace(raw), 2)
	if len(matches) == 0 {
		return "14:00:00", "14:00", "15:30:00", defaultDurationMin
	}
	sh, _ := strconv.Atoi(matches[0][1])
	sm, _ := strconv.Atoi(matches[0][2])
	if sh < 0 || sh > 23 {
		sh = 14
	}
	if sm < 0 || sm > 59 {
		sm = 0
	}
	startMin := sh*60 + sm
	dur := defaultDurationMin
	if len(matches) >= 2 {
		eh, _ := strconv.Atoi(matches[1][1])
		em, _ := strconv.Atoi(matches[1][2])
		if eh >= 0 && eh <= 23 && em >= 0 && em <= 59 {
			endMin := eh*60 + em
			if endMin > startMin && endMin-startMin <= 360 {
				dur = endMin - startMin
			}
		}
	}
	endMinTotal := (startMin + dur) % (24 * 60)
	eh := endMinTotal / 60
	em := endMinTotal % 60
	startHHMM = fmt.Sprintf("%02d:%02d", sh, sm)
	startDB = fmt.Sprintf("%02d:%02d:00", sh, sm)
	endDB = fmt.Sprintf("%02d:%02d:00", eh, em)
	return startDB, startHHMM, endDB, dur
}

// FormatTimeRangeDisplay returns "09:00 – 10:30" from DB lesson_start_time + lesson_duration_min.
func FormatTimeRangeDisplay(startDB string, durationMin int) (displayRange string, startHHMM string, sortMin int) {
	if durationMin <= 0 {
		durationMin = 90
	}
	_, hhmm, endDB, _ := ParseLessonTimeRange(startDB, durationMin)
	parts := strings.Split(hhmm, ":")
	h, _ := strconv.Atoi(parts[0])
	m, _ := strconv.Atoi(parts[1])
	sortMin = h*60 + m
	endHHMM := endDB
	if len(endHHMM) >= 5 {
		endHHMM = endHHMM[:5]
	}
	return fmt.Sprintf("%s – %s", hhmm, endHHMM), hhmm, sortMin
}

// ScheduleInfo describes normalized schedule fields matching live Supabase schedule_type ENUM.
type ScheduleInfo struct {
	DBEnum   string
	DaysUz   string
	DaysList []string
	Sched    string // Toq | Juft | Har kuni
	Cat      string // odd | even | every
}

// MapScheduleInputToDB maps UI inputs ("odd", "even", "every", "Toq", "Juft", "odd_days_1_5h", etc.)
// to exact live Supabase PostgreSQL schedule_type ENUM values:
//   - odd_days_1_5h
//   - even_days_1_5h
//   - daily_1h
func MapScheduleInputToDB(raw string, customDays []string) ScheduleInfo {
	low := strings.ToLower(strings.TrimSpace(raw))
	if len(customDays) > 0 {
		joined := strings.Join(customDays, " – ")
		if len(customDays) >= 5 {
			return ScheduleInfo{DBEnum: "daily_1h", DaysUz: joined, DaysList: customDays, Sched: "Har kuni", Cat: "every"}
		}
		evenHits := 0
		oddHits := 0
		for _, d := range customDays {
			dl := strings.ToLower(strings.TrimSpace(d))
			switch {
			case dl == "seshanba" || dl == "sesh" || dl == "payshanba" || dl == "pay" || dl == "shanba" || dl == "shan":
				evenHits++
			case dl == "dushanba" || dl == "dush" || dl == "chorshanba" || dl == "chor" || dl == "juma" || dl == "jum":
				oddHits++
			}
		}
		if evenHits > 0 && oddHits == 0 {
			return ScheduleInfo{DBEnum: "even_days_1_5h", DaysUz: joined, DaysList: customDays, Sched: "Juft", Cat: "even"}
		}
		if oddHits > 0 && evenHits == 0 {
			return ScheduleInfo{DBEnum: "odd_days_1_5h", DaysUz: joined, DaysList: customDays, Sched: "Toq", Cat: "odd"}
		}
		if evenHits > oddHits {
			return ScheduleInfo{DBEnum: "even_days_1_5h", DaysUz: joined, DaysList: customDays, Sched: "Juft", Cat: "even"}
		}
		return ScheduleInfo{DBEnum: "odd_days_1_5h", DaysUz: joined, DaysList: customDays, Sched: "Toq", Cat: "odd"}
	}

	switch {
	case strings.Contains(low, "even") || strings.Contains(low, "tue") || strings.Contains(low, "juft") || strings.Contains(low, "sesh"):
		return ScheduleInfo{
			DBEnum:   "even_days_1_5h",
			DaysUz:   "Seshanba – Payshanba – Shanba",
			DaysList: []string{"Seshanba", "Payshanba", "Shanba"},
			Sched:    "Juft",
			Cat:      "even",
		}
	case strings.Contains(low, "daily") || strings.Contains(low, "every") || strings.Contains(low, "har"):
		return ScheduleInfo{
			DBEnum:   "daily_1h",
			DaysUz:   "Har kuni (Dush–Shan)",
			DaysList: []string{"Dushanba", "Seshanba", "Chorshanba", "Payshanba", "Juma", "Shanba"},
			Sched:    "Har kuni",
			Cat:      "every",
		}
	default:
		return ScheduleInfo{
			DBEnum:   "odd_days_1_5h",
			DaysUz:   "Dushanba – Chorshanba – Juma",
			DaysList: []string{"Dushanba", "Chorshanba", "Juma"},
			Sched:    "Toq",
			Cat:      "odd",
		}
	}
}

// IsGroupScheduledOnWeekday checks if a group has class on the given Tashkent weekday (0=Sun..6=Sat).
func IsGroupScheduledOnWeekday(scheduleType string, customDays []string, weekdayNum int) bool {
	if weekdayNum == 0 {
		// Sunday: only scheduled if explicitly listed in customDays
		for _, d := range customDays {
			if strings.EqualFold(strings.TrimSpace(d), "Yakshanba") {
				return true
			}
		}
		return false
	}
	if len(customDays) > 0 {
		todayName := uzWeekdays[weekdayNum]
		for _, d := range customDays {
			if strings.EqualFold(strings.TrimSpace(d), todayName) {
				return true
			}
		}
		return false
	}
	info := MapScheduleInputToDB(scheduleType, nil)
	switch info.Cat {
	case "every":
		return weekdayNum >= 1 && weekdayNum <= 6
	case "even":
		return weekdayNum == 2 || weekdayNum == 4 || weekdayNum == 6
	default:
		return weekdayNum == 1 || weekdayNum == 3 || weekdayNum == 5
	}
}

// MapLevelInputToDB maps UI level labels to live Supabase PostgreSQL ENUM values.
func MapLevelInputToDB(raw string) (dbEnum string, displayLabel string) {
	low := strings.ToLower(strings.TrimSpace(raw))
	switch {
	case strings.Contains(low, "a1") || strings.Contains(low, "beginner") || strings.Contains(low, "kids"):
		return "A1_beginner", "Beginner"
	case strings.Contains(low, "a2") || strings.Contains(low, "elementary"):
		return "A2_elementary", "Elementary"
	case strings.Contains(low, "pre") || low == "b1" || low == "b1_pre_intermediate":
		return "B1_pre_intermediate", "Pre-Intermediate"
	case strings.Contains(low, "upper") || strings.Contains(low, "b2") || strings.Contains(low, "c1"):
		return "B2_upper_intermediate", "Upper-Intermediate"
	case strings.Contains(low, "b1_plus") || strings.Contains(low, "intermediate"):
		return "B1_plus_intermediate", "Intermediate"
	case strings.Contains(low, "ielts_foundation") || strings.Contains(low, "foundation"):
		return "IELTS_band_7_plus", "IELTS Foundation"
	case strings.Contains(low, "ielts"):
		return "IELTS_band_7_plus", "IELTS"
	default:
		return "B1_pre_intermediate", "Pre-Intermediate"
	}
}

// MapLevelDBToDisplay turns a DB level ENUM into a clean UI display label.
func MapLevelDBToDisplay(dbVal string) string {
	_, label := MapLevelInputToDB(dbVal)
	return label
}

// NormalizeAttendanceForDB converts UI attendance tokens to live Supabase ENUM values.
func NormalizeAttendanceForDB(raw string) string {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "absent", "kelmadi":
		return "absent"
	case "late", "kechikdi":
		return "late"
	case "excused", "excused_support", "sababli":
		return "excused_support"
	default:
		return "present"
	}
}

// NormalizeAttendanceForUI converts DB attendance ENUM back to UI tokens.
func NormalizeAttendanceForUI(dbVal string) string {
	switch strings.ToLower(strings.TrimSpace(dbVal)) {
	case "absent":
		return "absent"
	case "late":
		return "late"
	case "excused_support", "excused":
		return "excused"
	case "present":
		return "present"
	default:
		return "unmarked"
	}
}

// FormatFullDisplayDateUz formats "2026-10-05" -> "5-Okt, 2026".
func FormatFullDisplayDateUz(iso string) string {
	if len(iso) < 10 {
		return "—"
	}
	t, err := time.Parse("2006-01-02", iso[:10])
	if err != nil {
		return iso
	}
	return fmt.Sprintf("%d-%s, %d", t.Day(), uzMonthsShort[int(t.Month())-1], t.Year())
}

// FormatParentDisplayName formats parent contact display label.
func FormatParentDisplayName(fatherName, motherName, primaryRel string) string {
	rel := strings.ToLower(strings.TrimSpace(primaryRel))
	father := strings.TrimSpace(fatherName)
	mother := strings.TrimSpace(motherName)
	if rel == "mother" && mother != "" {
		return mother + " (Onasi)"
	}
	if rel == "father" && father != "" {
		return father + " (Otasi)"
	}
	if rel == "guardian" {
		g := father
		if g == "" {
			g = mother
		}
		if g != "" {
			return g + " (Vasiy)"
		}
	}
	if father != "" {
		return father + " (Otasi)"
	}
	if mother != "" {
		return mother + " (Onasi)"
	}
	return ""
}

// UnmarkedAttendanceSummary summarizes students whose attendance has not yet been marked for today's lesson.
type UnmarkedAttendanceSummary struct {
	UnmarkedCount int      `json:"unmarkedCount"`
	UnmarkedNames []string `json:"unmarkedNames"`
	TotalStudents int      `json:"totalStudents"`
	MarkedCount   int      `json:"markedCount"`
	ReminderText  string   `json:"reminderText,omitempty"`
}

// BuildUnmarkedSummary creates an attendance reminder payload when students remain unmarked.
func BuildUnmarkedSummary(totalStudents int, unmarkedNames []string) UnmarkedAttendanceSummary {
	unmarkedCount := len(unmarkedNames)
	markedCount := totalStudents - unmarkedCount
	if markedCount < 0 {
		markedCount = 0
	}
	reminder := ""
	if unmarkedCount > 0 {
		preview := unmarkedNames
		suffix := ""
		if len(preview) > 3 {
			preview = preview[:3]
			suffix = fmt.Sprintf(" va yana %d nafar", unmarkedCount-3)
		}
		reminder = fmt.Sprintf("Eslatma: %d ta o'quvchining davomati hali belgilanmagan (%s%s).", unmarkedCount, strings.Join(preview, ", "), suffix)
	}
	return UnmarkedAttendanceSummary{
		UnmarkedCount: unmarkedCount,
		UnmarkedNames: unmarkedNames,
		TotalStudents: totalStudents,
		MarkedCount:   markedCount,
		ReminderText:  reminder,
	}
}

func RoundFloat(v float64) int {
	return int(math.Round(v))
}

func FirstNonEmptyStr(vals ...string) string {
	for _, v := range vals {
		if strings.TrimSpace(v) != "" {
			return strings.TrimSpace(v)
		}
	}
	return ""
}

// CanonicalConversationPair sorts two user UUIDs deterministically (user_low_id <= user_high_id)
// to match direct_conversations' UNIQUE(user_low_id, user_high_id) and CHECK constraint.
func CanonicalConversationPair(userA, userB string) (lowID string, highID string) {
	a := strings.TrimSpace(userA)
	b := strings.TrimSpace(userB)
	if b == "" {
		return a, a
	}
	if a == "" {
		return b, b
	}
	if a <= b {
		return a, b
	}
	return b, a
}

// ComputeTeacherPayoutAmount computes teacher's net payout in som from gross collected minus refunds
// using the applied share percentage (clamped to [0, 100]).
func ComputeTeacherPayoutAmount(grossSom, refundedSom, sharePct float64) int {
	net := grossSom - refundedSom
	if net < 0 {
		net = 0
	}
	pct := sharePct
	if pct < 0 {
		pct = 0
	}
	if pct > 100 {
		pct = 100
	}
	return RoundFloat(net * pct / 100.0)
}

// ComputeMessageDeliveryStatus derives Telegram-style message status ("sent" | "delivered" | "read")
// from read receipt rows belonging to non-sender participants (or "read" for self/saved notes).
func ComputeMessageDeliveryStatus(senderUUID string, isSavedChat bool, receipts []map[string]any) string {
	if isSavedChat {
		return "read"
	}
	hasDelivered := false
	for _, rec := range receipts {
		uid := strings.TrimSpace(fmt.Sprint(rec["user_id"]))
		if uid == "" || uid == "<nil>" || uid == senderUUID {
			continue
		}
		if rAt, ok := rec["read_at"].(string); ok && strings.TrimSpace(rAt) != "" {
			return "read"
		}
		if dAt, ok := rec["delivered_at"].(string); ok && strings.TrimSpace(dAt) != "" {
			hasDelivered = true
		}
	}
	if hasDelivered {
		return "delivered"
	}
	return "sent"
}

// DetectCardNetwork infers the Uzbekistan/international card brand from the 16-digit PAN prefix.
func DetectCardNetwork(cardNumber string) string {
	digits := digitsOnly(cardNumber)
	if len(digits) < 4 {
		return "PAYROLL"
	}
	switch {
	case strings.HasPrefix(digits, "8600"), strings.HasPrefix(digits, "5614"):
		return "UZCARD"
	case strings.HasPrefix(digits, "9860"):
		return "HUMO"
	case strings.HasPrefix(digits, "4"):
		return "VISA"
	case strings.HasPrefix(digits, "51"), strings.HasPrefix(digits, "52"),
		strings.HasPrefix(digits, "53"), strings.HasPrefix(digits, "54"),
		strings.HasPrefix(digits, "55"), strings.HasPrefix(digits, "22"):
		return "MASTERCARD"
	case strings.HasPrefix(digits, "62"):
		return "UNIONPAY"
	default:
		return "PAYROLL"
	}
}

const PlanMetaPrefix = "__plan__:"

// LessonPlanMeta holds structured pre-planned / extra lesson metadata stored inside group_lesson_schedule.merged_unit_codes or curriculum_units.ai_prompt_context.
type LessonPlanMeta struct {
	UnitCode   string `json:"unitCode,omitempty"`
	Topic      string `json:"topic,omitempty"`
	BookTitle  string `json:"bookTitle,omitempty"`
	PagesRange string `json:"pagesRange,omitempty"`
	VocabCount int    `json:"vocabCount,omitempty"`
	Homework   string `json:"homework,omitempty"`
	LessonTime string `json:"lessonTime,omitempty"`
	Notes      string `json:"notes,omitempty"`
	IsExtra    bool   `json:"isExtra,omitempty"`
}

// EncodeLessonPlanContext serializes structured lesson plan details into a compact JSON string.
func EncodeLessonPlanContext(meta LessonPlanMeta) string {
	meta.UnitCode = strings.TrimSpace(meta.UnitCode)
	meta.Topic = strings.TrimSpace(meta.Topic)
	meta.BookTitle = strings.TrimSpace(meta.BookTitle)
	meta.PagesRange = strings.TrimSpace(meta.PagesRange)
	meta.Homework = strings.TrimSpace(meta.Homework)
	meta.LessonTime = strings.TrimSpace(meta.LessonTime)
	meta.Notes = strings.TrimSpace(meta.Notes)
	if meta.VocabCount < 0 {
		meta.VocabCount = 0
	}
	b, err := json.Marshal(meta)
	if err != nil {
		return meta.Topic
	}
	return string(b)
}

// DecodeLessonPlanContext parses either JSON LessonPlanMeta or legacy plain-text ai_prompt_context.
func DecodeLessonPlanContext(raw string) LessonPlanMeta {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return LessonPlanMeta{}
	}
	trimmed = strings.TrimPrefix(trimmed, PlanMetaPrefix)
	if strings.HasPrefix(trimmed, "{") && strings.HasSuffix(trimmed, "}") {
		var meta LessonPlanMeta
		if err := json.Unmarshal([]byte(trimmed), &meta); err == nil {
			return meta
		}
	}
	return LessonPlanMeta{Topic: trimmed}
}

// ExtractPlanMetaFromMergedCodes extracts encoded LessonPlanMeta from group_lesson_schedule.merged_unit_codes.
func ExtractPlanMetaFromMergedCodes(codes []string) (LessonPlanMeta, bool) {
	for _, c := range codes {
		if strings.HasPrefix(c, PlanMetaPrefix) {
			return DecodeLessonPlanContext(c), true
		}
	}
	return LessonPlanMeta{}, false
}

// StripPlanMetaFromMergedCodes removes internal __plan__:* entries so only human-readable unit codes remain.
func StripPlanMetaFromMergedCodes(codes []string) []string {
	out := make([]string, 0, len(codes))
	for _, c := range codes {
		trimmed := strings.TrimSpace(c)
		if trimmed == "" || strings.HasPrefix(trimmed, PlanMetaPrefix) {
			continue
		}
		out = append(out, trimmed)
	}
	return out
}

// IsStudentDisplayCode returns true when a display_code belongs strictly to the Student namespace (S-xxxx).
func IsStudentDisplayCode(code string) bool {
	upper := strings.ToUpper(strings.TrimSpace(code))
	return strings.HasPrefix(upper, "S-") && len(upper) >= 4
}

// NextRoleDisplayCode allocates the next guaranteed unique, strictly non-overlapping display_code per role:
//   - student:         S-1001, S-1002, ...
//   - main_teacher:    202601, 202602, 202603, ...
//   - support_teacher: SP-202601, SP-202602, ...
//   - reception:       RC-202601, RC-202602, ...
//   - admin/director:  AD-202601, AD-202602, ...
func NextRoleDisplayCode(role string, existingCodes []string, existingRoleCount int) string {
	used := make(map[string]bool, len(existingCodes))
	for _, raw := range existingCodes {
		c := strings.ToUpper(strings.TrimSpace(raw))
		if c != "" {
			used[c] = true
		}
	}

	normRole := strings.ToLower(strings.TrimSpace(role))
	switch normRole {
	case "student":
		maxNum := 1000
		if existingRoleCount > 0 && 1000+existingRoleCount > maxNum {
			maxNum = 1000 + existingRoleCount
		}
		for _, raw := range existingCodes {
			c := strings.ToUpper(strings.TrimSpace(raw))
			if strings.HasPrefix(c, "S-") {
				if n, err := strconv.Atoi(strings.TrimPrefix(c, "S-")); err == nil && n > maxNum {
					maxNum = n
				}
			}
		}
		for candidate := maxNum + 1; ; candidate++ {
			code := fmt.Sprintf("S-%04d", candidate)
			if !used[strings.ToUpper(code)] {
				return code
			}
		}
	case "support_teacher":
		maxSeq := existingRoleCount
		for _, raw := range existingCodes {
			c := strings.ToUpper(strings.TrimSpace(raw))
			if strings.HasPrefix(c, "SP-2026") {
				if n, err := strconv.Atoi(strings.TrimPrefix(c, "SP-2026")); err == nil && n > maxSeq {
					maxSeq = n
				}
			}
		}
		for seq := maxSeq + 1; ; seq++ {
			code := fmt.Sprintf("SP-2026%02d", seq)
			if !used[strings.ToUpper(code)] {
				return code
			}
		}
	case "reception":
		maxSeq := existingRoleCount
		for _, raw := range existingCodes {
			c := strings.ToUpper(strings.TrimSpace(raw))
			if strings.HasPrefix(c, "RC-2026") {
				if n, err := strconv.Atoi(strings.TrimPrefix(c, "RC-2026")); err == nil && n > maxSeq {
					maxSeq = n
				}
			}
		}
		for seq := maxSeq + 1; ; seq++ {
			code := fmt.Sprintf("RC-2026%02d", seq)
			if !used[strings.ToUpper(code)] {
				return code
			}
		}
	case "admin", "director":
		maxSeq := existingRoleCount
		for _, raw := range existingCodes {
			c := strings.ToUpper(strings.TrimSpace(raw))
			if strings.HasPrefix(c, "AD-2026") {
				if n, err := strconv.Atoi(strings.TrimPrefix(c, "AD-2026")); err == nil && n > maxSeq {
					maxSeq = n
				}
			}
		}
		for seq := maxSeq + 1; ; seq++ {
			code := fmt.Sprintf("AD-2026%02d", seq)
			if !used[strings.ToUpper(code)] {
				return code
			}
		}
	default: // main_teacher
		maxSeq := existingRoleCount
		for _, raw := range existingCodes {
			c := strings.ToUpper(strings.TrimSpace(raw))
			if strings.HasPrefix(c, "2026") && len(c) >= 6 {
				if n, err := strconv.Atoi(strings.TrimPrefix(c, "2026")); err == nil && n > maxSeq {
					maxSeq = n
				}
			}
		}
		for seq := maxSeq + 1; ; seq++ {
			code := fmt.Sprintf("2026%02d", seq)
			if !used[strings.ToUpper(code)] {
				return code
			}
		}
	}
}

// ClassifyNotificationCategory maps notification tags/titles into stable UI filter categories.
func ClassifyNotificationCategory(tag, title, body string) string {
	combined := strings.ToLower(strings.TrimSpace(tag + " " + title + " " + body))
	switch {
	case strings.Contains(combined, "to'lov") || strings.Contains(combined, "tolov") || strings.Contains(combined, "qarz") || strings.Contains(combined, "oylik"):
		return "payment"
	case strings.Contains(combined, "qabulxona") || strings.Contains(combined, "reception") || strings.Contains(combined, "support") || strings.Contains(combined, "yordamchi"):
		return "reception"
	case strings.Contains(combined, "davomat") || strings.Contains(combined, "yo'qlama") || strings.Contains(combined, "kelmagan"):
		return "attendance"
	case strings.Contains(combined, "dars") || strings.Contains(combined, "avto-dars") || strings.Contains(combined, "jonli") || strings.Contains(combined, "jadval"):
		return "lesson"
	default:
		return "system"
	}
}



