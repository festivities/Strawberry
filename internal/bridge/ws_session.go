package bridge

import (
	"context"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"sync"
	"time"

	"github.com/coder/websocket"
)

// Static-confirmed against Cherry internal/lpn/transport.go & themechat.go.
const (
	loMagic            = 0x10
	loOpSendInit       = 0x00
	loOpThemeChatReq   = 0x0A
	loOpConfigure      = 0x10
	loOpThemeChatReply = 0x1A
	loOpPush           = 0x1B
	loOpKick           = 0x1F
	maxSessionFrame    = 256 << 10
)

var (
	cherrySessionBanner = []byte{0x00, 0x00, 0x00, 0x08, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00}
	cherrySessionHello  = []byte{0x00, 0x00, 0x00, 0x04, 0x00, 0x00, 0x01, 0x0A, 0x35, 0xED, 0x6A}
)

// BuildLOFrame builds one Cherry :10123 length-prefixed LO frame.
func BuildLOFrame(op byte, txn uint64, payload []byte) []byte {
	frame := make([]byte, 0, 20+len(payload))
	frame = binary.BigEndian.AppendUint32(frame, uint32(16+len(payload)))
	frame = append(frame, 'L', 'O', loMagic, op)
	frame = binary.BigEndian.AppendUint32(frame, uint32(len(payload)))
	frame = binary.BigEndian.AppendUint64(frame, txn)
	frame = append(frame, payload...)
	return frame
}

// ParseLOFrame decodes the payload of one Cherry :10123 LO frame (without the 4-byte outer length).
func ParseLOFrame(b []byte) (op byte, txn uint64, payload []byte, ok bool) {
	if len(b) < 16 || b[0] != 'L' || b[1] != 'O' || b[2] != loMagic {
		return 0, 0, nil, false
	}
	if int(binary.BigEndian.Uint32(b[4:8])) != len(b)-16 {
		return 0, 0, nil, false
	}
	return b[3], binary.BigEndian.Uint64(b[8:16]), b[16:], true
}

// BuildThemeChatPayload builds the Cherry :10123 op=0x0A binary body:
// BE16(0) || JSON {"version":"1.0","command":cmd,"userId":aid,"country":"US","lang":"en","payload":...,"deviceType":"ANDROID"}.
func BuildThemeChatPayload(aid string, command int, payload json.RawMessage) ([]byte, error) {
	if len(payload) == 0 || !json.Valid(payload) {
		payload = json.RawMessage(`{}`)
	}
	env, err := json.Marshal(struct {
		Version    string          `json:"version"`
		Command    int             `json:"command"`
		UserID     string          `json:"userId"`
		Country    string          `json:"country"`
		Lang       string          `json:"lang"`
		Payload    json.RawMessage `json:"payload"`
		DeviceType string          `json:"deviceType"`
	}{
		Version:    "1.0",
		Command:    command,
		UserID:     aid,
		Country:    "US",
		Lang:       "en",
		Payload:    payload,
		DeviceType: "ANDROID",
	})
	if err != nil {
		return nil, err
	}
	out := make([]byte, 2+len(env))
	// BE16(0): empty routing prefix expected by Cherry parseThemeChat.
	copy(out[2:], env)
	return out, nil
}

// ParseThemeChatReply decodes a Cherry :10123 op=0x1A body: BE16(status) || JSON.
func ParseThemeChatReply(body []byte) (status uint16, jsonBody []byte, ok bool) {
	if len(body) < 2 {
		return 0, nil, false
	}
	return binary.BigEndian.Uint16(body[:2]), body[2:], true
}

type wsSessionOutbound struct {
	Type    string          `json:"type"`
	Op      byte            `json:"op,omitempty"`
	Txn     uint64          `json:"txn,omitempty"`
	Body    json.RawMessage `json:"body,omitempty"`
	Command int             `json:"command,omitempty"`
	Payload json.RawMessage `json:"payload,omitempty"`
}

func (s *Server) handleWSSession(w http.ResponseWriter, r *http.Request) {
	if s.cfg.UpstreamSession == "" {
		http.Error(w, "session upstream not configured", http.StatusServiceUnavailable)
		return
	}
	sess := s.sessions.Get(r)
	if sess == nil || !sess.Authenticated() {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}
	ip := ClientIP(r, s.cfg.TrustCloudflare)
	if !s.connLimiter.Acquire(ip) {
		http.Error(w, "too many connections", http.StatusTooManyRequests)
		return
	}
	defer s.connLimiter.Release(ip)

	ws, err := websocket.Accept(w, r, &websocket.AcceptOptions{
		CompressionMode: websocket.CompressionDisabled,
	})
	if err != nil {
		return
	}
	ws.SetReadLimit(maxSessionFrame)
	defer ws.CloseNow()

	ctx, cancel := context.WithCancel(r.Context())
	defer cancel()

	wsRegID := sess.RegisterWS(func() {
		cancel()
		_ = ws.Close(websocket.StatusNormalClosure, "session ended")
	})
	defer sess.UnregisterWS(wsRegID)

	dialer := &net.Dialer{Timeout: 10 * time.Second, KeepAlive: 30 * time.Second}
	tcpConn, err := dialer.DialContext(ctx, "tcp", s.cfg.UpstreamSession)
	if err != nil {
		s.logger.Printf("strawberry: session dial %s failed: %v", s.cfg.UpstreamSession, err)
		_ = ws.Close(websocket.StatusTryAgainLater, "upstream session unreachable")
		return
	}
	defer tcpConn.Close()

	// 1. Read 15-byte Cherry sessionBanner and send 11-byte sessionHello.
	banner := make([]byte, len(cherrySessionBanner))
	_ = tcpConn.SetReadDeadline(time.Now().Add(10 * time.Second))
	if _, err := io.ReadFull(tcpConn, banner); err != nil {
		_ = ws.Close(websocket.StatusInternalError, "session banner failed")
		return
	}
	_ = tcpConn.SetReadDeadline(time.Time{})
	if _, err := tcpConn.Write(cherrySessionHello); err != nil {
		_ = ws.Close(websocket.StatusInternalError, "session hello failed")
		return
	}

	// 2. Inject sendInit server-side so raw sessionKey never leaves the bridge (CONTRACT §1.2).
	_, sessionKey, aid := sess.Credentials()
	if aid == "" {
		aid = "0"
	}
	initBody, _ := json.Marshal(struct {
		Country    string `json:"country"`
		LPVer      string `json:"lpVer"`
		OS         string `json:"os"`
		SessionID  string `json:"sessionId"`
		SessionKey string `json:"sessionKey"`
	}{
		Country:    "JP",
		LPVer:      "10.1.0.0",
		OS:         "android",
		SessionID:  aid,
		SessionKey: sessionKey,
	})

	var tcpWriteMu sync.Mutex
	writeTCP := func(b []byte) error {
		tcpWriteMu.Lock()
		defer tcpWriteMu.Unlock()
		_ = tcpConn.SetWriteDeadline(time.Now().Add(10 * time.Second))
		_, err := tcpConn.Write(b)
		return err
	}

	if err := writeTCP(BuildLOFrame(loOpSendInit, 1, initBody)); err != nil {
		_ = ws.Close(websocket.StatusInternalError, "sendInit failed")
		return
	}

	var wsWriteMu sync.Mutex
	writeWSJSON := func(v any) error {
		raw, err := json.Marshal(v)
		if err != nil {
			return err
		}
		wsWriteMu.Lock()
		defer wsWriteMu.Unlock()
		wctx, wcancel := context.WithTimeout(ctx, 10*time.Second)
		defer wcancel()
		return ws.Write(wctx, websocket.MessageText, raw)
	}

	sess.TakeChat(wsRegID, func() {
		_ = writeWSJSON(map[string]any{"type": "taken"})
		cancel()
		_ = ws.Close(websocket.StatusNormalClosure, "opened in another tab")
	})

	// Keepalive loop (default 20s; tightened if configure specifies noopSeconds).
	pingIntervalCh := make(chan time.Duration, 1)
	go func() {
		interval := 20 * time.Second
		ticker := time.NewTicker(interval)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case next := <-pingIntervalCh:
				if next >= 5*time.Second && next <= 120*time.Second {
					ticker.Reset(next)
				}
			case <-ticker.C:
				if err := writeTCP([]byte{0x00, 0x00, 0x00, 0x02, 'M', 'Q'}); err != nil {
					cancel()
					return
				}
			}
		}
	}()

	go watchBrowser(ctx, ws, browserPingEvery, browserPingWait, cancel)

	// TCP → WS reader goroutine.
	errCh := make(chan error, 2)
	go func() {
		var prefix [4]byte
		for {
			if _, err := io.ReadFull(tcpConn, prefix[:]); err != nil {
				errCh <- err
				return
			}
			length := binary.BigEndian.Uint32(prefix[:])
			if length == 0 || length > maxSessionFrame {
				errCh <- fmt.Errorf("invalid session frame len=%d", length)
				return
			}
			payload := make([]byte, length)
			if _, err := io.ReadFull(tcpConn, payload); err != nil {
				errCh <- err
				return
			}
			if length == 2 && payload[0] == 'M' && (payload[1] == 'Q' || payload[1] == 'S') {
				_ = writeWSJSON(map[string]any{"type": "pong"})
				continue
			}
			op, txn, body, ok := ParseLOFrame(payload)
			if !ok {
				continue
			}
			switch op {
			case loOpConfigure:
				var cfg struct {
					NoopSeconds int `json:"noopSeconds"`
					PingSeconds int `json:"pingSeconds"`
				}
				_ = json.Unmarshal(body, &cfg)
				if cfg.NoopSeconds > 0 {
					select {
					case pingIntervalCh <- time.Duration(cfg.NoopSeconds) * time.Second:
					default:
					}
				}
				if err := writeWSJSON(map[string]any{
					"type":        "configure",
					"noopSeconds": cfg.NoopSeconds,
					"pingSeconds": cfg.PingSeconds,
				}); err != nil {
					errCh <- err
					return
				}
			case loOpThemeChatReply:
				status, replyJSON, ok := ParseThemeChatReply(body)
				if !ok {
					continue
				}
				if err := writeWSJSON(map[string]any{
					"type":   "chat_reply",
					"txn":    txn,
					"status": status,
					"body":   json.RawMessage(safeJSONOrString(replyJSON)),
				}); err != nil {
					errCh <- err
					return
				}
			case loOpPush:
				if err := writeWSJSON(map[string]any{
					"type": "push",
					"txn":  txn,
					"body": json.RawMessage(safeJSONOrString(body)),
				}); err != nil {
					errCh <- err
					return
				}
			case loOpKick:
				// CONTRACT §1.2: duplicate login kick (0x1F) — notify browser, clear credentials, stop sockets.
				_ = writeWSJSON(map[string]any{
					"type":    "kick",
					"reason":  "duplicate_login",
					"payload": json.RawMessage(safeJSONOrString(body)),
				})
				sess.ClearAuthOf(sessionKey)
				errCh <- errors.New("kicked by server (0x1F)")
				return
			default:
				if err := writeWSJSON(map[string]any{
					"type": "lo",
					"op":   op,
					"txn":  txn,
					"body": json.RawMessage(safeJSONOrString(body)),
				}); err != nil {
					errCh <- err
					return
				}
			}
		}
	}()

	// WS → TCP writer goroutine with per-socket frame rate limiting.
	frameLimiter := NewRateLimiter(s.cfg.FrameRate, s.cfg.FrameRate*3)
	go func() {
		for {
			msgType, data, err := ws.Read(ctx)
			if err != nil {
				errCh <- err
				return
			}
			if msgType != websocket.MessageText {
				continue
			}
			if !frameLimiter.Allow("ws") {
				continue
			}
			var cmd wsSessionOutbound
			if err := json.Unmarshal(data, &cmd); err != nil {
				continue
			}
			switch cmd.Type {
			case "ping":
				if err := writeTCP([]byte{0x00, 0x00, 0x00, 0x02, 'M', 'Q'}); err != nil {
					errCh <- err
					return
				}
			case "chat_req":
				// Bridge stamps authenticated aid so browser cannot spoof another userId.
				_, _, currentAid := sess.Credentials()
				if currentAid == "" {
					currentAid = aid
				}
				chatBody, err := BuildThemeChatPayload(currentAid, cmd.Command, cmd.Payload)
				if err != nil {
					continue
				}
				if err := writeTCP(BuildLOFrame(loOpThemeChatReq, cmd.Txn, chatBody)); err != nil {
					errCh <- err
					return
				}
			case "lo":
				// Never let browser forge sendInit (0x00); bridge owns session binding.
				if cmd.Op == loOpSendInit {
					continue
				}
				if err := writeTCP(BuildLOFrame(cmd.Op, cmd.Txn, cmd.Body)); err != nil {
					errCh <- err
					return
				}
			}
		}
	}()

	select {
	case <-ctx.Done():
	case <-errCh:
	}
	cancel()
	_ = tcpConn.Close()
}

func safeJSONOrString(b []byte) []byte {
	if json.Valid(b) {
		return b
	}
	raw, _ := json.Marshal(string(b))
	return raw
}
