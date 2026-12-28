package bridge

import (
	"crypto/tls"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"strawberry/internal/config"
)

// Server is Strawberry's thin HTTP + WebSocket bridge to Cherry.
type Server struct {
	cfg           config.Config
	logger        *log.Logger
	httpTransport *http.Transport
	httpClient    *http.Client
	sessions      *SessionStore
	auth          *authCoordinator
	apiLimiter    *RateLimiter
	staticLimiter *RateLimiter
	loginLimiter  *RateLimiter
	connLimiter   *ConnLimiter
	mux           *http.ServeMux
	names         itemNames
	stopSaving    chan struct{}
}

// New constructs a configured Strawberry bridge Server.
func New(cfg config.Config, logger *log.Logger) *Server {
	if logger == nil {
		logger = log.Default()
	}
	transport := &http.Transport{
		MaxIdleConns:        64,
		MaxIdleConnsPerHost: 32,
		IdleConnTimeout:     90 * time.Second,
		TLSHandshakeTimeout: 10 * time.Second,
		ForceAttemptHTTP2:   true,
		TLSClientConfig: &tls.Config{
			MinVersion:         tls.VersionTLS12,
			InsecureSkipVerify: cfg.UpstreamInsecureTLS, // true ONLY for local self-signed labs
		},
	}
	client := &http.Client{
		Transport: transport,
		Timeout:   30 * time.Second,
	}

	s := &Server{
		cfg:           cfg,
		logger:        logger,
		httpTransport: transport,
		httpClient:    client,
		sessions:      NewSessionStore(),
		apiLimiter:    NewRateLimiter(cfg.APIRate, cfg.APIRate*4),
		staticLimiter: NewRateLimiter(cfg.StaticRate, cfg.StaticRate*4),
		loginLimiter:  NewRateLimiter(loginRate, loginBurst),
		connLimiter:   NewConnLimiter(cfg.ConnsPerIP),
		mux:           http.NewServeMux(),
	}
	s.auth = newAuthCoordinator(s)
	s.registerRoutes()
	if cfg.SessionsFile != "" {
		if err := s.sessions.LoadFile(cfg.SessionsFile); err != nil {
			logger.Printf("strawberry: saved logins not read, players sign in again: %v", err)
		}
		s.stopSaving = make(chan struct{})
		go s.saveSessions()
	}
	return s
}

// saveSessions writes changed logins to the sessions file until Close.
func (s *Server) saveSessions() {
	tick := time.NewTicker(saveEvery)
	defer tick.Stop()
	for {
		select {
		case <-s.stopSaving:
			return
		case <-tick.C:
			if s.sessions.dirty.Load() {
				s.logSave()
			}
		}
	}
}

func (s *Server) logSave() {
	if err := s.sessions.Save(); err != nil {
		s.logger.Printf("strawberry: saving logins failed: %v", err)
	}
}

func (s *Server) Close() {
	if s.stopSaving != nil {
		close(s.stopSaving)
		s.logSave()
	}
	s.auth.Close()
	s.httpTransport.CloseIdleConnections()
}

func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Referrer-Policy", "no-referrer")
	s.mux.ServeHTTP(w, r)
}

// Sign-ins per browser IP. Cherry counts them per peer address, and every browser shares the bridge's.
const (
	loginRate  = 0.2 // per second
	loginBurst = 10
)

func (s *Server) limited(rl *RateLimiter, next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !rl.Allow(ClientIP(r, s.cfg.TrustCloudflare)) {
			writeJSON(w, http.StatusTooManyRequests, map[string]any{"error": "rate_limited"})
			return
		}
		next(w, r)
	}
}

func (s *Server) registerRoutes() {
	// Strawberry bridge API
	s.mux.HandleFunc("/api/health", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, map[string]any{"ok": true})
	})
	s.mux.HandleFunc("/api/bootstrap", s.limited(s.apiLimiter, s.auth.handleBootstrap))
	s.mux.HandleFunc("/api/auth/start", s.limited(s.loginLimiter, s.auth.handleAuthStart))
	s.mux.HandleFunc("/auth/v1/discord/callback", s.limited(s.apiLimiter, s.auth.handleDiscordCallback))
	s.mux.HandleFunc("/api/auth/session", s.limited(s.apiLimiter, s.auth.handleSessionCheck))
	s.mux.HandleFunc("/api/auth/logout", s.limited(s.apiLimiter, s.auth.handleLogout))
	s.mux.HandleFunc("/api/social/heart", s.handleSendHeart)
	s.mux.HandleFunc("/api/item-names", s.limited(s.apiLimiter, s.handleItemNames))
	s.mux.HandleFunc("/api/profile/picture", s.limited(s.apiLimiter, s.handleProfilePicture))

	// WebSocket bridges
	s.mux.HandleFunc("/ws/session", s.handleWSSession)
	s.mux.HandleFunc("/ws/gateway", s.handleWSGateway)

	// Optional operator-supplied avatar_data, UIResource, and sound directories (never committed to repo)
	s.mux.HandleFunc("/avatar_data/", s.handleAvatarData)
	s.mux.HandleFunc("/ui_assets/", s.handleUIAssets)
	s.mux.HandleFunc("/sound_assets/", s.handleSoundAssets)

	// Cherry REST & static proxy paths
	for _, prefix := range []string{
		"/v4/",
		"/v2/",
		"/notice/",
		"/cherry/",
		"/lineplay/",
		"/img/read/",
		"/garden/",
		"/world/",
		"/circle/",
		"/garden01/",
		"/craft01/",
		"/fishing/",
		"/butler_voice_master/",
	} {
		s.mux.HandleFunc(prefix, s.handleCherryProxy)
	}

	// Root handler: route /arts_* to Cherry proxy, otherwise serve SPA static bundle.
	s.mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.URL.Path, "/arts_") {
			s.handleCherryProxy(w, r)
			return
		}
		s.serveSPA(w, r)
	})
}

func (s *Server) handleAvatarData(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	rel := strings.TrimPrefix(r.URL.Path, "/avatar_data/")
	clean := filepath.Clean(rel)
	if clean == "." || clean == "" || strings.HasPrefix(clean, "..") || filepath.IsAbs(clean) {
		http.NotFound(w, r)
		return
	}
	if s.cfg.AvatarDataDir != "" {
		full := filepath.Join(s.cfg.AvatarDataDir, clean)
		if info, err := os.Stat(full); err == nil && !info.IsDir() {
			w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
			http.ServeFile(w, r, full)
			return
		}
		http.NotFound(w, r)
		return
	}
	// When no local avatar_data folder is configured, proxy upstream.
	s.handleCherryProxy(w, r)
}

func (s *Server) handleUIAssets(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	rel := strings.TrimPrefix(r.URL.Path, "/ui_assets/")
	clean := filepath.Clean(rel)
	if clean == "." || clean == "" || strings.HasPrefix(clean, "..") || filepath.IsAbs(clean) {
		http.NotFound(w, r)
		return
	}
	if s.cfg.UIAssetsDir != "" {
		full := filepath.Join(s.cfg.UIAssetsDir, clean)
		if info, err := os.Stat(full); err == nil && !info.IsDir() {
			w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
			http.ServeFile(w, r, full)
			return
		}
		http.NotFound(w, r)
		return
	}
	// Fallback to Cherry/CDN /ui/* path when no local ui-assets-dir is set.
	r2 := r.Clone(r.Context())
	r2.URL.Path = "/ui/" + rel
	r2.URL.RawPath = ""
	s.handleCherryProxy(w, r2)
}

func (s *Server) handleSoundAssets(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	rel := strings.TrimPrefix(r.URL.Path, "/sound_assets/")
	clean := filepath.Clean(rel)
	if clean == "." || clean == "" || strings.HasPrefix(clean, "..") || filepath.IsAbs(clean) {
		http.NotFound(w, r)
		return
	}
	if s.cfg.SoundAssetsDir != "" {
		full := filepath.Join(s.cfg.SoundAssetsDir, clean)
		if info, err := os.Stat(full); err == nil && !info.IsDir() {
			w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
			http.ServeFile(w, r, full)
			return
		}
	}
	// The browser knows the sound archive's current version and asks Cherry for it next.
	http.NotFound(w, r)
}

func (s *Server) serveSPA(w http.ResponseWriter, r *http.Request) {
	if s.cfg.WebDir == "" {
		http.NotFound(w, r)
		return
	}
	cleanPath := filepath.Clean(strings.TrimPrefix(r.URL.Path, "/"))
	if cleanPath == "." || cleanPath == "" {
		cleanPath = "index.html"
	}
	if strings.HasPrefix(cleanPath, "..") {
		http.NotFound(w, r)
		return
	}

	fullPath := filepath.Join(s.cfg.WebDir, cleanPath)
	info, err := os.Stat(fullPath)
	if err == nil && !info.IsDir() {
		// Hashed Vite assets under /assets/ get immutable caching.
		if strings.HasPrefix(r.URL.Path, "/assets/") {
			w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		} else {
			w.Header().Set("Cache-Control", "no-cache")
		}
		http.ServeFile(w, r, fullPath)
		return
	}

	// SPA client-side route fallback to index.html
	indexPath := filepath.Join(s.cfg.WebDir, "index.html")
	if _, err := os.Stat(indexPath); err != nil {
		http.Error(w, "Strawberry web bundle not built yet (run npm --prefix web run build)", http.StatusServiceUnavailable)
		return
	}
	w.Header().Set("Cache-Control", "no-cache")
	http.ServeFile(w, r, indexPath)
}
