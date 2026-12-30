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
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"strawberry/internal/config"
)

func TestHeadShotLaysTheAvatarOnTheBackground(t *testing.T) {
	fill := func(img draw.Image, r image.Rectangle, c color.Color) {
		draw.Draw(img, r, image.NewUniform(c), image.Point{}, draw.Src)
	}
	brown, blue := color.NRGBA{120, 80, 40, 255}, color.NRGBA{0, 100, 200, 255}
	whole := image.NewNRGBA(image.Rect(0, 0, wholeSide, wholeSide))
	fill(whole, whole.Bounds(), color.White)
	fill(whole, image.Rect(100, 60, 160, 140), brown)
	fill(whole, image.Rect(120, 90, 140, 110), color.White) // white inside the avatar stays white
	back := image.NewNRGBA(image.Rect(0, 0, headSide, headSide))
	fill(back, back.Bounds(), blue)
	cover := image.NewNRGBA(image.Rect(0, 0, 600, 500))
	fill(cover, cover.Bounds(), color.White)
	fill(cover, image.Rect(226, 176, 374, 324), color.Transparent)

	head := headShot(whole, back, cover)
	at := func(wx, wy int) color.NRGBA { return head.NRGBAAt(wx-headLeft, wy-headTop) }
	for name, c := range map[string][2]color.NRGBA{
		"avatar":     {at(110, 80), brown},
		"white eye":  {at(130, 100), {255, 255, 255, 255}},
		"background": {at(80, 80), blue},
		"rim":        {at(100, 80), {0, 80 * 100 / 255, 40 * 200 / 255, 255}},
		"corner":     {head.NRGBAAt(0, 0), {255, 255, 255, 255}},
	} {
		if c[0] != c[1] {
			t.Errorf("%s = %v, want %v", name, c[0], c[1])
		}
	}

	// The file keeps its alpha channel although the picture is opaque, and decodes to the same pixels.
	raw := clientPNG(head)
	if raw[24] != 8 || raw[25] != 6 {
		t.Fatalf("bit depth %d, colour type %d", raw[24], raw[25])
	}
	if n := binary.BigEndian.Uint32(raw[33:]); string(raw[37:41]) != "IDAT" || n > 8192 {
		t.Fatalf("first chunk after IHDR is %q with %d bytes", raw[37:41], n)
	}
	back2, err := png.Decode(bytes.NewReader(raw))
	if err != nil {
		t.Fatal(err)
	}
	if got := color.NRGBAModel.Convert(back2.At(130-headLeft, 60-headTop+5)); got != head.At(130-headLeft, 60-headTop+5) {
		t.Fatalf("decoded pixel %v", got)
	}
}

func encodeTestPNG(t *testing.T, img image.Image) []byte {
	t.Helper()
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func TestProfilePictureClientRenderUploadAndNormalize(t *testing.T) {
	fill := func(img draw.Image, r image.Rectangle, c color.Color) {
		draw.Draw(img, r, image.NewUniform(c), image.Point{}, draw.Src)
	}

	// Build a 208x202 background (matching settings_img_profile_bg_08.png) and 600x520 cover_260 (1px white rim + corners).
	pink := color.NRGBA{255, 190, 220, 255}
	bgImg := image.NewNRGBA(image.Rect(0, 0, 208, 202))
	fill(bgImg, bgImg.Bounds(), pink)
	bgBytes := encodeTestPNG(t, bgImg)

	cover260 := image.NewNRGBA(image.Rect(0, 0, 600, 520))
	fill(cover260, cover260.Bounds(), color.White)
	fill(cover260, image.Rect(171, 131, 429, 389), color.Transparent)
	cover260Bytes := encodeTestPNG(t, cover260)

	var uploads [][]byte
	var savedBody map[string]string
	cherry := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case strings.HasSuffix(r.URL.Path, "settings_img_profile_bg_08.png"):
			w.Header().Set("Content-Type", "image/png")
			_, _ = w.Write(bgBytes)
		case strings.HasSuffix(r.URL.Path, "profile_avatar_cover_260.png"):
			w.Header().Set("Content-Type", "image/png")
			_, _ = w.Write(cover260Bytes)
		case r.URL.Path == pictureUpload:
			mr, err := r.MultipartReader()
			if err != nil {
				t.Errorf("multipart: %v", err)
				w.WriteHeader(http.StatusBadRequest)
				return
			}
			for {
				p, err := mr.NextPart()
				if err == io.EOF {
					break
				}
				if err != nil {
					t.Errorf("part: %v", err)
					break
				}
				if p.FormName() == "filedata" {
					raw, _ := io.ReadAll(p)
					uploads = append(uploads, raw)
				}
			}
			_, _ = w.Write([]byte(`{"result":true}`))
		case r.URL.Path == pictureSave:
			_ = json.NewDecoder(r.Body).Decode(&savedBody)
			_, _ = w.Write([]byte(`{"result":true}`))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer cherry.Close()

	cfg := config.Default()
	cfg.UpstreamHTTPS, cfg.UpstreamInsecureTLS, cfg.WebDir, cfg.UIAssetsDir = cherry.URL, true, "", ""
	s := New(cfg, nil)
	defer s.Close()

	signIn := httptest.NewRecorder()
	sess := s.sessions.GetOrCreate(signIn, httptest.NewRequest(http.MethodGet, "/", nil))
	sess.SetAuth("u", "t", "auth", "key", "99", "m", "a", "l")
	cookie := signIn.Result().Cookies()[0]

	// 1. Client renders 150x150 transparent-corner head with white hair in the middle (must NOT leak pink into white hair!).
	headCanvas := image.NewNRGBA(image.Rect(0, 0, headSide, headSide))
	fill(headCanvas, image.Rect(40, 20, 110, 90), color.White) // white wig stays opaque white!
	// 2. Client renders 260x260 whole body where giant accessories paint all the way to the outer edge.
	wholeCanvas := image.NewNRGBA(image.Rect(0, 0, wholeSide, wholeSide))
	fill(wholeCanvas, wholeCanvas.Bounds(), color.NRGBA{90, 40, 120, 255})

	payload, _ := json.Marshal(map[string]any{
		"background": 8,
		"head":       base64.StdEncoding.EncodeToString(encodeTestPNG(t, headCanvas)),
		"whole":      base64.StdEncoding.EncodeToString(encodeTestPNG(t, wholeCanvas)),
	})
	req := httptest.NewRequest(http.MethodPost, "/api/profile/picture", bytes.NewReader(payload))
	req.AddCookie(cookie)
	rec := httptest.NewRecorder()
	s.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d body = %s", rec.Code, rec.Body.String())
	}
	if len(uploads) != 2 {
		t.Fatalf("uploaded %d pictures, want 2", len(uploads))
	}
	// Head 150x150: opaque pink corner (NO white cover baked in!), white hair preserved at center, 8-bit RGBA clientPNG.
	headDecoded, err := png.Decode(bytes.NewReader(uploads[0]))
	if err != nil || headDecoded.Bounds() != image.Rect(0, 0, headSide, headSide) {
		t.Fatalf("head decode err=%v bounds=%v", err, headDecoded.Bounds())
	}
	if got := color.NRGBAModel.Convert(headDecoded.At(0, 0)).(color.NRGBA); got != pink {
		t.Errorf("head corner = %v, want opaque pink %v (cover_150 must stay off)", got, pink)
	}
	if got := color.NRGBAModel.Convert(headDecoded.At(75, 50)).(color.NRGBA); got != (color.NRGBA{255, 255, 255, 255}) {
		t.Errorf("head white hair = %v, want pure white", got)
	}
	// Whole 260x260: cover_260 stamped on top so all outer corners & edges are pure white for Cherry's picturecheck.
	wholeDecoded, err := png.Decode(bytes.NewReader(uploads[1]))
	if err != nil || wholeDecoded.Bounds() != image.Rect(0, 0, wholeSide, wholeSide) {
		t.Fatalf("whole decode err=%v bounds=%v", err, wholeDecoded.Bounds())
	}
	if got := color.NRGBAModel.Convert(wholeDecoded.At(0, 0)).(color.NRGBA); got != (color.NRGBA{255, 255, 255, 255}) {
		t.Errorf("whole corner = %v, want pure white", got)
	}
	if got := color.NRGBAModel.Convert(wholeDecoded.At(130, 130)).(color.NRGBA); got != (color.NRGBA{90, 40, 120, 255}) {
		t.Errorf("whole center = %v, want avatar color", got)
	}
	// bgUrl must match original binary 12..20 (background 8 -> profilebg/19.jpg).
	if savedBody["bgUrl"] != "profilebg/19.jpg" {
		t.Errorf("bgUrl = %q, want profilebg/19.jpg", savedBody["bgUrl"])
	}

	// Wrong dimensions must be rejected 400.
	badPayload, _ := json.Marshal(map[string]any{
		"background": 1,
		"head":       base64.StdEncoding.EncodeToString(encodeTestPNG(t, image.NewNRGBA(image.Rect(0, 0, 100, 100)))),
		"whole":      base64.StdEncoding.EncodeToString(encodeTestPNG(t, wholeCanvas)),
	})
	badReq := httptest.NewRequest(http.MethodPost, "/api/profile/picture", bytes.NewReader(badPayload))
	badReq.AddCookie(cookie)
	badRec := httptest.NewRecorder()
	s.ServeHTTP(badRec, badReq)
	if badRec.Code != http.StatusBadRequest {
		t.Fatalf("bad dimensions status = %d, want 400", badRec.Code)
	}
}
