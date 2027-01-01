package bridge

import (
	"bytes"
	"html"
	"image"
	_ "image/jpeg"
	_ "image/png"
	"log"
	"net/http"
	"net/netip"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"strawberry/internal/config"
)

// Server is Strawberry's thin HTTP + WebSocket bridge to Cherry.
type Server struct {
	cfg            config.Config
	logger         *log.Logger
	trustedProxies []netip.Prefix
	httpTransport  *upstreamTransport
	httpClient     *http.Client
	sessions       *SessionStore
	auth           *authCoordinator
	apiLimiter     *RateLimiter
	staticLimiter  *RateLimiter
	loginLimiter   *RateLimiter
	connLimiter    *ConnLimiter
	mux            *http.ServeMux
	names          itemNames
	stopSaving     chan struct{}
}

// New constructs a configured Strawberry bridge Server.
func New(cfg config.Config, logger *log.Logger) *Server {
	if logger == nil {
		logger = log.Default()
	}
	transport := newUpstreamTransport(cfg.UpstreamInsecureTLS)
	client := &http.Client{
		Transport: transport,
		Timeout:   30 * time.Second,
	}

	s := &Server{
		cfg:            cfg,
		logger:         logger,
		trustedProxies: cfg.EffectiveTrustedProxies(),
		httpTransport:  transport,
		httpClient:     client,
		sessions:       NewSessionStore(),
		apiLimiter:     NewRateLimiter(cfg.APIRate, cfg.APIRate*4),
		staticLimiter:  NewRateLimiter(cfg.StaticRate, cfg.StaticRate*4),
		loginLimiter:   NewRateLimiter(loginRate, loginBurst),
		connLimiter:    NewConnLimiter(cfg.ConnsPerIP),
		mux:            http.NewServeMux(),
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

func (s *Server) clientIP(r *http.Request) string {
	return ClientIP(r, s.cfg.TrustCloudflare, s.trustedProxies)
}

func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("Accept-CH", "Sec-CH-UA-Model, Sec-CH-UA-Platform-Version") // for browserTag
	ip := s.clientIP(r)
	s.mux.ServeHTTP(w, r.WithContext(withTag(withSlot(r.Context(), ip), s.tagOf(r, ip))))
}

// Sign-ins per browser IP. Cherry counts them per peer address, and many browsers share one of the bridge's.
const (
	loginRate  = 0.2 // per second
	loginBurst = 10
)

func (s *Server) limited(rl *RateLimiter, next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !rl.Allow(s.clientIP(r)) {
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
	s.mux.HandleFunc("/api/social/pet", s.handlePetTouch)
	s.mux.HandleFunc("/api/social/room", s.handleRoomEvent)
	s.mux.HandleFunc("/api/item-names", s.limited(s.apiLimiter, s.handleItemNames))
	s.mux.HandleFunc("/api/profile/picture", s.limited(s.apiLimiter, s.handleProfilePicture))
	s.mux.HandleFunc("/api/room/preset/save/", s.limited(s.apiLimiter, s.handleRoomPresetSave))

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
		"/r/lineplay/",
		"/img/read/",
		"/garden/",
		"/world/",
		"/circle/",
		"/garden01/",
		"/craft01/",
		"/fishing/",
		"/photozone/",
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

// cherryUI is where Cherry serves the interface pictures, as the app's patcher asks for them. Cherry answers any version
// with the file it has now, so the bridge need not know the current one; browsers ask again after uiMaxAge instead.
const (
	cherryUI = "/arts_ui_en_00000/"
	uiMaxAge = "public, max-age=86400"
)

// handleUIAssets serves the operator's own folder first (what the app carries inside itself and no server has: sign-in,
// tutorial, loading), then Cherry's files.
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
			w.Header().Set("Cache-Control", uiMaxAge)
			http.ServeFile(w, r, full)
			return
		}
	}
	r2 := r.Clone(r.Context())
	r2.URL.Path = cherryUI + filepath.ToSlash(clean)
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
	if err == nil && !info.IsDir() && cleanPath != "index.html" {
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
	page, err := os.ReadFile(indexPath)
	if err != nil {
		http.Error(w, "page not readable", http.StatusInternalServerError)
		return
	}
	w.Header().Set("Cache-Control", "no-cache")
	http.ServeContent(w, r, "index.html", time.Time{}, bytes.NewReader(s.withPreview(page, r)))
}

const (
	pageTitle   = "<title>LINE PLAY</title>"
	previewText = "Create your own avatar, visit Gardens and Squares and make friends. Free, right in your browser on phone, tablet and computer."
)

// previewSize reads the size of the operator's preview.jpg (JPEG or PNG inside) and when it was written; no width without one.
func previewSize(dir string) (image.Config, int64) {
	if dir == "" {
		return image.Config{}, 0
	}
	f, err := os.Open(filepath.Join(dir, "preview.jpg"))
	if err != nil {
		return image.Config{}, 0
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil {
		return image.Config{}, 0
	}
	size, _, err := image.DecodeConfig(f)
	if err != nil {
		return image.Config{}, 0
	}
	return size, info.ModTime().Unix()
}

// withPreview puts the site's name and what chat apps show for a link to it into the page: those read no script.
// The picture is the one the app itself posted with an invitation; the operator's preview.jpg goes before it, in whatever size it has.
func (s *Server) withPreview(page []byte, r *http.Request) []byte {
	name := html.EscapeString(s.cfg.BrandName)
	head := "<title>" + name + "</title>"
	meta := func(kind, key, value string) {
		head += "\n    <meta " + kind + `="` + key + `" content="` + html.EscapeString(value) + `" />`
	}
	meta("name", "description", previewText)
	meta("property", "og:type", "website")
	meta("property", "og:site_name", s.cfg.BrandName)
	meta("property", "og:title", s.cfg.BrandName+" - Our Avatar World")
	meta("property", "og:description", previewText)
	scheme := "http"
	if r.TLS != nil || r.Header.Get("X-Forwarded-Proto") == "https" {
		scheme = "https"
	}
	picture, size := "UIImage_hd/friend_add_invite_fb_banner.png", image.Config{Width: 1200, Height: 630}
	if own, at := previewSize(s.cfg.UIAssetsDir); own.Width > 0 {
		picture, size = "preview.jpg?v="+strconv.FormatInt(at, 10), own
	}
	meta("name", "twitter:card", "summary_large_image")
	meta("property", "og:image:width", strconv.Itoa(size.Width))
	meta("property", "og:image:height", strconv.Itoa(size.Height))
	meta("property", "og:image", scheme+"://"+r.Host+"/ui_assets/"+picture)
	meta("property", "og:image:alt", s.cfg.BrandName)
	return bytes.Replace(page, []byte(pageTitle), []byte(head), 1)
}
