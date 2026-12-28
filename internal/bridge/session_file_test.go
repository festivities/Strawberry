package bridge

import (
	"bytes"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"

	"strawberry/internal/config"
)

func withCookie(id string) *http.Request {
	r := httptest.NewRequest(http.MethodGet, "/", nil)
	r.AddCookie(&http.Cookie{Name: sessionCookieName, Value: id})
	return r
}

func TestLoginSurvivesRestartAndFileStaysSealed(t *testing.T) {
	path := filepath.Join(t.TempDir(), "sessions.json")
	cfg := config.Config{UpstreamHTTPS: "http://127.0.0.1:1", SessionsFile: path}

	first := New(cfg, nil)
	sess := first.sessions.GetOrCreate(httptest.NewRecorder(), httptest.NewRequest(http.MethodGet, "/", nil))
	sess.SetAuth("unique-code", "access-token", "av-auth", "session-key", "10", "m", "u", "l")
	sess.UpdateAvatar("", "Berry", "")
	gone := first.sessions.GetOrCreate(httptest.NewRecorder(), httptest.NewRequest(http.MethodGet, "/", nil))
	gone.SetAuth("", "", "av-2", "key-2", "11", "", "", "")
	gone.ClearAuth()
	first.Close()

	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	for _, secret := range []string{sess.ID, "unique-code", "access-token", "av-auth", "session-key", "Berry"} {
		if bytes.Contains(raw, []byte(secret)) {
			t.Fatalf("%q is readable in the file", secret)
		}
	}

	// A second restart before the player returns must keep the login too.
	New(cfg, nil).Close()
	third := New(cfg, nil)
	defer third.Close()
	if third.sessions.Get(withCookie("someone-else")) != nil || third.sessions.Get(withCookie(gone.ID)) != nil {
		t.Fatal("a stranger or a signed-out browser got a login")
	}
	back := third.sessions.Get(withCookie(sess.ID))
	if back == nil {
		t.Fatal("the login is gone after a restart")
	}
	av, key, aid := back.Credentials()
	if av != "av-auth" || key != "session-key" || aid != "10" || back.Summary().Name != "Berry" {
		t.Fatalf("wrong login came back: %q %q %q", av, key, aid)
	}
	if third.sessions.Get(withCookie(sess.ID)) != back {
		t.Fatal("two sessions for one browser")
	}

	// Signing out must reach the file, or a restart would sign the player in again.
	back.ClearAuth()
	if err := third.sessions.Save(); err != nil {
		t.Fatal(err)
	}
	fourth := NewSessionStore()
	if err := fourth.LoadFile(path); err != nil || len(fourth.sealed) != 0 {
		t.Fatalf("signed-out login still saved: %d, %v", len(fourth.sealed), err)
	}
}

func TestSavedLoginExpiresAndRejectsTampering(t *testing.T) {
	st := NewSessionStore()
	box := sealLogin("id", savedLogin{AVAuth: "a", SessionKey: "k"})
	st.sealed = map[string]sealedLogin{sessionFileName("id"): {Seen: time.Now().Add(-sessionMaxAge - time.Minute).Unix(), Box: box}}
	if st.Get(withCookie("id")) != nil {
		t.Fatal("an expired login came back")
	}
	box[len(box)-1] ^= 1
	if _, ok := openLogin("id", box); ok {
		t.Fatal("a changed entry was accepted")
	}
	if _, ok := openLogin("id", nil); ok {
		t.Fatal("an empty entry was accepted")
	}
}

func TestNewestTabTakesTheChat(t *testing.T) {
	s := &BrowserSession{}
	told := make(chan string, 4)
	a := s.RegisterWS(func() {})
	s.TakeChat(a, func() { told <- "a" })
	b := s.RegisterWS(func() {})
	s.TakeChat(b, func() { told <- "b" })
	if got := <-told; got != "a" {
		t.Fatalf("told %q, want the older tab", got)
	}
	s.UnregisterWS(a) // the older tab closing must not forget the newer one
	c := s.RegisterWS(func() {})
	s.TakeChat(c, func() {})
	if got := <-told; got != "b" {
		t.Fatalf("told %q, want b", got)
	}
	s.UnregisterWS(c)
	s.TakeChat(s.RegisterWS(func() {}), func() {})
	select {
	case got := <-told:
		t.Fatalf("a closed tab was told: %q", got)
	case <-time.After(20 * time.Millisecond):
	}
}
