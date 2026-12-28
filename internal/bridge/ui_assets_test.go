package bridge

import (
	"io"
	"log"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"strawberry/internal/config"
)

func TestInterfacePicturesComeFromCherryUnlessTheOperatorHasThem(t *testing.T) {
	cherry := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != cherryUI+"UIImage_hd/a.png" {
			w.Header().Set("Cache-Control", "no-store")
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "application/octet-stream")
		_, _ = io.WriteString(w, "cherry")
	}))
	defer cherry.Close()
	own := t.TempDir()
	if err := os.WriteFile(filepath.Join(own, "own.png"), []byte("own"), 0o600); err != nil {
		t.Fatal(err)
	}
	cfg := config.Default()
	cfg.UpstreamHTTPS, cfg.UpstreamInsecureTLS, cfg.WebDir, cfg.UIAssetsDir = cherry.URL, true, "", own
	srv := New(cfg, log.New(io.Discard, "", 0))
	defer srv.Close()
	for _, c := range []struct {
		path, body, cache string
		status            int
	}{
		{"/ui_assets/own.png", "own", uiMaxAge, 200},
		{"/ui_assets/UIImage_hd/a.png", "cherry", uiMaxAge, 200},
		{"/ui_assets/UIImage_hd/none.png", "", "no-store", 404},
		{"/ui_assets/%2e%2e/secret", "", "", 404},
	} {
		w := httptest.NewRecorder()
		srv.ServeHTTP(w, httptest.NewRequest(http.MethodGet, c.path, nil))
		if w.Code != c.status || (c.body != "" && w.Body.String() != c.body) || (c.cache != "" && w.Header().Get("Cache-Control") != c.cache) {
			t.Errorf("%s: %d %q %q", c.path, w.Code, w.Body.String(), w.Header().Get("Cache-Control"))
		}
		if c.status == 200 && w.Header().Get("Content-Type") != "image/png" {
			t.Errorf("%s: type %q", c.path, w.Header().Get("Content-Type"))
		}
	}
}
