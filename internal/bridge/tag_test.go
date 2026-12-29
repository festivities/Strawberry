package bridge

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"strawberry/internal/config"
)

// TestCherrySeesWhichPlayerAndDevice: the bridge names itself, the device and the player; the browser cannot.
func TestCherrySeesWhichPlayerAndDevice(t *testing.T) {
	var got http.Header
	cherry := httptest.NewServer(http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) { got = r.Header.Clone() }))
	defer cherry.Close()
	srv := New(config.Config{UpstreamHTTPS: cherry.URL, APIRate: 100, StaticRate: 100, ConnsPerIP: 4, TrustCloudflare: true}, nil)
	defer srv.Close()

	made := httptest.NewRecorder()
	sess := srv.sessions.GetOrCreate(made, httptest.NewRequest(http.MethodGet, "/", nil))
	sess.UpdateAvatar("12", "Mint", "key")
	ask := func(cookie bool, remoteAddr string) {
		req := httptest.NewRequest(http.MethodGet, "/v4/pin/list", nil)
		req.RemoteAddr = remoteAddr
		req.Header.Set("CF-Connecting-IP", "192.0.2.7")
		req.Header.Set("User-Agent", "Mozilla/5.0 (Linux; Android 10; K) Chrome/140")
		req.Header.Set("Sec-CH-UA-Model", `"Pixel 8"`)
		req.Header.Set("Sec-CH-UA-Platform", `"Android"`)
		req.Header.Set("Sec-CH-UA-Platform-Version", `"16.0.0"`)
		req.Header.Set(tagHeader, "aid=1 ip=forged")
		if cookie {
			req.AddCookie(made.Result().Cookies()[0])
		}
		srv.ServeHTTP(httptest.NewRecorder(), req)
	}

	ask(true, "127.0.0.1:4321")
	if want := "Strawberry/" + build + " (Pixel 8; Android 16.0.0) Mozilla/5.0 (Linux; Android 10; K) Chrome/140"; got.Get("User-Agent") != want {
		t.Errorf("User-Agent = %q, want %q", got.Get("User-Agent"), want)
	}
	if v := got.Values(tagHeader); len(v) != 1 || v[0] != "aid=12 ip=192.0.2.7" {
		t.Errorf("%s = %q", tagHeader, v)
	}
	ask(false, "127.0.0.1:4321")
	if v := got.Values(tagHeader); len(v) != 1 || v[0] != "ip=192.0.2.7" {
		t.Errorf("signed out: %s = %q", tagHeader, v)
	}
	// Untrusted direct peer cannot spoof CF-Connecting-IP into X-Strawberry.
	ask(true, "198.51.100.55:4321")
	if v := got.Values(tagHeader); len(v) != 1 || v[0] != "aid=12 ip=198.51.100.55" {
		t.Errorf("untrusted peer: %s = %q, want aid=12 ip=198.51.100.55", tagHeader, v)
	}

	upload := httptest.NewRequest(http.MethodPost, "/", nil)
	upload.Header.Set("User-Agent", clientMark+"10.1.0.0 (Strawberry)")
	upload = upload.WithContext(withTag(upload.Context(), tag{agent: "Strawberry/x", player: "ip=1"}))
	if ua := tagged(upload).UserAgent(); !strings.HasPrefix(ua, clientMark) || !strings.HasSuffix(ua, "Strawberry/x") {
		t.Errorf("picture upload User-Agent = %q", ua)
	}
}
