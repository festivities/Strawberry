# Strawberry Conformance Contract (CONTRACT.md)

**Posture: Second-/third-class citizen.** Strawberry is a browser client for Cherry servers alongside Raspberry-patched Android (`.apk`) and iOS (`.ipa`) clients. Strawberry **always conforms and adjusts to Cherry, Raspberry, and the original LINE PLAY 10.1.0 binaries**.

Authoritative upstream contracts (strictly **READ-ONLY** for Strawberry):
- Server half: `D:\Dev\projects\Cherry\.agents\CONTRACT.md` (contract 1)
- Native client half: `D:\Dev\projects\Raspberry\.agents\CONTRACT.md`

**Golden rule:** Strawberry's agent MUST NOT ask Cherry's agent or Raspberry's agent for changes unless a requirement is genuinely impossible to satisfy from Strawberry's side — and ONLY after documenting every rejected Strawberry-side alternative and getting explicit user approval.

---

## 1 What Strawberry Must Conform To (Verbatim Upstream Rules)

### 1.1 Cherry Listeners & Wire Protocols
Strawberry's thin Go bridge (`cmd/strawberry`) speaks Cherry's exact client-facing protocols with zero server modifications required for gameplay:

| Cherry port (configurable) | Protocol | How Strawberry conforms |
| :--- | :--- | :--- |
| HTTPS (`:443`) | REST `/v4/*`, `/notice/*`, `/cherry/*`, media uploads | Bridge proxies per-session HTTP requests over TLS with Cherry's expected headers/cookies (`AV_AUTH`, `X-LINEPLAY-ACNT`), preserving FIFO sequential ordering per session for dependent API mutations (matching native `ADICMDThread=1`). |
| HTTP (`:80`) | Plain-HTTP static subset (`/img/read/arts_*`, `/img/read/notice/*`, map/craft folders) | Bridge fetches via HTTPS (Cherry serves the full tree on HTTPS) or operator CDN; browser NEVER makes mixed-content `http://` calls from an `https://` origin. |
| Session (`:10123`) | Raw TCP `LO` frames (`banner`/`hello` + `0x10` header + JSON payload) | Bridge connects to Cherry's TCP session listener per browser session, relays JSON payloads over WSS `/ws/session`, handles `noopSeconds`/`pingSeconds` keepalive and server `0x1F` duplicate-login kick cleanly. |
| Gateway (`:10000`) | Raw TCP `LPN` frames: the same `banner`/`hello`, then plain 4-byte length-prefixed `G`/`D`/`M` frames with protobuf. (Cherry also serves the app's key table `sckey.enc`, but its gateway reads plain frames `[V]`.) | `/ws/gateway` carries the frames both ways, stamps `sessionKey` and `aid` on every agent login, and sends the `MS` keepalive and `MU` at the end (`internal/bridge/ws_gateway.go`). No handshake and no encryption are needed or built. |

### 1.2 Session, Cookies, Headers & Account Rules
- **Single source of identity:** One Discord identity = one Cherry account = one `aid` across `.apk`, `.ipa`, and Strawberry.
- **Duplicate login (`0x1F`):** Signing in on Strawberry while logged in on Android/iOS (or vice versa) ends the older session and rotates `sessionKey` + drops older codes. On receiving `0x1F` or `checkSession` 404, Strawberry MUST immediately drop its live sockets, clear cached session credentials, show the in-game "used on another device" notice, and return to the sign-in screen (never auto-reconnect in a loop with dead tokens).
- **`sessionKey` integrity:** Forward the exact 44-char base64 `sessionKey` from `/v4/createSession` unchanged in `:10123` `sendInit` and in every `:10000` gateway agent login (Garden, Square, Room Party, Circle, Treasure World).
- **Cookie & auth hygiene:** Keep `AV_AUTH` `HttpOnly`, `Secure`, `SameSite=Lax` (or server-side in Strawberry's bridge bound to an `HttpOnly` Strawberry session cookie). Never expose raw `sessionKey`, `uniqueCode`, `ticket`, `verifier`, or `AV_AUTH` in URLs, `localStorage`, console logs, or error pages.
- **Picture uploads (`OBS`):** Preserve native marks (`User-Agent`, `X-Requested-With`, `OBSOBS_` multipart boundary, PNG encoding, `AV_AUTH` header/cookie as expected by Cherry's `internal/web/media.go`) so uploads pass Cherry's validation and image filter identically to `.apk`/`.ipa`.
- **Replies keep LINE's original hostnames:** Cherry intentionally returns LINE hostnames (`play-static.line-scdn.net`, `session.play.naver.jp:10123`, `fapi.play.naver.jp`, etc.) in `setInitConf` and item/fish/banner URLs (Cherry CONTRACT §2.2). Strawberry MUST remap those authorities on the Strawberry side to the operator's CDN/bridge origin without ever asking Cherry to rewrite replies.

### 1.3 Static Assets & CDN Conformance
- **Immutable assets bypass VPS when CDN is configured:** Mirror Raspberry's `--cdn-host` design (`play-static.line-scdn.net`, `play-static.line-apps.com`, `obs.line-scdn.net` read-only static `GET`s → operator CDN host over HTTPS). Keep `/notice/` and mutable API routes off the CDN.
- **Item codes vs numeric IDs:** Never confuse 9-character symbolic codes (`CUHA00004`) with numeric archive IDs used in `/arts_item_<kind>_<id>/...` paths. Reconstruct the exact `itemcode` conversion table (verified in Cherry `internal/itemcode/` and `libgame.so`).
- **No Cherry-made confusion:** Respect Cherry's provenance split (`static/` originals vs `/cherry/...` Cherry-made assets and `dp-cache`).
- **Respect Cherry rate & connection limits:**
  - Cherry identity-mode defaults (`D:\Dev\projects\Cherry\internal\config\config.go`):
    - `limits.conns-per-address`: 256 (per peer IP)
    - `limits.conns-total`: 4096
    - `limits.api-rate`: 30/s (burst 400); `limits.account-rate`: 10/s (burst 200)
    - `limits.guest-per-minute`: 20/min
    - `limits.static-rate`: 200/s (burst 5000)
    - `limits.frame-rate`: 100/s (burst 400) per connection
  - Because `strawberry-gateway` connects to Cherry from a single VPS/loopback IP unless tuned by the operator, Strawberry MUST:
    1. Enforce strict **per-browser-IP** rate limits and connection caps at Strawberry's own ingress.
    2. Offload immutable static asset GETs directly from the browser to the CDN/R2 origin (or cache them in Strawberry's reverse-cache) so they don't consume Cherry's per-IP static/connection budget.
    3. Reuse keep-alive HTTP/2 or pooled HTTP/1.1 connections between `strawberry-gateway` and Cherry's HTTPS listener (not 32 raw connections per browser!).
    4. Throttle outbound movement/action frames on the browser client to match native cadences (well under 100 frames/s).

### 1.4 Cross-Play Wire Parity Checklist
For `.apk`/`.ipa` players to see Strawberry players seamlessly:
- **Dress Up / Closet:** Send exact `PUT /v4/avatar/save/v2` partial/full outfit payloads and item codes; update avatar appearance broadcast on live gateway agents if required by `libgame.so`.
- **1:1 DMs:** Send and ack exact `avatarchat` JSON packets on `:10123` (`LO`), respecting Cherry's 500-char limit and banned-word masking.
- **Garden / Room Party / Squares:** Send exact integer tile `(x, y)` coordinates in `GAMEBASE::MoveInfo` (matching map walkable grids from `.mworld`), exact agent slots/sequences, exact chat/emote/high-five/whisper/heart protobufs, and proper room leave packets on tab close/navigation (`beforeunload`/`pagehide` + server-side WebSocket close cleanup).
- **Room Editing:** Send exact furniture coordinates, rotation/facing, floor, and layer payloads expected by Cherry's `internal/room/roomdecor.go` and verified against `NaMyRoomEditLayer` in `libgame.so`.

---

## 2 Known Hard Boundaries (Verified Read-Only in Cherry Source)

These two boundaries are verified directly in Cherry's Go code (`[S]`) so Strawberry plans around them cleanly from day one:

1. **Public Discord OAuth `return` URL allowlist (`D:\Dev\projects\Cherry\internal\auth\auth.go:646-660`):**
   - Cherry's `GET /auth/v1/discord/start` strictly restricts `return` to `raspberry://auth` or `http://127.0.0.1:<1024..65535>/raspberry/cb`.
   - **Development & local lab (`dev-fake` / `lab-guest`):** **ZERO Cherry changes needed.** In `dev-fake` mode, `strawberry-gateway` runs a local loopback callback (`http://127.0.0.1:<port>/raspberry/cb`) and drives `start → callback → exchange → guest/generate` identically to Raspberry. In `lab-guest` mode, `guest/generate` works directly.
   - **Public `discord` site: no Cherry code change** `[V]` 2026-12-28 (Cherry `3ce49d8` unmodified, a fake Discord, Chrome); in use live with the real Discord since 2026-12-29, web and app sign-in `user-verified`. The site's bridge takes Discord's callback instead of Cherry:
     - Operator: add `https://<site>/auth/v1/discord/callback` to the Discord application's redirects (keep Cherry's own), set Cherry's existing `auth.discord.redirect` to it and restart Cherry; give Strawberry `upstream.public-https` (Cherry as browsers reach it). To undo: put the old `auth.discord.redirect` back.
     - The browser starts at Cherry's public address with a loopback `return` that nothing opens. `handleDiscordCallback` (`internal/bridge/auth.go`): no sign-in open in this browser (the app) = redirect to Cherry's own callback, unchanged; otherwise the bridge visits Cherry's callback and keeps the ticket.
     - **A sign-in finishes only in the browser that began it** (`SB_SID` = the pending sign-in's session). Never relax this: a stranger's link would sign the stranger in to the player's account.
     - Costs: a new app sign-in passes through the site, so it fails while the site is down (players already signed in are not affected; a web-server rule can send the path to Cherry then). Cherry allows 20 sign-ins a minute for each address it sees (item 2 below). A web sign-in that ends in another browser than it began in (for example one opened by the Discord app) lands on a dead `127.0.0.1` page.

2. **Shared Bridge Peer IP (`D:\Dev\projects\Cherry\internal\httpx\clientip.go`):**
   - Cherry only trusts `CF-Connecting-IP` from Cloudflare edge CIDR ranges (when `server.trust-cloudflare=true`) and otherwise keys per-address limits (`api-rate`, `conns-per-address`, `guest-per-minute`, auth limiters) on the TCP peer IP.
   - On a modest VPS, an operator can already raise Cherry's `limits.*` flags via operator config without any Cherry code changes, while `strawberry-gateway` enforces strict per-real-user-IP limits at its own edge and pools HTTP connections to Cherry.
   - **On one host with Cherry nothing has to be raised** `[V]` 2026-12-28: when an upstream address is a loopback one, `dialUpstream` calls from 127.77.0.1 to 127.77.0.64, one for each browser address. So `upstream.session` and `upstream.gateway` should name `127.0.0.1`, and `upstream.https` Cherry's own host name with a hosts-file entry to `127.0.0.1` (its certificate does not cover the number); and a proxy in front needs `server.trust-cloudflare` (else all browsers share one). Over a network, raise `limits.conns-per-address` (about 2 for each player), `limits.api-rate`, `limits.static-rate` and `limits.guest-per-minute`. `limits.max-players` (200) counts app and web players together.
   - **Web-player IP & Geography (`X-Strawberry` + `127.77.0.x` — locked contract with Cherry `e1c4724`, 2026-12-30 `[S]`):** Cherry's `httpx.PlayerAddr` reads `ip=<address>` from `X-Strawberry` (`[aid=<aid> ]ip=<address>`, set by `internal/bridge/tag.go`, single header value) on `/v4/createSession` and `/v4/checkSession` ONLY when the TCP peer is in Cherry's `server.web-bridge` (default `127.77.0.0/24`); `:10000` and `:10123` sockets from the bridge no longer overwrite the recorded address. Strawberry MUST keep both the `X-Strawberry` format and the `127.77.0.x` loopback source slots as they are — if either ever has to change, tell the owner first so Cherry can follow.

---

## 3 Escalations to Cherry or Raspberry (Last Resort Only)

*Empty by design.* Do not add entries here without first:
1. Proving the requirement cannot be solved in Strawberry's frontend or Go bridge.
2. Confirming no operator-config flag in Cherry already solves it.
3. Getting explicit approval from the user.
