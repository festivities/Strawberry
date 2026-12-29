package config

import (
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"net/netip"
	"net/url"
	"os"
	"slices"
	"strconv"
	"strings"
)

// defaultTrustedProxies holds the peers allowed to set CF-Connecting-IP when
// server.trust-cloudflare is enabled and server.trusted-proxies is unset:
// local loopback (Cloudflare Tunnel or a reverse proxy on the same host) plus
// Cloudflare's published edge IPv4 and IPv6 ranges (https://www.cloudflare.com/ips-v4
// and /ips-v6).
var defaultTrustedProxies = mustParsePrefixes([]string{
	// Loopback (e.g. cloudflared tunnel or local nginx/Caddy on the same host)
	"127.0.0.0/8",
	"::1/128",
	// Cloudflare IPv4
	"173.245.48.0/20",
	"103.21.244.0/22",
	"103.22.200.0/22",
	"103.31.4.0/22",
	"141.101.64.0/18",
	"108.162.192.0/18",
	"190.93.240.0/20",
	"188.114.96.0/20",
	"197.234.240.0/22",
	"198.41.128.0/17",
	"162.158.0.0/15",
	"104.16.0.0/13",
	"104.24.0.0/14",
	"172.64.0.0/13",
	"131.0.72.0/22",
	// Cloudflare IPv6
	"2400:cb00::/32",
	"2606:4700::/32",
	"2803:f800::/32",
	"2405:b500::/32",
	"2405:8100::/32",
	"2a06:98c0::/29",
	"2c0f:f248::/32",
})

func mustParsePrefixes(raw []string) []netip.Prefix {
	out := make([]netip.Prefix, 0, len(raw))
	for _, s := range raw {
		out = append(out, netip.MustParsePrefix(s))
	}
	return out
}

// DefaultTrustedProxies returns a copy of the built-in trusted proxy networks
// (loopback plus Cloudflare's published edge IPv4/IPv6 ranges).
func DefaultTrustedProxies() []netip.Prefix {
	return slices.Clone(defaultTrustedProxies)
}

// ParseTrustedProxies parses a comma-separated list of IP addresses or CIDR networks.
// An empty list returns nil (use DefaultTrustedProxies). Catch-all /0 networks are refused.
func ParseTrustedProxies(raw string) ([]netip.Prefix, error) {
	if strings.TrimSpace(raw) == "" {
		return nil, nil
	}
	var out []netip.Prefix
	for _, part := range strings.Split(raw, ",") {
		s := strings.TrimSpace(part)
		if s == "" {
			continue
		}
		var (
			p   netip.Prefix
			err error
		)
		if strings.Contains(s, "/") {
			p, err = netip.ParsePrefix(s)
			if err != nil || p.Addr().Is4In6() || p.Addr().Zone() != "" {
				return nil, fmt.Errorf("%q is not a valid IP address or CIDR network", s)
			}
			if p.Bits() == 0 {
				return nil, fmt.Errorf("%q would trust every address", s)
			}
			p = p.Masked()
		} else {
			addr, addrErr := netip.ParseAddr(s)
			if addrErr != nil || addr.Zone() != "" {
				return nil, fmt.Errorf("%q is not a valid IP address or CIDR network", s)
			}
			addr = addr.Unmap()
			p = netip.PrefixFrom(addr, addr.BitLen())
		}
		out = append(out, p)
	}
	if len(out) == 0 {
		return nil, fmt.Errorf("%q contains no IP addresses or CIDR networks", raw)
	}
	return out, nil
}

// Config holds all operator-configurable runtime settings for Strawberry.
// Precedence: CLI flags > environment variables > JSON config file > defaults.
// Zero real server domains, ports, CDN hosts, or secrets are ever hard-coded.
type Config struct {
	Listen               string         `json:"listen"`
	BrandName            string         `json:"brand.name"`
	WebDir               string         `json:"web.dir"`
	UpstreamHTTPS        string         `json:"upstream.https"`
	UpstreamPublicHTTPS  string         `json:"upstream.public-https"`
	UpstreamSession      string         `json:"upstream.session"`
	UpstreamGateway      string         `json:"upstream.gateway"`
	UpstreamInsecureTLS  bool           `json:"upstream.insecure-tls"`
	CDNHost              string         `json:"cdn.host"`
	AvatarDataDir        string         `json:"assets.avatar-data-dir"`
	UIAssetsDir          string         `json:"assets.ui-assets-dir"`
	SoundAssetsDir       string         `json:"assets.sound-dir"`
	SessionsFile         string         `json:"sessions.file"`
	AuthLoopbackPort     int            `json:"auth.loopback-port"`
	TrustCloudflare      bool           `json:"server.trust-cloudflare"`
	TrustedProxies       string         `json:"server.trusted-proxies"`
	TrustedProxyPrefixes []netip.Prefix `json:"-"`
	ConnsPerIP           int            `json:"limits.conns-per-ip"`
	APIRate              float64        `json:"limits.api-rate"`
	StaticRate           float64        `json:"limits.static-rate"`
	FrameRate            float64        `json:"limits.frame-rate"`
}

// Default returns conservative, endpoint-agnostic defaults.
func Default() Config {
	return Config{
		Listen:           "127.0.0.1:8080",
		BrandName:        "LINE PLAY",
		WebDir:           "web/dist",
		AuthLoopbackPort: 0,
		ConnsPerIP:       32,
		APIRate:          20,
		StaticRate:       400, // a first visit fetches some 300 pictures at once
		FrameRate:        60,
	}
}

// Load parses configuration from JSON file, environment variables, and CLI flags.
func Load(args []string) (Config, error) {
	cfg := Default()

	// Pre-scan for -config / STRAWBERRY_CONFIG so JSON loads before env & flags override it.
	configPath := strings.TrimSpace(os.Getenv("STRAWBERRY_CONFIG"))
	for i := 0; i < len(args); i++ {
		a := args[i]
		if a == "-config" || a == "--config" {
			if i+1 < len(args) {
				configPath = args[i+1]
			}
		} else if v, ok := strings.CutPrefix(a, "-config="); ok {
			configPath = v
		} else if v, ok := strings.CutPrefix(a, "--config="); ok {
			configPath = v
		}
	}

	if configPath != "" {
		raw, err := os.ReadFile(configPath)
		if err != nil {
			return cfg, fmt.Errorf("config: read %q: %w", configPath, err)
		}
		if err := json.Unmarshal(raw, &cfg); err != nil {
			return cfg, fmt.Errorf("config: parse %q: %w", configPath, err)
		}
	}

	applyEnv(&cfg)

	fs := flag.NewFlagSet("strawberry", flag.ContinueOnError)
	var dummyConfig string
	fs.StringVar(&dummyConfig, "config", configPath, "path to JSON config file (STRAWBERRY_CONFIG)")
	fs.StringVar(&cfg.Listen, "listen", cfg.Listen, "HTTP listen address for browser SPA & bridge (STRAWBERRY_LISTEN)")
	fs.StringVar(&cfg.BrandName, "brand-name", cfg.BrandName, "display brand/title shown in browser UI (STRAWBERRY_BRAND_NAME)")
	fs.StringVar(&cfg.WebDir, "web-dir", cfg.WebDir, "directory of prebuilt SPA static files (STRAWBERRY_WEB_DIR)")
	fs.StringVar(&cfg.UpstreamHTTPS, "upstream-https", cfg.UpstreamHTTPS, "Cherry HTTPS base URL, e.g. https://cherry.example.org:443 (STRAWBERRY_UPSTREAM_HTTPS)")
	fs.StringVar(&cfg.UpstreamPublicHTTPS, "upstream-public-https", cfg.UpstreamPublicHTTPS, "Cherry HTTPS base URL as players' browsers reach it; turns on Discord sign-in for a public site, with Cherry's auth.discord.redirect set to this site's /auth/v1/discord/callback; empty = sign-in from this computer only (STRAWBERRY_UPSTREAM_PUBLIC_HTTPS)")
	fs.StringVar(&cfg.UpstreamSession, "upstream-session", cfg.UpstreamSession, "Cherry TCP session addr, e.g. cherry.example.org:10123 (STRAWBERRY_UPSTREAM_SESSION)")
	fs.StringVar(&cfg.UpstreamGateway, "upstream-gateway", cfg.UpstreamGateway, "Cherry TCP gateway addr, e.g. cherry.example.org:10000 (STRAWBERRY_UPSTREAM_GATEWAY)")
	fs.BoolVar(&cfg.UpstreamInsecureTLS, "upstream-insecure-tls", cfg.UpstreamInsecureTLS, "skip TLS cert verification for local self-signed Cherry labs only (STRAWBERRY_UPSTREAM_INSECURE_TLS)")
	fs.StringVar(&cfg.CDNHost, "cdn-host", cfg.CDNHost, "optional HTTPS CDN host for immutable game assets (STRAWBERRY_CDN_HOST)")
	fs.StringVar(&cfg.AvatarDataDir, "avatar-data-dir", cfg.AvatarDataDir, "optional local folder holding operator-extracted avatar_data (STRAWBERRY_AVATAR_DATA_DIR)")
	fs.StringVar(&cfg.UIAssetsDir, "ui-assets-dir", cfg.UIAssetsDir, "optional local folder holding operator-extracted UIResource assets (STRAWBERRY_UI_ASSETS_DIR)")
	fs.StringVar(&cfg.SoundAssetsDir, "sound-dir", cfg.SoundAssetsDir, "optional local folder holding operator-extracted LINE PLAY .ogg sound files (STRAWBERRY_SOUND_DIR)")
	fs.StringVar(&cfg.SessionsFile, "sessions-file", cfg.SessionsFile, "optional file that keeps players signed in over a restart, encrypted per browser (STRAWBERRY_SESSIONS_FILE)")
	fs.IntVar(&cfg.AuthLoopbackPort, "auth-loopback-port", cfg.AuthLoopbackPort, "loopback port for Cherry OAuth callback (0 = auto ephemeral) (STRAWBERRY_AUTH_LOOPBACK_PORT)")
	fs.BoolVar(&cfg.TrustCloudflare, "trust-cloudflare", cfg.TrustCloudflare, "trust CF-Connecting-IP header from trusted proxies (STRAWBERRY_TRUST_CLOUDFLARE)")
	fs.StringVar(&cfg.TrustedProxies, "trusted-proxies", cfg.TrustedProxies, "comma-separated proxy IPs/CIDRs allowed to set CF-Connecting-IP when -trust-cloudflare is on; empty = loopback + Cloudflare ranges (STRAWBERRY_TRUSTED_PROXIES)")
	fs.IntVar(&cfg.ConnsPerIP, "limits-conns-per-ip", cfg.ConnsPerIP, "max concurrent WebSockets per browser IP (STRAWBERRY_LIMITS_CONNS_PER_IP)")
	fs.Float64Var(&cfg.APIRate, "limits-api-rate", cfg.APIRate, "API requests/sec per browser IP (STRAWBERRY_LIMITS_API_RATE)")
	fs.Float64Var(&cfg.StaticRate, "limits-static-rate", cfg.StaticRate, "static asset GETs/sec per browser IP (STRAWBERRY_LIMITS_STATIC_RATE)")
	fs.Float64Var(&cfg.FrameRate, "limits-frame-rate", cfg.FrameRate, "outbound WS frames/sec per browser socket (STRAWBERRY_LIMITS_FRAME_RATE)")

	if err := fs.Parse(args); err != nil {
		return cfg, err
	}

	if err := cfg.Validate(); err != nil {
		return cfg, err
	}
	return cfg, nil
}

func applyEnv(cfg *Config) {
	if v := strings.TrimSpace(os.Getenv("STRAWBERRY_LISTEN")); v != "" {
		cfg.Listen = v
	}
	if v := strings.TrimSpace(os.Getenv("STRAWBERRY_BRAND_NAME")); v != "" {
		cfg.BrandName = v
	}
	if v := strings.TrimSpace(os.Getenv("STRAWBERRY_WEB_DIR")); v != "" {
		cfg.WebDir = v
	}
	if v := strings.TrimSpace(os.Getenv("STRAWBERRY_UPSTREAM_HTTPS")); v != "" {
		cfg.UpstreamHTTPS = v
	}
	if v := strings.TrimSpace(os.Getenv("STRAWBERRY_UPSTREAM_PUBLIC_HTTPS")); v != "" {
		cfg.UpstreamPublicHTTPS = v
	}
	if v := strings.TrimSpace(os.Getenv("STRAWBERRY_UPSTREAM_SESSION")); v != "" {
		cfg.UpstreamSession = v
	}
	if v := strings.TrimSpace(os.Getenv("STRAWBERRY_UPSTREAM_GATEWAY")); v != "" {
		cfg.UpstreamGateway = v
	}
	if v, ok := parseEnvBool("STRAWBERRY_UPSTREAM_INSECURE_TLS"); ok {
		cfg.UpstreamInsecureTLS = v
	}
	if v := strings.TrimSpace(os.Getenv("STRAWBERRY_CDN_HOST")); v != "" {
		cfg.CDNHost = v
	}
	if v := strings.TrimSpace(os.Getenv("STRAWBERRY_AVATAR_DATA_DIR")); v != "" {
		cfg.AvatarDataDir = v
	}
	if v := strings.TrimSpace(os.Getenv("STRAWBERRY_UI_ASSETS_DIR")); v != "" {
		cfg.UIAssetsDir = v
	}
	if v := strings.TrimSpace(os.Getenv("STRAWBERRY_SOUND_DIR")); v != "" {
		cfg.SoundAssetsDir = v
	}
	if v := strings.TrimSpace(os.Getenv("STRAWBERRY_SESSIONS_FILE")); v != "" {
		cfg.SessionsFile = v
	}
	if v, ok := parseEnvInt("STRAWBERRY_AUTH_LOOPBACK_PORT"); ok {
		cfg.AuthLoopbackPort = v
	}
	if v, ok := parseEnvBool("STRAWBERRY_TRUST_CLOUDFLARE"); ok {
		cfg.TrustCloudflare = v
	}
	if v := strings.TrimSpace(os.Getenv("STRAWBERRY_TRUSTED_PROXIES")); v != "" {
		cfg.TrustedProxies = v
	}
	if v, ok := parseEnvInt("STRAWBERRY_LIMITS_CONNS_PER_IP"); ok {
		cfg.ConnsPerIP = v
	}
	if v, ok := parseEnvFloat("STRAWBERRY_LIMITS_API_RATE"); ok {
		cfg.APIRate = v
	}
	if v, ok := parseEnvFloat("STRAWBERRY_LIMITS_STATIC_RATE"); ok {
		cfg.StaticRate = v
	}
	if v, ok := parseEnvFloat("STRAWBERRY_LIMITS_FRAME_RATE"); ok {
		cfg.FrameRate = v
	}
}

func parseEnvBool(key string) (bool, bool) {
	v := strings.TrimSpace(os.Getenv(key))
	if v == "" {
		return false, false
	}
	b, err := strconv.ParseBool(v)
	if err != nil {
		return false, false
	}
	return b, true
}

func parseEnvInt(key string) (int, bool) {
	v := strings.TrimSpace(os.Getenv(key))
	if v == "" {
		return 0, false
	}
	n, err := strconv.Atoi(v)
	if err != nil {
		return 0, false
	}
	return n, true
}

func parseEnvFloat(key string) (float64, bool) {
	v := strings.TrimSpace(os.Getenv(key))
	if v == "" {
		return 0, false
	}
	f, err := strconv.ParseFloat(v, 64)
	if err != nil {
		return 0, false
	}
	return f, true
}

// Validate normalizes and validates required endpoints and bounds.
func (c *Config) Validate() error {
	c.Listen = strings.TrimSpace(c.Listen)
	c.UpstreamHTTPS = strings.TrimRight(strings.TrimSpace(c.UpstreamHTTPS), "/")
	c.UpstreamPublicHTTPS = strings.TrimRight(strings.TrimSpace(c.UpstreamPublicHTTPS), "/")
	c.UpstreamSession = strings.TrimSpace(c.UpstreamSession)
	c.UpstreamGateway = strings.TrimSpace(c.UpstreamGateway)
	c.CDNHost = strings.TrimSpace(c.CDNHost)
	c.CDNHost = strings.TrimPrefix(strings.TrimPrefix(c.CDNHost, "https://"), "http://")
	c.CDNHost = strings.TrimRight(c.CDNHost, "/")

	if c.Listen == "" {
		return errors.New("config: listen address is required")
	}
	if c.UpstreamHTTPS == "" {
		return errors.New("config: upstream.https is required")
	}
	u, err := url.Parse(c.UpstreamHTTPS)
	if err != nil || (u.Scheme != "https" && u.Scheme != "http") || u.Host == "" {
		return fmt.Errorf("config: upstream.https %q must be a valid http(s) URL", c.UpstreamHTTPS)
	}
	if c.UpstreamPublicHTTPS != "" {
		if u, err := url.Parse(c.UpstreamPublicHTTPS); err != nil || u.Host == "" || c.UpstreamPublicHTTPS != "https://"+u.Host {
			return fmt.Errorf("config: upstream.public-https %q must be https://host[:port] and nothing more", c.UpstreamPublicHTTPS)
		}
	}
	if c.AuthLoopbackPort != 0 && (c.AuthLoopbackPort < 1024 || c.AuthLoopbackPort > 65535) {
		return fmt.Errorf("config: auth.loopback-port %d must be 0 or in 1024..65535", c.AuthLoopbackPort)
	}
	c.TrustedProxies = strings.TrimSpace(c.TrustedProxies)
	if c.TrustedProxies != "" {
		prefixes, err := ParseTrustedProxies(c.TrustedProxies)
		if err != nil {
			return fmt.Errorf("config: server.trusted-proxies: %w", err)
		}
		c.TrustedProxyPrefixes = prefixes
	}
	if c.ConnsPerIP < 1 {
		c.ConnsPerIP = 32
	}
	if c.APIRate <= 0 {
		c.APIRate = 20
	}
	if c.StaticRate <= 0 {
		c.StaticRate = 80
	}
	if c.FrameRate <= 0 {
		c.FrameRate = 60
	}
	return nil
}

// EffectiveTrustedProxies returns the configured trusted proxy networks, or
// DefaultTrustedProxies() when none are configured. An unvalidated invalid
// TrustedProxies string fails closed (returns nil).
func (c Config) EffectiveTrustedProxies() []netip.Prefix {
	if len(c.TrustedProxyPrefixes) > 0 {
		return slices.Clone(c.TrustedProxyPrefixes)
	}
	if strings.TrimSpace(c.TrustedProxies) != "" {
		prefixes, err := ParseTrustedProxies(c.TrustedProxies)
		if err != nil {
			return nil
		}
		return prefixes
	}
	return DefaultTrustedProxies()
}
