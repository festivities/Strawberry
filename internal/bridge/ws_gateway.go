package bridge

import (
	"context"
	"encoding/binary"
	"fmt"
	"io"
	"net"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/coder/websocket"
)

const (
	maxGatewayFrame = 1 << 20 // matches Cherry maxGatewayFrameLen
)

// InjectGatewayLogin rewrites any outbound gateway agent login frame ('G', subtype=0, msgid=0)
// to stamp the authenticated sessionKey (protobuf field 1) and aid (protobuf field 2) server-side
// while preserving any extra fields (>= 3). This guarantees sessionKey never leaves the bridge
// (CONTRACT.md §1.2) and prevents browser clients from spoofing another aid.
func InjectGatewayLogin(frame []byte, sessionKey string, aid uint64) []byte {
	if len(frame) < 12 || frame[0] != 'G' || (frame[1]&7) != 0 {
		return frame
	}
	if binary.BigEndian.Uint16(frame[10:12]) != 0 {
		return frame
	}
	extra := stripProtobufFields12(frame[12:])
	body := pbAppendBytes(nil, 1, []byte(sessionKey))
	body = pbAppendVarint(body, 2, aid)
	body = append(body, extra...)

	out := make([]byte, 12+len(body))
	copy(out[:12], frame[:12])
	copy(out[12:], body)
	return out
}

// stripProtobufFields12 copies all valid protobuf fields from data except field numbers 1 and 2.
func stripProtobufFields12(data []byte) []byte {
	var out []byte
	for len(data) > 0 {
		start := data
		key, n := binary.Uvarint(data)
		if n <= 0 || key>>3 == 0 {
			return out
		}
		fieldNum := key >> 3
		wireType := key & 7
		data = data[n:]
		var valLen int
		switch wireType {
		case 0:
			_, vn := binary.Uvarint(data)
			if vn <= 0 {
				return out
			}
			valLen = vn
		case 1:
			if len(data) < 8 {
				return out
			}
			valLen = 8
		case 2:
			ln, lnN := binary.Uvarint(data)
			if lnN <= 0 || ln > uint64(len(data)-lnN) {
				return out
			}
			valLen = lnN + int(ln)
		case 5:
			if len(data) < 4 {
				return out
			}
			valLen = 4
		default:
			return out
		}
		total := n + valLen
		if fieldNum != 1 && fieldNum != 2 {
			out = append(out, start[:total]...)
		}
		data = data[valLen:]
	}
	return out
}

// handleWSGateway bridges browser binary WebSocket frames to Cherry's :10000 TCP gateway.
// Static-confirmed against Cherry internal/lpn/observer.go:
//   - Server sends 15-byte sessionBanner immediately on connect.
//   - Client sends 11-byte sessionHello.
//   - Application frames are 4-byte big-endian length prefix + raw frame ('G', 'D', 'M').
//   - 'M”S' keepalive echoes keep the link alive; 'M”U' signals clean disconnect.
func (s *Server) handleWSGateway(w http.ResponseWriter, r *http.Request) {
	if s.cfg.UpstreamGateway == "" {
		http.Error(w, "gateway upstream not configured", http.StatusServiceUnavailable)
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
	ws.SetReadLimit(maxGatewayFrame)
	defer ws.CloseNow()

	ctx, cancel := context.WithCancel(r.Context())
	defer cancel()

	wsRegID := sess.RegisterWS(func() {
		cancel()
		_ = ws.Close(websocket.StatusNormalClosure, "session ended")
	})
	defer sess.UnregisterWS(wsRegID)

	dialer := &net.Dialer{Timeout: 10 * time.Second, KeepAlive: 30 * time.Second}
	tcpConn, err := dialer.DialContext(ctx, "tcp", s.cfg.UpstreamGateway)
	if err != nil {
		s.logger.Printf("strawberry: gateway dial %s failed: %v", s.cfg.UpstreamGateway, err)
		_ = ws.Close(websocket.StatusTryAgainLater, "upstream gateway unreachable")
		return
	}
	defer func() {
		// Send clean disconnect ('M''U') before closing TCP so Cherry releases room/Square state promptly.
		_ = tcpConn.SetWriteDeadline(time.Now().Add(500 * time.Millisecond))
		_, _ = tcpConn.Write([]byte{0x00, 0x00, 0x00, 0x02, 'M', 'U'})
		_ = tcpConn.Close()
	}()

	banner := make([]byte, len(cherrySessionBanner))
	_ = tcpConn.SetReadDeadline(time.Now().Add(10 * time.Second))
	if _, err := io.ReadFull(tcpConn, banner); err != nil {
		_ = ws.Close(websocket.StatusInternalError, "gateway banner failed")
		return
	}
	_ = tcpConn.SetReadDeadline(time.Time{})
	if _, err := tcpConn.Write(cherrySessionHello); err != nil {
		_ = ws.Close(websocket.StatusInternalError, "gateway hello failed")
		return
	}

	var tcpWriteMu sync.Mutex
	writeTCPFrame := func(payload []byte) error {
		frame := make([]byte, 4+len(payload))
		binary.BigEndian.PutUint32(frame[:4], uint32(len(payload)))
		copy(frame[4:], payload)
		tcpWriteMu.Lock()
		defer tcpWriteMu.Unlock()
		_ = tcpConn.SetWriteDeadline(time.Now().Add(10 * time.Second))
		_, err := tcpConn.Write(frame)
		return err
	}

	// Keepalive ticker: native gateway drops silent links after ~5s; ping every 3s.
	go func() {
		ticker := time.NewTicker(3 * time.Second)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				if err := writeTCPFrame([]byte{'M', 'S'}); err != nil {
					cancel()
					return
				}
			}
		}
	}()

	go watchBrowser(ctx, ws, browserPingEvery, browserPingWait, cancel)

	errCh := make(chan error, 2)

	// TCP → WS binary frame relay.
	go func() {
		var prefix [4]byte
		for {
			if _, err := io.ReadFull(tcpConn, prefix[:]); err != nil {
				errCh <- err
				return
			}
			length := binary.BigEndian.Uint32(prefix[:])
			if length < 2 || length > maxGatewayFrame {
				errCh <- fmt.Errorf("invalid gateway frame len=%d", length)
				return
			}
			payload := make([]byte, length)
			if _, err := io.ReadFull(tcpConn, payload); err != nil {
				errCh <- err
				return
			}
			// Swallow MS keepalive echoes at the bridge to save mobile bandwidth.
			if length == 2 && payload[0] == 'M' && payload[1] == 'S' {
				continue
			}
			wctx, wcancel := context.WithTimeout(ctx, 10*time.Second)
			err := ws.Write(wctx, websocket.MessageBinary, payload)
			wcancel()
			if err != nil {
				errCh <- err
				return
			}
		}
	}()

	// WS → TCP binary frame relay (rate-limited).
	frameLimiter := NewRateLimiter(s.cfg.FrameRate, s.cfg.FrameRate*3)
	go func() {
		for {
			msgType, data, err := ws.Read(ctx)
			if err != nil {
				errCh <- err
				return
			}
			if msgType != websocket.MessageBinary || len(data) < 2 || len(data) > maxGatewayFrame {
				continue
			}
			if !frameLimiter.Allow("gw") {
				continue
			}
			// Inject server-side sessionKey + aid on any gateway agent login request (msgid=0).
			if len(data) >= 12 && data[0] == 'G' && (data[1]&7) == 0 && binary.BigEndian.Uint16(data[10:12]) == 0 {
				_, skey, aidStr := sess.Credentials()
				aidNum, err := strconv.ParseUint(strings.TrimSpace(aidStr), 10, 64)
				if err != nil || aidNum == 0 || skey == "" {
					continue
				}
				data = InjectGatewayLogin(data, skey, aidNum)
			}
			if err := writeTCPFrame(data); err != nil {
				errCh <- err
				return
			}
		}
	}()

	select {
	case <-ctx.Done():
	case <-errCh:
	}
	cancel()
}
