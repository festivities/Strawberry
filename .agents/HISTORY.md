# Strawberry — History (HISTORY.md)

Dated evidence, superseded snapshots, and archived handoff pairs (verbatim; never overrides `AGENTS.md`, `PLAN.md`, `CONTRACT.md`, or `REFERENCE.md`).

---

## 2026-12-27 — Initial Project Bootstrap

- Evaluated feasibility of turning `LINE+PLAY+-+Our+Avatar+World_10.1.0.0_APKPure.apk` directly into a browser client:
  - Verified `[S]` read-only that the APK has zero game web assets (only `res/raw/omsdk_v_1_0.js`), is a compiled Cocos2d-x 2.2.5 C++ native app (`lib/arm64-v8a/libgame.so` 62.7 MB, `.text` 28.0 MB), and has 121,430 unstripped `.dynsym` functions covering 93.3% of `.text` (with `.symtab` and DWARF stripped).
  - Rejected automated binary-to-WASM lifting and full C++ recompilation of all 51,523 `Na*`/`Av*` functions due to missing DWARF struct layouts, 32/64-bit ABI mismatch, blocking `libcurl`/OpenSSL/POSIX-thread/JNI/AirArmor coupling, and clean-room repo hygiene.
  - Selected **clean-room browser client ("Strawberry") + thin Go bridge** architecture using `ida-mcp` (on temp copies of Cherry's `.i64`), `jadx-mcp`, and Cherry's existing `internal/thumbs/` + `internal/lpn/` implementations as exact references for 1:1 reconstruction wherever possible.
- Confirmed `[S]` read-only in Cherry (`D:\Dev\projects\Cherry\internal\auth\auth.go` and `internal/config/config.go`):
  - Cherry's `validReturn` strictly allows `raspberry://auth` and `http://127.0.0.1:<1024..65535>/raspberry/cb` (so Strawberry's Go bridge can authenticate against an isolated `dev-fake` Cherry instance via local loopback with zero Cherry changes; public `discord` browser callback is deferred to Phase 6).
  - Cherry identity-mode defaults include `limits.conns-per-address=256`, `limits.api-rate=30/s`, `limits.frame-rate=100/s`, and `CF-Connecting-IP` trust only from Cloudflare edge CIDRs.
- Initialized `.gitignore`, `.opencode/.gitignore`, root `AGENTS.md` / `CLAUDE.md`, and `.agents/{AGENTS,PLAN,CONTRACT,REFERENCE,HISTORY,MASTERPROMPT}.md` in `D:\Dev\projects\Strawberry`.
- Updated target deployment profile to co-located Linux `x86_64` (`Ubuntu 24.04 LTS`, `GOOS=linux GOARCH=amd64`, 6 vCPU / 16 GiB RAM / 200 GB disk class) alongside Cherry — keeping all actual IPs/hostnames strictly out of tracked files.
- Verified `D:\Dev\projects\Cherry` and `D:\Dev\projects\Raspberry` remained strictly untouched (read-only).

---

## Archived Handoff Pair — 2026-12-27 (Bootstrap)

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

## Archived Handoff Pair — 2026-12-28 (Post-Phase 5 audit and authentic look)

The list of finished work that followed the acceptance stays in PLAN.md, "State of the Client".

### HANDOFF INITIATED — 2026-12-28 (Post-Phase 5 Comprehensive Audit, De-Vibecoding & Authentic Asset Reuse)

**Resume here.**
1. Read `.agents/{AGENTS,PLAN,CONTRACT,REFERENCE}.md` completely.
2. Verify repo state: `git status --short --branch`, `git log -10 --oneline`, `git check-ignore -v .opencode/line-play-artifacts`, and confirm `D:\Dev\projects\Cherry` and `D:\Dev\projects\Raspberry` are untouched and strictly read-only.
3. Append **HANDOFF ACCEPTED** below.
4. Execute the **Comprehensive Review + Visual De-Vibecoding & Authentic Asset Reuse Pass** detailed below before moving on to Phase 6.

**Current State (verified 2026-12-28):**
- Repository: `D:\Dev\projects\Strawberry` (GPLv3), branch `main`, all Phases **0–5** implemented, `[V]` live-verified against an isolated Cherry `dev-fake` lab (`Berry` `aid=10`, `Peach` `aid=11`, `Mint` `aid=12`), gate green (`scripts/gate.ps1`: `check-repo`, `gofmt`, `go vet`, `go test -race`, `CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build`, `tsc --noEmit`, 31/31 Vitest tests, Vite production bundle `72.88 kB` JS + `7.20 kB` CSS gzipped + `69.57 kB` lazy Safari `ogg-vorbis` WASM chunk), and pushed to `origin/main`.
- **Locked-in user preferences (DO NOT regress):**
  - **Configurable Brand Name:** `brand.name` / `-brand-name` / `STRAWBERRY_BRAND_NAME` (default `"LINE PLAY"`, user's project name is **`"LINE REPLAY"`** — always launch local lab with `-brand-name "LINE REPLAY"` and never hardcode `"Cherry"` in user-facing UI text).
  - **Typography:** Unified **Noto Sans** (`@fontsource-variable/noto-sans` self-hosted + Google Fonts on-demand `unicode-range` CJK/Thai subsets in `web/index.html`, weights `400`/`700` matching `LP_SYSTEM` / `LP_SYSTEM_B`).
  - **Original Audio:** `web/src/audio/soundEngine.ts` using authentic `ct_sound.awd` `.ogg` tracks (CDN/Cherry `/arts_sound_en_<ver>/` + local `-sound-dir` `/sound_assets/*`) with lazy `@wasm-audio-decoders/ogg-vorbis` Safari fallback.
  - **Visual Direction (PRIMARY FOCUS OF THIS HANDOFF):** User explicitly noted earlier that the UI felt "vibecoded" and wants Strawberry to **look genuinely like original LINE PLAY 10.1.0**, **reusing original binary assets, `.plist` layouts, textures, icons, sprites, and code/algorithms wherever possible** (loaded at runtime from `-ui-assets-dir` / `-avatar-data-dir` / `-sound-dir` or Cherry/CDN static paths — **never committed into Git**).
- **Background processes:** None left running from the outgoing session (lab daemons stopped cleanly before handoff).
- **Reusable scratch assets on disk (`%TEMP%\opencode\strawberry\`, outside Git):**
  - `cherry-lab\cherry.exe` + `data\` + `cache\` (isolated Cherry `dev-fake` lab with seeded `Berry` `aid=10`, `Peach` `aid=11` accepted friend, `Mint` `aid=12`).
  - `avatar-data\` (103 extracted `.avb` skeletons & body PNGs from the read-only APK).
  - `ui-assets\UIImage_hd\` (**410** extracted LINE PLAY 10.1.0 HD UI PNGs: `common_*` 127, `login_*` 60, `home_*` 42, `settings_*` 18, `fashion_*` 18, `language_*` 16, `webview_*` 14, `profile_*` 9, `closet_*` 7, `intro_*` 7, `loading_*` 6, `shop_*` 5, `avatar_*` 3, `create_*` 3, `closetedit_*` 3, `fashionshop_*` 2, `main_*` 2, `fashionshop_select_on.png`, `chatting_bg_system_msg.png`, `diary_tooltip_bg.png`, `btn_square_quest.png`, etc.).
  - `sound-assets\` (`BGM_create_mono.ogg`, `FX_click_st.ogg`, `push_aos.ogg`, `ct_sound.awd`, `ce_sound.awd`).
  - **Lab relaunch commands (for Charlotte verification):**
    - Cherry lab: `& "$env:TEMP\opencode\strawberry\cherry-lab\cherry.exe" -listen-https 127.0.0.1:28443 -listen-http 127.0.0.1:28080 -listen-session 127.0.0.1:30123 -listen-gateway 127.0.0.1:30000 -listen-admin 127.0.0.1:28099 -listen-dns="" -server-hostnames "localhost,127.0.0.1" -server-name "Strawberry Lab" -auth-mode dev-fake -data-dir "$env:TEMP\opencode\strawberry\cherry-lab\data" -cache-dir "$env:TEMP\opencode\strawberry\cherry-lab\cache"`
    - Strawberry bridge: `go build -o "$env:TEMP\opencode\strawberry\strawberry.exe" ./cmd/strawberry && & "$env:TEMP\opencode\strawberry\strawberry.exe" -listen 127.0.0.1:18088 -brand-name "LINE REPLAY" -web-dir D:\Dev\projects\Strawberry\web\dist -avatar-data-dir "$env:TEMP\opencode\strawberry\avatar-data" -ui-assets-dir "$env:TEMP\opencode\strawberry\ui-assets" -sound-dir "$env:TEMP\opencode\strawberry\sound-assets" -upstream-https https://127.0.0.1:28443 -upstream-session 127.0.0.1:30123 -upstream-gateway 127.0.0.1:30000 -upstream-insecure-tls=true`

**Next Steps for Incoming Handoff Agent (in priority order):**
1. **End-to-End Code & Protocol Review (Phases 0–5):**
   - Audit Go bridge (`cmd/strawberry`, `internal/bridge/*`, `internal/config/*`) and frontend (`web/src/{avatar,audio,net,render,world,ui}/*`) for bugs, race conditions, stale listeners, protocol edge cases against Cherry, memory leaks, or missing error handling.
   - Audit every screen visually in `charlotte` (Desktop `1440×900`, Tablet `768×1024`, iPhone `390×844`) — Login, Avatar Creation, Home, Closet / Slots / Face Shop / Dye, 1:1 Chat & Friends & Profile Modal, Garden, My Room & Room Editor & Party, Square Picker & Live Square.
2. **De-Vibecoding & Maximum Authentic Asset Reuse Pass (Core Goal):**
   - **Inspect what's already inside the APK & Cherry asset catalog** (copy APK/assets to `%TEMP%\opencode\strawberry\` only; read `.plist` UI layouts in APK `assets/asset/plist/` + `UIImage_hd/*.png` + `ct_sound.awd` + Cherry's `/cherry/menu/*.png`, `/img/read/*`, `/world/*`, `animation/world_icon/*`, `arts_item_*`) to replace generic CSS pills, emoji icons, and hand-drawn canvas shapes with real LINE PLAY 10.1.0 artwork & authentic layout proportions:
     - **Replace Unicode emojis across HUD/UI/Canvas** (`🔊/🔇`, `👥`, `✋`, `💬`, `🐾`, `🦄`, `🔒`, `👋/😊/✨`, `🏝️/🏙️/☕`, `✕`, `↻`) with real `UIImage_hd/*.png` and `/cherry/menu/*.png` icons (with crisp SVG/CSS fallback only if an asset 404s).
     - **Authentic 9-slice buttons, popups, headers, speech bubbles, and tabs:** Use real `UIImage_hd` textures (`home_380_btn_{green,blue,pink,back}.png`, `common_btn_*`, `common_bg_*`, `closet_menutab_bg.png`, `closet_img_textdescript_bg.png`, `fashionshop_select_on.png`, `avatar_closet_txt_bubble.png`, `diary_tooltip_bg.png`, `chatting_bg_system_msg.png`, `login_*`, `loading_*`, `notice_deco_board.png`) via CSS `border-image` / textured backgrounds rather than generic rounded white Tailwind-ish cards.
     - **Closet, Face Shop, Room Editor & Square Picker thumbnails:** Audit how item icons (`arts_item_*`), furniture thumbnails, Square icons (`animation/world_icon/*.png`), profile avatars, and pet sprites are resolved and cached (ensuring bridge proxies any needed static paths like `/animation/*` or `/ui/*` cleanly to Cherry/CDN so real thumbnails load whenever Cherry/CDN has them, rather than falling back to plain text boxes or emoji!).
     - **World & Avatar Canvas Fidelity:** Check why newly spawned avatars on fresh `dev-fake` accounts look bare if base clothes/face items aren't cached locally, polish Garden/Room/Square ground/prop/speech-bubble/nameplate styling to match original `libgame.so` / `.plist` visuals, and inspect whether `ct_sound.awd` extraction or on-demand `.awd` parsing in `cmd/strawberry` (or browser) can serve ALL `ct_sound.awd` BGM/SFX tracks locally in dev too (not just the 3 standalone OGGs!).
     - **Home Screen & Navigation:** Currently the `Home` tab is a minimal banner card — make it look and feel like LINE PLAY's authentic Home screen (`main_bg_home.png`, avatar standing centered on stage, authentic top/side/bottom game icon layout from `Main*.plist` / `UIImage_hd/home_*`).
3. **Verify Every Change Visually & Run Gate:**
   - Capture before/after Desktop (`1440×900`) and iPhone (`390×844`) screenshots in `charlotte` across every tab.
   - Ensure `scripts/gate.ps1` passes 100%, zero forbidden assets enter Git (`scripts/check-repo.ps1`), update `.agents/{AGENTS,PLAN,REFERENCE}.md`, and commit cleanly.
4. **Proceed to Phase 6 (after review & visual polish are signed off):**
   - Service Worker + IndexedDB LRU asset cache, VPS memory/load profiling, full cross-browser/iOS Safari pass, and public `discord` auth readiness evaluation.


### HANDOFF ACCEPTED — 2026-12-28

Repo was clean at `b9b6b65` (= `origin/main`), Cherry and Raspberry untouched. Committed and pushed on 2026-12-28 at the user's request. Gate green: 49 Vitest tests, Go race tests, Linux build, bundle 82 kB JS + 8 kB CSS gzip.

**Corrections to the block above:** the scratch `ui-assets\` / `sound-assets\` folders are superseded by `bucket\` (AGENTS "Local lab"); there is no separate `Home` tab any more, because the 10.1.0 home screen is the player's own Garden.
