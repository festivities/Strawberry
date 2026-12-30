package bridge

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	"image/color"
	"image/draw"
	"image/png"
	"io"
	"mime/multipart"
	"net/http"
	"strconv"
	"strings"
	"time"
)

// Room Save Slot thumbnails (NaMyRoomPresetLayer::MakeUploadRoomImg 0x1eef340, UploadRoomImgToOBS 0x1eef414,
// OBSCacheData::CreateOBSCacheData 0x1f5cb7c, CreateDownloadPath 0x1ef112c, ResSaveMyRoomImgToOBS 0x1b08220).
// The browser renders the 200x200 room snapshot client-side (matching RenderTextureCommon::SaveToFileRenderTextureImageFromMap
// 0x20fba78); the bridge validates exact 200x200 PNG dimensions, flattens onto opaque rgb(240,240,240), encodes in the
// stock Android 8-bit RGBA 8192-byte-IDAT PNG format (clientPNG), uploads to Cherry's /lineplay/r/upload.nhn with the
// native OBSOBS_<ctime> multipart form, and forwards the preset save with representImagePath populated.

const (
	roomThumbSide      = 200
	roomThumbMaxPNG    = 512 << 10
	roomThumbMaxBody   = 1 << 20
	roomThumbUploadURL = "/lineplay/r/upload.nhn"
	roomThumbSaveBase  = "/v4/room/preset/save/"
	roomThumbHost      = "https://obs.line-apps.com/lineplay/r/download.nhn"
)

var (
	errRoomThumbBadShape = errors.New("room thumbnail must be 200x200 PNG")
	errUploadsDisabled   = errors.New("picture uploads disabled")
	errUploadQuota       = errors.New("upload quota reached")
)

func (s *Server) handleRoomPresetSave(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	sess := s.sessions.Get(r)
	if sess == nil || !sess.Authenticated() {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "unauthorized"})
		return
	}
	slotStr := strings.TrimPrefix(r.URL.Path, "/api/room/preset/save/")
	slot, err := strconv.Atoi(slotStr)
	if err != nil || slot < 1 || slot > 9 {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "invalid slot"})
		return
	}

	var req struct {
		Payload   map[string]any `json:"payload"`
		Thumbnail string         `json:"thumbnail"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, roomThumbMaxBody)).Decode(&req); err != nil || req.Payload == nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "invalid request body"})
		return
	}

	var encoded []byte
	if rawB64 := strings.TrimSpace(req.Thumbnail); rawB64 != "" {
		if _, after, ok := strings.Cut(rawB64, ","); ok {
			rawB64 = after
		}
		rawPNG, err := base64.StdEncoding.DecodeString(rawB64)
		if err != nil || len(rawPNG) == 0 || len(rawPNG) > roomThumbMaxPNG {
			writeJSON(w, http.StatusBadRequest, map[string]any{"error": "invalid thumbnail"})
			return
		}
		encoded, err = normalizeRoomThumbnail(rawPNG)
		if err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]any{"error": err.Error()})
			return
		}
	}

	ctx, cancel := context.WithTimeout(r.Context(), 20*time.Second)
	defer cancel()
	sess.apiMu.Lock()
	defer sess.apiMu.Unlock()

	representPath := ""
	if len(encoded) > 0 {
		path, err := s.uploadRoomThumbnail(ctx, sess, encoded, time.Now().Unix())
		if err != nil {
			switch {
			case errors.Is(err, errUploadsDisabled):
				s.logger.Printf("strawberry: room preset thumbnail skipped (uploads off)")
			case errors.Is(err, errUploadQuota):
				writeJSON(w, http.StatusInsufficientStorage, map[string]any{"errorCode": "507", "errorMessage": "Upload quota reached."})
				return
			default:
				s.logger.Printf("strawberry: room preset thumbnail upload failed: %v", err)
				writeJSON(w, http.StatusBadGateway, map[string]any{"error": "thumbnail upload failed"})
				return
			}
		} else {
			representPath = path
		}
	}

	req.Payload["representImagePath"] = representPath
	saveBody, err := json.Marshal(req.Payload)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "invalid payload"})
		return
	}

	upReq, err := http.NewRequestWithContext(ctx, http.MethodPost, s.cfg.UpstreamHTTPS+roomThumbSaveBase+strconv.Itoa(slot), bytes.NewReader(saveBody))
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]any{"error": "upstream request failed"})
		return
	}
	avAuth, _, _ := sess.Credentials()
	upReq.Header.Set("Cookie", fmt.Sprintf(`AV_AUTH="%s"`, avAuth))
	upReq.Header.Set("Content-Type", "application/json")
	resp, err := s.httpClient.Do(upReq)
	if err != nil {
		s.logger.Printf("strawberry: room preset save failed: %v", err)
		writeJSON(w, http.StatusBadGateway, map[string]any{"error": "upstream unavailable"})
		return
	}
	defer resp.Body.Close()
	if next := extractAVAuthCookie(resp.Header.Values("Set-Cookie")); next != "" {
		sess.UpdateAVAuth(next)
	}
	raw, err := io.ReadAll(io.LimitReader(resp.Body, maxProxyBodyBytes))
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]any{"error": "upstream read failed"})
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(resp.StatusCode)
	_, _ = w.Write(raw)
}

// normalizeRoomThumbnail verifies a 200x200 PNG, composites onto the stock opaque rgb(240,240,240) backdrop
// (RenderTextureCommon::SaveToFileRenderTextureImageFromMap 0x20fba78: 0.94f), and encodes with clientPNG.
func normalizeRoomThumbnail(raw []byte) ([]byte, error) {
	cfg, err := png.DecodeConfig(bytes.NewReader(raw))
	if err != nil || cfg.Width != roomThumbSide || cfg.Height != roomThumbSide {
		return nil, errRoomThumbBadShape
	}
	src, err := png.Decode(bytes.NewReader(raw))
	if err != nil {
		return nil, errRoomThumbBadShape
	}
	if src.Bounds().Dx() != roomThumbSide || src.Bounds().Dy() != roomThumbSide {
		return nil, errRoomThumbBadShape
	}
	out := image.NewNRGBA(image.Rect(0, 0, roomThumbSide, roomThumbSide))
	draw.Draw(out, out.Bounds(), image.NewUniform(color.NRGBA{240, 240, 240, 255}), image.Point{}, draw.Src)
	draw.Draw(out, out.Bounds(), src, src.Bounds().Min, draw.Over)
	return clientPNG(out), nil
}

// uploadRoomThumbnail posts a 200x200 clientPNG to Cherry's /lineplay/r/upload.nhn using the stock
// NaMyRoomPresetLayer::UploadRoomImgToOBS (0x1eef414) + OBSCacheData::CreateOBSCacheData (0x1f5cb7c) format.
func (s *Server) uploadRoomThumbnail(ctx context.Context, sess *BrowserSession, pngBytes []byte, unixSec int64) (string, error) {
	avAuth, _, aid := sess.Credentials()
	ctime := strconv.FormatInt(unixSec, 10)
	hexTime := fmt.Sprintf("%08x", uint32(unixSec))
	oid := fmt.Sprintf("200x200%s%s_tffffffff", aid, hexTime)
	filename := fmt.Sprintf("200x200%s%s.png", aid, hexTime)

	body, contentType, err := roomPictureForm(aid, ctime, oid, filename, pngBytes)
	if err != nil {
		return "", err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, s.cfg.UpstreamHTTPS+roomThumbUploadURL, bytes.NewReader(body))
	if err != nil {
		return "", err
	}
	req.Header.Set("Cookie", fmt.Sprintf(`AV_AUTH="%s"`, avAuth))
	req.Header.Set("AV_AUTH", avAuth)
	req.Header.Set("User-Agent", "androidapp.lineplay/10.1.0.0 (Strawberry)")
	req.Header.Set("X-Requested-With", "LineplayMobileClient")
	req.Header.Set("X-OBS-CLIENT", "ANDROID/10.1.0.0/Strawberry")
	req.Header.Set("Content-Type", contentType)

	resp, err := s.httpClient.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	if next := extractAVAuthCookie(resp.Header.Values("Set-Cookie")); next != "" {
		sess.UpdateAVAuth(next)
	}
	raw, err := io.ReadAll(io.LimitReader(resp.Body, 64<<10))
	if err != nil {
		return "", err
	}
	switch resp.StatusCode {
	case http.StatusOK:
	case http.StatusServiceUnavailable:
		return "", errUploadsDisabled
	case http.StatusInsufficientStorage:
		return "", errUploadQuota
	default:
		return "", fmt.Errorf("room thumb upload status %d", resp.StatusCode)
	}
	returnedOID := parseRoomObsOID(resp.Header, raw)
	if returnedOID == "" {
		returnedOID = oid
	}
	return fmt.Sprintf("%s?oid=%s&ctime=%s&userid=%s", roomThumbHost, returnedOID, ctime, aid), nil
}

// roomPictureForm builds the stock My Room preset thumbnail multipart body (NaMyRoomPresetLayer::UploadRoomImgToOBS 0x1eef414).
func roomPictureForm(aid, ctime, oid, filename string, picture []byte) (body []byte, contentType string, err error) {
	var buf bytes.Buffer
	form := multipart.NewWriter(&buf)
	if err := form.SetBoundary("OBSOBS_" + ctime); err != nil {
		return nil, "", err
	}
	params, _ := json.Marshal(map[string]string{
		"ver":    "1.0",
		"type":   "image",
		"name":   oid,
		"userid": aid,
		"oid":    oid,
		"ctime":  ctime,
	})
	if err := form.WriteField("params", string(params)); err != nil {
		return nil, "", err
	}
	file, err := form.CreateFormFile("filedata", filename)
	if err != nil {
		return nil, "", err
	}
	_, _ = file.Write(picture)
	if err := form.Close(); err != nil {
		return nil, "", err
	}
	return buf.Bytes(), form.FormDataContentType(), nil
}

// parseRoomObsOID extracts the "x-obs-oid" token from Cherry's header or text response (ResSaveMyRoomImgToOBS 0x1b08220).
func parseRoomObsOID(header http.Header, body []byte) string {
	for k, vals := range header {
		if strings.EqualFold(k, "x-obs-oid") && len(vals) > 0 && strings.TrimSpace(vals[0]) != "" {
			return strings.TrimSpace(vals[0])
		}
	}
	tokens := strings.FieldsFunc(string(body), func(r rune) bool {
		return r == ':' || r == ' ' || r == '\r' || r == '\n'
	})
	for i := 0; i+1 < len(tokens); i++ {
		if tokens[i] == "x-obs-oid" {
			return tokens[i+1]
		}
	}
	return ""
}
