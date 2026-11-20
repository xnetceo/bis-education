package middleware

import (
	"bufio"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/http/httptest"
	"testing"
)

type hijackableRecorder struct {
	*httptest.ResponseRecorder
	hijacked bool
}

func (h *hijackableRecorder) Hijack() (net.Conn, *bufio.ReadWriter, error) {
	h.hijacked = true
	return nil, nil, nil
}

func TestStructuredLoggerPreservesHijacker(t *testing.T) {
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	mw := StructuredLogger(logger)

	var gotHijacker bool
	h := mw(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hj, ok := w.(http.Hijacker)
		gotHijacker = ok
		if ok {
			_, _, err := hj.Hijack()
			if err != nil {
				t.Fatalf("unexpected hijack error: %v", err)
			}
		}
	}))

	rec := &hijackableRecorder{ResponseRecorder: httptest.NewRecorder()}
	req := httptest.NewRequest(http.MethodGet, "/api/ws", nil)
	h.ServeHTTP(rec, req)

	if !gotHijacker {
		t.Fatalf("expected wrapped ResponseWriter to implement http.Hijacker")
	}
	if !rec.hijacked {
		t.Fatalf("expected Hijack() to be forwarded to underlying ResponseWriter")
	}
}
