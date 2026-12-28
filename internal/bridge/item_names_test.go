package bridge

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"strawberry/internal/config"
)

func TestItemNamesAskCherryOnceInBatches(t *testing.T) {
	asked := 0
	cherry := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var codes []string
		_ = json.NewDecoder(r.Body).Decode(&codes)
		if r.URL.Path != "/v4/items/dress/some" || len(codes) > nameBatch {
			t.Errorf("%s with %d codes", r.URL.Path, len(codes))
		}
		asked += len(codes)
		rows := []map[string]any{}
		for _, c := range codes {
			rows = append(rows, map[string]any{"cd": c, "names": map[string]string{"en": "Name " + c}})
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"result": rows})
	}))
	defer cherry.Close()
	cfg := config.Default()
	cfg.UpstreamHTTPS, cfg.UpstreamInsecureTLS, cfg.WebDir = cherry.URL, true, ""
	s := New(cfg, nil)
	defer s.Close()

	var codes []string
	for i := range 250 {
		codes = append(codes, fmt.Sprintf("CUHA%05d", i))
	}
	body, _ := json.Marshal(append(codes, codes[0], "../../etc"))
	signIn := httptest.NewRecorder()
	sess := s.sessions.GetOrCreate(signIn, httptest.NewRequest(http.MethodGet, "/", nil))
	ask := func() (int, map[string]string) {
		r := httptest.NewRequest(http.MethodPost, "/api/item-names", strings.NewReader(string(body)))
		r.AddCookie(signIn.Result().Cookies()[0])
		w := httptest.NewRecorder()
		s.ServeHTTP(w, r)
		var names map[string]string
		_ = json.Unmarshal(w.Body.Bytes(), &names)
		return w.Code, names
	}
	if code, _ := ask(); code != http.StatusUnauthorized {
		t.Fatalf("signed out: status %d", code)
	}
	sess.SetAuth("u", "t", "auth", "key", "10", "m", "a", "l")
	for range 2 {
		if code, names := ask(); code != http.StatusOK || len(names) != 250 || names["CUHA00249"] != "Name CUHA00249" {
			t.Fatalf("status %d, %d names", code, len(names))
		}
	}
	if asked != 250 {
		t.Fatalf("Cherry was asked for %d codes, want 250 once", asked)
	}
}
