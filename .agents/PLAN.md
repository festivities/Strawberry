# Strawberry — Plan (PLAN.md)

Handoff protocol, current state, and prioritized playability roadmap. Rules and architecture live in [AGENTS.md](AGENTS.md); upstream conformance rules in [CONTRACT.md](CONTRACT.md); binary & browser technical references in [REFERENCE.md](REFERENCE.md); dated archive in [HISTORY.md](HISTORY.md).

Last revision: 2026-12-28 (Phase 5 complete & verified via gate + live two-player Square join/walk/public chat/private Whisper/High-Five and Charlotte desktop/mobile tests; ready for Phase 6 hardening).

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

### Phase 1 — 1:1 Avatar Engine & Dress Up (Closet, Creation, Face, Dye) — COMPLETE `[V]` (2026-12-28)
- **IDA 1:1 reconstruction (`ida-mcp` on temp copy of `libgame.so.i64`, deleted cleanly after) + cross-check with Cherry `internal/thumbs/` & `internal/itemcode/`:**
  - Exact 9-char symbolic item code ↔ numeric archive ID mapping (`web/src/avatar/itemcode.ts`, verified with Vitest).
  - Exact `.avb` binary header + 15-node skeletal keyframe parser and live 60 FPS Cocos2d-x playback (`AvActorManager::_OpenAVBFile` `0x299efdc`, `MakeRotateIntervalSequence` `0x29cfd9c` `CCRotateTo`→`CCRotateBy`, `MakeTranslateIntervalSequence` `0x29cfee8` `CCMoveTo`→`CCMoveBy`, `MakeScaleIntervalSequence` `0x29d0054`, `MakeFlipingIntervalSequence` `0x29d0178`, `web/src/avatar/avb.ts`).
  - Exact `1409_iteminfo.artsitem` parser (`custom` v0–v2, `dress` v0–v3, hair visibility bitmasks, flip flags, `sAniParts`), `.aniproj` XML animation evaluator (all 10 `ArtsSb::GetInterpolationData` `0x2ae1a68` easings + quadratic bezier), `AvObject::CreateObject` / `AvSprite::AddChild` z-order tree (`web/src/avatar/avatarRenderer.ts`), 17 human `g_akHBC` + 74 animal `g_mapABC` body tints, and `cc2ToneShader_Dye_frag` (`0x30ea460`) pixel-level two-tone dye shader (`web/src/avatar/colors.ts`).
  - Optional operator-supplied `-avatar-data-dir` (`assets.avatar-data-dir`) serving `/avatar_data/*` with `Cache-Control: immutable` (zero LINE assets in Git).
- **Playable features (`web/src/ui/dressupView.ts`, `web/src/net/avatarApi.ts`):**
  - **Avatar Creation:** Female / Male / Animal selection, 17 skin tone swatches, preset look sets (`GET /v4/create/all/items`), per-category parts, live `.avb` preview, `POST /v4/create/avatar` + `POST /v4/create/complete`.
  - **Dress Up / Closet & Styling Slots:** `POST /v4/inven/closet/items/all`, category filters, live animated preview (`Idle`/`Walk`, `Flip`, pan/pinch/zoom), `PUT /v4/avatar/save/v2`, styling slot list/wear/save/delete (`/v4/style/slot/*`).
  - **Face Shop & Colorant Dye:** `GET /v4/faceshop/v2/shop/1`, live skin/face preview & `POST /v4/faceshop/saveAndPurchase/v2`, Dye Shop/Inventory/Palette/Base Items, live two-tone dye preview & buy/apply (`/v4/purchase/dye/item`, `/v4/inven/dye/item/use/custom`), and Gem balance (`GET /v4/coin/balance?coinUnit=GEM`).
- **Verification (`[V]`):** `scripts/gate.ps1` green (11/11 Vitest, Go `-race`, Linux `amd64` static build, ~24.9 KB gzipped total); live `charlotte` end-to-end test against isolated Cherry `dev-fake` lab verified real `.avb` body rig rendering grounded on `shadow.png`, avatar creation (`aid=10`), `PUT /v4/avatar/save/v2` 200, and all 10 `/v4/*` Closet/Slots/Face Shop/Colorant routes returning 200 OK across Desktop (`1440×900`) and iPhone (`390×844`) viewports.
- **Authentic LINE PLAY 10.1.0 UI Overhaul `[V]` (2026-12-28):**
  - Replaced dark glassmorphism with authentic bright LINE PLAY 10.1.0 game chrome & runtime `/ui_assets/*` loading (`-ui-assets-dir` / `assets.ui-assets-dir`, falling back to Cherry/CDN `/ui/*`, zero LINE PNGs in Git): real `closet_bg.png` (pastel blue striped wall + peach floor + mannequin + hatbox), `fashionshop_deco_stage.png` pink star podium, `avatar_create_bg2.png` pop-pink confetti, `main_bg_home.png` daisy meadow, `common_bg_sky.png` + `common_bg_cloud.png` + `common_bg_grass_01.png` login scene, real `common_deco_home_{gem,cash}.png` & `home_deco_icon_setting.png` HUD icons, real `fashion_deco_01..08(_on).png` Closet category icons, coral-red checkmark tiles (`fashionshop_select_on` style), glossy LINE Green/Aqua/Coral 3D buttons, and Cherry's `/cherry/menu/*.png` dock icons.
  - Visually verified on Desktop (`1440×900`) and iPhone (`390×844`) in `charlotte` (Login, Closet, and Home screens — zero clipping, zero errors).

### Phase 2 — 1:1 DMs & Social Presence (`:10123` LO Channel) — COMPLETE `[V]` (2026-12-28)
- **Go Bridge (`internal/bridge/ws_session.go`, `social_heart.go`, `bridge_test.go`):**
  - Exact `:10123` AvatarChat binary framing (`op=0x0A` `BE16(0) || JSON`, `op=0x1A` `BE16(status) || JSON`, `op=0x1B` JSON push) verified against Cherry `internal/lpn/avatarchat.go` & `themechat.go`; bridge stamps authenticated `userId` (`aid`) on every outbound `chat_req` so browser cannot spoof sender identity.
  - `POST /api/social/heart` dispatches exact TLUP `ct_clientevent_req` `D` frame (`agent=5`, `msgid=1`, `ServiceId=102`, `Eventid=12`, `Param("youraid", targetAid)` — verified against `NaQuestManager::ReqSendHeart @0x22b32ac` & Cherry `hearts_test.go`) over `:10000` while keeping `sessionKey` strictly server-side.
- **TypeScript Client & Authentic LINE PLAY 10.1.0 UI (`web/src/net/sessionWs.ts`, `socialApi.ts`, `socialApi.test.ts`, `web/src/ui/socialView.ts`, `main.ts`, `styles.css`):**
  - Live 1:1 DMs (`1001` create, `1006` sync, `3003` history, `3001` send, `3004` ack + `"Read"` receipt, `1004` hide talk, live `0x1B` command `13001` push ingestion).
  - Friends & Social (`GET /v4/sync/friends/0`, `GET /v4/chat/roomlist/sync/0/0`, `GET /v4/badge/infos/`, `POST /v4/square/friends/search` by Nickname or Avatar Code, friend apply/accept/defer/remove/bookmark, authentic `profile_bg_01..09.png` Profile Popup Modal with live **Send Heart**).
  - Global top push notification toast banner (`FRR`/`FRA`/`HTR`/`13001`) + coral-red unread count badge (`CHAT + IFRD`) on the bottom `Chat` dock icon + mobile `--kb-inset` soft-keyboard composer tracking.
- **Verification (`[V]`):** `scripts/gate.ps1` green (16/16 Vitest, Go `-race`, Linux `amd64` static build, 30.09 kB JS + 4.80 kB CSS gzipped); live two-player end-to-end verification against isolated Cherry `dev-fake` lab (`Berry` + `Peach` + `Mint`) verified real-time `FRR` push toast & dock badge, friend accept, live `:10000` Heart increment (`0→1`), live two-way 1:1 DM send/receive over `:10123` (`13001` push), `"Read"` receipt & history persistence across reload, Find search, and visual inspection across Desktop (`1440×900`) and iPhone (`390×844`) viewports in `charlotte`.

### Phase 3 — Live Isometric World Engine: Garden (`:10000` Agent 10) — COMPLETE `[V]` (2026-12-28)
- **Go Bridge (`internal/bridge/ws_gateway.go`, `server.go`, `proxy.go`, `bridge_test.go`):**
  - Added server-side `InjectGatewayLogin` on outbound gateway agent login frames (`'G'`, `subtype=0`, `msgid=0`): stamps authenticated `sessionKey` (field 1) and `aid` (field 2) server-side while preserving extra fields (`>= 3`), preventing browser spoofing and keeping `sessionKey` strictly server-side (`CONTRACT.md §1.2`) across Garden, Room Party, and Square agents.
  - Added Cherry proxy & `Cache-Control: immutable` rules for `/garden/`, `/world/`, `/garden01/`, and `/craft01/`.
- **1:1 Isometric World Engine & Agent 10 Client (`web/src/net/{proto,gardenWs}.ts`, `web/src/world/{iso,mworldpack,gardenRenderer,world.test}.ts`, `web/src/ui/gardenView.ts`):**
  - Exact 1:1 `gardenPx` isometric tile projection (`N=60`, `80×40` diamonds, `px=40*(60+tx-ty)`, `py=20*(119-tx-ty)`) and bounded 8-directional A* pathfinder.
  - Clean-room `.mworldpack` binary parser (magic `0x20190712`, Web Streams `DecompressionStream('deflate')`, 40-byte `msector_*` object records, tile PNG atlases) with sunny LINE PLAY isometric fallback terrain and lazy prop sprite loading.
  - Shared `AvatarEngine` renders 1:1 `.avb` skeletal animations (`Idle`/`Walk`, facing flips, emotes, name pills, painter's `py` depth sorting) for both local player and live remote Garden visitors; full Pointer Events touch pan/pinch/tap and desktop drag/wheel/click controls.
  - Live Garden Agent 10 (`0x49` open → `ch 0` login → `ch 1` enter → `ch 3` relay → `hc 3/9/12/13/28/41/43` pushes), interactive Gathering (`ch 12/11/13` Essence 2 taps / Ore 6 taps / Fish 1 HIT → `hc 41` Reward Popup + live Gem sync), Footprints (`ch 36` → `hc 42` visitor list / stamp), and Friend & Random Garden visits (`GET /v4/room/random/hostaid`, Profile modal `"Visit Garden"` jump).
- **Verification (`[V]`):** `scripts/gate.ps1` green (20/20 Vitest, Go `-race`, Linux `amd64` static build, `43.7 kB` JS + `6.4 kB` CSS gzipped); live two-player lab verification (`Berry` + `Peach`) verified simultaneous two-avatar rendering (`2 here · 1908231803`), live Essence gathering (`Dew Essence ×1`, Gems `5,030→5,032`), Peach leaving a Footprint + Berry viewing `● Peach` in Garden Footprints, Berry visiting Peach's Garden (`Gather 5/5`, Gems `5,032→5,072`) and leaving a Footprint, and clean Desktop (`1440×900`) & iPhone (`390×844`) visual screenshots in `charlotte`.

### Phase 4 — My Room, Room Editing & Room Parties (`:10000` Agent 4) — COMPLETE `[V]` (2026-12-28)
- **My Room REST & Room Party Agent 4 Clients (`web/src/net/{roomApi,roomPartyWs}.ts`, `web/src/world/room.test.ts`):**
  - Exact 1:1 `partyTilePx` isometric projection (`N×N` room grid, `px = 40*(tx-ty+N)`, `py = 20*(2N-1-tx-ty)`, spawn tile `(8, 4)` → `(640, 220)`).
  - Full Cherry room REST client: `GET /v4/room/myroom/LEVEL_<1..3>`, `GET /v4/room/enter/<aid>/LEVEL_<1..3>`, `GET /v4/room/random`, `GET /v4/inven/interior/items/all`, `GET /v4/inven/use/list/interior/dividefloor`, `POST /v4/room/save/new` (exact delta builder for `deleteItems`, `modifiedItems`, `additionItems` including wall/floor surface swaps), and Room Presets (`1..9` list/save/load).
  - Full `:10000` Agent 4 Room Party client (`0x19` open → `cr_login_req` `0` with bridge-injected `sessionKey`+`aid` → `cr_room_enter_req` `1` → `cr_room_relaystart_req` `5` → `rc_floor_relaystart_res` `29` + `rc_floor_adduser_all` `30` / `deluser` `31` + `cr_player_move` `8`/`11` + `cr_common_chat` `9`/`12` + `cr_player_action` `10`/`13` + `cr_friend_invite_req` `7`/`9` + `cr_floor_enter_req` `24`/`28`/`25` + `cr_quest_archive_req` `17`/`21` bow + `cr_room_banish_req` `4` End Party).
- **Isometric Room Renderer, Editor & Party UI (`web/src/world/roomRenderer.ts`, `web/src/ui/roomView.ts`, `main.ts`, `styles.css`):**
  - 60 FPS isometric room cube with wall/floor texture loading (`wall_l_1.png`, `wall_r_1.png`, `tile_1.png` + pastel LINE PLAY fallback), multi-layer rendering (`floorItem` rugs, `wallItem` doors/windows with `z` lift, painter's-sorted `item` furniture with `fr`/`fl`/`bl`/`br` + mirror fallback, pets, live `.avb` avatars, speech bubbles, and emotes).
  - Interactive Room Editor (edit grid overlay, tap-to-select & tap-tile-to-move, wall snapping, Rotate, Store with 1F Door+Diary safety check, inventory filters, multi-floor `dividefloor` awareness, Presets 1–9, Save Room).
  - Live Room Party HUD (Host/Join/End Party, multi-floor switcher, Invite Friends, Visit Friend / Random Room, live speech-bubble chat bar with mobile `--kb-inset` support, emotes, guest Bow & Heart popup).
- **Verification (`[V]`):** `scripts/gate.ps1` green (26/26 Vitest, Go `-race`, Linux `amd64` static build, `59.7 kB` JS + `6.8 kB` CSS gzipped); live lab verification (`Berry` + `Peach`) verified Edit Mode move+rotate+`POST /v4/room/save/new` persistence across reload, live two-player Room Party (`2 here`, Peach join toast, Peach walk & chat, Berry `"Welcome Peach!"` speech bubble round-trip over Agent 4), and clean Desktop (`1440×900`) & iPhone (`390×844`) visual screenshots in `charlotte` (including compact mobile HUD fix).

### Phase 5 — Squares (`:10000` Agent 7) — COMPLETE `[V]` (2026-12-28)
- **Square Agent 7 Gateway Client & Unit Tests (`web/src/net/squareWs.ts`, `web/src/world/iso.ts`, `web/src/world/square.test.ts`, `web/src/audio/soundEngine.ts`):**
  - Exact 1:1 `squareTileToPx`/`squarePxToTile` projection across variable map sizes (`N=120..220`, `px = 40*(N+tx-ty)`, `py = 20*(2N-1-tx-ty)`).
  - Full `:10000` Agent 7 client (`0x31` open → `cr_login_req` `0` with bridge-injected `sessionKey`+`aid` → `rc_login_res` `131073`/`131074` → `cr_themelist_req` `1` → `cr_room_enter_req` `2` public & secret code rooms `1..9999` → `rc_room_enter_res` `6` → `cr_room_relaystart_req` `5` → `rc_room_relaystart_res` `8` + `adduser`/`deluser` `2`/`3` + `move` `6`/`9` + `chat` `8`/`11` + `action` `9`/`12` + `whisper` `10`/`13` full `eWHISPER_STEP` 0..7 + `highfive` `18`/`26`/`27` + `playerlist` `24` + follow/ride pets `AvatarInfo.pet#23` & `rc_pet_ride_res` `120`).
  - Theme-aware Square BGM (`BGM_square_global`, `BGM_square_cafee`, `BGM_square_island`, `BGM_square_shibuya`, `BGM_square_ocean`, `BGM_square_park`) and SFX (`fx_square_entry`, `fx_square_chatsend`, `fx_square_whispersend`, `fx_square_hifive`).
- **20-Player Isometric Square Renderer & Authentic LINE PLAY UI (`web/src/world/squareRenderer.ts`, `web/src/ui/squareView.ts`, `main.ts`, `styles.css`):**
  - 60 FPS isometric renderer supporting variable `MapSize`, real `/world/<mapFile>.mworldpack` loading + themed LINE PLAY plaza fallback palettes, up to 20 simultaneous `.avb` skeletal avatars + pets, painter's `py` depth sorting, public & private whisper speech bubbles, emote pills, high-five `✋` badges, bounded local A* tap-to-walk, Pointer Events pan/pinch/zoom, and player tap hitboxes.
  - Square Picker (all 20 Cherry visible Squares with live population counts + optional Code Room `1..9999`), live Square HUD (`👥 N/20` roster modal, Switch Square, Center, Leave), non-disruptive public/private chat & emotes bar (`--kb-inset` mobile keyboard aware), incoming Whisper Accept/Decline banner, active Whisper mode toggle, and Player Tap Popup (**✋ High-Five**, **💬 Whisper**, **♥ Heart**, **Garden**, **Room**).
- **Verification (`[V]`):** `scripts/gate.ps1` green (31/31 Vitest, Go `-race`, Linux `amd64` static build, `72.9 kB` JS + `7.2 kB` CSS gzipped); live two-player lab verification (`Berry` + `Peach` in Treasure Island) verified live 20-Square picker, simultaneous two-player join (`2/20`), walking, mutual public chat bubbles, full private 1:1 Whisper handshake (`Accept` → mutual `🔒` private messages), **High-Five** (`cr 18` → `rc 27` `1/5 today` confirmed on both clients), and clean Desktop (`1440×900`) & iPhone (`390×844`, exact `scrollWidth: 390`) visual screenshots in `charlotte`.

### Phase 6 — VPS Hardening, Cross-Browser Polish & Public Auth Readiness
- Service Worker + IndexedDB LRU asset cache (size cap + graceful recovery from iOS Safari 7-day eviction; zero upfront 293 MB dump).
- Full cross-device matrix pass: Windows/Linux Chrome/Firefox, macOS Safari, Android Chrome, iPhone Safari, iPad Safari (portrait + landscape, virtual keyboard/visualViewport insets, WebAudio unlock on first gesture, safe-area insets).
- Load & VPS profiling (memory per WS session, CPU idle %, CDN cache hit rate).
- Evaluate public `discord` mode auth boundary ([CONTRACT.md](CONTRACT.md) §2) with the user before any production exposure.

### Phase 7+ — Post-MVP Feature Parity (Incremental)
- Shops (Fashion, Interior, Minipet, Gift, Gacha, Remodeling, Model House), Lounge Chat, Diary & Guestbook, Mailbox, Quests, Daily Calendar, Atelier & Butlers, Square Fishing & Boss Raids, Riding Pet Racing, Circle, Treasure World.
