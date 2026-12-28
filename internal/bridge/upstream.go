package bridge

import (
	"context"
	"crypto/tls"
	"hash/fnv"
	"net"
	"net/http"
	"time"
)

// Cherry counts connections, requests and sign-ins per peer address, and every browser shares the bridge's. On one host
// with Cherry the bridge therefore calls from upstreamSlots loopback addresses, 127.77.0.1 and up, each browser from the
// one its own address falls on. Over a network there is one address, and Cherry's limits.* have to allow for it.
const upstreamSlots = 64

type slotKey struct{}

func withSlot(ctx context.Context, clientIP string) context.Context {
	h := fnv.New32a()
	_, _ = h.Write([]byte(clientIP))
	return context.WithValue(ctx, slotKey{}, int(h.Sum32()%upstreamSlots))
}

func slotOf(ctx context.Context) int {
	slot, _ := ctx.Value(slotKey{}).(int)
	return slot
}

// dialUpstream connects to Cherry for the browser of ctx.
func dialUpstream(ctx context.Context, network, addr string) (net.Conn, error) {
	d := net.Dialer{Timeout: 10 * time.Second, KeepAlive: 30 * time.Second}
	if onLoopback(ctx, addr) {
		from := d
		from.LocalAddr = &net.TCPAddr{IP: net.IPv4(127, 77, 0, byte(slotOf(ctx)+1))}
		if conn, err := from.DialContext(ctx, network, addr); err == nil {
			return conn, nil
		}
		// A system that answers on 127.0.0.1 only (macOS): the plain way.
	}
	return d.DialContext(ctx, network, addr)
}

func onLoopback(ctx context.Context, addr string) bool {
	host, _, err := net.SplitHostPort(addr)
	if err != nil {
		return false
	}
	ips, err := net.DefaultResolver.LookupIPAddr(ctx, host)
	if err != nil {
		return false
	}
	for _, ip := range ips {
		if ip.IP.To4() != nil && ip.IP.IsLoopback() {
			return true
		}
	}
	return false
}

// upstreamTransport keeps the pooled connections of each slot apart: a reused one carries its slot's address.
type upstreamTransport [upstreamSlots]*http.Transport

func newUpstreamTransport(insecureTLS bool) *upstreamTransport {
	t := new(upstreamTransport)
	for i := range t {
		t[i] = &http.Transport{
			DialContext:         dialUpstream,
			MaxIdleConnsPerHost: 32,
			IdleConnTimeout:     90 * time.Second,
			TLSHandshakeTimeout: 10 * time.Second,
			ForceAttemptHTTP2:   true,
			TLSClientConfig: &tls.Config{
				MinVersion:         tls.VersionTLS12,
				InsecureSkipVerify: insecureTLS, // true ONLY for local self-signed labs
			},
		}
	}
	return t
}

func (t *upstreamTransport) RoundTrip(r *http.Request) (*http.Response, error) {
	return t[slotOf(r.Context())].RoundTrip(tagged(r))
}

func (t *upstreamTransport) CloseIdleConnections() {
	for _, one := range t {
		one.CloseIdleConnections()
	}
}
