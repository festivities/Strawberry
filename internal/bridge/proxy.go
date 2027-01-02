package bridge

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"mime"
	"net/http"
	"net/url"
	"path"
	"strings"
)

const maxProxyBodyBytes = 8 << 20 // 8 MiB ceiling for uploads / JSON payloads

var hopByHopHeaders = map[string]bool{
	"Connection":          true,
	"Keep-Alive":          true,
	"Proxy-Authenticate":  true,
	"Proxy-Authorization": true,
	"Te":                  true,
	"Trailers":            true,
	"Transfer-Encoding":   true,
	"Upgrade":             true,
}

func isStaticAssetPath(path string) bool {
	return strings.HasPrefix(path, "/arts_") ||
		strings.HasPrefix(path, "/img/read/") ||
		strings.HasPrefix(path, "/cherry/") ||
		strings.HasPrefix(path, "/garden/") ||
		strings.HasPrefix(path, "/world/") ||
		strings.HasPrefix(path, "/circle/") ||
		strings.HasPrefix(path, "/garden01/") ||
		strings.HasPrefix(path, "/craft01/") ||
		strings.HasPrefix(path, "/fishing/") ||
		strings.HasPrefix(path, "/photozone/") ||
		strings.HasPrefix(path, "/butler_voice_master/")
}

func isImmutableAssetPath(path string) bool {
	if strings.HasPrefix(path, "/notice/") || strings.HasPrefix(path, "/img/read/notice/") {
		return false
	}
	return strings.HasPrefix(path, "/arts_") ||
		strings.HasPrefix(path, "/img/read/arts_") ||
		strings.HasPrefix(path, "/img/read/garden/") ||
		strings.HasPrefix(path, "/img/read/world/") ||
		strings.HasPrefix(path, "/garden/") ||
		strings.HasPrefix(path, "/world/") ||
		strings.HasPrefix(path, "/circle/") ||
		strings.HasPrefix(path, "/garden01/") ||
		strings.HasPrefix(path, "/craft01/") ||
		strings.HasPrefix(path, "/photozone/") ||
		strings.HasPrefix(path, "/cherry/menu/") ||
		strings.HasPrefix(path, "/cherry/fish/") ||
		strings.HasPrefix(path, "/cherry/fishing/") ||
		strings.HasPrefix(path, "/cherry/butler/") ||
		strings.HasPrefix(path, "/cherry/spin/") ||
		strings.HasPrefix(path, "/cherry/dye/") ||
		strings.HasPrefix(path, "/cherry/garden/items/")
}

// handleCherryProxy forwards game REST API and static asset requests to Cherry over the pooled HTTPS transport.
// It keeps AV_AUTH server-side, preserves native FIFO mutation order per session (ADICMDThread=1), and adds
// immutable Cache-Control headers for static game assets.
func (s *Server) handleCherryProxy(w http.ResponseWriter, r *http.Request) {
	ip := s.clientIP(r)
	isStatic := isStaticAssetPath(r.URL.Path) && (r.Method == http.MethodGet || r.Method == http.MethodHead)
	if isStatic {
		if !s.staticLimiter.Allow(ip) {
			http.Error(w, "rate limited", http.StatusTooManyRequests)
			return
		}
	} else {
		if !s.apiLimiter.Allow(ip) {
			http.Error(w, "rate limited", http.StatusTooManyRequests)
			return
		}
	}

	// Never let raw browser calls bypass Strawberry's auth lifecycle directly.
	if r.URL.Path == "/v4/account/guest/generate" || r.URL.Path == "/v4/createSession" {
		http.Error(w, "use /api/auth/start", http.StatusForbidden)
		return
	}

	sess := s.sessions.Get(r)
	// Cherry's /v4/popup/* returns active popups without checking or recording PopupDay when AV_AUTH is missing
	// or unauthenticated, and marks PopupDay even for aid="0" (pre-avatar). Never forward unauthenticated or
	// pre-avatar popup requests upstream.
	if strings.HasPrefix(r.URL.Path, "/v4/popup/") {
		if sess == nil || !sess.Authenticated() {
			writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "unauthorized"})
			return
		}
		if _, _, aid := sess.Credentials(); aid == "" || aid == "0" {
			writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "avatar_required"})
			return
		}
	}
	isMutation := strings.HasPrefix(r.URL.Path, "/v4/") && r.Method != http.MethodGet && r.Method != http.MethodHead
	if sess != nil && isMutation {
		// Native ADICMDThread=1 parity: serialize mutating API calls per player session.
		sess.apiMu.Lock()
		defer sess.apiMu.Unlock()
	}

	var bodyBytes []byte
	if r.Body != nil && r.Method != http.MethodGet && r.Method != http.MethodHead {
		var err error
		bodyBytes, err = io.ReadAll(io.LimitReader(r.Body, maxProxyBodyBytes+1))
		if err != nil {
			http.Error(w, "read body failed", http.StatusBadRequest)
			return
		}
		if len(bodyBytes) > maxProxyBodyBytes {
			http.Error(w, "payload too large", http.StatusRequestEntityTooLarge)
			return
		}
		if r.URL.Path == "/v4/diary2/ext/write" || r.URL.Path == "/v4/diary2/ext/modify" {
			bodyBytes = normalizeDiaryImageURLs(bodyBytes)
		}
	}

	targetURL := s.cfg.UpstreamHTTPS + r.URL.RequestURI()
	var bodyReader io.Reader
	if len(bodyBytes) > 0 {
		bodyReader = bytes.NewReader(bodyBytes)
	}
	upReq, err := http.NewRequestWithContext(r.Context(), r.Method, targetURL, bodyReader)
	if err != nil {
		http.Error(w, "bad upstream request", http.StatusBadRequest)
		return
	}

	for k, vals := range r.Header {
		if hopByHopHeaders[http.CanonicalHeaderKey(k)] {
			continue
		}
		lk := strings.ToLower(k)
		if lk == "cookie" || lk == "host" || lk == "av_auth" || lk == "content-length" || lk == "x-forwarded-for" || lk == "cf-connecting-ip" {
			continue
		}
		for _, v := range vals {
			upReq.Header.Add(k, v)
		}
	}

	createAvatar := sess != nil && r.URL.Path == "/v4/create/avatar"
	if createAvatar {
		upReq.Header.Del("Accept-Encoding") // the reply is read below: let the transport undo its own gzip
	}

	var sessionKey string
	if sess != nil {
		var avAuth string
		if avAuth, sessionKey, _ = sess.Credentials(); avAuth != "" {
			upReq.Header.Set("Cookie", fmt.Sprintf(`AV_AUTH="%s"`, avAuth))
			// Cherry My Room thumbnail uploads check AV_AUTH header (CONTRACT §1.2).
			if strings.HasPrefix(r.URL.Path, "/lineplay/r/") {
				upReq.Header.Set("AV_AUTH", avAuth)
			}
		}
	}

	resp, err := s.httpClient.Do(upReq)
	if err != nil {
		s.logger.Printf("strawberry: proxy %s %s failed: %v", r.Method, r.URL.Path, err)
		http.Error(w, "upstream unavailable", http.StatusBadGateway)
		return
	}
	defer resp.Body.Close()

	// Capture any rotated AV_AUTH cookie server-side; never leak Cherry cookies to browser JS/jar.
	if sess != nil {
		if nextAuth := extractAVAuthCookie(resp.Header.Values("Set-Cookie")); nextAuth != "" {
			sess.UpdateAVAuth(nextAuth)
		}
		if r.URL.Path == "/v4/checkSession" && resp.StatusCode == http.StatusNotFound {
			sess.ClearAuthOf(sessionKey)
		}
	}

	for k, vals := range resp.Header {
		ck := http.CanonicalHeaderKey(k)
		if hopByHopHeaders[ck] || ck == "Set-Cookie" || ck == "Content-Length" {
			continue
		}
		for _, v := range vals {
			w.Header().Add(ck, v)
		}
	}

	if resp.StatusCode == http.StatusOK && isImmutableAssetPath(r.URL.Path) {
		w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		if strings.HasPrefix(r.URL.Path, cherryUI) {
			w.Header().Set("Cache-Control", uiMaxAge)
			if kind := mime.TypeByExtension(path.Ext(r.URL.Path)); kind != "" {
				w.Header().Set("Content-Type", kind)
			}
		}
	} else if (strings.HasPrefix(r.URL.Path, "/v4/") || strings.HasPrefix(r.URL.Path, "/v2/")) && w.Header().Get("Cache-Control") == "" {
		w.Header().Set("Cache-Control", "no-store")
	}

	// Inspect /v4/create/avatar 200 to keep BrowserSession's aid/name/sessionKey synchronized immediately.
	if createAvatar && resp.StatusCode == http.StatusOK {
		raw, err := io.ReadAll(io.LimitReader(resp.Body, maxProxyBodyBytes))
		if err != nil {
			http.Error(w, "upstream read failed", http.StatusBadGateway)
			return
		}
		var created struct {
			Result struct {
				AvatarID   string `json:"avatarId"`
				Name       string `json:"name"`
				SessionKey string `json:"sessionKey"`
			} `json:"result"`
		}
		if json.Unmarshal(raw, &created) == nil && created.Result.AvatarID != "" {
			sess.UpdateAvatar(created.Result.AvatarID, created.Result.Name, created.Result.SessionKey)
		}
		w.WriteHeader(resp.StatusCode)
		_, _ = w.Write(raw)
		return
	}

	w.WriteHeader(resp.StatusCode)
	_, _ = io.Copy(w, resp.Body)
}

// normalizeDiaryImageURLs rewrites legacy Strawberry diary imageUrl values (e.g. from already-open tabs
// predating the client fix) into the native app's form: lineplay/d/download.nhn?oid=<oid>&ctime=<ctime>&userid=<aid>
// (no leading slash, oid first; NaDiaryDataMgr::ConvertDownloadPathToOID 0x1d5bf38).
// Returns body unchanged whenever no URL needs rewriting.
func normalizeDiaryImageURLs(body []byte) []byte {
	var top map[string]json.RawMessage
	if json.Unmarshal(body, &top) != nil {
		return body
	}
	rawImages, ok := top["images"]
	if !ok || len(rawImages) == 0 {
		return body
	}
	var images []map[string]json.RawMessage
	if json.Unmarshal(rawImages, &images) != nil || len(images) == 0 {
		return body
	}
	changed := false
	for i, img := range images {
		rawURL, ok := img["imageUrl"]
		if !ok {
			continue
		}
		var u string
		if json.Unmarshal(rawURL, &u) != nil || u == "" {
			continue
		}
		fixed, didChange := canonicalDiaryImageURL(u)
		if !didChange {
			continue
		}
		enc, err := json.Marshal(fixed)
		if err != nil {
			continue
		}
		images[i]["imageUrl"] = enc
		changed = true
	}
	if !changed {
		return body
	}
	encImages, err := json.Marshal(images)
	if err != nil {
		return body
	}
	top["images"] = encImages
	out, err := json.Marshal(top)
	if err != nil {
		return body
	}
	return out
}

func canonicalDiaryImageURL(raw string) (string, bool) {
	pathPart, queryPart, ok := strings.Cut(raw, "?")
	if !ok {
		return raw, false
	}
	if pathPart != "lineplay/d/download.nhn" && pathPart != "/lineplay/d/download.nhn" {
		return raw, false
	}
	q, err := url.ParseQuery(queryPart)
	if err != nil {
		return raw, false
	}
	oid := q.Get("oid")
	ctime := q.Get("ctime")
	userid := q.Get("userid")
	if oid == "" || ctime == "" || userid == "" || len(q["oid"]) != 1 || len(q["ctime"]) != 1 || len(q["userid"]) != 1 {
		return raw, false
	}
	canonical := "lineplay/d/download.nhn?oid=" + oid + "&ctime=" + ctime + "&userid=" + userid
	if tid := q.Get("tid"); tid != "" && len(q["tid"]) == 1 {
		canonical += "&tid=" + tid
	}
	if canonical == raw {
		return raw, false
	}
	return canonical, true
}
