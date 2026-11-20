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
