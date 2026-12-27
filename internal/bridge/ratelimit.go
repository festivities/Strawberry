package bridge

import (
	"net"
	"net/http"
	"strings"
	"sync"
	"time"
)

const maxTrackedIPs = 65536

type tokenBucket struct {
	tokens   float64
	lastTick time.Time
}

// RateLimiter implements a bounded per-IP token-bucket limiter.
type RateLimiter struct {
	rate  float64
	burst float64

	mu      sync.Mutex
	buckets map[string]*tokenBucket
	lastGC  time.Time
}

func NewRateLimiter(rate, burst float64) *RateLimiter {
	if rate <= 0 {
		rate = 10
	}
	if burst < 1 {
		burst = rate
	}
	return &RateLimiter{
		rate:    rate,
		burst:   burst,
		buckets: make(map[string]*tokenBucket),
		lastGC:  time.Now(),
	}
}

func (rl *RateLimiter) Allow(key string) bool {
	now := time.Now()
	rl.mu.Lock()
	defer rl.mu.Unlock()

	if now.Sub(rl.lastGC) > 5*time.Minute {
		for k, b := range rl.buckets {
			if now.Sub(b.lastTick) > 10*time.Minute {
				delete(rl.buckets, k)
			}
		}
		rl.lastGC = now
	}

	b, ok := rl.buckets[key]
	if !ok {
		if len(rl.buckets) >= maxTrackedIPs {
			return false
		}
		rl.buckets[key] = &tokenBucket{
			tokens:   rl.burst - 1,
			lastTick: now,
		}
		return true
	}

	elapsed := now.Sub(b.lastTick).Seconds()
	b.lastTick = now
	b.tokens += elapsed * rl.rate
	if b.tokens > rl.burst {
		b.tokens = rl.burst
	}
	if b.tokens < 1 {
		return false
	}
	b.tokens -= 1
	return true
}

// ConnLimiter enforces a per-IP concurrent connection cap.
type ConnLimiter struct {
	limit int

	mu     sync.Mutex
	counts map[string]int
}

func NewConnLimiter(limit int) *ConnLimiter {
	if limit < 1 {
		limit = 32
	}
	return &ConnLimiter{
		limit:  limit,
		counts: make(map[string]int),
	}
}

func (cl *ConnLimiter) Acquire(ip string) bool {
	cl.mu.Lock()
	defer cl.mu.Unlock()
	if cl.counts[ip] >= cl.limit {
		return false
	}
	cl.counts[ip]++
	return true
}

func (cl *ConnLimiter) Release(ip string) {
	cl.mu.Lock()
	defer cl.mu.Unlock()
	if n := cl.counts[ip]; n <= 1 {
		delete(cl.counts, ip)
	} else {
		cl.counts[ip] = n - 1
	}
}

// ClientIP extracts the real browser IP, honoring CF-Connecting-IP only when configured.
func ClientIP(r *http.Request, trustCloudflare bool) string {
	if trustCloudflare {
		if cf := strings.TrimSpace(r.Header.Get("CF-Connecting-IP")); cf != "" {
			if ip := net.ParseIP(cf); ip != nil {
				return ip.String()
			}
		}
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}
