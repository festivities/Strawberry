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
