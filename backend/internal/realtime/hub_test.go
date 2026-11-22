package realtime

import (
	"testing"
)

func TestHubPresenceRegistrationAndCounts(t *testing.T) {
	hub := NewHub(nil)

	var lastUID string
	var lastOnline bool
	var lastCount int
	hub.SetPresenceCallback(func(userID string, online bool, activeConnections int, _ string) {
		lastUID = userID
		lastOnline = online
		lastCount = activeConnections
	})

	c1 := &client{hub: hub, userID: "user-a", appMode: "web_desktop", rooms: map[string]bool{"*": true}}
	c2 := &client{hub: hub, userID: "user-a", appMode: "web_mobile", rooms: map[string]bool{"*": true}}

	cnt1, cb := hub.registerClient(c1)
	if cnt1 != 1 || !hub.IsUserOnline("user-a") {
		t.Fatalf("expected user-a online with 1 conn, got cnt=%d online=%v", cnt1, hub.IsUserOnline("user-a"))
	}
	if cb != nil {
		cb("user-a", true, cnt1, "web_desktop")
	}
	if lastUID != "user-a" || !lastOnline || lastCount != 1 {
		t.Fatalf("unexpected callback state: uid=%s online=%v count=%d", lastUID, lastOnline, lastCount)
	}

	cnt2, _ := hub.registerClient(c2)
	if cnt2 != 2 || hub.OnlineUserIDs()["user-a"] != 2 {
		t.Fatalf("expected 2 connections for user-a, got cnt=%d map=%v", cnt2, hub.OnlineUserIDs())
	}

	rem1, _ := hub.unregisterClient(c1)
	if rem1 != 1 || !hub.IsUserOnline("user-a") {
		t.Fatalf("user-a should remain online with 1 conn left, got rem=%d online=%v", rem1, hub.IsUserOnline("user-a"))
	}

	rem2, _ := hub.unregisterClient(c2)
	if rem2 != 0 || hub.IsUserOnline("user-a") {
		t.Fatalf("user-a should be offline after last conn closes, got rem=%d online=%v", rem2, hub.IsUserOnline("user-a"))
	}
	if hub.IsUserOnline("guest") {
		t.Fatal("guest must never be tracked as online user")
	}
}
