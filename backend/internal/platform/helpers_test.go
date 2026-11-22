package platform

import (
	"strings"
	"testing"
	"time"
)

func TestParseLessonTimeRange(t *testing.T) {
	startDB, hhmm, endDB, dur := ParseLessonTimeRange("09:00 – 10:30", 90)
	if startDB != "09:00:00" || hhmm != "09:00" || endDB != "10:30:00" || dur != 90 {
		t.Fatalf("unexpected range parse: startDB=%s hhmm=%s endDB=%s dur=%d", startDB, hhmm, endDB, dur)
	}

	startDB2, hhmm2, endDB2, dur2 := ParseLessonTimeRange("16:00", 60)
	if startDB2 != "16:00:00" || hhmm2 != "16:00" || endDB2 != "17:00:00" || dur2 != 60 {
		t.Fatalf("unexpected single time parse: startDB=%s hhmm=%s endDB=%s dur=%d", startDB2, hhmm2, endDB2, dur2)
	}
}

func TestMapScheduleInputToDB(t *testing.T) {
	odd := MapScheduleInputToDB("odd", nil)
	if odd.DBEnum != "odd_days_1_5h" || odd.Cat != "odd" {
		t.Fatalf("expected odd_days_1_5h, got %+v", odd)
	}
	even := MapScheduleInputToDB("Juft", nil)
	if even.DBEnum != "even_days_1_5h" || even.Cat != "even" {
		t.Fatalf("expected even_days_1_5h, got %+v", even)
	}
	daily := MapScheduleInputToDB("daily_1h", nil)
	if daily.DBEnum != "daily_1h" || daily.Cat != "every" {
		t.Fatalf("expected daily_1h, got %+v", daily)
	}
}

func TestIsGroupScheduledOnWeekday(t *testing.T) {
	if !IsGroupScheduledOnWeekday("odd_days_1_5h", nil, 1) {
		t.Fatal("odd group should run on Monday (1)")
	}
	if IsGroupScheduledOnWeekday("odd_days_1_5h", nil, 2) {
		t.Fatal("odd group should not run on Tuesday (2)")
	}
	if !IsGroupScheduledOnWeekday("even_days_1_5h", nil, 2) {
		t.Fatal("even group should run on Tuesday (2)")
	}
	if IsGroupScheduledOnWeekday("daily_1h", nil, 0) {
		t.Fatal("daily group should not run on Sunday (0)")
	}
	if !IsGroupScheduledOnWeekday("odd_days_1_5h", []string{"Seshanba", "Juma"}, 2) {
		t.Fatal("custom days should match Tuesday")
	}
}

func TestPasswordBcryptAndLegacyVerify(t *testing.T) {
	hash, err := HashPasswordBcrypt("Secret123!")
	if err != nil {
		t.Fatalf("bcrypt failed: %v", err)
	}
	ok, rehash := VerifyPasswordHash(hash, "Secret123!")
	if !ok || rehash {
		t.Fatalf("expected match without rehash, got ok=%v rehash=%v", ok, rehash)
	}
	okBad, _ := VerifyPasswordHash(hash, "WrongPass")
	if okBad {
		t.Fatal("wrong password must not match")
	}
	okLeg, rehashLeg := VerifyPasswordHash("legacyPlain", "legacyPlain")
	if !okLeg || !rehashLeg {
		t.Fatalf("legacy plaintext should match and request rehash")
	}
}

func TestBuildUnmarkedSummary(t *testing.T) {
	sum := BuildUnmarkedSummary(5, []string{"Ali", "Vali", "Soli", "Gani"})
	if sum.UnmarkedCount != 4 || sum.MarkedCount != 1 {
		t.Fatalf("unexpected counts: %+v", sum)
	}
	if !strings.Contains(sum.ReminderText, "4 ta o'quvchi") {
		t.Fatalf("expected reminder text with count, got: %s", sum.ReminderText)
	}
}

func TestGetTashkentTimeMeta(t *testing.T) {
	// 2026-05-11 04:00:00 UTC => 2026-05-11 09:00:00 Tashkent (Monday)
	tm := time.Date(2026, 5, 11, 4, 0, 0, 0, time.UTC)
	meta := GetTashkentTimeMeta(tm)
	if meta.TashkentDateIso != "2026-05-11" || meta.TashkentTimeStr != "09:00:00" || meta.WeekdayUz != "Dushanba" {
		t.Fatalf("unexpected Tashkent meta: %+v", meta)
	}
}

func TestCanonicalConversationPair(t *testing.T) {
	lo, hi := CanonicalConversationPair("b1ffcd88-8d1c-4ef8-bb6d-6bb9bd380b22", "a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11")
	if lo != "a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11" || hi != "b1ffcd88-8d1c-4ef8-bb6d-6bb9bd380b22" {
		t.Fatalf("expected sorted pair, got lo=%s hi=%s", lo, hi)
	}
	sLo, sHi := CanonicalConversationPair("a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11", "a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11")
	if sLo != sHi {
		t.Fatalf("saved conversation should keep identical UUIDs: %s != %s", sLo, sHi)
	}
}

func TestComputeTeacherPayoutAmount(t *testing.T) {
	if got := ComputeTeacherPayoutAmount(2000000, 200000, 50); got != 900000 {
		t.Fatalf("expected 900000, got %d", got)
	}
	if got := ComputeTeacherPayoutAmount(500000, 800000, 50); got != 0 {
		t.Fatalf("negative net must clamp to 0, got %d", got)
	}
	if got := ComputeTeacherPayoutAmount(1000000, 0, 150); got != 1000000 {
		t.Fatalf("sharePct > 100 must clamp to 100, got %d", got)
	}
}

func TestComputeMessageDeliveryStatus(t *testing.T) {
	sender := "user-1"
	if st := ComputeMessageDeliveryStatus(sender, true, nil); st != "read" {
		t.Fatalf("saved chat must be read, got %s", st)
	}
	if st := ComputeMessageDeliveryStatus(sender, false, nil); st != "sent" {
		t.Fatalf("no receipts must be sent, got %s", st)
	}
	// Sender's own receipt should not promote status
	if st := ComputeMessageDeliveryStatus(sender, false, []map[string]any{
		{"user_id": sender, "delivered_at": "2026-11-20T10:00:00Z", "read_at": "2026-11-20T10:01:00Z"},
	}); st != "sent" {
		t.Fatalf("sender's own receipt must be ignored, got %s", st)
	}
	if st := ComputeMessageDeliveryStatus(sender, false, []map[string]any{
		{"user_id": "user-2", "delivered_at": "2026-11-20T10:00:00Z", "read_at": ""},
	}); st != "delivered" {
		t.Fatalf("delivered receipt should produce delivered, got %s", st)
	}
	if st := ComputeMessageDeliveryStatus(sender, false, []map[string]any{
		{"user_id": "user-2", "delivered_at": "2026-11-20T10:00:00Z", "read_at": "2026-11-20T10:02:00Z"},
	}); st != "read" {
		t.Fatalf("read receipt should produce read, got %s", st)
	}
}

func TestDetectCardNetwork(t *testing.T) {
	cases := map[string]string{
		"8600 4924 7712 3821": "UZCARD",
		"5614 1111 2222 3333": "UZCARD",
		"9860 1201 3456 7890": "HUMO",
		"4111 1111 1111 1111": "VISA",
		"5200 1234 5678 9012": "MASTERCARD",
		"6200 1234 5678 9012": "UNIONPAY",
		"":                    "PAYROLL",
	}
	for input, want := range cases {
		if got := DetectCardNetwork(input); got != want {
			t.Fatalf("DetectCardNetwork(%q) = %q, want %q", input, got, want)
		}
	}
}

func TestLessonPlanContextRoundtrip(t *testing.T) {
	in := LessonPlanMeta{
		Topic:      "Present Perfect vs Past Simple",
		BookTitle:  "English File Pre-Intermediate",
		PagesRange: "94-96 betlar",
		VocabCount: 25,
		Homework:   "Workbook p.62 ex 1-3",
		LessonTime: "16:00 – 17:30",
		Notes:      "Speaking practice 20 daqiqa",
		IsExtra:    true,
	}
	raw := EncodeLessonPlanContext(in)
	out := DecodeLessonPlanContext(raw)
	if out.BookTitle != in.BookTitle || out.PagesRange != in.PagesRange || out.VocabCount != 25 || !out.IsExtra {
		t.Fatalf("roundtrip mismatch: got %+v, want %+v", out, in)
	}

	legacy := DecodeLessonPlanContext("Past Continuous grammar drill")
	if legacy.Topic != "Past Continuous grammar drill" || legacy.VocabCount != 0 {
		t.Fatalf("legacy plain text decode failed: %+v", legacy)
	}
}

func TestClassifyNotificationCategory(t *testing.T) {
	if got := ClassifyNotificationCategory("Avto-dars", "GEN-210 darsi boshlandi", ""); got != "lesson" {
		t.Fatalf("expected lesson, got %s", got)
	}
	if got := ClassifyNotificationCategory("To'lov", "Yangi to'lov qabul qilindi", ""); got != "payment" {
		t.Fatalf("expected payment, got %s", got)
	}
	if got := ClassifyNotificationCategory("Qabulxona", "Eshik nazorati", ""); got != "reception" {
		t.Fatalf("expected reception, got %s", got)
	}
	if got := ClassifyNotificationCategory("Davomat", "Yo'qlama eslatmasi", ""); got != "attendance" {
		t.Fatalf("expected attendance, got %s", got)
	}
}

func TestNextRoleDisplayCodeNamespaceIsolation(t *testing.T) {
	existing := []string{"202601", "202602", "S-1001", "SP-202601"}

	nextTeacher := NextRoleDisplayCode("main_teacher", existing, 2)
	if nextTeacher != "202603" {
		t.Fatalf("expected 202603 for next main_teacher, got %s", nextTeacher)
	}
	if IsStudentDisplayCode(nextTeacher) {
		t.Fatalf("teacher ID %s must never be classified as student ID", nextTeacher)
	}

	nextStudent := NextRoleDisplayCode("student", existing, 1)
	if nextStudent != "S-1002" {
		t.Fatalf("expected S-1002 for next student, got %s", nextStudent)
	}
	if !IsStudentDisplayCode(nextStudent) {
		t.Fatalf("student ID %s must be classified as student ID", nextStudent)
	}

	nextSupport := NextRoleDisplayCode("support_teacher", existing, 1)
	if nextSupport != "SP-202602" {
		t.Fatalf("expected SP-202602 for next support_teacher, got %s", nextSupport)
	}
	if IsStudentDisplayCode(nextSupport) {
		t.Fatalf("support teacher ID %s must never overlap with student ID", nextSupport)
	}

	// Ensure even with empty DB display_codes, existingRoleCount prevents reusing 202601/202602
	unmigratedNextTeacher := NextRoleDisplayCode("main_teacher", nil, 2)
	if unmigratedNextTeacher != "202603" {
		t.Fatalf("expected 202603 when 2 teachers exist without display_code, got %s", unmigratedNextTeacher)
	}
}

func TestExtractAndStripPlanMetaFromMergedCodes(t *testing.T) {
	meta := LessonPlanMeta{
		UnitCode:   "Unit 12.4",
		Topic:      "Conditionals",
		BookTitle:  "English File B1",
		PagesRange: "88-90",
		VocabCount: 25,
		Homework:   "WB p.55",
		IsExtra:    true,
	}
	merged := []string{"Unit 12.4", PlanMetaPrefix + EncodeLessonPlanContext(meta)}
	extracted, ok := ExtractPlanMetaFromMergedCodes(merged)
	if !ok {
		t.Fatalf("expected to extract plan meta from merged_unit_codes")
	}
	if extracted.UnitCode != "Unit 12.4" || extracted.BookTitle != "English File B1" || extracted.VocabCount != 25 || !extracted.IsExtra {
		t.Fatalf("extracted plan meta mismatch: %+v", extracted)
	}
	clean := StripPlanMetaFromMergedCodes(merged)
	if len(clean) != 1 || clean[0] != "Unit 12.4" {
		t.Fatalf("expected stripped codes to contain only ['Unit 12.4'], got %+v", clean)
	}
}



