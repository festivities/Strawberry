package bridge

import (
	"context"
	"encoding/binary"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"strconv"
	"strings"
	"sync/atomic"
	"time"
)

var heartPacketSeq atomic.Uint64

// Minimal protobuf wire encoders for TLUP ct_clientevent_req (static-confirmed
// against libgame.so NaQuestManager::ReqSendHeart @0x22b32ac & Cherry hearts_test.go).
func pbAppendVarint(dst []byte, fieldNum uint64, val uint64) []byte {
	dst = binary.AppendUvarint(dst, (fieldNum<<3)|0)
	return binary.AppendUvarint(dst, val)
}

func pbAppendBytes(dst []byte, fieldNum uint64, data []byte) []byte {
	dst = binary.AppendUvarint(dst, (fieldNum<<3)|2)
	dst = binary.AppendUvarint(dst, uint64(len(data)))
	return append(dst, data...)
}

// BuildTLUPHeartEvent builds the EventRequestData for ServiceId=102, Eventid=12, Param("youraid", targetAid).
func BuildTLUPHeartEvent(targetAid uint64) []byte {
	param := pbAppendBytes(nil, 1, []byte("youraid"))
	param = pbAppendVarint(param, 2, targetAid)

	ev := pbAppendVarint(nil, 1, 102)
	ev = pbAppendVarint(ev, 2, 12)
	ev = pbAppendBytes(ev, 3, param)
	return ev
}

// BuildTLUPHeartFrame builds the full length-prefixed Cherry :10000 D frame for a profile/avatar Heart.
func BuildTLUPHeartFrame(sessionKey string, senderAid, targetAid, packetNo uint64) []byte {
	sessMsg := pbAppendBytes(nil, 1, []byte(sessionKey))
	sessMsg = pbAppendVarint(sessMsg, 2, senderAid)

	body := pbAppendBytes(nil, 1, sessMsg)
	body = pbAppendVarint(body, 2, packetNo)
	body = pbAppendBytes(body, 3, BuildTLUPHeartEvent(targetAid))

	// D frame header: agent=5 (TLUP), msgid=1 (ct_clientevent_req).
	frame := make([]byte, 0, 18+len(body))
	frame = append(frame, 'D', 0, 0, 1, 0, 1, 0, 0x6f, 0, 0, 5, 0, 0, 0, 0x42, 0, 0, 1)
	frame = append(frame, body...)

	wire := make([]byte, 4+len(frame))
	binary.BigEndian.PutUint32(wire[:4], uint32(len(frame)))
	copy(wire[4:], frame)
	return wire
}

// handleSendHeart serves POST /api/social/heart {"targetAid":"<digits>"} by dispatching
// a TLUP heart event over Cherry's :10000 gateway while keeping sessionKey server-side.
func (s *Server) handleSendHeart(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	if s.cfg.UpstreamGateway == "" {
		writeJSON(w, http.StatusServiceUnavailable, map[string]any{"error": "gateway upstream not configured"})
		return
	}
	ip := ClientIP(r, s.cfg.TrustCloudflare)
	if !s.apiLimiter.Allow(ip) {
		writeJSON(w, http.StatusTooManyRequests, map[string]any{"error": "rate limit exceeded"})
		return
	}
	sess := s.sessions.Get(r)
	if sess == nil || !sess.Authenticated() {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "unauthorized"})
		return
	}

	var req struct {
		TargetAid string `json:"targetAid"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 1024)).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "invalid json"})
		return
	}
	targetAid, err := strconv.ParseUint(strings.TrimSpace(req.TargetAid), 10, 64)
	if err != nil || targetAid == 0 {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "invalid targetAid"})
		return
	}

	_, sessionKey, aidStr := sess.Credentials()
	senderAid, err := strconv.ParseUint(strings.TrimSpace(aidStr), 10, 64)
	if err != nil || senderAid == 0 || sessionKey == "" {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "avatar session required"})
		return
	}
	if senderAid == targetAid {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "cannot send heart to yourself"})
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), 8*time.Second)
	defer cancel()

	var dialer net.Dialer
	conn, err := dialer.DialContext(ctx, "tcp", s.cfg.UpstreamGateway)
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]any{"error": "gateway unreachable"})
		return
	}
	defer conn.Close()
	_ = conn.SetDeadline(time.Now().Add(8 * time.Second))

	banner := make([]byte, len(cherrySessionBanner))
	if _, err := io.ReadFull(conn, banner); err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]any{"error": "gateway banner failed"})
		return
	}
	if _, err := conn.Write(cherrySessionHello); err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]any{"error": "gateway hello failed"})
		return
	}

	pktNo := heartPacketSeq.Add(1)
	wire := BuildTLUPHeartFrame(sessionKey, senderAid, targetAid, pktNo)
	if _, err := conn.Write(wire); err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]any{"error": "heart send failed"})
		return
	}

	// Read the server's 4-byte length + D frame ack.
	var lenBuf [4]byte
	if _, err := io.ReadFull(conn, lenBuf[:]); err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]any{"error": "heart ack failed"})
		return
	}
	ackLen := binary.BigEndian.Uint32(lenBuf[:])
	if ackLen == 0 || ackLen > 4096 {
		writeJSON(w, http.StatusBadGateway, map[string]any{"error": "invalid heart ack"})
		return
	}
	ack := make([]byte, ackLen)
	if _, err := io.ReadFull(conn, ack); err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]any{"error": "truncated heart ack"})
		return
	}

	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "targetAid": strconv.FormatUint(targetAid, 10)})
}
