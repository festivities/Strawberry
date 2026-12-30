package bridge

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"sync"
	"time"
)

// Item names. The shops send most rows without a name; the original asks for them 100 at a time as tiles scroll by
// (POST /v4/items/dress/some). A search needs those of a whole shop, up to some 15,000, and Cherry sees every browser
// as the bridge, so the bridge asks once and keeps the answers for all players.

const (
	nameBatch   = 100 // Cherry's cap for one request
	nameMaxAsk  = 20000
	nameMaxKept = 250000
	nameMaxAge  = time.Hour // staff may rename an item
)

type itemNames struct {
	fill  sync.Mutex // one player's missing names at a time
	mu    sync.RWMutex
	names map[string]string
	since time.Time
}

func (n *itemNames) known(codes []string) (have map[string]string, missing []string) {
	n.mu.Lock()
	defer n.mu.Unlock()
	if n.names == nil || len(n.names) > nameMaxKept || time.Since(n.since) > nameMaxAge {
		n.names, n.since = map[string]string{}, time.Now()
	}
	have = make(map[string]string, len(codes))
	asked := map[string]bool{}
	for _, code := range codes {
		if name, ok := n.names[code]; ok {
			have[code] = name
		} else if itemCodeOK(code) && !asked[code] {
			asked[code] = true
			missing = append(missing, code)
		}
	}
	return have, missing
}

func (n *itemNames) keep(names map[string]string) {
	n.mu.Lock()
	defer n.mu.Unlock()
	for code, name := range names {
		n.names[code] = name
	}
}

func itemCodeOK(code string) bool {
	if len(code) != 9 {
		return false
	}
	for _, c := range code {
		if (c < '0' || c > '9') && (c < 'A' || c > 'Z') {
			return false
		}
	}
	return true
}

// handleItemNames is POST /api/item-names with ["<itemCode>", ...]; the reply maps each code to its name. Names that
// could not be loaded are left out.
func (s *Server) handleItemNames(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	sess := s.sessions.Get(r)
	if sess == nil || !sess.Authenticated() {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "unauthorized"})
		return
	}
	var codes []string
	if json.NewDecoder(io.LimitReader(r.Body, 16*nameMaxAsk)).Decode(&codes) != nil || len(codes) > nameMaxAsk {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "invalid codes"})
		return
	}
	have, missing := s.names.known(codes)
	if len(missing) > 0 {
		s.names.fill.Lock()
		defer s.names.fill.Unlock()
		have, missing = s.names.known(codes) // another player may have asked for the same shop meanwhile
		ctx, cancel := context.WithTimeout(r.Context(), 25*time.Second)
		defer cancel()
		for len(missing) > 0 {
			n := min(nameBatch, len(missing))
			batch := missing[:n]
			got, err := s.askNames(ctx, sess, batch)
			if err != nil {
				s.logger.Printf("strawberry: item names: %v", err)
				break
			}
			for _, code := range batch {
				if _, ok := got[code]; !ok {
					got[code] = ""
				}
			}
			s.names.keep(got)
			for code, name := range got {
				have[code] = name
			}
			missing = missing[n:]
		}
	}
	writeJSON(w, http.StatusOK, have)
}

func (s *Server) askNames(ctx context.Context, sess *BrowserSession, codes []string) (map[string]string, error) {
	body, _ := json.Marshal(codes)
	raw, _, err := s.askCherry(ctx, sess, http.MethodPost, "/v4/items/dress/some", body, "application/json")
	if err != nil {
		return nil, err
	}
	var reply struct {
		Result []struct {
			Code  string            `json:"cd"`
			Names map[string]string `json:"names"`
		} `json:"result"`
	}
	if err := json.Unmarshal(raw, &reply); err != nil {
		return nil, err
	}
	names := make(map[string]string, len(reply.Result))
	for _, row := range reply.Result {
		names[row.Code] = row.Names["en"]
	}
	return names, nil
}
