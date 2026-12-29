package bridge

import (
	"bytes"
	"context"
	"crypto/md5"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"sync"
	"time"
)

// guestSecret matches Cherry's X-LINEPLAY-ACNT verification: md5hex(uniqueCode + guestSecret).
// Static-confirmed in Cherry internal/web/http.go (`guestSecret`) and libgame.so.
const guestSecret = "vocky7dkd722i1u8ak84o"

// webReturn is the return address of a sign-in on a public site. Cherry accepts only the app or a loopback address, and
// no browser ever opens this one: handleDiscordCallback reads Cherry's answer itself.
const webReturn = "http://127.0.0.1:1024/raspberry/cb"

var validDevName = regexp.MustCompile(`^[A-Za-z0-9_-]{1,24}$`)

type CherryInfo struct {
	Contract int            `json:"contract"`
	Name     string         `json:"name"`
	Server   string         `json:"server"`
	Auth     []string       `json:"auth"`
	Ports    map[string]int `json:"ports"`
}

type oauthPending struct {
	sessionID string
	verifier  string
	state     string
	returnURL string
	originURL string
	created   time.Time
}

type authCoordinator struct {
	server *Server

	infoMu    sync.Mutex
	infoCache *CherryInfo
	infoAt    time.Time

	cbMu        sync.Mutex
	cbListener  net.Listener
	cbServer    *http.Server
	cbPort      int
	pending     map[string]*oauthPending // keyed by client state
	loopbackErr error
}

func newAuthCoordinator(s *Server) *authCoordinator {
	return &authCoordinator{
		server:  s,
		pending: make(map[string]*oauthPending),
	}
}

func (a *authCoordinator) Close() {
	a.cbMu.Lock()
	srv := a.cbServer
	a.cbServer = nil
	a.cbListener = nil
	a.cbPort = 0
	a.cbMu.Unlock()
	if srv != nil {
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()
		_ = srv.Shutdown(ctx)
	}
}

func (a *authCoordinator) ensureLoopback() (int, error) {
	a.cbMu.Lock()
	defer a.cbMu.Unlock()
	if a.cbListener != nil && a.cbPort > 0 {
		return a.cbPort, nil
	}
	bindAddr := fmt.Sprintf("127.0.0.1:%d", a.server.cfg.AuthLoopbackPort)
	ln, err := net.Listen("tcp", bindAddr)
	if err != nil {
		return 0, fmt.Errorf("auth loopback listen %s: %w", bindAddr, err)
	}
	port := ln.Addr().(*net.TCPAddr).Port
	mux := http.NewServeMux()
	mux.HandleFunc("/raspberry/cb", a.handleLoopbackCallback)
	srv := &http.Server{
		Handler:           mux,
		ReadHeaderTimeout: 10 * time.Second,
	}
	a.cbListener = ln
	a.cbServer = srv
	a.cbPort = port
	go func() {
		if err := srv.Serve(ln); err != nil && !errors.Is(err, http.ErrServerClosed) {
			a.server.logger.Printf("strawberry: auth loopback server error: %v", err)
		}
	}()
	a.server.logger.Printf("strawberry: auth loopback callback listening on http://127.0.0.1:%d/raspberry/cb", port)
	return port, nil
}

func (a *authCoordinator) FetchInfo(ctx context.Context) (*CherryInfo, error) {
	a.infoMu.Lock()
	if a.infoCache != nil && time.Since(a.infoAt) < 30*time.Second {
		cp := *a.infoCache
		a.infoMu.Unlock()
		return &cp, nil
	}
	a.infoMu.Unlock()

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, a.server.cfg.UpstreamHTTPS+"/cherry/v1/info", nil)
	if err != nil {
		return nil, err
	}
	resp, err := a.server.httpClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("cherry /cherry/v1/info returned HTTP %d", resp.StatusCode)
	}
	var info CherryInfo
	if err := json.NewDecoder(io.LimitReader(resp.Body, 16<<10)).Decode(&info); err != nil {
		return nil, fmt.Errorf("decode /cherry/v1/info: %w", err)
	}
	a.infoMu.Lock()
	a.infoCache = &info
	a.infoAt = time.Now()
	a.infoMu.Unlock()
	cp := info
	return &cp, nil
}

func (a *authCoordinator) newPKCE() (verifier, challenge, state string) {
	verifier = randomToken(32) // 43 base64url chars (no padding)
	sum := sha256.Sum256([]byte(verifier))
	challenge = base64.RawURLEncoding.EncodeToString(sum[:]) // exact 43 chars
	state = randomToken(24)                                  // 32 base64url chars (within 16..64)
	return verifier, challenge, state
}

func (a *authCoordinator) storePending(p *oauthPending) {
	now := time.Now()
	a.cbMu.Lock()
	for k, v := range a.pending {
		if now.Sub(v.created) > 10*time.Minute {
			delete(a.pending, k)
		}
	}
	a.pending[p.state] = p
	a.cbMu.Unlock()
}

func (a *authCoordinator) takePending(state string) *oauthPending {
	a.cbMu.Lock()
	p := a.pending[state]
	delete(a.pending, state)
	a.cbMu.Unlock()
	if p != nil && time.Since(p.created) > 10*time.Minute {
		return nil
	}
	return p
}

// handleDiscordCallback is where Discord sends every sign-in when upstream.public-https is set: Cherry's
// auth.discord.redirect then names this site. App players are sent straight on to Cherry. For a browser with a sign-in
// open here, the bridge makes the visit to Cherry and keeps the ticket.
func (a *authCoordinator) handleDiscordCallback(w http.ResponseWriter, r *http.Request) {
	public := a.server.cfg.UpstreamPublicHTTPS
	if public == "" || r.Method != http.MethodGet {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Referrer-Policy", "no-referrer")
	const failed = "/?auth_error=expired"
	target := r.URL.Path + "?" + r.URL.RawQuery
	sess := a.server.sessions.Get(r)
	if sess == nil || !a.hasPending(sess.ID) {
		http.Redirect(w, r, public+target, http.StatusFound)
		return
	}

	req, err := http.NewRequestWithContext(r.Context(), http.MethodGet, a.server.cfg.UpstreamHTTPS+target, nil)
	if err != nil {
		http.Redirect(w, r, failed, http.StatusFound)
		return
	}
	req.Header.Set("User-Agent", r.UserAgent())
	client := &http.Client{
		Transport:     a.server.httpTransport,
		Timeout:       25 * time.Second, // Cherry makes up to three calls to Discord, 5 seconds each
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}
	resp, err := client.Do(req)
	if err != nil {
		a.server.logger.Printf("strawberry: discord callback: cherry unreachable")
		http.Redirect(w, r, failed, http.StatusFound)
		return
	}
	defer resp.Body.Close()
	loc, err := url.Parse(resp.Header.Get("Location"))
	if err != nil || resp.StatusCode >= http.StatusBadRequest {
		http.Redirect(w, r, failed, http.StatusFound)
		return
	}
	if a.pendingFor(loc.Query().Get("state"), sess.ID) {
		r2 := r.Clone(r.Context())
		r2.URL = loc
		a.handleLoopbackCallback(w, r2)
		return
	}
	if strings.HasPrefix(loc.String(), webReturn) {
		// Another browser began this sign-in. Finishing it would sign that browser in to this player's account.
		http.Redirect(w, r, failed, http.StatusFound)
		return
	}
	// The app, on a phone whose browser also has a sign-in open here: hand over Cherry's answer unchanged.
	for _, h := range []string{"Location", "Content-Type", "Content-Security-Policy", "X-Content-Type-Options"} {
		if v := resp.Header.Get(h); v != "" {
			w.Header().Set(h, v)
		}
	}
	w.WriteHeader(resp.StatusCode)
	_, _ = io.Copy(w, io.LimitReader(resp.Body, 64<<10))
}

func (a *authCoordinator) hasPending(sessionID string) bool {
	a.cbMu.Lock()
	defer a.cbMu.Unlock()
	for _, p := range a.pending {
		if p.sessionID == sessionID && time.Since(p.created) <= 10*time.Minute {
			return true
		}
	}
	return false
}

func (a *authCoordinator) pendingFor(state, sessionID string) bool {
	a.cbMu.Lock()
	defer a.cbMu.Unlock()
	p := a.pending[state]
	return p != nil && p.sessionID == sessionID
}

func (a *authCoordinator) handleLoopbackCallback(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Referrer-Policy", "no-referrer")

	q := r.URL.Query()
	state := q.Get("state")
	p := a.takePending(state)
	if p == nil {
		http.Error(w, "Sign-in session expired or invalid. Return to Strawberry and try again.", http.StatusBadRequest)
		return
	}

	origin := p.originURL
	if origin == "" {
		origin = "/"
	}

	if errCode := q.Get("error"); errCode != "" {
		http.Redirect(w, r, origin+"?auth_error="+url.QueryEscape(errCode), http.StatusFound)
		return
	}
	ticket := q.Get("ticket")
	if ticket == "" {
		http.Redirect(w, r, origin+"?auth_error=missing_ticket", http.StatusFound)
		return
	}

	sess := a.server.sessions.getByID(p.sessionID)
	if sess == nil {
		http.Redirect(w, r, origin+"?auth_error=session_lost", http.StatusFound)
		return
	}

	if err := a.completeExchangeAndLogin(r.Context(), sess, ticket, p.verifier); err != nil {
		a.server.logger.Printf("strawberry: auth callback exchange failed: %v", err)
		http.Redirect(w, r, origin+"?auth_error=exchange_failed", http.StatusFound)
		return
	}
	http.Redirect(w, r, origin+"?auth=ok", http.StatusFound)
}

func (a *authCoordinator) completeDevFake(ctx context.Context, sess *BrowserSession, asName string) error {
	if asName != "" && !validDevName.MatchString(asName) {
		return fmt.Errorf("invalid dev-fake account name")
	}
	port, err := a.ensureLoopback()
	if err != nil {
		return err
	}
	verifier, challenge, state := a.newPKCE()
	retURL := fmt.Sprintf("http://127.0.0.1:%d/raspberry/cb", port)

	startURL := fmt.Sprintf("%s/auth/v1/discord/start?challenge=%s&return=%s&state=%s",
		a.server.cfg.UpstreamHTTPS,
		url.QueryEscape(challenge),
		url.QueryEscape(retURL),
		url.QueryEscape(state),
	)
	if asName != "" {
		startURL += "&as=" + url.QueryEscape(asName)
	}

	// Follow redirects manually so we capture the loopback redirect with ticket cleanly without leaving the process.
	noRedirectClient := &http.Client{
		Transport: a.server.httpTransport,
		Timeout:   15 * time.Second,
		CheckRedirect: func(*http.Request, []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}

	cur := startURL
	var finalLoc *url.URL
	for hop := 0; hop < 4; hop++ {
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, cur, nil)
		if err != nil {
			return err
		}
		resp, err := noRedirectClient.Do(req)
		if err != nil {
			return fmt.Errorf("dev-fake hop %d: %w", hop, err)
		}
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4<<10))
		resp.Body.Close()

		if resp.StatusCode != http.StatusFound && resp.StatusCode != http.StatusSeeOther {
			return fmt.Errorf("dev-fake hop %d unexpected HTTP %d", hop, resp.StatusCode)
		}
		loc, err := url.Parse(resp.Header.Get("Location"))
		if err != nil {
			return fmt.Errorf("dev-fake bad redirect: %w", err)
		}
		if !loc.IsAbs() {
			base, _ := url.Parse(cur)
			loc = base.ResolveReference(loc)
		}
		if loc.Host == fmt.Sprintf("127.0.0.1:%d", port) && loc.Path == "/raspberry/cb" {
			finalLoc = loc
			break
		}
		cur = loc.String()
	}
	if finalLoc == nil {
		return errors.New("dev-fake did not redirect back to loopback callback")
	}
	q := finalLoc.Query()
	if q.Get("state") != state {
		return errors.New("dev-fake state mismatch")
	}
	if errCode := q.Get("error"); errCode != "" {
		return fmt.Errorf("cherry auth error: %s", errCode)
	}
	ticket := q.Get("ticket")
	if ticket == "" {
		return errors.New("dev-fake missing ticket")
	}
	return a.completeExchangeAndLogin(ctx, sess, ticket, verifier)
}

func (a *authCoordinator) completeExchangeAndLogin(ctx context.Context, sess *BrowserSession, ticket, verifier string) error {
	body, _ := json.Marshal(struct {
		Ticket   string `json:"ticket"`
		Verifier string `json:"verifier"`
	}{Ticket: ticket, Verifier: verifier})

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, a.server.cfg.UpstreamHTTPS+"/auth/v1/exchange", bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := a.server.httpClient.Do(req)
	if err != nil {
		return fmt.Errorf("exchange request: %w", err)
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(resp.Body, 16<<10))
	if resp.StatusCode != http.StatusOK {
		var errResp struct {
			Error string `json:"error"`
		}
		_ = json.Unmarshal(raw, &errResp)
		if errResp.Error != "" {
			return fmt.Errorf("exchange refused (%d): %s", resp.StatusCode, errResp.Error)
		}
		return fmt.Errorf("exchange returned HTTP %d", resp.StatusCode)
	}
	var ex struct {
		UniqueCode string `json:"uniqueCode"`
		AID        string `json:"aid"`
		New        bool   `json:"new"`
	}
	if err := json.Unmarshal(raw, &ex); err != nil || ex.UniqueCode == "" {
		return errors.New("invalid exchange response")
	}
	return a.loginWithUniqueCode(ctx, sess, ex.UniqueCode)
}

func (a *authCoordinator) loginWithUniqueCode(ctx context.Context, sess *BrowserSession, uniqueCode string) error {
	// 1. POST /v4/account/guest/generate with X-LINEPLAY-ACNT = md5hex(uniqueCode + guestSecret)
	genBody, _ := json.Marshal(struct {
		UniqueCode string `json:"uniqueCode"`
	}{UniqueCode: uniqueCode})
	acntSum := md5.Sum([]byte(uniqueCode + guestSecret))
	acntHeader := hex.EncodeToString(acntSum[:])

	genReq, err := http.NewRequestWithContext(ctx, http.MethodPost, a.server.cfg.UpstreamHTTPS+"/v4/account/guest/generate", bytes.NewReader(genBody))
	if err != nil {
		return err
	}
	genReq.Header.Set("Content-Type", "application/json")
	genReq.Header.Set("X-LINEPLAY-ACNT", acntHeader)
	genResp, err := a.server.httpClient.Do(genReq)
	if err != nil {
		return fmt.Errorf("guest/generate: %w", err)
	}
	genRaw, _ := io.ReadAll(io.LimitReader(genResp.Body, 16<<10))
	genResp.Body.Close()
	if genResp.StatusCode != http.StatusOK {
		return fmt.Errorf("guest/generate returned HTTP %d", genResp.StatusCode)
	}
	var genResult struct {
		Result struct {
			Provider    string `json:"provider"`
			AccessToken string `json:"accessToken"`
		} `json:"result"`
	}
	if err := json.Unmarshal(genRaw, &genResult); err != nil || genResult.Result.AccessToken == "" {
		return errors.New("guest/generate missing accessToken")
	}

	// Cherry kicks the account's previous sockets when a new session starts. Ours close first, so this browser does not
	// mistake its own new login for someone else's.
	sess.CloseAllWS()

	// 2. GET /v4/createSession with Cookie: cc=<accessToken>
	csReq, err := http.NewRequestWithContext(ctx, http.MethodGet, a.server.cfg.UpstreamHTTPS+"/v4/createSession", nil)
	if err != nil {
		return err
	}
	csReq.Header.Set("Cookie", "cc="+genResult.Result.AccessToken)
	csResp, err := a.server.httpClient.Do(csReq)
	if err != nil {
		return fmt.Errorf("createSession: %w", err)
	}
	csRaw, _ := io.ReadAll(io.LimitReader(csResp.Body, 32<<10))
	csResp.Body.Close()
	if csResp.StatusCode != http.StatusOK {
		return fmt.Errorf("createSession returned HTTP %d", csResp.StatusCode)
	}
	avAuth := extractAVAuthCookie(csResp.Header.Values("Set-Cookie"))
	if avAuth == "" {
		return errors.New("createSession missing AV_AUTH cookie")
	}
	var csResult struct {
		Result struct {
			SessionKey   string `json:"sessionKey"`
			Mid          string `json:"mid"`
			AvatarUserID string `json:"avatarUserId"`
			AID          string `json:"aid"`
			LineID       string `json:"lineId"`
		} `json:"result"`
	}
	if err := json.Unmarshal(csRaw, &csResult); err != nil || csResult.Result.SessionKey == "" {
		return errors.New("createSession missing sessionKey")
	}

	sess.SetAuth(
		uniqueCode,
		genResult.Result.AccessToken,
		avAuth,
		csResult.Result.SessionKey,
		csResult.Result.AID,
		csResult.Result.Mid,
		csResult.Result.AvatarUserID,
		csResult.Result.LineID,
	)

	// Best-effort fetch profile display name when avatar already exists.
	if csResult.Result.AID != "" && csResult.Result.AID != "0" {
		if name := a.fetchAvatarName(ctx, avAuth, csResult.Result.AID); name != "" {
			sess.UpdateAvatar(csResult.Result.AID, name, "")
		}
	}
	return nil
}

func (a *authCoordinator) fetchAvatarName(ctx context.Context, avAuth, aid string) string {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, a.server.cfg.UpstreamHTTPS+"/v4/avatar/"+url.PathEscape(aid), nil)
	if err != nil {
		return ""
	}
	req.Header.Set("Cookie", fmt.Sprintf(`AV_AUTH="%s"`, avAuth))
	resp, err := a.server.httpClient.Do(req)
	if err != nil {
		return ""
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return ""
	}
	var out struct {
		Result struct {
			Name string `json:"name"`
		} `json:"result"`
	}
	if json.NewDecoder(io.LimitReader(resp.Body, 32<<10)).Decode(&out) == nil {
		return out.Result.Name
	}
	return ""
}

func (a *authCoordinator) handleBootstrap(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	info, err := a.FetchInfo(r.Context())
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]any{
			"error":  "cherry_unreachable",
			"detail": err.Error(),
		})
		return
	}
	sess := a.server.sessions.Get(r)
	var summary *AccountSummary
	if sess != nil && sess.Authenticated() {
		// Match native CheckAutoLogin (0x1ca9470): confirm the stored Cherry session before reporting loggedIn=true.
		// A 404 clears the superseded/ended login so the browser lands cleanly on the sign-in screen without running
		// startup scenes or popups. Transient errors keep the session intact.
		if ok, err := a.verifyUpstreamSession(r.Context(), sess); ok || err != nil {
			summary = sess.Summary()
		}
	}
	if summary != nil {
		setSessionCookie(w, r, sess.ID) // the login lasts a day from the last visit, not from the sign-in
	}
	brandName := strings.TrimSpace(a.server.cfg.BrandName)
	if brandName == "" {
		brandName = "LINE PLAY"
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"brandName":     brandName,
		"serverName":    info.Name,
		"serverVersion": info.Server,
		"contract":      info.Contract,
		"authModes":     info.Auth,
		"cdnHost":       a.server.cfg.CDNHost,
		"loggedIn":      summary != nil,
		"account":       summary,
	})
}

func (a *authCoordinator) handleAuthStart(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	var reqBody struct {
		As string `json:"as"`
	}
	_ = json.NewDecoder(io.LimitReader(r.Body, 4<<10)).Decode(&reqBody)

	info, err := a.FetchInfo(r.Context())
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]any{"error": "cherry_unreachable"})
		return
	}
	sess := a.server.sessions.GetOrCreate(w, r)

	mode := ""
	if len(info.Auth) > 0 {
		mode = info.Auth[0]
	}

	switch mode {
	case "dev-fake":
		asName := strings.TrimSpace(reqBody.As)
		if asName == "" {
			asName = "strawberry"
		}
		if err := a.completeDevFake(r.Context(), sess, asName); err != nil {
			a.server.logger.Printf("strawberry: dev-fake sign-in failed: %v", err)
			writeJSON(w, http.StatusBadGateway, map[string]any{"error": err.Error()})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"mode":     "dev-fake",
			"loggedIn": true,
			"account":  sess.Summary(),
		})
	case "lab-guest":
		code := newUUIDv4()
		if err := a.loginWithUniqueCode(r.Context(), sess, code); err != nil {
			a.server.logger.Printf("strawberry: lab-guest sign-in failed: %v", err)
			writeJSON(w, http.StatusBadGateway, map[string]any{"error": err.Error()})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"mode":     "lab-guest",
			"loggedIn": true,
			"account":  sess.Summary(),
		})
	case "discord":
		verifier, challenge, state := a.newPKCE()
		cherryURL, retURL, originURL := a.server.cfg.UpstreamPublicHTTPS, webReturn, "/"
		if cherryURL == "" { // the player's browser runs on this computer
			port, err := a.ensureLoopback()
			if err != nil {
				writeJSON(w, http.StatusInternalServerError, map[string]any{"error": err.Error()})
				return
			}
			scheme := "http"
			if r.TLS != nil || r.Header.Get("X-Forwarded-Proto") == "https" {
				scheme = "https"
			}
			cherryURL = a.server.cfg.UpstreamHTTPS
			retURL = fmt.Sprintf("http://127.0.0.1:%d/raspberry/cb", port)
			originURL = fmt.Sprintf("%s://%s/", scheme, r.Host)
		}
		a.storePending(&oauthPending{
			sessionID: sess.ID,
			verifier:  verifier,
			state:     state,
			returnURL: retURL,
			originURL: originURL,
			created:   time.Now(),
		})
		authURL := fmt.Sprintf("%s/auth/v1/discord/start?challenge=%s&return=%s&state=%s",
			cherryURL,
			url.QueryEscape(challenge),
			url.QueryEscape(retURL),
			url.QueryEscape(state),
		)
		writeJSON(w, http.StatusOK, map[string]any{
			"mode":         "discord",
			"authorizeUrl": authURL,
		})
	default:
		writeJSON(w, http.StatusBadGateway, map[string]any{"error": "unsupported_auth_mode", "mode": mode})
	}
}

// verifyUpstreamSession confirms sess against Cherry's GET /v4/checkSession (native CheckAutoLogin 0x1ca9470).
// A 404 clears the ended/superseded session and returns (false, nil); a 200 updates any rotated AV_AUTH/aid/sessionKey
// and returns (true, nil). Transport or non-200/404 errors keep sess intact and return an error.
func (a *authCoordinator) verifyUpstreamSession(ctx context.Context, sess *BrowserSession) (bool, error) {
	avAuth, sessionKey, _ := sess.Credentials()
	if avAuth == "" || sessionKey == "" {
		return false, nil
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, a.server.cfg.UpstreamHTTPS+"/v4/checkSession", nil)
	if err != nil {
		return false, err
	}
	req.Header.Set("Cookie", fmt.Sprintf(`AV_AUTH="%s"`, avAuth))
	resp, err := a.server.httpClient.Do(req)
	if err != nil {
		return false, errors.New("cherry_unreachable")
	}
	raw, _ := io.ReadAll(io.LimitReader(resp.Body, 32<<10))
	resp.Body.Close()

	if resp.StatusCode == http.StatusNotFound {
		// CONTRACT §1.2: checkSession 404 means session ended (duplicate login / logout / delete / ban).
		sess.ClearAuthOf(sessionKey)
		return false, nil
	}
	if resp.StatusCode != http.StatusOK {
		return false, fmt.Errorf("checkSession HTTP %d", resp.StatusCode)
	}
	if nextAuth := extractAVAuthCookie(resp.Header.Values("Set-Cookie")); nextAuth != "" {
		sess.UpdateAVAuth(nextAuth)
	}
	var cs struct {
		Result struct {
			AID        string `json:"aid"`
			SessionKey string `json:"sessionKey"`
		} `json:"result"`
	}
	if json.Unmarshal(raw, &cs) == nil {
		sess.UpdateAvatar(cs.Result.AID, "", cs.Result.SessionKey)
	}
	return true, nil
}

func (a *authCoordinator) handleSessionCheck(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	sess := a.server.sessions.Get(r)
	if sess == nil || !sess.Authenticated() {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"loggedIn": false})
		return
	}
	ok, err := a.verifyUpstreamSession(r.Context(), sess)
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]any{"error": err.Error()})
		return
	}
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]any{
			"loggedIn": false,
			"error":    "session_expired",
		})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"loggedIn": true,
		"account":  sess.Summary(),
	})
}

func (a *authCoordinator) handleLogout(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	sess := a.server.sessions.Get(r)
	if sess != nil {
		avAuth, _, _ := sess.Credentials()
		if avAuth != "" {
			req, err := http.NewRequestWithContext(r.Context(), http.MethodPut, a.server.cfg.UpstreamHTTPS+"/v4/sessionout", strings.NewReader("null"))
			if err == nil {
				req.Header.Set("Content-Type", "application/json")
				req.Header.Set("Cookie", fmt.Sprintf(`AV_AUTH="%s"`, avAuth))
				if resp, err := a.server.httpClient.Do(req); err == nil {
					_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4<<10))
					resp.Body.Close()
				}
			}
		}
		sess.ClearAuth()
	}
	writeJSON(w, http.StatusOK, map[string]any{"loggedIn": false})
}

func extractAVAuthCookie(setCookies []string) string {
	for _, header := range setCookies {
		parts := strings.Split(header, ";")
		if len(parts) == 0 {
			continue
		}
		k, v, ok := strings.Cut(strings.TrimSpace(parts[0]), "=")
		if !ok || k != "AV_AUTH" {
			continue
		}
		return strings.Trim(strings.TrimSpace(v), `"`)
	}
	return ""
}

func newUUIDv4() string {
	var b [16]byte
	if _, err := rand.Read(b[:]); err != nil {
		log.Panic(err)
	}
	b[6] = (b[6] & 0x0f) | 0x40
	b[8] = (b[8] & 0x3f) | 0x80
	return fmt.Sprintf("%08x-%04x-%04x-%04x-%012x", b[0:4], b[4:6], b[6:8], b[8:10], b[10:16])
}

func (st *SessionStore) getByID(id string) *BrowserSession {
	st.mu.RLock()
	sess := st.sessions[id]
	st.mu.RUnlock()
	return sess
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}
