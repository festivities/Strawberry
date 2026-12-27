# Strawberry — Plan (PLAN.md)

Handoff protocol, current state, and prioritized playability roadmap. Rules and architecture live in [AGENTS.md](AGENTS.md); upstream conformance rules in [CONTRACT.md](CONTRACT.md); binary & browser technical references in [REFERENCE.md](REFERENCE.md); dated archive in [HISTORY.md](HISTORY.md).

Last revision: 2026-12-28 (Phase 0 complete & verified via gate + Charlotte desktop/mobile smoke test; ready for Phase 1).

---

## Handoff Protocol

When the user moves to a new conversation with zero prior context, the outgoing agent MUST record a self-sufficient **HANDOFF INITIATED** block at the top of this file, and the receiving agent MUST append **HANDOFF ACCEPTED** (dated, with Git verification and any corrections) after loading context. Move accepted older pairs verbatim into [HISTORY.md](HISTORY.md).

### HANDOFF INITIATED — 2026-12-27 (Bootstrap: Initial Context & Masterprompt Ready)

**Resume here.**
1. Read `.agents/{AGENTS,PLAN,CONTRACT,REFERENCE}.md` completely.
2. Verify repo state: `git status --short --branch`, `git log -1`, `git check-ignore -v .opencode/line-play-artifacts`.
3. Confirm `D:\Dev\projects\Cherry` and `D:\Dev\projects\Raspberry` are untouched and strictly read-only.
4. Append **HANDOFF ACCEPTED** below and begin **Phase 0**.

**State:**
- Repository: `D:\Dev\projects\Strawberry` (GPLv3, initial commit `5753f81`).
- Untracked context/config files created in this bootstrap: `.gitignore`, `.opencode/.gitignore`, `AGENTS.md`, `CLAUDE.md`, `.agents/{AGENTS,PLAN,CONTRACT,REFERENCE,HISTORY,MASTERPROMPT}.md`. Not yet committed — review and commit once verified (or right after adding `scripts/check-repo`).
- Read-only artifacts present in `.opencode/line-play-artifacts/`: Android APK (`10.1.0.0`, 63,962,807 B) and decrypted iOS IPA (`10.1.0`, 27,000,608 B).
- No subagent, background task, IDA database lease, or emulator task is active.

**Next steps (Phase 0):**
1. Confirm toolchain availability (`go`, `node`/`npm`/`pnpm`, MCP servers `ida-mcp`, `jadx-mcp`, `charlotte`) and ask the user before installing any missing global tool or adding non-stdlib dependencies.
2. Create `scripts/check-repo.ps1` + `scripts/gate.ps1` so forbidden binary/asset/secret files can never enter Git.
3. Spin up an isolated local Cherry test peer (built outside Cherry's repo into `%TEMP%\opencode\strawberry\cherry-lab\`, running `-auth-mode dev-fake` on Strawberry's own loopback ports, DNS off, throwaway data/cache) and verify `GET /cherry/v1/info`.
4. Scaffold `cmd/strawberry` (Go WebSocket + REST bridge) and `web/` (TypeScript + Vite + WebGL2/Canvas2D responsive SPA shell), proving clean `dev-fake` sign-in → `createSession` → `charlotte` desktop + mobile screenshot smoke test.

### HANDOFF ACCEPTED — 2026-12-27

- **Context read:** `.agents/{AGENTS,PLAN,CONTRACT,REFERENCE,HISTORY,MASTERPROMPT}.md`, `.gitignore`, `.opencode/.gitignore`, and read-only `D:\Dev\projects\Cherry\.agents\CONTRACT.md` & `go.mod`.
- **Git & repo hygiene verified:** `main...origin/main` at `5753f81 Initial commit`; untracked bootstrap files (`.agents/`, `.gitignore`, `AGENTS.md`, `CLAUDE.md`) present; `.opencode/line-play-artifacts` confirmed ignored by `.gitignore:12:.opencode/`.
- **Sister repos & archives verified read-only:** `D:\Dev\projects\Cherry`, `D:\Dev\projects\Raspberry`, and `%TEMP%\opencode\cherry\libgame.so.i64` present and untouched.
- **Toolchain & MCP check:**
  - `go 1.27.1` (`windows/amd64`), `node v24.16.0`, `npm 11.13.0` installed (`pnpm` not installed — `npm` is sufficient).
  - `ida-mcp`: **reachable** (`list_databases` responded cleanly; headless `idalib` ready for temp `.i64` copies).
  - `jadx-mcp`: **reachable** (`get_cache_stats` responded cleanly with 29,798 cached classes).
  - `charlotte`: **timed out** after 3m0s on `charlotte_tabs` (reported to user).
- **Status:** Ready to execute **Phase 0** pending dependency confirmation (`github.com/coder/websocket` on Go side; `vite` + `typescript` + `vitest` on `web/` side, zero heavy JS UI/render framework or user's preference).

---

## Prioritized Playability Roadmap

Goal: Seamless real-time interaction and 100% shared progression with `.apk` / `.ipa` players on Cherry, prioritizing playable features with 1:1 binary reconstruction wherever possible and minimal VPS strain.

### Phase 0 — Foundation, Gate & Thin Go Bridge (`cmd/strawberry`) — COMPLETE `[V]` (2026-12-28)
- Repo hygiene & quality gate (`scripts/check-repo.ps1`, `scripts/gate.ps1`) verified green (`gofmt`, `go vet`, `go test -race`, `CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build ./...`, `tsc --noEmit`, `vitest run`, `vite build`).
- Endpoint-agnostic config (`internal/config`, `strawberry.example.json`: flags > env > JSON > defaults — zero hard-coded domains, ports, or secrets).
- Thin Go bridge (`cmd/strawberry`, `internal/bridge`):
  - Per-browser-IP token-bucket rate limiters & concurrent connection cap (`CF-Connecting-IP` optional).
  - Pooled HTTPS REST & static proxy (`/v4/*`, `/v2/*`, `/notice/*`, `/cherry/*`, `/lineplay/*`, `/arts_*`, `/img/read/*`) keeping `AV_AUTH` and `sessionKey` strictly server-side (`SB_SID` `HttpOnly` cookie), enforcing per-session FIFO mutation serialization (`ADICMDThread=1` parity), and adding `Cache-Control: immutable` on immutable static assets.
  - Local loopback OAuth flow (`http://127.0.0.1:<port>/raspberry/cb`) supporting `dev-fake`, `lab-guest`, and local-PC real `discord` OAuth → `exchange` → `guest/generate` (`X-LINEPLAY-ACNT`) → `createSession` (`Cookie: cc=<accessToken>`).
  - `/ws/session` ↔ Cherry `:10123` (`sessionBanner` → `sessionHello` → server-injected `loOpSendInit` → `loOpConfigure` + `MQ` keepalive + `0x1F` kick cleanup) verified live `[V]`.
  - `/ws/gateway` ↔ Cherry `:10000` (`sessionBanner` → `sessionHello` → `MS` keepalive + binary length-prefixed `G`/`D`/`M` relay + `MU` clean disconnect).
- Responsive SPA shell (`web/` — TypeScript + Vite + Vitest, ~6.6 KB gzipped total): WebGL2 with Canvas2D fallback & `webglcontextlost` recovery, Pointer Events (touch pan/pinch + mouse/wheel), `100dvh` + `safe-area-inset-*` + `visualViewport` keyboard insets, Cache API LRU loader (`web/src/net/cache.ts`), CDN host remapper (`web/src/net/urls.ts`).
- Verified `[V]` end-to-end in `charlotte` against isolated Cherry `dev-fake` lab (`%TEMP%\opencode\strawberry\cherry-lab\`): sign-in → `createSession` → `checkSession` 200 → `/ws/session` `connected (noop=20s)`, zero network/console errors across Desktop (`1440×900`) and iPhone (`390×844`) viewports.

### Phase 1 — 1:1 Avatar Engine & Dress Up (Closet, Creation, Face, Dye)
- **IDA 1:1 reconstruction (`ida-mcp` on copied `libgame.so.i64` + cross-check with Cherry `internal/thumbs/`):**
  - Exact `itemcode` 9-char symbolic ↔ numeric archive ID conversion (`internal/itemcode/` parity).
  - Exact `.avb` / `.avc` binary skeleton & animation parser, `AvObject::CreateObject` node tree, `AvSprite::AddChild` z-ordering, skin-tone tinting, dye mask compositing (`dp_mask.png` / RGB alpha tones), human & animal bodies, and pets.
- **Playable features:**
  - Avatar creation (`GET /v4/create/all/items`, presets, `POST /v4/create/avatar`, `POST /v4/create/complete`).
  - **Dress Up / Closet** (`POST /v4/inven/closet/items/all`, live animated avatar preview on WebGL2/Canvas2D, equip/unequip, `PUT /v4/avatar/save/v2`, styling slots, basic Face Shop & Colorant dye application).
- **Verification:** Outfit saved in Strawberry renders identically on a Raspberry `.apk`/`.ipa` client and in Cherry's `AvatarPNG`, and vice versa.

### Phase 2 — 1:1 DMs & Social Presence (`:10123` LO Channel)
- **IDA + Cherry `internal/lpn/avatarchat.go` 1:1 reconstruction:**
  - Exact `:10123` `sendInit` → `configure` → `noop`/`ping` lifecycle and `0x1F` duplicate-login handling.
  - **1:1 Friend DMs:** room creation/sync, sending/receiving live messages, history fetch, unread badges, acks, banned-word masking, push notification banners.
  - Friends list, Avatar Code search, friend requests/accept, Hearts, basic Profile view.
- **Verification:** Live two-way 1:1 DM conversation between Strawberry (desktop + iPhone viewport) and an `.apk` client on the same isolated Cherry peer.

### Phase 3 — Live Isometric World Engine: Garden (`:10000` Agent 10)
- **IDA (`NaLogicWorldMap`, `NaGardenScene`) + Cherry `internal/lpn/garden*.go` & `internal/thumbs/landscape*.go` 1:1 reconstruction:**
  - Exact `.mworldpack` / `.mworld` binary parser (isometric floor grid, tile dimensions, walkable collision mask, walls/sky, fences, props, depth-sort key).
  - Smooth tile-to-tile pathfinding/walk interpolation, avatar facing flips, touch tap-to-walk + pinch-zoom/pan (mobile Safari & desktop mouse/wheel).
  - Live Garden agent protocol (`ch_login_req`, `room_enter`, `relay_start`, `ch_player_move_req` / `hc_actor_move_push`, Garden NPCs, footprints, gathering spots, visiting friends' Gardens).
- **Verification:** Browser player and `.apk` player visit the same Garden and watch each other walk, animate, and trigger footprints in real time.

### Phase 4 — My Room, Room Editing & Room Parties (`:10000` Agent 4)
- **IDA (`NaMyRoomBaseScene`, `NaMyRoomEditLayer`, `NaObjectInterior`, `LPNP::*`) + Cherry `internal/room/roomdecor.go` & `internal/lpn/roomparty.go` 1:1 reconstruction:**
  - **My Room rendering:** isometric floor/wall tiles, multi-layer furniture sprites (`fr`/`br`/`bl`/`fl` facings, animated `.aniproj` furniture), 2-floor support, pet placement.
  - **Room Editing:** drag/tap placement on the exact isometric grid, collision/stacking rules, rotation, inventory pagination, preset slots, saving layout to Cherry.
  - **Room Parties:** host/invite/join, live multi-avatar walking, in-room speech bubbles, pets, and room hearts.
- **Verification:** Furniture arranged in Strawberry loads identically on `.apk`/`.ipa`; live Room Party walk + chat + hearts sync seamlessly across browser and mobile native clients.

### Phase 5 — Squares (`:10000` Square Agent)
- **IDA (`NaSquareScene`, `NaWorldChatListLayer`, `SQUARE::*`) + Cherry `internal/lpn/square*.go` 1:1 reconstruction:**
  - Square picker (all Cherry-configured Squares + seasonal map revisions), numbered 20-player room list, enter/switch/leave.
  - Live multiplayer rendering of up to 20 avatars + pets, walking, in-world chat bubbles, whispers (`square_whisper.go`), high-fives (`square_highfive.go`), emotes/actions, player profile tap popup.
- **Verification:** Browser player joins a Square with `.apk` player(s); movement, outfits, chat bubbles, whispers, and high-fives are mutually visible and responsive on mobile Safari + desktop.

### Phase 6 — VPS Hardening, Cross-Browser Polish & Public Auth Readiness
- Service Worker + IndexedDB LRU asset cache (size cap + graceful recovery from iOS Safari 7-day eviction; zero upfront 293 MB dump).
- Full cross-device matrix pass: Windows/Linux Chrome/Firefox, macOS Safari, Android Chrome, iPhone Safari, iPad Safari (portrait + landscape, virtual keyboard/visualViewport insets, WebAudio unlock on first gesture, safe-area insets).
- Load & VPS profiling (memory per WS session, CPU idle %, CDN cache hit rate).
- Evaluate public `discord` mode auth boundary ([CONTRACT.md](CONTRACT.md) §2) with the user before any production exposure.

### Phase 7+ — Post-MVP Feature Parity (Incremental)
- Shops (Fashion, Interior, Minipet, Gift, Gacha, Remodeling, Model House), Lounge Chat, Diary & Guestbook, Mailbox, Quests, Daily Calendar, Atelier & Butlers, Square Fishing & Boss Raids, Riding Pet Racing, Circle, Treasure World.
