package bridge

import (
	"crypto/rand"
	"encoding/base64"
	"net/http"
	"sync"
	"sync/atomic"
	"time"
)

const (
	sessionCookieName = "SB_SID"
	sessionMaxAge     = 24 * time.Hour
	guestMaxAge       = time.Hour // a browser that never signed in
	pruneEvery        = 10 * time.Minute
	maxSessions       = 16384
)

// BrowserSession holds server-side Cherry credentials bound to one HttpOnly browser cookie.
// Raw uniqueCode, accessToken, AV_AUTH, and sessionKey never leave the bridge.
type BrowserSession struct {
	ID string

	mu           sync.RWMutex
	uniqueCode   string
	accessToken  string
	avAuth       string
	sessionKey   string
	aid          string
	mid          string
	avatarUserID string
	lineID       string
	name         string
	lastSeen     time.Time
	dirty        *atomic.Bool // the store's: its file is behind (nil outside a store)

	// apiMu preserves native ADICMDThread=1 sequential FIFO ordering for dependent mutations.
	apiMu sync.Mutex

	// closeFns tracks live WebSocket shutdown hooks so Logout or 0x1F immediately terminates them.
	wsMu     sync.Mutex
	wsCloser map[uint64]func()
	wsNextID uint64
	// chatTab tells the tab that holds the chat session that a newer tab took it; chatTabID is its wsCloser id.
	chatTab   func()
	chatTabID uint64
}

// changed marks the login as not yet saved.
func (s *BrowserSession) changed() {
	if s.dirty != nil {
		s.dirty.Store(true)
	}
}

type AccountSummary struct {
	AID          string `json:"aid"`
	Mid          string `json:"mid,omitempty"`
	AvatarUserID string `json:"avatarUserId,omitempty"`
	Name         string `json:"name,omitempty"`
	HasAvatar    bool   `json:"hasAvatar"`
}

func (s *BrowserSession) Authenticated() bool {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.avAuth != "" && s.sessionKey != ""
}

func (s *BrowserSession) Summary() *AccountSummary {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if s.avAuth == "" || s.sessionKey == "" {
		return nil
	}
	return &AccountSummary{
		AID:          s.aid,
		Mid:          s.mid,
		AvatarUserID: s.avatarUserID,
		Name:         s.name,
		HasAvatar:    s.aid != "" && s.aid != "0",
	}
}

func (s *BrowserSession) Credentials() (avAuth, sessionKey, aid string) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.avAuth, s.sessionKey, s.aid
}

func (s *BrowserSession) SetAuth(uniqueCode, accessToken, avAuth, sessionKey, aid, mid, avatarUserID, lineID string) {
	defer s.changed()
	s.mu.Lock()
	defer s.mu.Unlock()
	s.uniqueCode = uniqueCode
	s.accessToken = accessToken
	s.avAuth = avAuth
	s.sessionKey = sessionKey
	s.aid = aid
	s.mid = mid
	s.avatarUserID = avatarUserID
	s.lineID = lineID
	s.lastSeen = time.Now()
}

func (s *BrowserSession) UpdateAVAuth(avAuth string) {
	if avAuth == "" {
		return
	}
	defer s.changed()
	s.mu.Lock()
	s.avAuth = avAuth
	s.lastSeen = time.Now()
	s.mu.Unlock()
}

func (s *BrowserSession) UpdateAvatar(aid, name, sessionKey string) {
	defer s.changed()
	s.mu.Lock()
	if aid != "" {
		s.aid = aid
	}
	if name != "" {
		s.name = name
	}
	if sessionKey != "" {
		s.sessionKey = sessionKey
	}
	s.lastSeen = time.Now()
	s.mu.Unlock()
}

func (s *BrowserSession) Touch() {
	s.mu.Lock()
	s.lastSeen = time.Now()
	s.mu.Unlock()
}

func (s *BrowserSession) RegisterWS(closeFn func()) uint64 {
	s.wsMu.Lock()
	defer s.wsMu.Unlock()
	if s.wsCloser == nil {
		s.wsCloser = make(map[uint64]func())
	}
	s.wsNextID++
	id := s.wsNextID
	s.wsCloser[id] = closeFn
	return id
}

// TakeChat makes socket id the tab that holds the chat session, and tells the tab that had it: Cherry binds one session
// socket per account, so the older tab's chat would fail without a word.
func (s *BrowserSession) TakeChat(id uint64, lost func()) {
	s.wsMu.Lock()
	old := s.chatTab
	s.chatTab, s.chatTabID = lost, id
	s.wsMu.Unlock()
	if old != nil {
		go old() // it waits for the other tab's answer
	}
}

func (s *BrowserSession) UnregisterWS(id uint64) {
	s.wsMu.Lock()
	delete(s.wsCloser, id)
	if s.chatTabID == id {
		s.chatTab = nil
	}
	s.wsMu.Unlock()
}

func (s *BrowserSession) CloseAllWS() {
	s.wsMu.Lock()
	closers := make([]func(), 0, len(s.wsCloser))
	for id, fn := range s.wsCloser {
		closers = append(closers, fn)
		delete(s.wsCloser, id)
	}
	s.wsMu.Unlock()
	for _, fn := range closers {
		fn()
	}
}

// ClearAuth wipes all Cherry credentials and terminates any live WebSockets.
func (s *BrowserSession) ClearAuth() { s.clearAuth("") }

// ClearAuthOf does the same unless the browser has signed in again since it held sessionKey: a late kick or 404 for the
// old login must not end the new one.
func (s *BrowserSession) ClearAuthOf(sessionKey string) { s.clearAuth(sessionKey) }

func (s *BrowserSession) clearAuth(only string) {
	defer s.changed()
	s.mu.Lock()
	if only != "" && s.sessionKey != only {
		s.mu.Unlock()
		return
	}
	s.uniqueCode = ""
	s.accessToken = ""
	s.avAuth = ""
	s.sessionKey = ""
	s.aid = ""
	s.mid = ""
	s.avatarUserID = ""
	s.lineID = ""
	s.name = ""
	s.lastSeen = time.Now()
	s.mu.Unlock()
	s.CloseAllWS()
}

// SessionStore manages active BrowserSessions in memory, and optionally their logins in a file (session_file.go).
type SessionStore struct {
	mu        sync.RWMutex
	sessions  map[string]*BrowserSession
	lastPrune time.Time

	path   string
	sealed map[string]sealedLogin // logins of the last run whose browsers have not come back; guarded by mu
	dirty  atomic.Bool
	saveMu sync.Mutex
}

// prune drops sessions nobody uses. A full store also gives up browsers that never signed in. Call with mu held.
func (st *SessionStore) prune(now time.Time) {
	full := len(st.sessions) >= maxSessions
	if !full && now.Sub(st.lastPrune) < pruneEvery {
		return
	}
	st.lastPrune = now
	for k, v := range st.sessions {
		v.mu.RLock()
		idle, guest := now.Sub(v.lastSeen), v.avAuth == ""
		v.mu.RUnlock()
		if idle > sessionMaxAge || guest && (full || idle > guestMaxAge) {
			v.CloseAllWS()
			delete(st.sessions, k)
		}
	}
}

func NewSessionStore() *SessionStore {
	return &SessionStore{
		sessions: make(map[string]*BrowserSession),
	}
}

func (st *SessionStore) Get(r *http.Request) *BrowserSession {
	c, err := r.Cookie(sessionCookieName)
	if err != nil || c.Value == "" {
		return nil
	}
	st.mu.RLock()
	sess := st.sessions[c.Value]
	st.mu.RUnlock()
	if sess == nil {
		sess = st.restore(c.Value)
	}
	if sess != nil {
		sess.Touch()
	}
	return sess
}

func (st *SessionStore) GetOrCreate(w http.ResponseWriter, r *http.Request) *BrowserSession {
	if sess := st.Get(r); sess != nil {
		return sess
	}
	id := randomToken(32)
	sess := &BrowserSession{
		ID:       id,
		dirty:    &st.dirty,
		lastSeen: time.Now(),
	}
	st.mu.Lock()
	st.prune(time.Now())
	st.sessions[id] = sess
	st.mu.Unlock()
	setSessionCookie(w, r, id)
	return sess
}

func setSessionCookie(w http.ResponseWriter, r *http.Request, id string) {
	http.SetCookie(w, &http.Cookie{
		Name:     sessionCookieName,
		Value:    id,
		Path:     "/",
		HttpOnly: true,
		SameSite: http.SameSiteLaxMode,
		Secure:   r.TLS != nil || r.Header.Get("X-Forwarded-Proto") == "https",
		MaxAge:   int(sessionMaxAge.Seconds()),
	})
}

func randomToken(nBytes int) string {
	b := make([]byte, nBytes)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	return base64.RawURLEncoding.EncodeToString(b)
}
