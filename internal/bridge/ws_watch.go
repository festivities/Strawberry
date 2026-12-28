package bridge

import (
	"context"
	"time"

	"github.com/coder/websocket"
)

const (
	browserPingEvery = 15 * time.Second
	browserPingWait  = 10 * time.Second
)

// watchBrowser calls lost once the browser stops answering pings: a phone out of signal or switched off never closes its
// socket, and its avatar would stand in the room for the others until TCP gives up. Browsers answer by themselves, also
// from a background tab. The caller must be reading from ws.
func watchBrowser(ctx context.Context, ws *websocket.Conn, every, wait time.Duration, lost func()) {
	ticker := time.NewTicker(every)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			pctx, cancel := context.WithTimeout(ctx, wait)
			err := ws.Ping(pctx)
			cancel()
			if err != nil {
				lost()
				return
			}
		}
	}
}
