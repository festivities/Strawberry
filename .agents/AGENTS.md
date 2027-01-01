# Strawberry — Project Context (AGENTS.md)

Durable rules, architecture, baseline facts, and tooling policy for agents working on **Strawberry**. Keep this file current: update it as the LAST step of every meaningful change.

Companion files in `.agents/`:
- [PLAN.md](PLAN.md) — handoff protocol (`HANDOFF INITIATED` / `HANDOFF ACCEPTED`), what is built and where, the owner's decisions, and open work.
- [CONTRACT.md](CONTRACT.md) — Strawberry's conformance contract to Cherry, Raspberry, and the original LINE PLAY 10.1.0 client protocols (plus hard-boundary rules).
- [REFERENCE.md](REFERENCE.md) — binary subsystem map (`libgame.so` / DEX / iOS), Cherry read-only code pointers, cross-browser/iOS-Safari compatibility matrix, and VPS/caching budgets.
- [HISTORY.md](HISTORY.md) — dated evidence, superseded snapshots, and archived handoffs (verbatim; never overrides current files).
- [MASTERPROMPT.md](MASTERPROMPT.md) — canonical bootstrap prompt for starting a fresh Strawberry agent session.
- [../README.md](../README.md) — for players, hosts and contributors, in the shape of Cherry's. Change it with the settings, assets, features or gaps it names; its build and sandbox steps were tried from a fresh clone on 2026-12-29.

**What to read every session:** this file, [PLAN.md](PLAN.md)'s top handoff block, and [CONTRACT.md](CONTRACT.md). Read [REFERENCE.md](REFERENCE.md) on demand for the subsystem you are building. Read Cherry's `D:\Dev\projects\Cherry\.agents\CONTRACT.md` and `REFERENCE.md` (strictly read-only) whenever verifying wire formats or server rules.

---

## Mission

Build **Strawberry** (GPLv3), a clean-room, cross-platform **browser client** for discontinued **LINE PLAY (10.1.0)** that connects to any operator-configured **Cherry** server so browser players and Raspberry-patched `.apk` / `.ipa` players interact **seamlessly** with **100% shared accounts and progression**.

Core goals:
1. **Cross-platform browser compatibility:** Must work smoothly across **PC (Windows/Linux), Mac, Android, iPhone, and iPad** browsers (Chrome/Edge, Firefox, Safari/WebKit) with adaptive portrait/landscape UI, touch + mouse + keyboard controls, and zero desktop-only API assumptions.
2. **Second-/third-class citizen posture:** Strawberry ALWAYS conforms and adjusts to **Cherry**, **Raspberry**, and the **original LINE PLAY 10.1.0 binaries**. Strawberry's agent must **try NOT to ask for anything from Cherry's agent or Raspberry's agent**. Solve transport, framing, compatibility, and UI adaptation inside Strawberry (client + Strawberry's own thin bridge) first.
3. **1:1 behavior and reconstruction wherever possible:** Reconstruct 1:1 algorithms, parsers, rendering math, state machines, wire payloads, and interaction rules directly from the original binaries (`libgame.so`, iOS `LINEPlay_Store`, Android DEX) using IDA and JADX — written as clean-room source code (never shipping or committing LINE binaries, assets, or decompiler dumps).
4. **Minimal or modest VPS strain:** All rendering, animation, and UI run client-side in the browser. Immutable game assets are lazy-loaded on demand, cached persistently on device (`Cache-Control: immutable`, Cache API), and served off the operator's CDN/static host whenever available so steady-state gameplay uses only lightweight WebSocket + JSON/Protobuf traffic.
5. **Seamless cross-play & shared progression:** Ultimately, Strawberry is just another client for the same game. Same Discord identity, same `aid`, same outfits/inventory/currencies/rooms/Gardens/friends/chats — APK, IPA, and browser players share the same live rooms and state.

Initial prioritized playability features (in order of user-visible milestones):
1. **Dress Up** (Closet equip/save, avatar creation, Face Shop, Colorant/dyes, live 1:1 avatar rendering)
2. **1:1 DMs** (friend chat on `:10123` LO frames, friends list, online status, presence/push)
3. **Garden** (1:1 isometric `.mworldpack`/`.mworld` map rendering, live movement, visits, gathering, footprints)
4. **Room Editing** (My Room furniture placement/rotation/layers/floors, saving) & **Room Parties** (invite/join, walk, chat, pets, hearts)
5. **Squares** (live 20-player multiplayer hubs, movement, chat bubbles, whispers, high-fives, pets; minigames follow)

---

## Sister Projects & Strict Read-Only Boundaries

- **`D:\Dev\projects\Cherry` — STRICTLY READ-ONLY.** Never edit, create, delete, build inside, run `git` write commands in, or restart/modify services or databases belonging to Cherry. Reading Cherry's source (`internal/web`, `internal/lpn`, `internal/thumbs`, `internal/room`, `internal/economy`, `internal/itemcode`, `internal/auth`) and `.agents/` docs is encouraged and authoritative for server behavior.
- **`D:\Dev\projects\Raspberry` — STRICTLY READ-ONLY.** Never edit, create, delete, or run `git` write commands in Raspberry. Reading `.agents/{AGENTS,CONTRACT,PLAN}.md` and `docs/` is free for checking client-side quirks and shared Cherry contracts.
- **Line PLAY archives — STRICTLY READ-ONLY. PRESERVE NO MATTER WHAT:**
  - `D:\Dev\projects\Strawberry\.opencode\line-play-artifacts\`
  - `D:\Dev\projects\Cherry\.opencode\line-play-artifacts\`
  - `D:\Dev\projects\Raspberry\.opencode\line-play-artifacts\`
  **Never open the reference screenshots and recordings in them** (folders named `*-references-*` and `*-recordings-*`; owner, 2026-12-28), nor copies of them. Work from the app's layout files and code.
  Never delete, move, rename, extract into, or write temp files/databases inside any archive directory. Never run `git clean -x`/`-X`. Copy files to `%TEMP%\opencode\strawberry\` before dissecting.
- **Pristine IDA database — NEVER OPEN DIRECTLY:**
  - Cherry's pristine arm64 database `%TEMP%\opencode\cherry\libgame.so.i64` (896,663,562 B) was corrupted twice in the past by shared opens; even opening and closing modifies it.
  - **ALWAYS copy it first** to a uniquely named file under `%TEMP%\opencode\strawberry\ida\libgame-<job>.i64`, open ONLY the copy via `ida-mcp`, close it cleanly, and delete the copy when done. Same rule for any iOS `LINEPlay_Store` `.i64` copy.
- **Production — Cherry is HANDS OFF; Strawberry only when the owner asks:**
  - Since 2026-12-28 Strawberry runs on the owner's VPS beside Cherry, for real players. Deploy only on request, by the steps in PLAN; where and how stands in the agent's private memory (`production-deployment`), never in this repository.
  - Never change or restart Cherry there. Its settings may be read. Its database and logs only read-only, and only when the owner allows it for a named question. Never sign in on the live site or point test browsers at it without approval.
  - Develop and test against an **isolated local Cherry instance** (running in `dev-fake` or `lab-guest` mode on Strawberry's own loopback ports with throwaway data/cache directories under `%TEMP%\opencode\strawberry\cherry-lab\`, built from a read-only `go build -o ...` output outside Cherry's repo) or a Strawberry unit-test mock server. Never touch Cherry's lab ports (`443/80/10000/10123/53`) or `%LOCALAPPDATA%\Cherry`.

---

## Baseline (verified read-only 2026-12-27)

- **Android APK (`D:\Dev\projects\Strawberry\.opencode\line-play-artifacts\LINE+PLAY+-+Our+Avatar+World_10.1.0.0_APKPure.apk`):**
  - 63,962,807 B, SHA-256 `aa6495a0430beef0c9a719a1f09fe836ff1c82a0f4f96235d47fffda070b45d1`, package `jp.naver.lineplay.android`, version `10.1.0.0` (versionCode `254`), minSdk 23, targetSdk 33.
  - `lib/arm64-v8a/libgame.so`: 62,736,024 B (`.text` 27,991,452 B, `.dynsym` 3,508,320 B), SHA-256 `d824c3ef72ac1948f3c5a31619879384f4659c9306e6f5a1b04793334e795b04`.
  - `lib/armeabi-v7a/libgame.so`: 35,967,084 B, SHA-256 `8eadba34f30f971188f54010b9dcb5217f1000d2073911fed421edc646473ca7`.
  - **Symbols:** `.symtab`/DWARF stripped, **`.dynsym` intact — 121,430 defined functions covering 93.3% of `.text`** with full Itanium C++ mangled signatures (`Na*`, `Av*`, `Sb*`, `Arts*`, `SQUARE::`, `CIRCLE::`, `LPNP::`, `TLUP::`, `GAMEBASE::`, `XInNetwork::`, `cocos2d::`, `google::protobuf::`).
  - Engine: Cocos2d-x 2.2.5 (C++) + OpenGL ES + Spine + Protobuf + libcurl 7.60.0 + OpenSSL 1.0.2h + SQLite. No Lua/JS game engine.
  - Java/DEX (`classes.dex`–`classes4.dex`, ~28 MB): `jp.naver.lineplay.android` (306 classes), `com.nhnarts.*` UI/edit/webview/queue glue, 104 JNI exports.
  - Proprietary assets: `.avb`/`.avc` (avatar skeletons/animations), `.awd`/`.awc` (actor/sound data), `.aniproj` (NHNArts Animation XML), `.plist` (UI layouts), `.mworld`/`.mworldpack` (isometric maps), `.ast` (string tables).
- **iOS IPA (`D:\Dev\projects\Strawberry\.opencode\line-play-artifacts\jp.naver.lineplay_10.1.0_decrypted.ipa`):**
  - 27,000,608 B, SHA-256 `987fefccfc235cc73fdd6363c064887272575586f334b45fcb10d213a8772532`, bundle `jp.naver.lineplay`, version `10.1.0` / `10.1.0.0`, arm64.

---

## Architecture (Clean-Room SPA + Thin Go Bridge)

Strawberry splits cleanly into two components so VPS resource usage stays minimal while keeping 100% protocol compatibility with an unmodified Cherry server:

1. **Browser Frontend (`web/` — TypeScript + Canvas 2D, no UI framework; there is no WebGL and no Service Worker):**
   - Runs entirely on the player's device (PC, Mac, Android, iPhone, iPad).
   - Implements 1:1 clean-room parsers and renderers reconstructed from `libgame.so` (cross-checked against Cherry's `internal/thumbs/`):
     - Avatar node tree, `.avb`/`.avc` skeletal poses & animations, masks, dyes, skin tones, pets (`AvObject` / `AvSprite`).
     - Isometric world/Garden/Square/My Room `.mworldpack`/`.mworld` loader, tile projection, depth sorting, furniture layers, walk interpolation.
     - Game protocol encoders/decoders (REST `/v4/*`, LO `:10123` JSON frames, LPN `:10000` protobuf frames).
   - Lazy-loads only the assets needed for the active screen/room (never forces the APK's ~293–348 MB upfront dump).
   - Caches immutable assets persistently via HTTP cache (`Cache-Control: public, max-age=31536000, immutable`) + the Cache API (`net/cache.ts`: at most 4,000 files, the oldest go first; without the store the network answers alone, so Safari's 7-day eviction does no harm).
   - Loads immutable static assets directly from the operator's CDN/R2 static origin whenever configured (0 asset bytes through the VPS).

2. **Thin Go Bridge (`cmd/strawberry` + `internal/bridge` — single static Go binary, `CGO_ENABLED=0`):**
   - Keeps VPS footprint tiny (tens of KB RAM per online player, zero server-side rendering, zero game-state duplication — Cherry remains the sole database and authority).
   - Bridges browser WebSockets to Cherry's raw TCP listeners:
     - `/ws/session` ↔ Cherry `:10123` (handles TCP framing, banner/hello handshake, `LO` frames, AvatarChat `0x0A`/`0x1A`/`0x1B` with server-stamped `userId`).
     - `/ws/gateway` ↔ Cherry `:10000` (handles banner/hello, `MS`/`MU` maintenance, binary length-prefixed `G`/`D`/`M` frames, and server-side `InjectGatewayLogin` stamping authenticated `sessionKey` + `aid` on outbound agent logins for Garden Agent 10, Room Party Agent 4, and Square Agent 7; `POST /api/social/heart`, `/api/social/pet` and `/api/social/room` each send one TLUP `D` frame, Agent 5, over a connection of their own and return what Cherry says to it).
   - Proxies game REST API (`/v4/*`, `/notice/*`, `/cherry/*`, `/garden/*`, `/world/*`, `/circle/*`, `/arts_*`, `/img/read/*`, media uploads) to Cherry's HTTPS endpoint with exact native headers/cookies (`AV_AUTH`, `X-LINEPLAY-ACNT`, `OBSOBS_` multipart format) and sequential per-session command ordering (matching native `ADICMDThread=1` FIFO semantics for dependent mutations), plus thin native-format upload endpoints (`/api/profile/picture`, `/api/room/preset/save/{slot}`).
   - Optional operator runtime asset directories (never committed to Git): `-avatar-data-dir` (`/avatar_data/*`), `-ui-assets-dir` (`/ui_assets/*`), `-sound-dir` (`/sound_assets/*`), and configurable brand name (`brand.name` / `-brand-name` / `STRAWBERRY_BRAND_NAME`, default `"LINE PLAY"`, e.g. `"LINE REPLAY"`).
   - Enforces its own **outer per-real-browser-IP rate and connection limits** (honoring `CF-Connecting-IP` only when `server.trust-cloudflare` is on and the TCP peer is in `server.trusted-proxies`, default loopback plus Cloudflare's published ranges) so one browser user cannot saturate Cherry's peer bucket.
   - Keeps players signed in over a restart when `-sessions-file` / `sessions.file` / `STRAWBERRY_SESSIONS_FILE` names a file (encrypted per browser; git-ignored `*sessions.json`; put it where only the service user can read).
   - Public Discord sign-in: `-upstream-public-https` / `upstream.public-https` / `STRAWBERRY_UPSTREAM_PUBLIC_HTTPS` plus Cherry's existing `auth.discord.redirect` pointed at this site (CONTRACT §2). Empty = sign-in from this computer only.
   - **Telling web players apart in Cherry's log & Geography** (`internal/bridge/tag.go`, `internal/bridge/upstream.go`): every HTTP request to Cherry has `User-Agent="Strawberry/<build> (<device>) <browser>"` and `X-Strawberry="[aid=<aid> ]ip=<address>"`, set by the bridge, never by the browser. On one host with Cherry, outbound calls bind to `127.77.0.1..64`. Since Cherry `e1c4724` (2026-12-30), Cherry reads `ip=` from `X-Strawberry` on `/v4/createSession` and `/v4/checkSession` only for peers in `server.web-bridge` (default `127.77.0.0/24`), and `:10000`/`:10123` sockets from the bridge no longer overwrite that address. **Keep the `X-Strawberry` format and the `127.77.0.x` source addresses unchanged; if either ever has to change, tell the owner first so Cherry can follow.**
   - Endpoint-agnostic: zero hard-coded domains, ports, CDN hosts, or secrets. All operator values come from flags/env/config file.
   - **MENU, SHOP and Event cells come from Cherry** (rows, order, names, pictures): never keep a list in Strawberry. Their pictures are Cherry's `/cherry/menu/*`. Square list icons come from `/arts_animation_…/world_icon/`. Missing files only lose the picture.
   - **Interface pictures and sounds come from Cherry** (`/arts_ui_en_…`, `/arts_sound_en_…`), as in the app. `-ui-assets-dir` is for what the app carried inside itself and Cherry has not: sign-in, tutorial, loading and basic buttons (335 files, 4 MB; from the APK: `assets/UIResource`, `assets/en/UIResource`, `assets/animation`, see README "Assets"), and the operator's `preview.jpg` for link previews, in any size; a file there wins. `-sound-dir` is a fallback nobody needs with a full Cherry. Interface pictures are kept a day, because their address has no version.
   - **`-avatar-data-dir` needs the `.avc` files beside the `.avb` ones:** faces, blinking, tools in the hand, emote balloons and clip sounds. Emote pictures come from Cherry (`/arts_chatting_…`; lab: `bucket\static\chatting\action_hd`).
   - **Tutorial art the operator must serve (`-ui-assets-dir`):** `animation/cherry_closet.aniproj` and `animation/cherry_closet/*.png`, copied from the APK's `assets/animation/`: they ship inside the app, so no server has them. Without them Cherry herself stands there.
   - **UI & Audio Standards (locked in 2026-12-28):** Authentic bright LINE PLAY 10.1.0 visual chrome reusing original `UIImage_hd` textures, `/cherry/menu/*.png` icons, `.plist` layouts, and original game sprites wherever possible (never generic dark/vibecoded UI, never hardcode `"Cherry"` in user-facing copy); the original's own type (owner, later that day; replaces Noto Sans): Roboto, or the system font on Apple devices, in 400 and 700 only, other scripts from the device; no font from an outside service; authentic `ct_sound.awd` WebAudio BGM/SFX with lazy Safari WASM Ogg fallback.

---

## MCP Tool Discipline

Use the MCP tools available in the environment instead of ad-hoc CLI guesswork:

| MCP Server | When to use | Mandatory guardrails |
| :--- | :--- | :--- |
| **`ida-mcp`** | Primary tool for 1:1 reconstruction of C++ logic in `libgame.so` (and iOS `LINEPlay_Store`): decompiling `AvObject::*`, `Na*` scenes, parsers, coordinate math, protobuf builders, UI behavior. | **NEVER open `%TEMP%\opencode\cherry\libgame.so.i64` directly.** Always copy to `%TEMP%\opencode\strawberry\ida\libgame-<job>.i64`, run `open_database` / `execute_python`, then `close_database` and delete the copy. Never commit `.i64` or raw decompiler dumps. |
| **`jadx-mcp`** | Inspecting Android Java/DEX logic (`jp.naver.lineplay.android.*`, `com.nhnarts.*`, text input/IME rules, web/notice builders, intent/URI handling). | Copy the APK to `%TEMP%\opencode\strawberry\` before opening if invoking standalone JADX. Never write into `.opencode/line-play-artifacts/`. |
| **`charlotte`** | Automated browser testing, DOM inspection, console/network error checks (`charlotte_tools` → `monitoring`, `evaluate`, `interaction`), visual screenshot verification (`charlotte_screenshot`), and responsive viewport testing (`session` → `viewport`: desktop 1440×900, iPad 820×1180, iPhone 390×844, Android portrait 360×800). | Verify real rendered canvas/UI screenshots yourself — do not assume "no console error" means pixels rendered correctly. |
| **`wireshark-mcp`** | Analyzing local lab packet captures (`:10123` / `:10000` / HTTP) when verifying byte-exact framing against a lab client. | Keep captures in `%TEMP%\opencode\strawberry\` only; never commit pcaps or live tokens. |
| **`android-mcp`** | Optional side-by-side visual/behavioral reference on an explicitly approved scratch emulator only. | Do NOT hijack Cherry's (`Cherry`/`Jerry`) or Raspberry's (`Raspberry`, port 5559) emulators without explicit user permission. |
| **`festivity-vps-japan-unihost`** | Only to deploy Strawberry or look into something live, when the owner asks. | Cherry there is never changed or restarted; player data only with the owner's explicit permission for that question. One-line commands; binary uploads do not work. |

---

## Policies

- **Public repo hygiene (GPLv3, endpoint-agnostic):**
  - **Owner's rule (2026-12-28): the original client's assets may be used in Strawberry, but NEVER push any asset to the public repository. Whoever hosts Strawberry brings their own** (`-ui-assets-dir`, `-avatar-data-dir`, `-sound-dir`, or Cherry's static files). Everything else (lists, prices, names, rewards, balances) comes from Cherry; only what is fixed inside the app too (its wording, layouts, tables of numbers) may be written in code. `scripts/check-repo.ps1` refuses every picture, sound, font, layout, archive and binary file, and embedded ones.
  - **Never commit** LINE binaries or assets (`.apk`, `.ipa`, `.so`, `.dex`, `.avb`, `.avc`, `.awd`, `.mworld`, `.mworldpack`, `.png`/`.ogg` extracted from LINE), IDA databases (`.i64`/`.idb`), raw Hex-Rays decompiler dumps, signing keys, secrets, operator hostnames/ports/CDNs, or live player logs/tokens.
  - Short quoted symbol names, offsets, struct layouts, and clean-room reimplementations derived from studying the binary are fine.
  - Run `git status` and `git diff --cached --stat` before every commit; build and enforce `scripts/check-repo` in the gate early (mirroring Raspberry).
- **Endpoint-agnostic & zero secrets:** No server host, port, CDN hostname, Discord ID/secret, or private path is ever hard-coded in code, docs, or tests. Use placeholders (`cherry.example.org`, `cdn.example.org`, `<HTTPS_PORT>`).
- **No real money / no paid paths:** Match Cherry's preservation policy — billing, IAP, VIP purchase, ads, and season-pass payment UIs stay disabled/absent.
- **No client-side economy/authority invention:** Never bypass or diverge from Cherry's validation, limits, or rules. Treat Cherry as authoritative for every balance, inventory item, room permission, and chat message.
- **Dependencies:**
  - Go side (`cmd/strawberry`, `internal/`): prefer the Go standard library; keep third-party modules minimal (e.g., one small, audited WebSocket library such as `github.com/coder/websocket` or `nhooyr.io/websocket` — ask the user before adding Go modules or heavy JS frameworks).
  - Web side (`web/`): TypeScript, Vite, Vitest and Canvas 2D, with two runtime packages: Roboto and the Ogg decoder for Safari. Ask before adding any; avoid bloated bundles that hurt mobile Safari.
- **Python isolation:** If helper scripts are needed, use a project-local `.venv` (git-ignored), never global host Python; IDAPython runs inside `ida-mcp`.
- **Tool installation:** Ask before installing new global tools.
- **Local lab (2026-12-28, all under `%TEMP%\opencode\strawberry\`, never in Git):** `bucket\` is a local asset bucket copied from the read-only archives. `cherry-lab\data\cloudflare.json` = `{"local_dir":"<bucket>"}` and `config\streaming.json` = `{"enabled":true}` make the lab Cherry serve the original catalog, so shops, gacha and thumbnails have content. `mapart.mjs` copies the art of every object on the maps (without it the pond and fences are missing). If start-up stops on "has no art", `fill.mjs` / `packs.mjs` / `addart.py` add the missing originals; delete `cache\static\.items.json` after adding items. Bridge: `-upstream-https https://127.0.0.1:28443 -upstream-insecure-tls -ui-assets-dir bucket\static\ui -sound-dir bucket\static\sound -avatar-data-dir avatar-data`. Two players in one browser: open one at `127.0.0.1` and one at `localhost` (separate cookies). Money: `POST 127.0.0.1:28099/admin/grant`. A hidden browser window pauses `requestAnimationFrame`; check `document.visibilityState` before calling a blank canvas a bug.
- **Lab scripts:** `lab.ps1` (Cherry), `bridge.ps1`, `bridge-wifi.ps1 -Address <ip>`, `layout.mjs` (prints a `.plist`), `frames.js` (frames for a background test tab), `tools\` (scripted browsers, scenes without a server; its `README.txt`), `release\server\` (copies of the update scripts on the server); see the handoff block in PLAN.
- **Private scratch:** All temporary extractions, IDA copies, lab Cherry instances, screenshots, and logs live under `%TEMP%\opencode\strawberry\` (never inside any repository).

---

## Evidence Levels

Mark every behavioral/protocol/rendering claim in docs and specs:
- `reported` — inferred or reported without direct verification
- `[S]` `static-confirmed` — verified directly in `libgame.so` / iOS binary / DEX via IDA/JADX (cite symbol + address) or Cherry Go source (cite file + symbol)
- `[V]` `runtime-confirmed` — verified running in a browser (via `charlotte` / live test) against an isolated Cherry instance (and ideally cross-checked with an `.apk`/`.ipa` client in the same room)
- `user-verified` — tested and confirmed by the user on real devices (PC/Mac/Android/iPhone/iPad)
- `[I]` = inferred, `[?]` = unverified

---

## Workflow & Quality Gate

- **1:1 Reconstruction loop per feature:**
  1. Inspect Cherry's implementation (`D:\Dev\projects\Cherry\internal\...`, read-only) to confirm exact server expectations and accepted wire shapes.
  2. Inspect `libgame.so` (via copied `.i64` in `ida-mcp`) and/or DEX (via `jadx-mcp`) to extract exact client logic, math, animation timing, z-order, UI state transitions, and edge cases.
  3. Record verified `[S]` findings concisely in [REFERENCE.md](REFERENCE.md) (symbol names, addresses, formulas — never raw decompiler dumps).
  4. Implement clean-room Go bridge + TypeScript frontend code with unit tests (including golden binary-parser/codec tests where possible without committing LINE assets).
  5. Verify visually and functionally in `charlotte` across desktop + mobile/tablet viewports against an isolated local Cherry instance, checking console/network logs for zero errors.
  6. Update `.agents/{AGENTS,PLAN,REFERENCE,CONTRACT}.md` as the final step.
- **Quality Gate (`scripts/gate.ps1`, active & passing as of 2027-01-01):**
  - `scripts/check-repo.ps1` passes (zero forbidden binary/asset/secret files staged or tracked, `.opencode/line-play-artifacts` confirmed ignored)
  - `gofmt -l cmd internal` empty, `go vet ./...`, `go test -race -count=1 ./...`, `CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build ./...`
  - Web typecheck (`tsc --noEmit`), Vitest unit tests (`vitest run`), production Vite bundle build
  - Browser smoke verification in `charlotte` (desktop + mobile viewport) for UI/rendering slices.
