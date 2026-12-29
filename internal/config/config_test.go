package config

import (
	"os"
	"path/filepath"
	"testing"
)

func TestLoadPrecedenceAndValidation(t *testing.T) {
	dir := t.TempDir()
	cfgFile := filepath.Join(dir, "strawberry.json")
	raw := `{
		"listen": "127.0.0.1:9000",
		"brand.name": "Custom Play",
		"upstream.https": "https://cherry.example.org:443",
		"upstream.session": "cherry.example.org:10123",
		"upstream.gateway": "cherry.example.org:10000",
		"cdn.host": "https://cdn.example.org/"
	}`
	if err := os.WriteFile(cfgFile, []byte(raw), 0600); err != nil {
		t.Fatal(err)
	}

	t.Setenv("STRAWBERRY_LISTEN", "127.0.0.1:9100")

	cfg, err := Load([]string{"-config", cfgFile, "-listen", "127.0.0.1:9200"})
	if err != nil {
		t.Fatalf("Load failed: %v", err)
	}
	if cfg.Listen != "127.0.0.1:9200" {
		t.Fatalf("expected flag to win over env/file, got %q", cfg.Listen)
	}
	if cfg.BrandName != "Custom Play" {
		t.Fatalf("expected brand.name from config, got %q", cfg.BrandName)
	}
	if cfg.CDNHost != "cdn.example.org" {
		t.Fatalf("expected normalized cdn.host, got %q", cfg.CDNHost)
	}
	if cfg.UpstreamHTTPS != "https://cherry.example.org:443" {
		t.Fatalf("unexpected upstream.https %q", cfg.UpstreamHTTPS)
	}
}

func TestPublicUpstreamIsAPlainHTTPSOrigin(t *testing.T) {
	for raw, ok := range map[string]bool{
		"": true, "https://cherry.example.org": true, "https://cherry.example.org:8443/": true,
		"http://cherry.example.org": false, "https://cherry.example.org/x": false, "https://cherry.example.org?x=1": false, "https://u@cherry.example.org": false,
	} {
		cfg := Default()
		cfg.UpstreamHTTPS, cfg.UpstreamPublicHTTPS = "https://127.0.0.1:443", raw
		if err := cfg.Validate(); (err == nil) != ok {
			t.Errorf("upstream.public-https %q: err = %v, want ok = %v", raw, err, ok)
		}
	}
}

func TestValidateRejectsMissingUpstream(t *testing.T) {
	cfg := Default()
	if err := cfg.Validate(); err == nil {
		t.Fatal("expected error when upstream.https is empty")
	}
}

func TestTrustedProxiesParsingAndPrecedence(t *testing.T) {
	// DefaultTrustedProxies contains loopback and Cloudflare ranges.
	defaults := DefaultTrustedProxies()
	if len(defaults) < 20 {
		t.Fatalf("expected loopback + Cloudflare defaults, got %d prefixes", len(defaults))
	}

	dir := t.TempDir()
	cfgFile := filepath.Join(dir, "strawberry.json")
	raw := `{
		"upstream.https": "https://cherry.example.org:443",
		"server.trust-cloudflare": true,
		"server.trusted-proxies": "10.0.0.5, 192.168.10.0/24, 2001:db8::/32"
	}`
	if err := os.WriteFile(cfgFile, []byte(raw), 0600); err != nil {
		t.Fatal(err)
	}

	cfg, err := Load([]string{"-config", cfgFile})
	if err != nil {
		t.Fatalf("Load from JSON failed: %v", err)
	}
	got := cfg.EffectiveTrustedProxies()
	if len(got) != 3 || got[0].String() != "10.0.0.5/32" || got[1].String() != "192.168.10.0/24" || got[2].String() != "2001:db8::/32" {
		t.Fatalf("unexpected trusted proxies from JSON: %v", got)
	}

	// Env overrides JSON; flag overrides env.
	t.Setenv("STRAWBERRY_TRUSTED_PROXIES", "172.16.0.1")
	cfgEnv, err := Load([]string{"-config", cfgFile})
	if err != nil {
		t.Fatalf("Load from env failed: %v", err)
	}
	if p := cfgEnv.EffectiveTrustedProxies(); len(p) != 1 || p[0].String() != "172.16.0.1/32" {
		t.Fatalf("expected env to override JSON, got %v", p)
	}

	cfgFlag, err := Load([]string{"-config", cfgFile, "-trusted-proxies", "127.0.0.1, ::1"})
	if err != nil {
		t.Fatalf("Load from flag failed: %v", err)
	}
	if p := cfgFlag.EffectiveTrustedProxies(); len(p) != 2 || p[0].String() != "127.0.0.1/32" || p[1].String() != "::1/128" {
		t.Fatalf("expected flag to override env/JSON, got %v", p)
	}
}

func TestTrustedProxiesRejectsInvalidAndCatchAll(t *testing.T) {
	for _, bad := range []string{
		"0.0.0.0/0",
		"::/0",
		"not-an-ip",
		"10.0.0.1/99",
		"10.0.0.1, 0.0.0.0/0",
		"::ffff:127.0.0.0/104",
		"fe80::1%eth0",
		", ,",
	} {
		cfg := Default()
		cfg.UpstreamHTTPS = "https://127.0.0.1:443"
		cfg.TrustedProxies = bad
		if err := cfg.Validate(); err == nil {
			t.Errorf("server.trusted-proxies %q: expected error, got nil", bad)
		}
		// Unvalidated invalid config fails closed (trusts nobody).
		if p := cfg.EffectiveTrustedProxies(); len(p) != 0 {
			t.Errorf("unvalidated invalid %q: EffectiveTrustedProxies = %v, want empty", bad, p)
		}
	}
}
