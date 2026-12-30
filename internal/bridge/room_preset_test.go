package bridge

import (
	"bytes"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"image"
	"image/color"
	"image/draw"
	"image/png"
	"mime"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"strawberry/internal/config"
)

func makeTestPNG(t *testing.T, w, h int, c color.NRGBA) []byte {
	t.Helper()
	img := image.NewNRGBA(image.Rect(0, 0, w, h))
	draw.Draw(img, img.Bounds(), image.NewUniform(c), image.Point{}, draw.Src)
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func TestNormalizeRoomThumbnailEnforces200x200AndClientPNG(t *testing.T) {
	// Reject non-200x200 shapes
	if _, err := normalizeRoomThumbnail(makeTestPNG(t, 150, 150, color.NRGBA{200, 100, 50, 255})); err == nil {
		t.Fatal("expected 150x150 to fail")
	}

	// Transparent corners flatten onto opaque rgb(240,240,240) and encode as 8-bit RGBA 8192-byte IDAT PNG
	raw := makeTestPNG(t, 200, 200, color.NRGBA{10, 20, 30, 0})
	out, err := normalizeRoomThumbnail(raw)
	if err != nil {
		t.Fatalf("normalizeRoomThumbnail failed: %v", err)
	}
	if out[24] != 8 || out[25] != 6 {
		t.Fatalf("bit depth %d, colour type %d, want 8-bit RGBA (6)", out[24], out[25])
	}
	if n := binary.BigEndian.Uint32(out[33:]); string(out[37:41]) != "IDAT" || n > 8192 {
		t.Fatalf("first chunk after IHDR = %q (%d B), want IDAT <= 8192", out[37:41], n)
	}
	dec, err := png.Decode(bytes.NewReader(out))
	if err != nil {
		t.Fatal(err)
	}
	for _, pt := range [][2]int{{0, 0}, {199, 0}, {0, 199}, {199, 199}} {
		c := color.NRGBAModel.Convert(dec.At(pt[0], pt[1])).(color.NRGBA)
		if c != (color.NRGBA{240, 240, 240, 255}) {
			t.Fatalf("corner %v = %v, want opaque rgb(240,240,240)", pt, c)
		}
	}
}

func TestHandleRoomPresetSaveUploadsNativeOBSAndSavesRepresentImagePath(t *testing.T) {
	var gotUploadHeader http.Header
	var gotBoundary string
	var gotParams map[string]string
	var gotSaved map[string]any

	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/lineplay/r/upload.nhn":
			gotUploadHeader = r.Header.Clone()
			_, params, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
			if err != nil {
				t.Errorf("bad media type: %v", err)
				w.WriteHeader(http.StatusBadRequest)
				return
			}
			gotBoundary = params["boundary"]
			if err := r.ParseMultipartForm(1 << 20); err != nil {
				t.Errorf("ParseMultipartForm: %v", err)
				w.WriteHeader(http.StatusBadRequest)
				return
			}
			if err := json.Unmarshal([]byte(r.FormValue("params")), &gotParams); err != nil {
				t.Errorf("params JSON: %v", err)
			}
			w.Header()["x-obs-oid"] = []string{gotParams["oid"]}
			_, _ = w.Write([]byte("x-obs-oid: " + gotParams["oid"] + "\r\n"))
		case "/v4/room/preset/save/2":
			if err := json.NewDecoder(r.Body).Decode(&gotSaved); err != nil {
				t.Errorf("decode save payload: %v", err)
			}
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"result":true}`))
		default:
			t.Errorf("unexpected upstream path %s", r.URL.Path)
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer upstream.Close()

	srv := New(config.Config{
		UpstreamHTTPS: upstream.URL,
		APIRate:       60,
		StaticRate:    120,
		ConnsPerIP:    16,
	}, nil)
	defer srv.Close()

	sess := srv.sessions.GetOrCreate(httptest.NewRecorder(), httptest.NewRequest(http.MethodGet, "/", nil))
	sess.SetAuth("", "", "tok123", "skey", "42", "", "", "")

	thumbB64 := base64.StdEncoding.EncodeToString(makeTestPNG(t, 200, 200, color.NRGBA{180, 140, 100, 255}))
	body, _ := json.Marshal(map[string]any{
		"payload":   map[string]any{"groundLevel": "LEVEL_1", "tileSize": 12, "additionItems": []any{}},
		"thumbnail": thumbB64,
	})
	req := httptest.NewRequest(http.MethodPost, "/api/room/preset/save/2", bytes.NewReader(body))
	req.AddCookie(&http.Cookie{Name: sessionCookieName, Value: sess.ID})
	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
	}
	if !strings.HasPrefix(gotUploadHeader.Get("User-Agent"), "androidapp.lineplay/") {
		t.Fatalf("User-Agent = %q, want androidapp.lineplay/ prefix", gotUploadHeader.Get("User-Agent"))
	}
	if gotUploadHeader.Get("X-Requested-With") != "LineplayMobileClient" {
		t.Fatalf("X-Requested-With = %q", gotUploadHeader.Get("X-Requested-With"))
	}
	if gotUploadHeader.Get("AV_AUTH") != "tok123" {
		t.Fatalf("AV_AUTH header = %q", gotUploadHeader.Get("AV_AUTH"))
	}
	if !strings.HasPrefix(gotBoundary, "OBSOBS_") {
		t.Fatalf("boundary = %q, want OBSOBS_ prefix", gotBoundary)
	}
	if gotParams["userid"] != "42" || !strings.HasPrefix(gotParams["oid"], "200x20042") || !strings.HasSuffix(gotParams["oid"], "_tffffffff") {
		t.Fatalf("unexpected params: %+v", gotParams)
	}
	rep, _ := gotSaved["representImagePath"].(string)
	wantPrefix := "https://obs.line-apps.com/lineplay/r/download.nhn?oid=" + gotParams["oid"] + "&ctime=" + gotParams["ctime"] + "&userid=42"
	if rep != wantPrefix {
		t.Fatalf("representImagePath = %q, want %q", rep, wantPrefix)
	}
}
