package bridge

import (
	"context"
	"encoding/binary"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"slices"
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

// BuildTLUPPetEvent builds a petting (ServiceId=101, Eventid=4) or a pet's heart (102, 13; NaQuestManager::ReqSendHeartPet
// @0x22b7a28) for target_pet.
func BuildTLUPPetEvent(pet uint64, heart bool) []byte {
	service, event := uint64(101), uint64(4)
	if heart {
		service, event = 102, 13
	}
	param := pbAppendBytes(nil, 1, []byte("target_pet"))
	param = pbAppendVarint(param, 2, pet)

	ev := pbAppendVarint(nil, 1, service)
	ev = pbAppendVarint(ev, 2, event)
	return pbAppendBytes(ev, 3, param)
}

// BuildTLUPRoomEvent tells which My Room the player entered (ServiceId=101, Eventid=1, owner_aid; NaQuestManager::ReqRoomEnter
// @0x22b2ec4) or, with the code of a piece of furniture, that the avatar does its chore there (Eventid=3, item;
// NaQuestManager::MsgProc @0x22bac0c, message 10147).
func BuildTLUPRoomEvent(owner uint64, item string) []byte {
	event := uint64(1)
	if item != "" {
		event = 3
	}
	param := pbAppendBytes(nil, 1, []byte("owner_aid"))
	param = pbAppendVarint(param, 2, owner)

	ev := pbAppendVarint(nil, 1, 101)
	ev = pbAppendVarint(ev, 2, event)
	ev = pbAppendBytes(ev, 3, param)
	if item != "" {
		param = pbAppendBytes(nil, 1, []byte("item"))
		param = pbAppendBytes(param, 4, []byte(item))
		ev = pbAppendBytes(ev, 3, param)
	}
	return ev
}

// BuildTLUPEventFrame builds the full length-prefixed Cherry :10000 D frame that carries one event.
func BuildTLUPEventFrame(sessionKey string, senderAid, packetNo uint64, event []byte) []byte {
	sessMsg := pbAppendBytes(nil, 1, []byte(sessionKey))
	sessMsg = pbAppendVarint(sessMsg, 2, senderAid)

	body := pbAppendBytes(nil, 1, sessMsg)
	body = pbAppendVarint(body, 2, packetNo)
	body = pbAppendBytes(body, 3, event)

	// D frame header: agent=5 (TLUP), msgid=1 (ct_clientevent_req).
	frame := make([]byte, 0, 18+len(body))
	frame = append(frame, 'D', 0, 0, 1, 0, 1, 0, 0x6f, 0, 0, 5, 0, 0, 0, 0x42, 0, 0, 1)
	frame = append(frame, body...)

	wire := make([]byte, 4+len(frame))
	binary.BigEndian.PutUint32(wire[:4], uint32(len(frame)))
	copy(wire[4:], frame)
	return wire
}

// Quest commands that answer such events (tc_questevent_push, msgid 5).
const (
	tlupHeartSent = 105
	tlupPetStroke = 112
	tlupPetHeart  = 117
)

// tlupCommand is one command of a tc_questevent_push {Action#1 {Command#1 {Id#2, Param#3 {name#1, int#2, string#4}}}}.
type tlupCommand struct {
	ID     uint64         `json:"id"`
	Params map[string]any `json:"params"`
}

// pbEach calls f for every field of data; it reports false when the bytes are not a message.
func pbEach(data []byte, f func(field, num uint64, raw []byte)) bool {
	for len(data) > 0 {
		key, n := binary.Uvarint(data)
		if n <= 0 {
			return false
		}
		data = data[n:]
		v, n := binary.Uvarint(data)
		if n <= 0 {
			return false
		}
		data = data[n:]
		switch key & 7 {
		case 0:
			f(key>>3, v, nil)
		case 2:
			if v > uint64(len(data)) {
				return false
			}
			f(key>>3, 0, data[:v])
			data = data[v:]
		default:
			return false
		}
	}
	return true
}

func parseTLUPPush(body []byte) []tlupCommand {
	var out []tlupCommand
	pbEach(body, func(field, _ uint64, action []byte) {
		if field != 1 {
			return
		}
		pbEach(action, func(field, _ uint64, command []byte) {
			if field != 1 {
				return
			}
			c := tlupCommand{Params: map[string]any{}}
			pbEach(command, func(field, num uint64, param []byte) {
				if field == 2 {
					c.ID = num
				}
				if field != 3 {
					return
				}
				var name string
				var value any
				pbEach(param, func(field, num uint64, raw []byte) {
					switch field {
					case 1:
						name = string(raw)
					case 2:
						value = strconv.FormatInt(int64(num), 10) // pet numbers do not fit a JavaScript number
					case 4:
						value = string(raw)
					}
				})
				if name != "" && value != nil {
					c.Params[name] = value
				}
			})
			out = append(out, c)
		})
	})
	return out
}

// sendTLUPEvent sends one event over a connection of its own and returns what Cherry says to it. A ping goes after it:
// Cherry works through a connection in order, so everything that belongs to the event is there before the ping's echo.
func (s *Server) sendTLUPEvent(ctx context.Context, sessionKey string, senderAid uint64, event []byte) ([]tlupCommand, error) {
	conn, err := dialUpstream(ctx, "tcp", s.cfg.UpstreamGateway)
	if err != nil {
		return nil, errors.New("gateway unreachable")
	}
	defer conn.Close()
	_ = conn.SetDeadline(time.Now().Add(8 * time.Second))

	banner := make([]byte, len(cherrySessionBanner))
	if _, err := io.ReadFull(conn, banner); err != nil {
		return nil, errors.New("gateway banner failed")
	}
	wire := append([]byte{}, cherrySessionHello...)
	wire = append(wire, BuildTLUPEventFrame(sessionKey, senderAid, heartPacketSeq.Add(1), event)...)
	wire = append(wire, 0, 0, 0, 2, 'M', 'P')
	if _, err := conn.Write(wire); err != nil {
		return nil, errors.New("event send failed")
	}

	var out []tlupCommand
	for {
		var lenBuf [4]byte
		if _, err := io.ReadFull(conn, lenBuf[:]); err != nil {
			return nil, errors.New("event answer failed")
		}
		n := binary.BigEndian.Uint32(lenBuf[:])
		if n == 0 || n > 64<<10 {
			return nil, errors.New("invalid event answer")
		}
		frame := make([]byte, n)
		if _, err := io.ReadFull(conn, frame); err != nil {
			return nil, errors.New("truncated event answer")
		}
		if frame[0] == 'M' {
			return out, nil
		}
		if frame[0] == 'D' && n >= 18 && binary.BigEndian.Uint16(frame[16:18]) == 5 {
			out = append(out, parseTLUPPush(frame[18:])...)
		}
	}
}

// tlupRequest reads the JSON of a request that ends in a TLUP event into req and returns the player it is from; it has
// answered the request itself when it reports false.
func (s *Server) tlupRequest(w http.ResponseWriter, r *http.Request, req any) (sessionKey string, aid uint64, ok bool) {
	fail := func(status int, text string) { writeJSON(w, status, map[string]any{"error": text}) }
	if r.Method != http.MethodPost {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return "", 0, false
	}
	if s.cfg.UpstreamGateway == "" {
		fail(http.StatusServiceUnavailable, "gateway upstream not configured")
		return "", 0, false
	}
	if !s.apiLimiter.Allow(s.clientIP(r)) {
		fail(http.StatusTooManyRequests, "rate limit exceeded")
		return "", 0, false
	}
	sess := s.sessions.Get(r)
	if sess == nil || !sess.Authenticated() {
		fail(http.StatusUnauthorized, "unauthorized")
		return "", 0, false
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 1024)).Decode(req); err != nil {
		fail(http.StatusBadRequest, "invalid json")
		return "", 0, false
	}
	_, key, aidStr := sess.Credentials()
	aid, err := strconv.ParseUint(strings.TrimSpace(aidStr), 10, 64)
	if err != nil || aid == 0 || key == "" {
		fail(http.StatusBadRequest, "avatar session required")
		return "", 0, false
	}
	return key, aid, true
}

// handleSendHeart serves POST /api/social/heart {"targetAid":"<digits>"} by dispatching a TLUP heart event over Cherry's
// :10000 gateway while keeping sessionKey server-side. "sent" is false when Cherry did not count it, as for a second
// heart to one player.
func (s *Server) handleSendHeart(w http.ResponseWriter, r *http.Request) {
	var req struct {
		TargetAid string `json:"targetAid"`
	}
	key, sender, ok := s.tlupRequest(w, r, &req)
	if !ok {
		return
	}
	target, err := strconv.ParseUint(strings.TrimSpace(req.TargetAid), 10, 64)
	if err != nil || target == 0 {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "invalid targetAid"})
		return
	}
	if sender == target {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "cannot send heart to yourself"})
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 8*time.Second)
	defer cancel()
	answers, err := s.sendTLUPEvent(ctx, key, sender, BuildTLUPHeartEvent(target))
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]any{"error": err.Error()})
		return
	}
	sent := slices.ContainsFunc(answers, func(c tlupCommand) bool { return c.ID == tlupHeartSent })
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "sent": sent, "targetAid": strconv.FormatUint(target, 10)})
}

// handlePetTouch serves POST /api/social/pet {"petId":"<digits>","heart":bool}: petting a pet that visits the player's
// room, or a heart for anybody's own pet. "answer" has Cherry's figures; without it Cherry refused.
func (s *Server) handlePetTouch(w http.ResponseWriter, r *http.Request) {
	var req struct {
		PetID string `json:"petId"`
		Heart bool   `json:"heart"`
	}
	key, sender, ok := s.tlupRequest(w, r, &req)
	if !ok {
		return
	}
	pet, err := strconv.ParseUint(strings.TrimSpace(req.PetID), 10, 63)
	if err != nil || pet == 0 {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "invalid petId"})
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 8*time.Second)
	defer cancel()
	answers, err := s.sendTLUPEvent(ctx, key, sender, BuildTLUPPetEvent(pet, req.Heart))
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]any{"error": err.Error()})
		return
	}
	want := uint64(tlupPetStroke)
	if req.Heart {
		want = tlupPetHeart
	}
	for _, c := range answers {
		if c.ID == want {
			writeJSON(w, http.StatusOK, map[string]any{"ok": true, "answer": c.Params})
			return
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "answer": nil})
}

// maxItemCode leaves room beyond the nine characters of an item code.
const maxItemCode = 16

// handleRoomEvent serves POST /api/social/room {"ownerAid":"<digits>","item":"<code>"}: the player entered somebody's My Room
// or, with an item, the avatar does the chore of that piece of furniture. "commands" is what Cherry answers: the chores to
// show (101), one that is done (103) or refused (102), and the day's last one (109).
func (s *Server) handleRoomEvent(w http.ResponseWriter, r *http.Request) {
	var req struct {
		OwnerAid string `json:"ownerAid"`
		Item     string `json:"item"`
	}
	key, sender, ok := s.tlupRequest(w, r, &req)
	if !ok {
		return
	}
	owner, err := strconv.ParseUint(strings.TrimSpace(req.OwnerAid), 10, 63)
	if err != nil || owner == 0 || len(req.Item) > maxItemCode {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "invalid room event"})
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 8*time.Second)
	defer cancel()
	answers, err := s.sendTLUPEvent(ctx, key, sender, BuildTLUPRoomEvent(owner, req.Item))
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]any{"error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "commands": append([]tlupCommand{}, answers...)})
}
