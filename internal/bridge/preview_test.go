package bridge

import (
	"bytes"
	"image"
	"image/png"
	"io"
	"log"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"strawberry/internal/config"
)

func TestPagePreview(t *testing.T) {
	source, err := os.ReadFile("../../web/index.html")
	if err != nil {
		t.Fatal(err)
	}
	web, ui := t.TempDir(), t.TempDir()
	if err := os.WriteFile(filepath.Join(web, "index.html"), source, 0o600); err != nil {
		t.Fatal(err)
	}
	cfg := config.Default()
	cfg.WebDir, cfg.UIAssetsDir, cfg.BrandName = web, ui, `Our "Play" & more`
	srv := New(cfg, log.New(io.Discard, "", 0))
	defer srv.Close()
	get := func(path string) string {
		r := httptest.NewRequest(http.MethodGet, "https://play.example.org"+path, nil)
		w := httptest.NewRecorder()
		srv.ServeHTTP(w, r)
		if w.Code != http.StatusOK {
			t.Fatalf("%s: %d", path, w.Code)
		}
		return w.Body.String()
	}
	for _, path := range []string{"/", "/index.html", "/anything"} {
		page := get(path)
		for _, want := range []string{
			"<title>Our &#34;Play&#34; &amp; more</title>",
			`property="og:site_name" content="Our &#34;Play&#34; &amp; more"`,
			`property="og:image" content="https://play.example.org/ui_assets/UIImage_hd/friend_add_invite_fb_banner.png"`,
		} {
			if !strings.Contains(page, want) {
				t.Errorf("%s lacks %s", path, want)
			}
		}
	}
	var own bytes.Buffer
	if err := png.Encode(&own, image.NewRGBA(image.Rect(0, 0, 1024, 500))); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(ui, "preview.jpg"), own.Bytes(), 0o600); err != nil {
		t.Fatal(err)
	}
	page := get("/")
	for _, want := range []string{"/ui_assets/preview.jpg?v=", `og:image:width" content="1024"`, `og:image:height" content="500"`} {
		if !strings.Contains(page, want) {
			t.Errorf("with the operator's own picture the page lacks %s", want)
		}
	}
}
