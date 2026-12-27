package bridge

import (
	"bytes"
	"encoding/binary"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"strings"
	"testing"

	"strawberry/internal/config"
)

func TestLOFrameRoundTrip(t *testing.T) {
	body := []byte(`{"noopSeconds":20,"pingSeconds":120}`)
	frame := BuildLOFrame(loOpConfigure, 42, body)
	length := binary.BigEndian.Uint32(frame[:4])
	if int(length) != len(frame)-4 {
		t.Fatalf("outer length mismatch: got %d want %d", length, len(frame)-4)
	}
	op, txn, got, ok := ParseLOFrame(frame[4:])
	if !ok {
		t.Fatal("ParseLOFrame failed")
	}
	if op != loOpConfigure || txn != 42 || !bytes.Equal(got, body) {
		t.Fatalf("unexpected decoded LO frame: op=0x%x txn=%d body=%q", op, txn, got)
	}
}

func TestExtractAVAuthCookie(t *testing.T) {
	headers := []string{
		`OTHER=1; Path=/`,
		`AV_AUTH="tok-12345"; Path=/; HttpOnly; SameSite=Lax; Secure`,
	}
	if got := extractAVAuthCookie(headers); got != "tok-12345" {
		t.Fatalf("got %q want %q", got, "tok-12345")
	}
}

func TestLabGuestAuthAndProxyKeepAVAuthServerSide(t *testing.T) {
	// Fake Cherry HTTPS server implementing info, guest/generate, createSession, checkSession, and a static asset.
	var lastCookie string
	cherry := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/cherry/v1/info":
			_, _ = w.Write([]byte(`{"contract":1,"name":"Test Cherry","server":"cherry test","auth":["lab-guest"],"ports":{"80":80,"443":443,"10000":10000,"10123":10123}}`))
		case "/v4/account/guest/generate":
			if r.Header.Get("X-LINEPLAY-ACNT") == "" {
				w.WriteHeader(http.StatusBadRequest)
				return
			}
			_, _ = w.Write([]byte(`{"result":{"provider":"lineplay","accessToken":"tok-abc"}}`))
		case "/v4/createSession":
			if !strings.Contains(r.Header.Get("Cookie"), "cc=tok-abc") {
				w.WriteHeader(http.StatusNotFound)
				return
			}
			w.Header().Add("Set-Cookie", `AV_AUTH="secret-av-auth"; Path=/; HttpOnly; SameSite=Lax; Secure`)
			_, _ = w.Write([]byte(`{"result":{"sessionKey":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","mid":"m1","avatarUserId":"u1","aid":"0","lineId":"cherry-guest-0"}}`))
		case "/v4/checkSession":
			lastCookie = r.Header.Get("Cookie")
			if !strings.Contains(lastCookie, `AV_AUTH="secret-av-auth"`) {
				w.WriteHeader(http.StatusNotFound)
				return
			}
			_, _ = w.Write([]byte(`{"result":{"sessionKey":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","aid":"0"}}`))
		case "/arts_item_dress_1/dp.png":
			w.Header().Set("Content-Type", "image/png")
			_, _ = w.Write([]byte("PNGDATA"))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer cherry.Close()

	cfg := config.Default()
	cfg.UpstreamHTTPS = cherry.URL
	cfg.UpstreamInsecureTLS = true
	cfg.WebDir = ""

	bridgeSrv := New(cfg, nil)
	defer bridgeSrv.Close()
	ts := httptest.NewServer(bridgeSrv)
	defer ts.Close()

	jar, _ := cookiejar.New(nil)
	client := &http.Client{Jar: jar}

	// 1. Bootstrap reports server name and loggedIn=false
	resp, err := client.Get(ts.URL + "/api/bootstrap")
	if err != nil {
		t.Fatal(err)
	}
	var boot map[string]any
	_ = json.NewDecoder(resp.Body).Decode(&boot)
	resp.Body.Close()
	if boot["serverName"] != "Test Cherry" || boot["loggedIn"] != false {
		t.Fatalf("unexpected bootstrap: %#v", boot)
	}

	// 2. Sign in via /api/auth/start
	resp, err = client.Post(ts.URL+"/api/auth/start", "application/json", strings.NewReader(`{}`))
	if err != nil {
		t.Fatal(err)
	}
	raw, _ := io.ReadAll(resp.Body)
	resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("auth start HTTP %d: %s", resp.StatusCode, raw)
	}
	// Ensure raw secrets never appear in browser response body or cookies.
	if strings.Contains(string(raw), "secret-av-auth") || strings.Contains(string(raw), "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa") {
		t.Fatalf("secret leaked in /api/auth/start response: %s", raw)
	}

	// 3. Session check proxies AV_AUTH server-side.
	resp, err = client.Get(ts.URL + "/api/auth/session")
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("expected /api/auth/session 200, got %d", resp.StatusCode)
	}
	if !strings.Contains(lastCookie, `AV_AUTH="secret-av-auth"`) {
		t.Fatalf("expected bridge to attach AV_AUTH upstream, got %q", lastCookie)
	}

	// 4. Immutable static asset gets immutable Cache-Control.
	resp, err = client.Get(ts.URL + "/arts_item_dress_1/dp.png")
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	if cc := resp.Header.Get("Cache-Control"); !strings.Contains(cc, "immutable") {
		t.Fatalf("expected immutable Cache-Control on static asset, got %q", cc)
	}
}

func TestSessionTCPHandshakeFrames(t *testing.T) {
	// Verify our banner/hello constants match Cherry's exact byte lengths (15 and 11).
	if len(cherrySessionBanner) != 15 || len(cherrySessionHello) != 11 {
		t.Fatalf("unexpected banner/hello lengths: %d / %d", len(cherrySessionBanner), len(cherrySessionHello))
	}
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()
}
