package bridge

import (
	"net/http"
	"net/http/httptest"
	"net/netip"
	"testing"

	"strawberry/internal/config"
)

func TestClientIPTrustedProxies(t *testing.T) {
	defaults := config.DefaultTrustedProxies()
	custom := []netip.Prefix{
		netip.MustParsePrefix("10.0.0.5/32"),
		netip.MustParsePrefix("192.0.2.0/24"),
	}

	cases := []struct {
		name    string
		trust   bool
		proxies []netip.Prefix
		remote  string
		headers []string
		want    string
	}{
		{
			name:    "trust disabled ignores header from loopback",
			trust:   false,
			proxies: defaults,
			remote:  "127.0.0.1:4321",
			headers: []string{"203.0.113.5"},
			want:    "127.0.0.1",
		},
		{
			name:    "trust disabled ignores header from cloudflare",
			trust:   false,
			proxies: defaults,
			remote:  "173.245.48.10:443",
			headers: []string{"203.0.113.5"},
			want:    "173.245.48.10",
		},
		{
			name:    "default trusts ipv4 loopback",
			trust:   true,
			proxies: defaults,
			remote:  "127.0.0.1:4321",
			headers: []string{"203.0.113.5"},
			want:    "203.0.113.5",
		},
		{
			name:    "default trusts any 127/8 loopback",
			trust:   true,
			proxies: defaults,
			remote:  "127.77.0.1:4321",
			headers: []string{"2001:db8::9"},
			want:    "2001:db8::9",
		},
		{
			name:    "default trusts ipv6 loopback",
			trust:   true,
			proxies: defaults,
			remote:  "[::1]:4321",
			headers: []string{"203.0.113.5"},
			want:    "203.0.113.5",
		},
		{
			name:    "default trusts ipv4-mapped ipv6 loopback",
			trust:   true,
			proxies: defaults,
			remote:  "[::ffff:127.0.0.1]:4321",
			headers: []string{"203.0.113.5"},
			want:    "203.0.113.5",
		},
		{
			name:    "default trusts cloudflare ipv4 edge",
			trust:   true,
			proxies: defaults,
			remote:  "104.16.0.1:443",
			headers: []string{"203.0.113.5"},
			want:    "203.0.113.5",
		},
		{
			name:    "default trusts ipv4-mapped cloudflare ipv4 edge",
			trust:   true,
			proxies: defaults,
			remote:  "[::ffff:173.245.48.10]:443",
			headers: []string{"203.0.113.5"},
			want:    "203.0.113.5",
		},
		{
			name:    "default trusts cloudflare ipv6 edge",
			trust:   true,
			proxies: defaults,
			remote:  "[2606:4700::1]:443",
			headers: []string{"203.0.113.5"},
			want:    "203.0.113.5",
		},
		{
			name:    "untrusted public ipv4 cannot forge header",
			trust:   true,
			proxies: defaults,
			remote:  "198.51.100.99:5555",
			headers: []string{"203.0.113.5"},
			want:    "198.51.100.99",
		},
		{
			name:    "untrusted public ipv6 cannot forge header",
			trust:   true,
			proxies: defaults,
			remote:  "[2001:db8::42]:5555",
			headers: []string{"203.0.113.5"},
			want:    "2001:db8::42",
		},
		{
			name:    "untrusted ipv4-mapped public peer returns unmapped peer",
			trust:   true,
			proxies: defaults,
			remote:  "[::ffff:198.51.100.99]:5555",
			headers: []string{"203.0.113.5"},
			want:    "198.51.100.99",
		},
		{
			name:    "untrusted lan peer ignored under defaults",
			trust:   true,
			proxies: defaults,
			remote:  "10.0.0.5:5555",
			headers: []string{"203.0.113.5"},
			want:    "10.0.0.5",
		},
		{
			name:    "trusted peer with missing header uses peer",
			trust:   true,
			proxies: defaults,
			remote:  "127.0.0.1:4321",
			want:    "127.0.0.1",
		},
		{
			name:    "trusted peer with blank header uses peer",
			trust:   true,
			proxies: defaults,
			remote:  "127.0.0.1:4321",
			headers: []string{"   "},
			want:    "127.0.0.1",
		},
		{
			name:    "trusted peer with duplicate headers uses peer",
			trust:   true,
			proxies: defaults,
			remote:  "127.0.0.1:4321",
			headers: []string{"203.0.113.5", "198.51.100.9"},
			want:    "127.0.0.1",
		},
		{
			name:    "trusted peer with comma-separated header uses peer",
			trust:   true,
			proxies: defaults,
			remote:  "127.0.0.1:4321",
			headers: []string{"203.0.113.5, 198.51.100.9"},
			want:    "127.0.0.1",
		},
		{
			name:    "trusted peer with invalid header uses peer",
			trust:   true,
			proxies: defaults,
			remote:  "127.0.0.1:4321",
			headers: []string{"not-an-ip"},
			want:    "127.0.0.1",
		},
		{
			name:    "trusted peer with zoned ipv6 header uses peer",
			trust:   true,
			proxies: defaults,
			remote:  "127.0.0.1:4321",
			headers: []string{"fe80::1%eth0"},
			want:    "127.0.0.1",
		},
		{
			name:    "trusted peer with ipv4-mapped ipv6 header unmaps cleanly",
			trust:   true,
			proxies: defaults,
			remote:  "127.0.0.1:4321",
			headers: []string{" ::ffff:203.0.113.5 "},
			want:    "203.0.113.5",
		},
		{
			name:    "custom list trusts listed host",
			trust:   true,
			proxies: custom,
			remote:  "10.0.0.5:4321",
			headers: []string{"203.0.113.5"},
			want:    "203.0.113.5",
		},
		{
			name:    "custom list trusts listed cidr",
			trust:   true,
			proxies: custom,
			remote:  "192.0.2.77:4321",
			headers: []string{"203.0.113.5"},
			want:    "203.0.113.5",
		},
		{
			name:    "custom list replaces defaults (loopback not trusted)",
			trust:   true,
			proxies: custom,
			remote:  "127.0.0.1:4321",
			headers: []string{"203.0.113.5"},
			want:    "127.0.0.1",
		},
		{
			name:    "custom list replaces defaults (cloudflare not trusted)",
			trust:   true,
			proxies: custom,
			remote:  "173.245.48.10:443",
			headers: []string{"203.0.113.5"},
			want:    "173.245.48.10",
		},
		{
			name:    "empty trusted proxies fails closed",
			trust:   true,
			proxies: nil,
			remote:  "127.0.0.1:4321",
			headers: []string{"203.0.113.5"},
			want:    "127.0.0.1",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodGet, "/api/health", nil)
			req.RemoteAddr = tc.remote
			for _, h := range tc.headers {
				req.Header.Add("CF-Connecting-IP", h)
			}
			if got := ClientIP(req, tc.trust, tc.proxies); got != tc.want {
				t.Errorf("ClientIP = %q, want %q", got, tc.want)
			}
		})
	}
}

// TestUntrustedPeerCannotBypassRateLimitWithForgedCFHeader verifies that rotating
// forged CF-Connecting-IP headers from a non-trusted peer still hits the peer's own
// rate-limit bucket.
func TestUntrustedPeerCannotBypassRateLimitWithForgedCFHeader(t *testing.T) {
	cherry := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
	}))
	defer cherry.Close()

	srv := New(config.Config{
		UpstreamHTTPS:   cherry.URL,
		APIRate:         0.5, // burst = 2 (APIRate * 4)
		StaticRate:      10,
		ConnsPerIP:      4,
		TrustCloudflare: true,
	}, nil)
	defer srv.Close()

	for i, spoof := range []string{"203.0.113.1", "203.0.113.2", "203.0.113.3"} {
		req := httptest.NewRequest(http.MethodGet, "/v4/pin/list", nil)
		req.RemoteAddr = "198.51.100.88:4444"
		req.Header.Set("CF-Connecting-IP", spoof)
		rec := httptest.NewRecorder()
		srv.ServeHTTP(rec, req)
		if i < 2 && rec.Code != http.StatusOK {
			t.Fatalf("req %d: status = %d, want 200", i, rec.Code)
		}
		if i == 2 && rec.Code != http.StatusTooManyRequests {
			t.Fatalf("req %d with rotated forged CF-Connecting-IP: status = %d, want 429", i, rec.Code)
		}
	}
}
