package bridge

import (
	"context"
	"net/http"
	"runtime/debug"
	"strings"
)

// Cherry logs the headers of a request. The app names the phone in its User-Agent; these two do the same for a browser:
//
//	User-Agent    Strawberry/<build> (<device>) <the browser's own>
//	X-Strawberry  aid=<the player> ip=<the browser's address, which Cherry sees for the app only>
const tagHeader = "X-Strawberry"

// clientMark starts the User-Agent Cherry wants on picture uploads; it stays in front.
const clientMark = "androidapp.lineplay/"

var build = func() string {
	if info, ok := debug.ReadBuildInfo(); ok {
		for _, s := range info.Settings {
			if s.Key == "vcs.revision" && len(s.Value) >= 7 {
				return s.Value[:7]
			}
		}
	}
	return "dev"
}()

type tag struct{ agent, player string }

type tagKey struct{}

func withTag(ctx context.Context, t tag) context.Context { return context.WithValue(ctx, tagKey{}, t) }

func (s *Server) tagOf(r *http.Request, ip string) tag {
	t := tag{agent: "Strawberry/" + build, player: "ip=" + ip}
	if device := browserDevice(r.Header); device != "" {
		t.agent += " (" + device + ")"
	}
	if ua := clip(r.UserAgent(), 300); ua != "" {
		t.agent += " " + ua
	}
	if sess := s.sessions.Get(r); sess != nil {
		if _, _, aid := sess.Credentials(); aid != "" && aid != "0" {
			t.player = "aid=" + aid + " " + t.player
		}
	}
	return t
}

// browserDevice is the model and system from the client hints. Chrome and its relatives send them over HTTPS once asked
// (Accept-CH), and their User-Agent no longer has them; Safari and Firefox send none.
func browserDevice(h http.Header) string {
	var parts []string
	hint := func(name string) string { return strings.Trim(clip(h.Get(name), 60), `"`) }
	if model := hint("Sec-CH-UA-Model"); model != "" {
		parts = append(parts, model)
	}
	if system := hint("Sec-CH-UA-Platform"); system != "" {
		parts = append(parts, strings.TrimSpace(system+" "+hint("Sec-CH-UA-Platform-Version")))
	}
	return strings.Join(parts, "; ")
}

func clip(s string, most int) string {
	if len(s) > most {
		return s[:most]
	}
	return s
}

// tagged is r with the marks of its browser, whatever the browser itself put there.
func tagged(r *http.Request) *http.Request {
	r = r.Clone(r.Context())
	r.Header.Del(tagHeader)
	t, ok := r.Context().Value(tagKey{}).(tag)
	if !ok {
		return r
	}
	r.Header.Set(tagHeader, t.player)
	if own := r.UserAgent(); strings.HasPrefix(own, clientMark) {
		r.Header.Set("User-Agent", own+" "+t.agent)
	} else {
		r.Header.Set("User-Agent", t.agent)
	}
	return r
}
