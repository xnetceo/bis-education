package platform

import (
	"context"
	"log/slog"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"
)

// LessonScheduler automatically starts and ends scheduled group lessons in Asia/Tashkent (UTC+5) time,
// notifies students & teachers, and checks for forgotten/unmarked attendance when a class ends.
// Teachers can still manually start/end any lesson anytime via the Start/End button.
type LessonScheduler struct {
	store       *Store
	logger      *slog.Logger
	mu          sync.Mutex
	autoStarted map[string]string // groupUUID -> "YYYY-MM-DD"
	autoEnded   map[string]string // groupUUID -> "YYYY-MM-DD"
}

func NewLessonScheduler(store *Store, logger *slog.Logger) *LessonScheduler {
	return &LessonScheduler{
		store:       store,
		logger:      logger,
		autoStarted: make(map[string]string),
		autoEnded:   make(map[string]string),
	}
}

// Start launches the background 30-second scheduler loop until ctx is canceled.
func (ls *LessonScheduler) Start(ctx context.Context) {
	go func() {
		// Initial check 5s after startup
		timer := time.NewTimer(5 * time.Second)
		defer timer.Stop()
		select {
		case <-ctx.Done():
			return
		case <-timer.C:
			ls.Tick(ctx, time.Now())
		}

		ticker := time.NewTicker(30 * time.Second)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case now := <-ticker.C:
				ls.Tick(ctx, now)
			}
		}
	}()
}

// Tick evaluates all active groups against Asia/Tashkent clock and triggers auto-start / auto-end transitions.
func (ls *LessonScheduler) Tick(ctx context.Context, now time.Time) {
	meta := GetTashkentTimeMeta(now)
	today := meta.TashkentDateIso

	// Check if today is a center holiday
	var holidays []map[string]any
	if err := ls.store.DoREST(ctx, http.MethodGet, "center_holidays?holiday_date=eq."+today+"&select=holiday_date&limit=1", nil, "", &holidays); err == nil && len(holidays) > 0 {
		return
	}

	var groups []map[string]any
	if err := ls.store.DoREST(ctx, http.MethodGet, "groups?is_active=eq.true&select=*", nil, "", &groups); err != nil {
		return
	}

	parts := strings.Split(meta.TashkentTimeStr, ":")
	curH, _ := strconv.Atoi(parts[0])
	curM, _ := strconv.Atoi(parts[1])
	nowMin := curH*60 + curM

	for _, g := range groups {
		gid := strVal(g["group_id"])
		code := strVal(g["group_code"])
		teacherUUID := strVal(g["main_teacher_id"])
		isLive := boolVal(g["is_live_now"], false)
		customDays := stringSliceVal(g["custom_days_list"])

		if !IsGroupScheduledOnWeekday(strVal(g["schedule_type"]), customDays, meta.WeekdayNum) {
			continue
		}

		durMin := int(numVal(g["lesson_duration_min"], 90))
		if durMin <= 0 {
			durMin = 90
		}
		_, _, startMin := FormatTimeRangeDisplay(strVal(g["lesson_start_time"]), durMin)
		endMin := startMin + durMin

		ls.mu.Lock()
		alreadyAutoStarted := ls.autoStarted[gid] == today || strVal(g["auto_started_date"]) == today
		alreadyAutoEnded := ls.autoEnded[gid] == today || strVal(g["auto_ended_date"]) == today
		ls.mu.Unlock()

		// 1. Auto-start when current Tashkent time enters [startMin, endMin)
		if nowMin >= startMin && nowMin < endMin && !isLive && !alreadyAutoStarted {
			liveTrue := true
			if _, _, err := ls.store.ToggleGroupLive(ctx, teacherUUID, gid, &liveTrue, "auto", ClientMeta{
				IPAddress: "127.0.0.1",
				AppMode:   "auto_scheduler",
			}); err == nil {
				ls.mu.Lock()
				ls.autoStarted[gid] = today
				ls.mu.Unlock()
				// Best-effort persist auto_started_date if migration 002 applied
				_ = ls.store.DoREST(ctx, http.MethodPatch, "groups?group_id=eq."+gid, map[string]any{"auto_started_date": today}, "return=minimal", nil)
				if ls.logger != nil {
					ls.logger.Info("lesson_auto_started", slog.String("group", code), slog.String("date", today))
				}
			}
		}

		// 2. Auto-end once current Tashkent time reaches >= endMin
		if nowMin >= endMin && isLive && !alreadyAutoEnded {
			liveFalse := false
			if _, unmarked, err := ls.store.ToggleGroupLive(ctx, teacherUUID, gid, &liveFalse, "auto", ClientMeta{
				IPAddress: "127.0.0.1",
				AppMode:   "auto_scheduler",
			}); err == nil {
				ls.mu.Lock()
				ls.autoEnded[gid] = today
				ls.mu.Unlock()
				_ = ls.store.DoREST(ctx, http.MethodPatch, "groups?group_id=eq."+gid, map[string]any{"auto_ended_date": today}, "return=minimal", nil)
				if ls.logger != nil {
					ls.logger.Info("lesson_auto_ended", slog.String("group", code), slog.Int("unmarked", unmarked.UnmarkedCount))
				}
			}
		}
	}
}
