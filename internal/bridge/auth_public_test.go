package bridge

import (
	"encoding/json"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"strawberry/internal/config"
)

// TestPublicDiscordSignIn: Discord returns every player to this site. The app's go on to Cherry, and a web sign-in
// finishes only in the browser that began it.
func TestPublicDiscordSignIn(t *testing.T) {
	const appAnswer = "raspberry://auth?ticket=app&state=app"
	returns := map[string]string{"app": appAnswer} // Cherry's state -> where it sends the browser
	cherry := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/cherry/v1/info":
			_, _ = w.Write([]byte(`{"contract":1,"name":"Test","server":"t","auth":["discord"]}`))
		case "/auth/v1/discord/callback":
			loc := returns[r.URL.Query().Get("state")]
			if loc == "" {
				w.WriteHeader(http.StatusBadRequest)
				return
			}
			w.Header().Set("Location", loc)
			w.WriteHeader(http.StatusFound)
		case "/auth/v1/exchange":
			_, _ = w.Write([]byte(`{"uniqueCode":"11111111-1111-4111-8111-111111111111","aid":"0","new":true}`))
		case "/v4/account/guest/generate":
			_, _ = w.Write([]byte(`{"result":{"provider":"lineplay","accessToken":"tok"}}`))
		case "/v4/createSession":
			w.Header().Add("Set-Cookie", `AV_AUTH="av"; Path=/`)
			_, _ = w.Write([]byte(`{"result":{"sessionKey":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","aid":"0"}}`))
		case "/v4/checkSession":
			if !strings.Contains(r.Header.Get("Cookie"), `AV_AUTH="av"`) {
				w.WriteHeader(http.StatusNotFound)
				return
			}
			_, _ = w.Write([]byte(`{"result":{"sessionKey":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","aid":"0"}}`))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer cherry.Close()

	cfg := config.Default()
	cfg.UpstreamHTTPS, cfg.UpstreamInsecureTLS, cfg.WebDir = cherry.URL, true, ""
	cfg.UpstreamPublicHTTPS = "https://cherry.example.org"
	srv := New(cfg, nil)
	defer srv.Close()
	ts := httptest.NewServer(srv)
	defer ts.Close()

	browser := func() *http.Client {
		jar, _ := cookiejar.New(nil)
		return &http.Client{Jar: jar, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	}
	callback := func(state string) string { return "/auth/v1/discord/callback?code=c&state=" + state }
	begin := func(c *http.Client, cherryState string) {
		resp, err := c.Post(ts.URL+"/api/auth/start", "application/json", strings.NewReader(`{}`))
		if err != nil {
			t.Fatal(err)
		}
		defer resp.Body.Close()
		var out struct{ AuthorizeURL string }
		_ = json.NewDecoder(resp.Body).Decode(&out)
		u, _ := url.Parse(out.AuthorizeURL)
		if u.Host != "cherry.example.org" {
			t.Fatalf("authorizeUrl = %q", out.AuthorizeURL)
		}
		returns[cherryState] = u.Query().Get("return") + "?ticket=t&state=" + url.QueryEscape(u.Query().Get("state"))
	}
	visit := func(c *http.Client, state string) string {
		resp, err := c.Get(ts.URL + callback(state))
		if err != nil {
			t.Fatal(err)
		}
		resp.Body.Close()
		return resp.Header.Get("Location")
	}
	loggedIn := func(c *http.Client) bool {
		resp, err := c.Get(ts.URL + "/api/bootstrap")
		if err != nil {
			t.Fatal(err)
		}
		defer resp.Body.Close()
		var out struct{ LoggedIn bool }
		_ = json.NewDecoder(resp.Body).Decode(&out)
		return out.LoggedIn
	}
	want := func(what, got, exp string) {
		t.Helper()
		if got != exp {
			t.Fatalf("%s went to %q, want %q", what, got, exp)
		}
	}

	attacker, victim := browser(), browser()
	want("the app", visit(browser(), "app"), "https://cherry.example.org"+callback("app"))
	begin(attacker, "s1")
	want("the app beside an open web sign-in", visit(attacker, "app"), appAnswer)
	want("a stranger's link without a sign-in", visit(victim, "s1"), "https://cherry.example.org"+callback("s1"))
	begin(victim, "s2")
	want("a stranger's link", visit(victim, "s1"), "/?auth_error=expired")
	want("an unknown state", visit(victim, "gone"), "/?auth_error=expired")
	if loggedIn(attacker) || loggedIn(victim) {
		t.Fatal("someone else's callback signed a browser in")
	}
	want("the player's own sign-in", visit(victim, "s2"), "/?auth=ok")
	if !loggedIn(victim) || loggedIn(attacker) {
		t.Fatal("the wrong browser is signed in")
	}
}
