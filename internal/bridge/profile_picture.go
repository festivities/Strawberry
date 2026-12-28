package bridge

import (
	"bytes"
	"compress/zlib"
	"context"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"hash/crc32"
	"image"
	"image/color"
	"image/draw"
	_ "image/png"
	"io"
	"mime/multipart"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

// "Take profile picture" (NaSettingProfileBgEditPopupLayer 0x194d398, layout profile_avatar_background.plist). The
// original renders two pictures of the avatar and uploads them: a 150x150 head on the chosen background and the 260x260
// whole body on white. Here the bridge makes both from Cherry's own drawing of the avatar; the browser only names the
// background, so no player can hand in a picture of their own.

const (
	headSide  = 150
	wholeSide = 260
	// The avatar's origin is at (130, 20) from the lower left of the whole body and at (75, -68) of the head.
	headLeft, headTop = 130 - 75, wholeSide - headSide - (20 + 68)

	backgrounds = 9 // profile_bg_01.png to profile_bg_09.png

	pictureUpload = "/lineplay/pr/upload.nhn"
	pictureSave   = "/v4/avatar/profile/image"
)

var errNoDrawing = errors.New("the server has no drawing of this avatar")

// handleProfilePicture shows (GET ?background=N) or takes (POST {"background":N}) the player's profile picture.
func (s *Server) handleProfilePicture(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost && r.Method != http.MethodGet {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	sess := s.sessions.Get(r)
	if sess == nil || !sess.Authenticated() {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "unauthorized"})
		return
	}
	var req struct {
		Background int `json:"background"`
	}
	var err error
	if r.Method == http.MethodGet {
		req.Background, err = strconv.Atoi(r.URL.Query().Get("background"))
	} else {
		err = json.NewDecoder(io.LimitReader(r.Body, 256)).Decode(&req)
	}
	if err != nil || req.Background < 1 || req.Background > backgrounds {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "invalid background"})
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 20*time.Second)
	defer cancel()
	sess.apiMu.Lock()
	defer sess.apiMu.Unlock()
	head, whole, err := s.drawProfilePicture(ctx, sess, req.Background)
	if err == nil && r.Method == http.MethodGet {
		w.Header().Set("Content-Type", "image/png")
		w.Header().Set("Cache-Control", "no-store")
		_, _ = w.Write(head)
		return
	}
	if err == nil {
		err = s.saveProfilePicture(ctx, sess, req.Background, head, whole)
	}
	if err != nil {
		s.logger.Printf("strawberry: profile picture failed: %v", err)
		writeJSON(w, http.StatusBadGateway, map[string]any{"error": "picture failed"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// drawProfilePicture makes the head and the whole-body file from Cherry's drawing of what the avatar wears now.
func (s *Server) drawProfilePicture(ctx context.Context, sess *BrowserSession, background int) (head, body []byte, err error) {
	art := func(name string) (image.Image, error) {
		if s.cfg.UIAssetsDir != "" {
			if img, err := readPicture(filepath.Join(s.cfg.UIAssetsDir, "UIImage_hd", name)); err == nil {
				return img, nil
			}
		}
		raw, _, err := s.askCherry(ctx, sess, http.MethodGet, cherryUI+"UIImage_hd/"+name, nil, "")
		if err != nil {
			return nil, err
		}
		img, _, err := image.Decode(bytes.NewReader(raw))
		return img, err
	}
	back, err := art(fmt.Sprintf("profile_bg_%02d.png", background))
	if err != nil {
		return nil, nil, err
	}
	cover, err := art("profile_avatar_cover_150.png")
	if err != nil {
		return nil, nil, err
	}

	_, _, aid := sess.Credentials()
	raw, _, err := s.askCherry(ctx, sess, http.MethodGet, "/v4/profile/"+aid, nil, "")
	if err != nil {
		return nil, nil, err
	}
	var profile struct {
		Result struct {
			WholeProfile string `json:"wholeProfile"`
		} `json:"result"`
	}
	if err := json.Unmarshal(raw, &profile); err != nil || profile.Result.WholeProfile == "" {
		return nil, nil, errNoDrawing
	}
	raw, header, err := s.askCherry(ctx, sess, http.MethodGet, "/"+profile.Result.WholeProfile, nil, "")
	if err != nil {
		return nil, nil, err
	}
	if strings.Contains(header.Get("Cache-Control"), "no-store") { // a stand-in, not a drawing of the current outfit
		return nil, nil, errNoDrawing
	}
	whole, _, err := image.Decode(bytes.NewReader(raw))
	if err != nil {
		return nil, nil, err
	}
	if whole.Bounds() != image.Rect(0, 0, wholeSide, wholeSide) {
		return nil, nil, errNoDrawing
	}

	return clientPNG(headShot(whole, back, cover)), clientPNG(whole), nil
}

func (s *Server) saveProfilePicture(ctx context.Context, sess *BrowserSession, background int, head, whole []byte) error {
	_, _, aid := sess.Credentials()
	ctime := strconv.FormatInt(time.Now().Unix(), 10)
	path := "/lineplay/pr/" + aid + "_" + ctime
	// Both share one name, the head first, as the original's do when they land in the same second.
	for _, picture := range [][]byte{head, whole} {
		body, contentType, err := pictureForm(aid, ctime, picture)
		if err != nil {
			return err
		}
		if _, _, err := s.askCherry(ctx, sess, http.MethodPost, pictureUpload, body, contentType); err != nil {
			return err
		}
	}
	save, _ := json.Marshal(map[string]string{"imageUrl": path, "wbImageUrl": path, "bgUrl": fmt.Sprintf("profilebg/%d.jpg", background)})
	_, _, err := s.askCherry(ctx, sess, http.MethodPost, pictureSave, save, "application/json")
	return err
}

// askCherry sends one request of the player's. The two picture requests carry the original's marks, or Cherry refuses them.
func (s *Server) askCherry(ctx context.Context, sess *BrowserSession, method, path string, body []byte, contentType string) ([]byte, http.Header, error) {
	req, err := http.NewRequestWithContext(ctx, method, s.cfg.UpstreamHTTPS+path, bytes.NewReader(body))
	if err != nil {
		return nil, nil, err
	}
	avAuth, _, _ := sess.Credentials()
	req.Header.Set("Cookie", fmt.Sprintf(`AV_AUTH="%s"`, avAuth))
	if path == pictureUpload || path == pictureSave {
		req.Header.Set("User-Agent", "androidapp.lineplay/10.1.0.0 (Strawberry)")
		req.Header.Set("X-Requested-With", "LineplayMobileClient")
	}
	if contentType != "" {
		req.Header.Set("Content-Type", contentType)
	}
	resp, err := s.httpClient.Do(req)
	if err != nil {
		return nil, nil, err
	}
	defer resp.Body.Close()
	if next := extractAVAuthCookie(resp.Header.Values("Set-Cookie")); next != "" {
		sess.UpdateAVAuth(next)
	}
	raw, err := io.ReadAll(io.LimitReader(resp.Body, maxProxyBodyBytes))
	if err != nil {
		return nil, nil, err
	}
	if resp.StatusCode != http.StatusOK {
		return nil, nil, fmt.Errorf("%s: status %d", strings.SplitN(strings.TrimPrefix(path, "/"), "/", 2)[0], resp.StatusCode)
	}
	return raw, resp.Header, nil
}

func readPicture(name string) (image.Image, error) {
	f, err := os.Open(name)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	img, _, err := image.Decode(f)
	return img, err
}

// headShot cuts the head out of the whole-body drawing, lays it on back and puts the round cover on top. The drawing is
// on white: what the outer white reaches is background, and its rim is multiplied onto back, which undoes the smoothing
// of the edge against white.
// ponytail: a wig that is pure white up to its edge lets the background in (3 of 221 hair items); a drawing with alpha from the server would fix it.
func headShot(whole, back, cover image.Image) *image.NRGBA {
	out := image.NewNRGBA(image.Rect(0, 0, headSide, headSide))
	draw.Draw(out, out.Bounds(), back, back.Bounds().Min, draw.Src)

	outside := outerWhite(whole)
	for y := range headSide {
		for x := range headSide {
			wx, wy := x+headLeft, y+headTop
			if outside[wy*wholeSide+wx] {
				continue
			}
			c := color.NRGBAModel.Convert(whole.At(wx, wy)).(color.NRGBA)
			if outside[wy*wholeSide+wx-1] || outside[wy*wholeSide+wx+1] || outside[(wy-1)*wholeSide+wx] || outside[(wy+1)*wholeSide+wx] {
				b := out.NRGBAAt(x, y)
				c.R = uint8(int(c.R) * int(b.R) / 255)
				c.G = uint8(int(c.G) * int(b.G) / 255)
				c.B = uint8(int(c.B) * int(b.B) / 255)
			}
			c.A = 255
			out.SetNRGBA(x, y, c)
		}
	}
	mid := cover.Bounds().Min.Add(image.Pt((cover.Bounds().Dx()-headSide)/2, (cover.Bounds().Dy()-headSide)/2))
	draw.Draw(out, out.Bounds(), cover, mid, draw.Over)
	return out
}

// outerWhite marks the pure white pixels of a wholeSide square that are connected to its corner.
func outerWhite(img image.Image) []bool {
	seen := make([]bool, wholeSide*wholeSide)
	todo := []image.Point{{}}
	for len(todo) > 0 {
		p := todo[len(todo)-1]
		todo = todo[:len(todo)-1]
		if !p.In(img.Bounds()) || seen[p.Y*wholeSide+p.X] {
			continue
		}
		if r, g, b, _ := img.At(p.X, p.Y).RGBA(); r != 0xffff || g != 0xffff || b != 0xffff {
			continue
		}
		seen[p.Y*wholeSide+p.X] = true
		todo = append(todo, p.Add(image.Pt(1, 0)), p.Add(image.Pt(-1, 0)), p.Add(image.Pt(0, 1)), p.Add(image.Pt(0, -1)))
	}
	return seen
}

// clientPNG writes img as the original's encoder does: 8-bit RGBA even when opaque, no extra chunks, 8192-byte IDATs.
// image/png would drop the alpha channel of an opaque picture.
func clientPNG(img image.Image) []byte {
	b := img.Bounds()
	var packed bytes.Buffer
	z := zlib.NewWriter(&packed)
	row := make([]byte, 1+4*b.Dx()) // filter 0, then RGBA
	for y := b.Min.Y; y < b.Max.Y; y++ {
		for x := range b.Dx() {
			c := color.NRGBAModel.Convert(img.At(b.Min.X+x, y)).(color.NRGBA)
			copy(row[1+4*x:], []byte{c.R, c.G, c.B, c.A})
		}
		_, _ = z.Write(row)
	}
	_ = z.Close()

	out := []byte("\x89PNG\r\n\x1a\n")
	chunk := func(kind string, data []byte) {
		out = binary.BigEndian.AppendUint32(out, uint32(len(data)))
		start := len(out)
		out = append(append(out, kind...), data...)
		out = binary.BigEndian.AppendUint32(out, crc32.ChecksumIEEE(out[start:]))
	}
	head := binary.BigEndian.AppendUint32(binary.BigEndian.AppendUint32(nil, uint32(b.Dx())), uint32(b.Dy()))
	chunk("IHDR", append(head, 8, 6, 0, 0, 0))
	for packed.Len() > 0 {
		chunk("IDAT", packed.Next(8192))
	}
	chunk("IEND", nil)
	return out
}

// pictureForm is the original's multipart upload (OBSUpload::ASyncBodyBuild 0x1b0c0c0).
func pictureForm(aid, ctime string, picture []byte) (body []byte, contentType string, err error) {
	var buf bytes.Buffer
	form := multipart.NewWriter(&buf)
	if err := form.SetBoundary("OBSOBS_" + ctime); err != nil {
		return nil, "", err
	}
	name := aid + "_" + ctime
	params, _ := json.Marshal(map[string]string{"ver": "1.0", "type": "image", "name": name, "userid": aid, "oid": name, "ctime": ctime})
	if err := form.WriteField("params", string(params)); err != nil {
		return nil, "", err
	}
	file, err := form.CreateFormFile("filedata", "sample.jpg")
	if err != nil {
		return nil, "", err
	}
	_, _ = file.Write(picture)
	if err := form.Close(); err != nil {
		return nil, "", err
	}
	return buf.Bytes(), form.FormDataContentType(), nil
}
