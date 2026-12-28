package bridge

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/coder/websocket"
)

// A browser that answers stays; one that went silent without closing is noticed.
func TestWatchBrowser(t *testing.T) {
	lost := make(chan struct{}, 1)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ws, err := websocket.Accept(w, r, nil)
		if err != nil {
			return
		}
		defer ws.CloseNow()
		go watchBrowser(r.Context(), ws, 20*time.Millisecond, 100*time.Millisecond, func() { lost <- struct{}{} })
		_, _, _ = ws.Read(r.Context())
	}))
	defer srv.Close()

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	ws, _, err := websocket.Dial(ctx, srv.URL, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer ws.CloseNow()
	reading, stop := context.WithCancel(ctx)
	alive := ws.CloseRead(reading) // answers pings while it reads
	select {
	case <-lost:
		t.Fatal("a browser that answers was given up")
	case <-time.After(300 * time.Millisecond):
	}
	_ = alive
	stop()

	silent, _, err := websocket.Dial(ctx, srv.URL, nil) // never reads, so never answers
	if err != nil {
		t.Fatal(err)
	}
	defer silent.CloseNow()
	select {
	case <-lost:
	case <-time.After(2 * time.Second):
		t.Fatal("a silent browser was not noticed")
	}
}
