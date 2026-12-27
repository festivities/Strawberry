package bridge

import (
	"context"
	"encoding/binary"
	"fmt"
	"io"
	"net"
	"net/http"
	"sync"
	"time"

	"github.com/coder/websocket"
)

const (
	maxGatewayFrame = 1 << 20 // matches Cherry maxGatewayFrameLen
)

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
