package bridge

import (
	"net"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"

	"strawberry/internal/config"
)

// TestBrowsersKeepTheirOwnAddressAtCherry: two browsers reach a Cherry on this host from two addresses, and one browser
// always from the same.
func TestBrowsersKeepTheirOwnAddressAtCherry(t *testing.T) {
	probe, err := (&net.Dialer{LocalAddr: &net.TCPAddr{IP: net.IPv4(127, 77, 0, 1)}}).Dial("tcp", listenOnce(t))
	if err != nil {
		t.Skipf("this system has one loopback address: %v", err)
	}
	probe.Close()

	var mu sync.Mutex
	seen := map[string]map[string]bool{}
	cherry := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		host, _, _ := net.SplitHostPort(r.RemoteAddr)
		mu.Lock()
		defer mu.Unlock()
		who := r.URL.Query().Get("who")
		if seen[who] == nil {
			seen[who] = map[string]bool{}
		}
		seen[who][host] = true
	}))
	defer cherry.Close()

	srv := New(config.Config{UpstreamHTTPS: cherry.URL, APIRate: 1000, StaticRate: 1000, ConnsPerIP: 4, TrustCloudflare: true}, nil)
	defer srv.Close()
	for range 3 {
		for who, ip := range map[string]string{"a": "192.0.2.1", "b": "198.51.100.9"} {
			req := httptest.NewRequest(http.MethodGet, "/notice/x?who="+who, nil)
			req.RemoteAddr = "127.0.0.1:4321"
			req.Header.Set("CF-Connecting-IP", ip)
			srv.ServeHTTP(httptest.NewRecorder(), req)
		}
	}
	if len(seen["a"]) != 1 || len(seen["b"]) != 1 {
		t.Fatalf("addresses at Cherry: %v, want one for each browser", seen)
	}
	for ip := range seen["a"] {
		if seen["b"][ip] {
			t.Fatalf("both browsers came from %s", ip)
		}
	}
}

func listenOnce(t *testing.T) string {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { ln.Close() })
	return ln.Addr().String()
}
