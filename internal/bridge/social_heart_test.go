package bridge

import (
	"bytes"
	"context"
	"encoding/binary"
	"io"
	"net"
	"testing"
	"time"
)

func TestTLUPPetEvents(t *testing.T) {
	// ServiceId 101 Eventid 4 / 102, 13 with target_pet, as Cherry's tlupPetStrokes and tlupPetHearts read them.
	param := append([]byte{0x1a, 0x0e, 0x0a, 0x0a}, append([]byte("target_pet"), 0x10, 0x07)...)
	if got := BuildTLUPPetEvent(7, false); !bytes.Equal(got, append([]byte{0x08, 101, 0x10, 4}, param...)) {
		t.Errorf("petting = %x", got)
	}
	if got := BuildTLUPPetEvent(7, true); !bytes.Equal(got, append([]byte{0x08, 102, 0x10, 13}, param...)) {
		t.Errorf("heart = %x", got)
	}
}

// push builds a tc_questevent_push D frame as Cherry's tlupDFrame does.
func push(id uint64, params ...[]byte) []byte {
	command := pbAppendVarint(nil, 2, id)
	for _, p := range params {
		command = pbAppendBytes(command, 3, p)
	}
	body := pbAppendBytes(nil, 1, pbAppendBytes(nil, 1, command))
	frame := append([]byte{'D', 0, 0, 0, 0, 0, 0, 0, 0, 0, 5, 0, 0, 0, 0, 0, 0, 5}, body...)
	return append(binary.BigEndian.AppendUint32(nil, uint32(len(frame))), frame...)
}

func TestSendTLUPEventCollectsTheAnswerUpToThePing(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()
	const pet = 1_000_001_100_000_016 // over 2^53 with a few more digits in production: text on the way to the browser
	go func() {
		conn, err := ln.Accept()
		if err != nil {
			return
		}
		defer conn.Close()
		_ = conn.SetDeadline(time.Now().Add(5 * time.Second))
		_, _ = conn.Write(cherrySessionBanner)
		_, _ = io.ReadFull(conn, make([]byte, len(cherrySessionHello)))
		for {
			var n [4]byte
			if _, err := io.ReadFull(conn, n[:]); err != nil {
				return
			}
			frame := make([]byte, binary.BigEndian.Uint32(n[:]))
			if _, err := io.ReadFull(conn, frame); err != nil {
				return
			}
			if frame[0] == 'M' {
				_, _ = conn.Write([]byte{0, 0, 0, 2, 'M', frame[1]})
				continue
			}
			ack := append([]byte{'D', 0}, make([]byte, 16)...)
			ack[17] = 1
			_, _ = conn.Write(append([]byte{0, 0, 0, 18}, ack...))
			_, _ = conn.Write(push(112,
				pbAppendVarint(pbAppendBytes(nil, 1, []byte("petId")), 2, pet),
				pbAppendVarint(pbAppendBytes(nil, 1, []byte("exp")), 2, 30),
				pbAppendBytes(pbAppendBytes(nil, 1, []byte("petName")), 4, []byte("Mochi"))))
		}
	}()

	s := &Server{}
	s.cfg.UpstreamGateway = ln.Addr().String()
	got, err := s.sendTLUPEvent(context.Background(), "key", 12, BuildTLUPPetEvent(pet, false))
	if err != nil || len(got) != 1 || got[0].ID != tlupPetStroke {
		t.Fatalf("answers = %+v, err %v", got, err)
	}
	for name, want := range map[string]string{"petId": "1000001100000016", "exp": "30", "petName": "Mochi"} {
		if got[0].Params[name] != want {
			t.Errorf("%s = %v, want %v", name, got[0].Params[name], want)
		}
	}
	if parseTLUPPush([]byte{0x0a, 0x7f}) != nil {
		t.Error("a cut message must give nothing")
	}
}

func TestTLUPRoomEvents(t *testing.T) {
	owner := append([]byte{0x1a, 13, 0x0a, 9}, "owner_aid\x10\x07"...)
	if got, want := BuildTLUPRoomEvent(7, ""), append([]byte{0x08, 101, 0x10, 1}, owner...); !bytes.Equal(got, want) {
		t.Fatalf("entered = %x, want %x", got, want)
	}
	item := append([]byte{0x1a, 17, 0x0a, 4}, "item\x22\x09RUTA001K4"...)
	if got, want := BuildTLUPRoomEvent(7, "RUTA001K4"), append(append([]byte{0x08, 101, 0x10, 3}, owner...), item...); !bytes.Equal(got, want) {
		t.Fatalf("finished = %x, want %x", got, want)
	}
}
