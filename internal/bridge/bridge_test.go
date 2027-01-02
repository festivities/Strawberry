package bridge

import (
	"bytes"
	"compress/gzip"
	"context"
	"encoding/binary"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"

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

func TestThemeChatPayloadAndReplyRoundTrip(t *testing.T) {
	raw, err := BuildThemeChatPayload("10", 3001, json.RawMessage(`{"roomId":"r1","msgType":1,"msg":"hi"}`))
	if err != nil {
		t.Fatalf("BuildThemeChatPayload error: %v", err)
	}
	if len(raw) < 2 || raw[0] != 0 || raw[1] != 0 {
		t.Fatalf("expected 2-byte BE16(0) prefix, got %x", raw[:min(4, len(raw))])
	}
	var env map[string]any
	if err := json.Unmarshal(raw[2:], &env); err != nil {
		t.Fatalf("invalid json after prefix: %v", err)
	}
	if env["command"] != float64(3001) || env["userId"] != "10" || env["version"] != "1.0" {
		t.Fatalf("unexpected envelope: %#v", env)
	}

	replyBytes := append([]byte{0x00, 0xC8}, []byte(`{"resultCode":0,"resultMsg":"","payload":{"msgSn":1}}`)...)
	status, body, ok := ParseThemeChatReply(replyBytes)
	if !ok || status != 200 || !strings.Contains(string(body), `"msgSn":1`) {
		t.Fatalf("ParseThemeChatReply failed: ok=%v status=%d body=%q", ok, status, body)
	}
	if _, _, ok := ParseThemeChatReply([]byte{0x00}); ok {
		t.Fatal("expected short reply to fail ParseThemeChatReply")
	}
}

func TestTLUPHeartWireLayout(t *testing.T) {
	// Exact bytes verified against libgame.so NaQuestManager::ReqSendHeart @0x22b32ac & Cherry hearts_test.go.
	want := []byte{0x08, 0x66, 0x10, 0x0c, 0x1a, 0x0c, 0x0a, 0x07, 'y', 'o', 'u', 'r', 'a', 'i', 'd', 0x10, 0xe9, 0x07}
	if got := BuildTLUPHeartEvent(1001); !bytes.Equal(got, want) {
		t.Fatalf("BuildTLUPHeartEvent(1001) = %x, want %x", got, want)
	}
}

func TestWSSessionChatReqReplyAndPush(t *testing.T) {
	// Mock Cherry :10123 TCP session server.
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()

	srvErr := make(chan error, 1)
	go func() {
		conn, err := ln.Accept()
		if err != nil {
			srvErr <- err
			return
		}
		defer conn.Close()
		_ = conn.SetDeadline(time.Now().Add(5 * time.Second))
		if _, err := conn.Write(cherrySessionBanner); err != nil {
			srvErr <- err
			return
		}
		hello := make([]byte, len(cherrySessionHello))
		if _, err := io.ReadFull(conn, hello); err != nil {
			srvErr <- err
			return
		}
		// Read sendInit (0x00)
		var lenBuf [4]byte
		if _, err := io.ReadFull(conn, lenBuf[:]); err != nil {
			srvErr <- err
			return
		}
		initFrame := make([]byte, binary.BigEndian.Uint32(lenBuf[:]))
		if _, err := io.ReadFull(conn, initFrame); err != nil {
			srvErr <- err
			return
		}
		op, _, _, ok := ParseLOFrame(initFrame)
		if !ok || op != loOpSendInit {
			srvErr <- io.ErrUnexpectedEOF
			return
		}
		// Send configure (0x10)
		if _, err := conn.Write(BuildLOFrame(loOpConfigure, 0, []byte(`{"noopSeconds":30,"pingSeconds":120}`))); err != nil {
			srvErr <- err
			return
		}
		// Read chat_req (0x0A)
		if _, err := io.ReadFull(conn, lenBuf[:]); err != nil {
			srvErr <- err
			return
		}
		reqFrame := make([]byte, binary.BigEndian.Uint32(lenBuf[:]))
		if _, err := io.ReadFull(conn, reqFrame); err != nil {
			srvErr <- err
			return
		}
		op, txn, payload, ok := ParseLOFrame(reqFrame)
		if !ok || op != loOpThemeChatReq || txn != 77 || len(payload) < 2 || payload[0] != 0 || payload[1] != 0 {
			srvErr <- io.ErrUnexpectedEOF
			return
		}
		// Send chat_reply (0x1A) with BE16(200) prefix
		reply := append([]byte{0x00, 0xC8}, []byte(`{"resultCode":0,"resultMsg":"","payload":{"roomId":"room-1"}}`)...)
		if _, err := conn.Write(BuildLOFrame(loOpThemeChatReply, txn, reply)); err != nil {
			srvErr <- err
			return
		}
		// Send live push (0x1B)
		push := []byte(`{"catg":"chat","msgid":"room-1-2","params":{"command":13001,"userId":"10","payload":{"msgSn":2,"sndr":"11"}}}`)
		if _, err := conn.Write(BuildLOFrame(loOpPush, 0, push)); err != nil {
			srvErr <- err
			return
		}
		srvErr <- nil
	}()

	cfg := config.Default()
	cfg.UpstreamSession = ln.Addr().String()
	bridgeSrv := New(cfg, nil)
	defer bridgeSrv.Close()

	// Seed an authenticated browser session directly.
	sess := bridgeSrv.sessions.GetOrCreate(httptest.NewRecorder(), httptest.NewRequest(http.MethodGet, "/", nil))
	sess.SetAuth("uc1", "at1", "tok", "skey", "10", "m1", "u1", "l1")

	ts := httptest.NewServer(bridgeSrv)
	defer ts.Close()

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	wsURL := "ws" + strings.TrimPrefix(ts.URL, "http") + "/ws/session"
	ws, _, err := websocket.Dial(ctx, wsURL, &websocket.DialOptions{
		HTTPHeader: http.Header{"Cookie": []string{sessionCookieName + "=" + sess.ID}},
	})
	if err != nil {
		t.Fatalf("ws dial failed: %v", err)
	}
	defer ws.CloseNow()

	// 1. Expect configure
	_, raw, err := ws.Read(ctx)
	if err != nil {
		t.Fatalf("read configure: %v", err)
	}
	if !strings.Contains(string(raw), `"type":"configure"`) {
		t.Fatalf("expected configure frame, got %s", raw)
	}

	// 2. Send chat_req
	if err := ws.Write(ctx, websocket.MessageText, []byte(`{"type":"chat_req","txn":77,"command":1001,"payload":{"memberList":[{"userId":"10"},{"userId":"11"}]}}`)); err != nil {
		t.Fatalf("write chat_req: %v", err)
	}

	// 3. Expect chat_reply with status=200 & roomId
	_, raw, err = ws.Read(ctx)
	if err != nil {
		t.Fatalf("read chat_reply: %v", err)
	}
	if !strings.Contains(string(raw), `"type":"chat_reply"`) || !strings.Contains(string(raw), `"status":200`) || !strings.Contains(string(raw), `"room-1"`) {
		t.Fatalf("unexpected chat_reply: %s", raw)
	}

	// 4. Expect push (0x1B)
	_, raw, err = ws.Read(ctx)
	if err != nil {
		t.Fatalf("read push: %v", err)
	}
	if !strings.Contains(string(raw), `"type":"push"`) || !strings.Contains(string(raw), `"13001"`) && !strings.Contains(string(raw), `13001`) {
		t.Fatalf("unexpected push: %s", raw)
	}

	if err := <-srvErr; err != nil {
		t.Fatalf("mock tcp session server error: %v", err)
	}
}

func TestInjectGatewayLoginStripsSpoofAndKeepsExtraFields(t *testing.T) {
	// Client attempts to send spoofed field 1 (key), field 2 (aid), plus extra field 3 ("US").
	spoofBody := pbAppendBytes(nil, 1, []byte("spoof-key"))
	spoofBody = pbAppendVarint(spoofBody, 2, 9999)
	spoofBody = pbAppendBytes(spoofBody, 3, []byte("US"))

	frame := []byte{'G', 0x48, 1, 2, 3, 4, 5, 6, 7, 8, 0, 0}
	frame = append(frame, spoofBody...)

	out := InjectGatewayLogin(frame, "real-skey", 10)
	if !bytes.Equal(out[:12], frame[:12]) {
		t.Fatal("gateway header changed")
	}
	body := out[12:]
	if bytes.Contains(body, []byte("spoof-key")) {
		t.Fatal("spoofed sessionKey survived InjectGatewayLogin")
	}
	if !bytes.Contains(body, []byte("real-skey")) || !bytes.Contains(body, []byte("US")) {
		t.Fatalf("expected real-skey and preserved field 3 in %x", body)
	}
	// Non-login frames (msgid != 0) must pass through untouched.
	nonLogin := []byte{'G', 0x48, 1, 2, 3, 4, 5, 6, 7, 8, 0, 1, 0x08, 0x0a}
	if !bytes.Equal(InjectGatewayLogin(nonLogin, "real-skey", 10), nonLogin) {
		t.Fatal("non-login gateway frame was unexpectedly modified")
	}
}

func TestLateKickKeepsNewerLogin(t *testing.T) {
	s := &BrowserSession{}
	s.SetAuth("", "", "auth-1", "key-1", "10", "", "", "")
	s.SetAuth("", "", "auth-2", "key-2", "10", "", "", "")
	s.ClearAuthOf("key-1")
	if !s.Authenticated() {
		t.Fatal("a kick for the old session key ended the new login")
	}
	s.ClearAuthOf("key-2")
	if s.Authenticated() {
		t.Fatal("a kick for the current session key must end the login")
	}
}

func TestSessionStorePrunesIdleSessions(t *testing.T) {
	st := NewSessionStore()
	now := time.Now()
	guest := &BrowserSession{lastSeen: now.Add(-2 * guestMaxAge)}
	player := &BrowserSession{lastSeen: now.Add(-2 * guestMaxAge), avAuth: "a"}
	gone := &BrowserSession{lastSeen: now.Add(-2 * sessionMaxAge), avAuth: "a"}
	st.sessions["guest"], st.sessions["player"], st.sessions["gone"] = guest, player, gone
	st.prune(now)
	if len(st.sessions) != 1 || st.sessions["player"] != player {
		t.Fatalf("unexpected survivors: %v", st.sessions)
	}
}

func TestCreateAvatarReplyIsReadDespiteGzip(t *testing.T) {
	cherry := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body := []byte(`{"result":{"avatarId":"77","name":"Berry","sessionKey":"key-9"}}`)
		if strings.Contains(r.Header.Get("Accept-Encoding"), "gzip") {
			w.Header().Set("Content-Encoding", "gzip")
			zw := gzip.NewWriter(w)
			_, _ = zw.Write(body)
			_ = zw.Close()
			return
		}
		_, _ = w.Write(body)
	}))
	defer cherry.Close()
	srv := New(config.Config{UpstreamHTTPS: cherry.URL, APIRate: 100, StaticRate: 100, ConnsPerIP: 4}, nil)
	defer srv.Close()
	sess := &BrowserSession{ID: "sid", lastSeen: time.Now()}
	sess.SetAuth("", "", "auth", "key-1", "0", "", "", "")
	srv.sessions.sessions["sid"] = sess
	req := httptest.NewRequest(http.MethodPost, "/v4/create/avatar", strings.NewReader("{}"))
	req.Header.Set("Accept-Encoding", "gzip, br")
	req.AddCookie(&http.Cookie{Name: sessionCookieName, Value: "sid"})
	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if _, key, aid := sess.Credentials(); aid != "77" || key != "key-9" {
		t.Fatalf("session not updated from the reply: aid=%q key=%q", aid, key)
	}
	if !strings.Contains(rec.Body.String(), `"avatarId":"77"`) {
		t.Fatalf("browser got %q", rec.Body.String())
	}
}

func TestSignInsAreLimitedPerBrowser(t *testing.T) {
	srv := New(config.Config{UpstreamHTTPS: "http://127.0.0.1:1", APIRate: 100, StaticRate: 100, ConnsPerIP: 4}, nil)
	defer srv.Close()
	last := 0
	for range loginBurst + 1 {
		rec := httptest.NewRecorder()
		srv.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/auth/start", nil))
		last = rec.Code
	}
	if last != http.StatusTooManyRequests {
		t.Fatalf("got HTTP %d after the burst, want 429", last)
	}
}

func TestBootstrapClearsSupersededSessionAndBlocksUnauthPopups(t *testing.T) {
	// Fake Cherry server matching Cherry's real economy/popup.go behavior: unauthenticated /v4/popup/* returns
	// {"result":true} and active rows, while /v4/checkSession returns 404 once a login has been ended elsewhere.
	checkStatus := http.StatusOK
	popupHits := 0
	lastPopupCookie := ""
	cherry := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/cherry/v1/info":
			_, _ = w.Write([]byte(`{"contract":1,"name":"Test Cherry","server":"cherry test","auth":["discord"]}`))
		case "/v4/checkSession":
			if checkStatus != http.StatusOK {
				w.WriteHeader(checkStatus)
				_, _ = w.Write([]byte(`{"errorCode":"404"}`))
				return
			}
			w.Header().Add("Set-Cookie", `AV_AUTH="av-rotated"; Path=/`)
			_, _ = w.Write([]byte(`{"result":{"sessionKey":"skey-1","aid":"10"}}`))
		case "/v4/popup/isExists":
			popupHits++
			lastPopupCookie = r.Header.Get("Cookie")
			_, _ = w.Write([]byte(`{"result":true}`))
		case "/v4/popup/list":
			popupHits++
			lastPopupCookie = r.Header.Get("Cookie")
			_, _ = w.Write([]byte(`{"result":[{"popupNo":9350}]}`))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer cherry.Close()

	cfg := config.Default()
	cfg.UpstreamHTTPS = cherry.URL
	cfg.UpstreamInsecureTLS = true
	cfg.WebDir = ""

	srv := New(cfg, nil)
	defer srv.Close()
	ts := httptest.NewServer(srv)
	defer ts.Close()

	// 1. Logged-out browser: /v4/popup/* is rejected at the bridge (401, no-store) and never reaches Cherry.
	for _, path := range []string{"/v4/popup/isExists", "/v4/popup/list"} {
		resp, err := http.Get(ts.URL + path)
		if err != nil {
			t.Fatal(err)
		}
		resp.Body.Close()
		if resp.StatusCode != http.StatusUnauthorized || resp.Header.Get("Cache-Control") != "no-store" {
			t.Fatalf("logged-out %s: status=%d cache=%q, want 401 no-store", path, resp.StatusCode, resp.Header.Get("Cache-Control"))
		}
	}
	if popupHits != 0 {
		t.Fatalf("logged-out popup requests reached Cherry %d times", popupHits)
	}

	// 2. Signed-in browser without an avatar yet (aid="0"): /v4/popup/* stays blocked so PopupDay is not consumed early.
	preAvatar := &BrowserSession{ID: "sid-pre", lastSeen: time.Now()}
	preAvatar.SetAuth("", "", "av-pre", "skey-pre", "0", "", "", "")
	srv.sessions.sessions["sid-pre"] = preAvatar
	req, _ := http.NewRequest(http.MethodGet, ts.URL+"/v4/popup/isExists", nil)
	req.AddCookie(&http.Cookie{Name: sessionCookieName, Value: "sid-pre"})
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusUnauthorized || popupHits != 0 {
		t.Fatalf("pre-avatar /v4/popup/isExists: status=%d hits=%d, want 401 and 0", resp.StatusCode, popupHits)
	}

	// 3. Signed-in browser with an avatar: bootstrap verifies /v4/checkSession, rotates AV_AUTH, and proxies /v4/popup/*.
	sess := &BrowserSession{ID: "sid-ok", lastSeen: time.Now()}
	sess.SetAuth("", "", "av-old", "skey-1", "10", "", "", "")
	srv.sessions.sessions["sid-ok"] = sess

	req, _ = http.NewRequest(http.MethodGet, ts.URL+"/api/bootstrap", nil)
	req.AddCookie(&http.Cookie{Name: sessionCookieName, Value: "sid-ok"})
	resp, err = http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	var boot struct {
		LoggedIn bool            `json:"loggedIn"`
		Account  *AccountSummary `json:"account"`
	}
	_ = json.NewDecoder(resp.Body).Decode(&boot)
	resp.Body.Close()
	if !boot.LoggedIn || boot.Account == nil || boot.Account.AID != "10" {
		t.Fatalf("valid bootstrap = %+v, want loggedIn=true aid=10", boot)
	}

	req, _ = http.NewRequest(http.MethodGet, ts.URL+"/v4/popup/isExists", nil)
	req.AddCookie(&http.Cookie{Name: sessionCookieName, Value: "sid-ok"})
	resp, err = http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusOK || resp.Header.Get("Cache-Control") != "no-store" {
		t.Fatalf("authed /v4/popup/isExists: status=%d cache=%q", resp.StatusCode, resp.Header.Get("Cache-Control"))
	}
	if popupHits != 1 || !strings.Contains(lastPopupCookie, `AV_AUTH="av-rotated"`) {
		t.Fatalf("expected rotated AV_AUTH upstream on popup check, hits=%d cookie=%q", popupHits, lastPopupCookie)
	}

	// 4. Transient 500 on /v4/checkSession must NOT clear a live login.
	checkStatus = http.StatusInternalServerError
	req, _ = http.NewRequest(http.MethodGet, ts.URL+"/api/bootstrap", nil)
	req.AddCookie(&http.Cookie{Name: sessionCookieName, Value: "sid-ok"})
	resp, err = http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	boot = struct {
		LoggedIn bool            `json:"loggedIn"`
		Account  *AccountSummary `json:"account"`
	}{}
	_ = json.NewDecoder(resp.Body).Decode(&boot)
	resp.Body.Close()
	if !boot.LoggedIn || !sess.Authenticated() {
		t.Fatalf("transient 500 cleared session: boot=%+v authed=%v", boot, sess.Authenticated())
	}

	// 5. Once Cherry invalidates the session (404, e.g. signed in or logged out in the app), bootstrap clears auth
	// immediately and reports loggedIn=false without refreshing SB_SID; /v4/popup/* is blocked again.
	checkStatus = http.StatusNotFound
	req, _ = http.NewRequest(http.MethodGet, ts.URL+"/api/bootstrap", nil)
	req.AddCookie(&http.Cookie{Name: sessionCookieName, Value: "sid-ok"})
	resp, err = http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	boot = struct {
		LoggedIn bool            `json:"loggedIn"`
		Account  *AccountSummary `json:"account"`
	}{}
	_ = json.NewDecoder(resp.Body).Decode(&boot)
	resp.Body.Close()
	if boot.LoggedIn || boot.Account != nil || sess.Authenticated() {
		t.Fatalf("404 bootstrap did not clear session: boot=%+v authed=%v", boot, sess.Authenticated())
	}
	if len(resp.Header.Values("Set-Cookie")) != 0 {
		t.Fatalf("404 bootstrap unexpectedly refreshed cookie: %v", resp.Header.Values("Set-Cookie"))
	}

	req, _ = http.NewRequest(http.MethodGet, ts.URL+"/v4/popup/isExists", nil)
	req.AddCookie(&http.Cookie{Name: sessionCookieName, Value: "sid-ok"})
	resp, err = http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusUnauthorized || popupHits != 1 {
		t.Fatalf("post-expiry /v4/popup/isExists: status=%d hits=%d, want 401 and 1", resp.StatusCode, popupHits)
	}
}

func TestProfileMediaPrefixProxy(t *testing.T) {
	cherry := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/r/lineplay/pr/77_1798500000" || r.URL.Path == "/lineplay/pr/77_1798500000" {
			w.Header().Set("Content-Type", "image/png")
			_, _ = w.Write([]byte("\x89PNG\r\n\x1a\n"))
			return
		}
		http.NotFound(w, r)
	}))
	defer cherry.Close()

	cfg := config.Default()
	cfg.UpstreamHTTPS = cherry.URL
	cfg.UpstreamInsecureTLS = true
	srv := New(cfg, nil)
	defer srv.Close()
	ts := httptest.NewServer(srv)
	defer ts.Close()

	for _, p := range []string{"/lineplay/pr/77_1798500000", "/r/lineplay/pr/77_1798500000"} {
		resp, err := http.Get(ts.URL + p)
		if err != nil {
			t.Fatal(err)
		}
		body, _ := io.ReadAll(resp.Body)
		resp.Body.Close()
		if resp.StatusCode != http.StatusOK || string(body) != "\x89PNG\r\n\x1a\n" {
			t.Fatalf("GET %s: status=%d body=%q", p, resp.StatusCode, body)
		}
	}
}

func TestProxyNormalizesLegacyDiaryImageURL(t *testing.T) {
	var seen []string
	cherry := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw, _ := io.ReadAll(r.Body)
		seen = append(seen, string(raw))
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"result":{}}`))
	}))
	defer cherry.Close()

	cfg := config.Default()
	cfg.UpstreamHTTPS = cherry.URL
	cfg.UpstreamInsecureTLS = true
	srv := New(cfg, nil)
	defer srv.Close()
	ts := httptest.NewServer(srv)
	defer ts.Close()

	legacy := `{"avatarId":"42","content":"hi","openState":"public","imageTypeKind":"obs","images":[{"imageUrl":"/lineplay/d/download.nhn?userid=42&ctime=1760000000&oid=42_1760000000"}]}`
	resp, err := http.Post(ts.URL+"/v4/diary2/ext/write", "application/json", strings.NewReader(legacy))
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("write status = %d, want 200", resp.StatusCode)
	}
	var got struct {
		Images []struct {
			ImageURL string `json:"imageUrl"`
		} `json:"images"`
	}
	if err := json.Unmarshal([]byte(seen[0]), &got); err != nil {
		t.Fatalf("decode forwarded write: %v", err)
	}
	want := "lineplay/d/download.nhn?oid=42_1760000000&ctime=1760000000&userid=42"
	if len(got.Images) != 1 || got.Images[0].ImageURL != want {
		t.Fatalf("forwarded write imageUrl = %+v, want %q", got.Images, want)
	}

	canonical := `{"diaryNo":"9","avatarId":"42","content":"edit","openState":"public","imageTypeKind":"obs","images":[{"imageUrl":"lineplay/d/download.nhn?oid=42_1760000000&ctime=1760000000&userid=42"}]}`
	resp, err = http.Post(ts.URL+"/v4/diary2/ext/modify", "application/json", strings.NewReader(canonical))
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	if seen[1] != canonical {
		t.Fatalf("already-canonical modify body mutated:\ngot:  %s\nwant: %s", seen[1], canonical)
	}
}
