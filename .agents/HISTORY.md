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

---

## Archived Handoff Pair — 2026-12-28 (1:1 Phone Layout & All-Route UI)

### HANDOFF INITIATED — 2026-12-28 (the original's own phone layout)

**Resume here.**
1. Read `.agents/{AGENTS,PLAN,CONTRACT}.md`, and in [REFERENCE.md](REFERENCE.md) the section "Phone layout files".
2. Check Git: `main` = `origin/main`, clean, and `git check-ignore -v .opencode/line-play-artifacts`. Cherry and Raspberry stay untouched.
3. Append **HANDOFF ACCEPTED** below, then start the task.

**Task (owner, 2026-12-28): the 1:1 phone layout.** On phones the client is to look like LINE PLAY 10.1.0 itself, not like a web page with a tab bar. The owner chose it after being told:
- It goes screen by screen. **Garden and MENU come first**, then My Room, Squares, and the rest.
- On phones there is **no bottom tab bar**. **Tablets and desktops keep today's layout.**
- No Cocos2d source is needed; the layout files and `libgame.so` are enough.

**First slice, suggested order:**
1. One switch for "phone" in the stylesheet and in `main.ts`. Today `max-width: 860px` also covers small tablets, which must keep the tab bar, so it cannot be that rule. Suggested: `(max-width: 600px)`. A phone held sideways is undecided: ask the owner or keep today's layout there.
2. Garden (`HomeNew.plist`): MENU button in the lower right corner, NEWS and QUEST at the top, profile picture at the upper left, event buttons in their slots. Hide `#sb-dock` and the pills of `#sb-hud-top` (Gems and Cash, SOUND, Logout).
3. Everything those pills and tabs did needs another way in **before** they go: SOUND and Logout are already in Settings, My Room through the house, Squares through the gem, Closet and Friends through MENU. MENU cells come from Cherry and must not be added to, so check first which cells it serves. Every other screen needs the original's back button (`BTN_BACK`), because the tab bar was the way home. Unread badges (`renderDockBadges`) need a new place: the red dots of the layout.
4. MENU (`HomeNew_Menu.plist`): the board fills the phone; close button at the upper right. The board is already built for the 320 pt screen (`mainMenu` in `ui/screens/menu.ts`), so this may only be placement.

**Where the code is:** `web/src/main.ts`: `initShell` (page skeleton), `renderTopHud`, the dock (`tabs`, `renderDockBadges`), `go(tab)` (scene changes). `web/src/ui/gardenView.ts` `renderOverlay` (NEWS, QUEST). `web/src/world/gardenRenderer.ts` `drawButtons` (event buttons, drawn on the canvas). `web/src/styles.css`: `--pt` is one original point in CSS pixels; the block "phones and small tablets". `ui/bossRaid.ts` and `ui/intro.ts` already place an original 320 pt screen on a scaled stage.

**Known difference to settle:** the event buttons stand on the right, but `L_BTN_POS_01` to `05` are anchored to the upper **left** in the file; the right side has its own slots `L_BTN_POS_R01` to `R04`. Find out in `libgame.so` which slots the event buttons use before moving them.

**Owner's rules, do not regress:**
- MENU, SHOP and Event show exactly what Cherry serves. Rely on Cherry wherever possible, and say so when it lacks something.
- Brand name is configurable ("LINE REPLAY" in the lab); no "Cherry" in the UI, except as the name of the mascot. Noto Sans, original sounds, the original's wording.
- **Never open the reference screenshots and recordings** in the archives (AGENTS, "Line PLAY archives"). Work from the layout files and the code.
- Omitted on purpose: VIP, Charge, Notices, LINE Official Account, "Cherry's Special Lesson", "Cherry's Tips", Story and Select in the shop, "Visit Gardens", the "My Garden" title.
- Order NEWS, then QUEST. Tapped things open after 0.5 s with the loading ring. A tap on the gramophone does nothing.
- Commit and push only when asked. Production is off limits, and its addresses never enter the repo.
- In the last session the owner asked the main agent to do everything itself, without subagents. Follow what they say in yours.

**State:** gate green on 2026-12-28 (76 web tests, Go race tests, Linux build). Nothing half done.

**Lab:** nothing is running. In `%TEMP%\opencode\strawberry\`, each in its own background shell: `pwsh -NoProfile -File lab.ps1` (Cherry), then `bridge.ps1` (page at `127.0.0.1:18088`). `bridge-wifi.ps1 -Address <this computer's Wi-Fi address>` serves the owner's iPhone; they allowed it for the lab and say when to close it. `npm run build` in `web/` is enough for changes to the page; for Go changes stop the bridges and build `strawberry.exe` there.
- Players: `strawberry` = Berry 10, `peach` = Peach 11, `mint` = Mint 12. One login per account: signing in elsewhere logs the browser out.
- `node layout.mjs bucket/static/ui/<File>.plist` prints a layout as names, anchors, positions and pictures.
- A test tab in the background gets no frames, so scenes seem to hang. Run the contents of `frames.js` in the page first; it gives frames, `WW(ms)` for waiting, and the last drawing error in `ERR`.
- `charlotte_viewport` prints very long output. For a phone, load the page in a 390 x 844 iframe inside the page instead.

**Not tested yet:** any sound by ear since the tap effects, the Circle's loading page live, search in the Face, Pets, Sets, Gifts and Colorant shops, the one-minute phone lock after its fix, Android and iPad devices, a real `.apk`/`.ipa` in the same room, Discord sign-in, load.

### HANDOFF ACCEPTED — 2026-12-28

- **Context read:** `.agents/{AGENTS,PLAN,CONTRACT,REFERENCE,HISTORY,MASTERPROMPT}.md` in full.
- **Git & repo hygiene verified:** `main...origin/main` clean at `0cd883a`; `.opencode/line-play-artifacts` confirmed ignored (`.gitignore:17:.opencode/`); `D:\Dev\projects\Cherry` and `D:\Dev\projects\Raspberry` untouched and strictly read-only; no stale lab daemons or IDA copies open.
- **Proceeding:** 1:1 phone layout reconstruction (`HomeNew.plist`, `HomeNew_Menu.plist`, `CommonHomeRoomTop.plist`, `MyroomMenu.plist`, `WorldMain.plist`, and back/badge parity across phone screens while keeping tablet/desktop layout intact).

---

## Archived Handoff Pair — 2026-12-28 (Thorough review of the phone layout, and what followed)

### HANDOFF INITIATED — 2026-12-28 (Thorough Review of 1:1 Phone Layout & All-Route UI Changes)

**Resume here.**
1. Read `.agents/{AGENTS,PLAN,CONTRACT}.md`, and in [REFERENCE.md](REFERENCE.md) the section "Phone layout files".
2. Verify Git: `git status --short --branch` (`main` = `origin/main`, clean), `git log -3 --oneline`, and `git check-ignore -v .opencode/line-play-artifacts`. Confirm `D:\Dev\projects\Cherry` and `D:\Dev\projects\Raspberry` are untouched and strictly read-only.
3. Append **HANDOFF ACCEPTED** below, then carry out the **thorough review** described below.

**Primary Task (owner, 2026-12-28): thoroughly review every change made in this session (`git diff 0cd883a..HEAD`).**
This session implemented the 1:1 LINE PLAY 10.1.0 phone layout (`<= 600px`), rebuilt the Avatar Profile Popup (`Profile_popup_main.plist`) as a standalone live-avatar overlay, and applied 1:1 `.plist` layouts & themes across all routes and screens (~2,950+ insertions across 27 files in `web/src/` and `.agents/`). The owner wants the incoming agent to **audit everything deeply — code, CSS, 1:1 `.plist`/`libgame.so` accuracy, edge cases, live rendering across all routes and viewports — and fix anything that falls short of 1:1 or regresses desktop/tablet/mobile UX.**

**What changed in `0cd883a..HEAD` (scope of review):**
- **Phone breakpoint & helpers:** `web/src/ui/dom.ts` (`PHONE_QUERY = '(max-width: 600px)'`, `isPhone()`, `backButton()`), `web/src/main.ts` (`installPhoneTracking`, `syncMoneySpotWidth`, `--money-w`, Login splash, `ProfilePopup` wiring), `web/src/ui/phoneLayout.test.ts` (5 unit tests).
- **Garden & Footprints:** `web/src/net/gameApi.ts` (`side: 'right' | 'left'` event slot routing), `web/src/world/gardenRenderer.ts` (`L_BTN_POS_R01..R04` vs `L_BTN_POS_01..05`), `web/src/ui/gardenView.ts` (`HomeNew.plist` red dots, phone `BTN_MORE`, visiting-Garden `CommonHomeRoomTop` `BTN_BACK` + `QUEST`, `HomeNew_VisiterPopup.plist` Footprints popup).
- **Profile Popup (new):** `web/src/ui/profilePopup.ts` (`Profile_popup_main.plist` / `NaProfilePopup` `0x2282a70`, live rotatable `AvatarEngine`, `09_profile_heart_give_r`, GMT+9 birthday, `ADDINFO`, middle pills, bottom action tabs, Circle strip), `web/src/net/socialApi.ts` (expanded `AvatarProfile`), `web/src/ui/screens/profile.ts` (`Avatar Code`, `Worn items`, `Wish List` shortcuts inside `editProfile`).
- **MENU, My Room, Squares, Closet, Friends/Chat:** `web/src/ui/screens/{host,menu,quest,shop}.ts` (`HomeNew_Menu.plist` close button, scroll masks, framed profile cell, red badges), `web/src/ui/roomView.ts` (`CommonHomeRoomTop`, `MyroomMenu_floor`, `MyroomMenu` sheet, `Room_party_main_top`, `RoomEdit.plist` navy tabs & collapsible drawer), `web/src/ui/squareView.ts` (`WorldMain.plist` top bar, `WorldThemePopup.plist` `BTN_HOME` + `BTN_CLOSE`), `web/src/ui/dressupView.ts` (`Closet.plist` bottom bar with Recycle/SAVE/Reset, phone `BTN_BACK`), `web/src/ui/socialView.ts` (`chatting.plist` cyan bar + `chat_btn_friendslist.png`, `AvatarChatRoom.plist` bubbles & gear dropdown, `ProfilePopup` delegation).
- **All `ScreenHost` route themes:** `web/src/ui/screens/{diary,garden,circle,circleRoom,lounge,sell,spin}.ts` and `web/src/styles.css` (+~2,200 lines of `.plist`-matched route themes and `@media (max-width: 600px)` phone rules).

**Thorough Review Checklist (prioritized):**
1. **1:1 `.plist` & `libgame.so` accuracy audit (every route, not just Garden):**
   - Walk through **every** route in Charlotte at `390×844` (and `360×800`) and compare live screenshots against each screen's `.plist` (`node layout.mjs bucket/static/ui/<File>.plist`) — not just top bar colors, but **inner cell layout, button styling, spacing, fonts, icons, empty states, and missing `.plist` elements**:
     - **Not visually screenshotted yet in this session (inspect first!):** Footprints Visitors popup (`HomeNew_VisiterPopup.plist`, both empty and with rows), 1:1 Chat **live message thread** (with actual sent/received bubbles, `Read` indicator, gear menu, soft-keyboard composer), Friends list & Add Friends search, Room Edit mode (expanded & collapsed drawer + selected furniture rotate/delete bar), Avatar Creation (`mode === 'create'`), News, Mailbox, Events, SHOP submenu, Interior / Sets / Pets / Minipet Book / Remodel / Gifts / Colorant Base shops, Recycle, Worn Items, Wish List, Edit Profile, Profile Picture background picker, Quests, Attendance, Lucky Spin, Jackpot Spin, Bag, Atelier + Craft, Edit Garden, Butler Skin Shop & Voice Collection, Circle info/list/create, Circle Room (live phone top bar), Fish Book / Boss Fish / Bait Shop / Exchange Office, Treasure World.
   - **Check where screens only got header/color theming vs full `.plist` structural parity** — tighten any screen that still feels generic/web-like on phones (e.g., list rows, tile spacing, buttons, modal dialogs, Avatar Creation, Shop search/tabs, Diary tabs/guestbook/profile tab, Circle info footer, Atelier/Bag/Garden Edit frames).
2. **Code, state, and lifecycle audit (`git diff 0cd883a..HEAD`):**
   - **Dead / duplicated code:** `socialView.ts` still contains the old `renderProfileModal()` / `profileModal` / `profileLoading` / `profileBusy` code that is now bypassed when `deps.onOpenProfile` is set — check whether it can be cleanly removed along with unused `.sb-profile-*` CSS.
   - **`ProfilePopup` edge cases:** test rapid double-taps, opening another player's profile from inside Garden/Diary/News/Friends/Chat, closing via `X` / `Escape` / backdrop (on desktop/tablet), tapping `MY GARDEN` / `VISIT` / `CHAT` / `FRIENDS` / `DIARY` / `SETTING` / `GIFT` / `Worn items` / `Block` / `Favorite` / `Pin` / `Report` / `Remove` / Circle bar, birthday theme (`isBirthday: true`), missing/broken `badgeIcon`, `AvatarEngine` & `requestAnimationFrame` cleanup (zero leaked rAF loops or listeners), and `aria-modal`/inert focus trapping when stacked over `#sb-screens`.
   - **`dressupView.ts` & `roomView.ts`:** check `closet-btn-reset` (does it restore `itemDyes` too or only `equippedCodes`?), check `Closet` top-right `Shop` / `Colorant` buttons vs `Closet.plist`, check `RoomEdit` drawer collapse/expand and drag-placement hitbox on touchscreens, check `sb-studio-back` is hidden during Avatar Creation (`mode === 'create'`).
   - **CSS audit (`web/src/styles.css`):** audit the large additions (~2,200 lines) for duplicate rules, `!important` usage, media-query cascade ordering (`max-width: 860px` vs `max-width: 600px` vs base rules), dark-on-dark or light-on-light contrast, horizontal overflow (`scrollWidth > clientWidth`) on `360×800` and `390×844`, safe-area inset handling (`--safe-t`, `--safe-b`, `--kb-inset`), and **zero regressions on Tablet (`768×1024`) and Desktop (`1440×900`)** (including `ProfilePopup` centered card, `#sb-dock`, `#sb-hud-top`, Garden/Room/Square/Studio/Chat split layouts).
   - **Tests & Gate:** add Vitest coverage for any bugs found or edge cases uncovered; run `scripts/gate.ps1` (`check-repo`, Go `-race` & Linux build, `tsc`, `vitest`, `vite build`).

**Owner's rules, do not regress:**
- MENU, SHOP and Event show exactly what Cherry serves. Rely on Cherry wherever possible, and say so when it lacks something.
- Brand name is configurable ("LINE REPLAY" in the lab); no "Cherry" in the UI, except as the name of the mascot. The original's type (Roboto; AGENTS), its sounds and its wording.
- **Never open the reference screenshots and recordings** in the archives (`*-references-*`, `*-recordings-*`; AGENTS, "Line PLAY archives"). Work strictly from `.plist` layout files, `UIImage_hd`, and `libgame.so` (copied `.i64` only).
- Omitted on purpose: VIP, Charge, Notices, LINE Official Account, "Cherry's Special Lesson", "Cherry's Tips", Story and Select in the shop, "Visit Gardens", the "My Garden" title.
- Order NEWS, then QUEST. Tapped things open after 0.5 s with the loading ring. A tap on the gramophone does nothing.
- Tablets (`> 600px`) and desktops keep today's dock layout; phones (`<= 600px`) use the 1:1 phone layout with no bottom tab bar. Landscape phones (`> 600px`) currently keep the dock layout (ask owner if changing).
- Commit and push only when asked. Production is off limits, and its addresses never enter the repo.
- Work directly without subagents unless the owner says otherwise.

**State:** all lab daemons (`lab.ps1`, `bridge.ps1`, `bridge-wifi.ps1`) stopped cleanly; zero temp `.i64` files left in `%TEMP%\opencode\strawberry\ida\`; gate green (`check-repo OK`, Go `-race`, Linux static build, `tsc --noEmit`, 81/81 Vitest tests, Vite build `139.54 kB` JS + `19.97 kB` CSS gzipped).

**Lab:** nothing is running. In `%TEMP%\opencode\strawberry\`, each in its own background shell: `pwsh -NoProfile -File lab.ps1` (Cherry), then `bridge.ps1` (page at `127.0.0.1:18088`). `bridge-wifi.ps1 -Address <this computer's Wi-Fi address>` serves the owner's iPhone only when they ask to test on phone (close it before ending). `npm run build` in `web/` updates the served bundle immediately; for Go changes stop the bridges and rebuild `strawberry.exe`.
- Players: `strawberry` = Berry 10, `peach` = Peach 11, `mint` = Mint 12. One login per account: signing in elsewhere logs the browser out (use `mint` in Charlotte whenever the owner might be signed into `strawberry`).
- `node layout.mjs bucket/static/ui/<File>.plist` prints a layout as names, anchors, positions and pictures.
- `charlotte_viewport` prints very long output. For phone/tablet checks, navigate to `http://127.0.0.1:18088/api/bootstrap` and mount a same-origin `<iframe id="ph" src="/" style="width:390px;height:844px;border:0">`.

**Not tested yet:** any sound by ear since the tap effects, the Circle's loading page live, search in the Face, Pets, Sets, Gifts and Colorant shops, the one-minute phone lock after its fix, Android and iPad physical devices, a real `.apk`/`.ipa` in the same room, Discord sign-in, load.

### HANDOFF ACCEPTED — 2026-12-28

- **Verified:** all of `.agents/` read; `main` = `origin/main`, clean at `6814c81`; artifacts ignored; gate green before any change. Cherry has uncommitted work of its own agent and was left alone; Raspberry clean.
- **Review of `0cd883a..6814c81` done, fixes in `0057195`.** Seen in a real browser at 390×844, 360×800, 768×1024 and 1440×900 with Berry and Peach, and a new account for Avatar Creation.

**Wrong in the commit, fixed `[V]`:**
- Profile popup: the avatar turned the wrong way round; the Circle bar opened the viewer's own Circle instead of the player's; Esc on a message box closed the popup too; a double tap sent two requests; the page behind kept the keyboard focus; opening a profile from the Diary, News or a Circle closed those screens (and left the Circle); a friends-only player's Diary opened for strangers. Name and avatar now hang on the middle of the screen as in the layout file.
- Room editor: the RESET picture left the editor and threw the changes away. It now resets; BACK (CANCEL pill on wide screens) leaves and asks first when something changed.
- Chat: the message field was 14 px, which makes iPhones zoom in on every tap. FRIENDS showed the last open thread instead of the list. The phone's back button also stood on desktops; on tablets the profile picture covered it.
- Garden on tablets and desktops: the EVENTS balloon lay over NEWS and QUEST.
- Footprints List: a second white card around the original's frame; rebuilt at 320 × 480 pt with the visitors' pictures.
- Settings switches a third of their size; "Take profile picture" cut off; SAVE and BUY stretched instead of nine-sliced; chat header icons too small; brown tab bars in Gifts and Atelier; spin board narrower than the screen; dark text on dark in Avatar Creation; My Room's menu sheet still open after a shop closed.
- Avatar Code never showed: the profile reply has none. It comes from `GET /v4/recommend/code`.
- Removed: the old profile modal of `socialView.ts` with its styles (about 250 lines).

**Second part, 2026-12-28, `[V]` in the lab (`91123fe`):**
- **Workshop** (`CraftHomeList`, `CraftMaterialProductList`, `CraftMaterial`), **Bag** (`CraftBagList`), **Gacha** (`GachaShopMain`, `GachaShopNew_collection` with the machine's Item List, `GachaShopNew_popup` with "again") and **Edit Garden** (`Garden_Skin_Edit`) are the original's pages now, not themed lists. Edit Garden is a drawer over the live Garden and shows a part as soon as it is picked; the server alone knows a landscape's map, so a landscape shows after SAVE.
- **Style Magazine** (`ui/screens/magazine.ts`): own and others' styles, their items, registration from the Closet's stylings. It is the fifth tab of the profile popup.
- **"Invite to Circle" bar** in the profile of a player without a Circle, for leaders and vice-leaders. Cherry lets only friends be invited.
- Played through: gacha 1x, 10x and again, both wheels, Interior, Pets, Sets, Remodel, Colorant Base and Gifts purchases, a craft, a solo Boss Raid from the waiting room to the results.

**Third part, 2026-12-28, `[V]` in the lab, `7c690b7`:**
- Rows and pages of the original: Mailbox (one gift to a page), News, Butler book and hire shop with its stage, Circle page, member and search rows, Diary entries edge to edge with the four-button bar, Today's Best with its two views, and the shop tile (`InteriorShopCell`) in every shop.
- Workshop: MATERIAL opens the material theme named by the server, WARDROBE the Closet (`NaCraftItemPageSelect::CButtonHandler` 0x21a4b38; scene 3/307 as the Closet is `[I]`).
- Avatar Birthday seen with a real reply (a lab avatar made a year older in the database): the cake button in the left slot, the birthday profile, its page from `birth_avatar.plist`, the gift claimed. Found there: the gacha ignored the birthday's lower price; it shows and pays it now.

- Login picture (`login_new_loading_default.png`, 640 × 1320, the 10.1.0 app's own; the owner keeps it): wide windows show it at its own height with its sky and meadow colours at the sides, no longer stretched. The START button no longer shares a class with the login popups' button.

**Fourth part, 2026-12-28, `[V]` in the lab with two players, not committed:**
- **Butler** (`ui/screens/butler.ts`): Chat (tap the butler in the own Garden, or Chat on its Book card), talk, special orders with the material picker and the reward letter, Memories. The Book no longer shows butlers without a contract as hired: they have Hire.
- **Square invitations** (`ui/invite.ts`, shared with the Boss Raid): INVITE under the member list; News keeps an invitation with a GO button.
- **LINE Stadium ball** (`world/ball.ts`, `SquareRenderer`): tap it, run, kick; the same flight for everyone, goal effect and cheer. The goal was seen with a made-up server message, not a played goal.
- **Riding Pet Race and Ride Exchange** (`net/race.ts`, `ui/race.ts`, `ui/screens/ride.ts`). **The way in is a button of the Ride Exchange** (the "P" sign in LINE City): Cherry took the race's own bubble off the pole on purpose (owner, 2026-11-28) and still sends the pole; if it ever sends event 4 again, that sign opens the race too.
- **Avatar Pic** (`ui/screens/avatarPic.ts`, `Diary2Comic.plist`): the own avatar in one of 119 sceneries and 30 poses, for a Diary entry or straight into the Diary after a Closet save ("Share to Diary"). All 119 sceneries were drawn once.
- Hearts: a tap on the own Heart count lists who sent some, with one to send back.
- **Load, `[V]`** (`%TEMP%\opencode\strawberry\load\go.ps1`, 150 browser players walking in four Squares, everything on one PC): bridge at most 92 MB and about 12% of one core. With Cherry's Discord-mode limits 67 of 150 were refused at first, since Cherry saw one address; the bridge now calls from 64 loopback addresses (`internal/bridge/upstream.go`, CONTRACT §2) and all 150 got in.

**iPhone round (owner's test of `4c4cc9a`), 2026-12-28, `[V]` in the lab; the owner's retest is open:**
- **Scene changes as in the binary:** leaves only at sign-in and on visits, a curtain out of My Room, otherwise the old page stays under the loading ring (`transition.ts` move `wait`; REFERENCE "Scene changes").
- **Sound after the lock screen or another app:** `SoundEngine.wake()` resumes it, and when the context stays quiet the next tap makes a new one. Tested with a context that refuses to resume; not on a real iPhone.
- **Faces, tools, balloons and clip sounds** from the `.avc` file beside each clip (`avatar/avc.ts`): avatars blink, emotes have their faces and balloons, the fishing pole needs no table any more. Operators' `-avatar-data-dir` must hold the `.avc` files too.
- **Kick:** the wind-up (`w_pass_r`, `w_shoot_r`) is followed by the swing (`w_pass`, `w_shoot`); the ball leaves at the end of the wind-up and keeps the turn it comes to rest with.
- **Ore and tree in the Garden:** crystals and lights show while they can be gathered; gathering is the original's game with camera, hammer or wand, gauges and prize page (`world/gatherGame.ts`). Taps, gauges, camera and prize page keep the binary's own times.
- **Chat of Squares, Room Parties and Circle rooms** (`ui/chatBar.ts`): strip, yellow keys, field, 24 emote pictures (`/arts_chatting_<ver>/action_hd/`, served by Cherry). Members page and small player card of the Square.
- **1:1 with the owner's screenshots:** Square list, CHAT list, Diary header in its skin's colours, Guestbook. MENU's profile picture was wider than its ring.
- **Pet race is hidden** (owner: until the right Square is found): the Ride Exchange has no button for it. It still opens from an NPC `0x3010035` with event 4.

**After `0e488e7`, 2026-12-28, `[V]` in the lab:**
- **Gathering with the binary's own numbers** instead of estimates: a gem stands 0.31 s after its blow and the next one counts from then on; a bar of the tree takes (width + height) x 10 of its box; the prize shows 2 s after the win (`gatherGame.ts`, with tests).
- **Garden fishing is the original's game** (`PondGame`): the line goes out by itself, 2 to 4.5 s later a fish bites, 3 s to touch. The hidden button and a tap on empty water go to the closest fish.
- **Fishing line** from the pole's end to the float, in the Garden and in Squares.
- **Chairs** can be sat on in Squares, Circle rooms and My Room; only the player sees it, as in the original.
- **Change Diary Design** in the Diary's settings: the 12 designs Cherry lists.
- **Pets `[V]`:** they run the original's behaviour trees at its pace, everywhere; two browsers in one Room Party saw the same pet do the same. Riding by tapping one's own pet, in Squares and parties. The Minipet Book has the original's cards and the switch for the Main Pet, which Strawberry lacked. Fixed: following pets never appeared in Gardens with real accounts (the request lacked the avatar). Also there: calling, petting and adopting pets in My Room, Details with the memo, the Gift Collection, hearts for anybody's pet.
- **Names and badges `[V]`:** 1:1 in Squares, Circle rooms and Room Parties, none in Gardens and private rooms; the badge also in Friends, Chat, News, Circle members and the small profile cards.
- **Circle `[V]`:** the leader changes emblem, introduction, interests and invite restriction; search by type.
- **Load `[V]` 2026-12-28:** one bridge with 400 gateway sockets: 71 kB each, 4,000 frames a second = 22 % of one core. The device keeps at most 4,000 asset files.

**Discord sign-in for the public, 2026-12-28, `[V]` against unmodified Cherry with a fake Discord, `76f4ee6`:** no Cherry code change, only its existing `auth.discord.redirect` setting (steps and costs in CONTRACT §2). Open: a try with the real Discord, on a phone with the Discord app installed, before the live setting changes.

**Still open:** no real iPhone, Android or iPad; landscape phones keep the dock. Not possible with Cherry as it is: pets beside the avatar in the profile (`petProfiles` is always empty), the Workshop shop (POWDER, an empty shop), recycling of Garden parts (no request for it). To test birthdays again: `accounts.data_hash` is `sha256(guest_code_hash + "\n" + data)`.

---

## Archived Handoff Pair — 2026-12-29 (tickets, Room Deco, Face Shop, What's NEW)

### HANDOFF INITIATED — 2026-12-29 (live and quiet: wait for the owner)

**Resume here.**
1. Read `.agents/{AGENTS,PLAN,CONTRACT}.md`; [REFERENCE.md](REFERENCE.md) by subject when you need it.
2. Verify Git: `main` = `origin/main`, clean; `git check-ignore -v .opencode/line-play-artifacts`. Cherry and Raspberry are read-only; Cherry's worktree may hold uncommitted work of its own agent.
3. Append **HANDOFF ACCEPTED** below, then ask the owner what is next.

**Where things stand.**
- **Live since 2026-12-28**, on the owner's VPS beside Cherry, for real players. The running build is `0a9f1c5` (since 2026-12-29 05:15). Where it runs, how it is updated and how it is taken away is in the agent's private memory (`production-deployment`), never in this repository.
- The gate is green: Go race tests, 129 Vitest tests.
- Nothing runs in the lab, and no IDA copy is left.

**Waiting for an answer from outside:**
- The player who reported wings, a cut-off crescent moon and decorations floating outside the Garden: fixed in `0a1f6ec`, `57bfba6`; not confirmed yet. The decorations are their weather item, drawn whole as in the original, over the ribbon wallpaper of their Mood item, which Strawberry had not drawn before.
- A browser player and an app player in one Square, Garden or Room Party: never watched by us. Both speak the same protocol to the same Cherry; a high five between the two would settle it.

**Not tested:**
- The high five's QUEST COMPLETE at 20, the owner's or butler's company at the pond and the tree, and the owner's reaction to petting and Footprints (their logic is covered by `npcBrain.test.ts`; mining, idling, furniture and greetings were watched).
- Android, iPad, Mac, Firefox and Edge on real devices; landscape phones, which get the wide layout.
- Search in the Pets, Sets, Gifts and Colorant shops; the Circle's loading page live; coming back after a one-minute phone lock on a real iPhone.

**Seen on the way, not asked for. Offer, do not just do:**
- `npm audit` names three packages of the test runner (`vitest`, `tinypool`); nothing of them reaches players. A newer Vitest fixes it.
- `web/public/manifest.webmanifest` says "Strawberry" whatever `brand.name` is, and has no icon ("Add to Home Screen" on Android).
- GitHub: no CI workflow runs the gate, private vulnerability reporting is off, and the README has no logo (Cherry's and Raspberry's have one).
- While Cherry is away, the answer of `/api/bootstrap` (`detail`) tells the browser the address Strawberry tried. A fixed text would do.
- `go.mod` calls the WebSocket module "indirect" though it is used directly (`go mod tidy`).
- The parade and firework music of Squares is not played.

**Deploying (only when the owner asks).**
1. Commit and push first (ask; approval counts for one round).
2. Run the update script on the server with the commit's number, detached, with its output in a log file. The server fetches the public `main`, builds that commit as a user without rights and at low priority, and swaps it in. Settings, art and the preview picture stay on the server; the version before stays, too, and comes back by itself when the new one does not answer. No package, nothing for the owner to copy.
3. Check from outside: page, script, `/api/health`, the preview picture.
4. Only Strawberry restarts, for about a second. Never change or restart Cherry.

**Lab.** In `%TEMP%\opencode\strawberry\`, each in its own background shell: `pwsh -NoProfile -File lab.ps1` (Cherry), then `bridge.ps1` (page at `127.0.0.1:18088`). `npm --prefix web run build` updates the page at once; for Go changes stop the bridge and rebuild `strawberry.exe` there. `bridge-wifi.ps1 -Address <Wi-Fi address>` is for the owner's phone, only when they ask.
- Players: `strawberry` = Berry 10, `peach` = Peach 11, `mint` = Mint 12. One login per account.
- `tools\README.txt` there: two scripted browsers side by side, scenes without a server, screenshots. A high five counts once a day for each pair (06:00 JST).
- `node layout.mjs bucket/static/ui/<File>.plist` prints a layout as names, anchors, positions and pictures.
- Port 8080, Strawberry's default, is taken on the development computer. Stop only what you started.

### HANDOFF ACCEPTED — 2026-12-29

Verified: `main` = `cabc043`, clean; artifacts ignored; Cherry and Raspberry untouched. The owner allowed read-only queries to Cherry's live logs and database for this session.

**Built from two players' reports and the owner's, `[V]` in the lab (phone 390 x 844 with touch, desktop with a mouse); live since 2026-12-29:**
- **Face Shop tickets** (`ui/faceTickets.ts`). The web client never showed or sold them, so BUY ended in "An error has occurred" for everybody without one: 1,189 refused and 67 accepted purchases on the live site in nine hours, 92 of 98 players without a ticket.
- **Room Deco 1:1** (`world/roomEdit.ts`, `RoomRenderer`, `ui/roomView.ts`): a finger on a thing moves the thing, not the room; ring of buttons, coloured cells, things on tables (`superpose`), the original's drawer, slots and SHOP button. Before, a table moved on the web lost what stood on it; no live room was harmed (checked 2026-12-29).
- **Floors** came from the wrong folder (`arts_item_interior_` for `arts_item_tile_`), so no room on the web ever showed its own.
- **What's NEW** (`ui/screens/news.ts`): the feed first, the bell for the notifications, every row leads somewhere, a Heart can go back, stickers on entries, red dots are put out.

**The owner wants the original's behaviour (2026-12-29): ask BEFORE deviating, never decide it alone.** Room Deco (select first, then drag; every way out through the slots), the bell list, the Face Shop with its three steps (`ui/faceShop.ts`) and the ticket shop follow it. Left out with the owner's word: Select (the Select Shop) and Story World in Room Deco's SHOP, for Cherry has no data for them. The Face Shop opens on its Sets tab as in the app, which is empty while Cherry lists no sets; buying a set is not built.

**Not tested:** a real phone; sounds by ear; an app player looking at a room with things stacked on the web; the friend request button in the bell list; hot posts and shared entries in the feed.

---

## PLAN.md as of 2026-12-29 (state, gaps and phases 0 to 5)

Moved here when PLAN.md was shortened. Verbatim, one heading level lower. Where it differs from today's files, those are right: it still names a WebGL2 renderer and a Service Worker, which were never kept.

### State of the Client (2026-12-28)

**Done `[V]` (browser against the lab, phone 390×844, tablet 768×1024, desktop 1440×900):**
- Walking at the native 250 px/s, four facings with back art, native avatar scale and zoom (`world/iso.ts`, shared `world/isoView.ts`). Map packs now load at all: the inflate stream used to deadlock.
- Back hair and the far arm follow the head and chest (`avatar/avb.ts`), a user-reported bug.
- Pets and mounted ride pets from their own skeletons (`world/pets.ts`) in Squares and Room Parties.
- UI rebuilt on `UIImage_hd` art and original strings; no emoji left. Skin tone 0 is no longer shown as tone 1 in the worlds.
- MENU board and SHOP (`ui/screens/`): Profile, Diary (photo posts, likes, comments, guestbook), Friends, Chat, Gacha, Closet, Bag, Atelier, Edit Garden, Square, Butler (hire, auto-collect, chief standing in the Garden), Circle, Today's Best, Settings; shops Fashion (try-on), Face, Interior, Pets, Sets, Remodel, Gifts, Color Shop, Colorant Base Items. Mailbox opens from the Garden mailbox, News from the Home top bar.
- Bridge: a late kick or 404 no longer ends a newer login; sign-ins and bootstrap are rate limited per browser IP; idle sessions are pruned; gzipped avatar-creation replies are read; no hard-coded sound version.

**Second batch, 2026-12-28, done `[V]` with Berry and Peach in the lab:**
- Quests (`net/quests.ts`, `ui/screens/quest.ts`): Tasks, Requests (accept, decline, claim, invite a neighbour, paid refresh), Episode. Opens from the QUEST button on Home, as in `HomeNew.plist`.
- Attendance: the server's own skin; opens by itself on the first visit of a day and from "Today's Gift Log" in the quest list.
- Lucky Spin and Jackpot Spin (`ui/screens/spin.ts`), free daily play, Gem and Cash wheels, odds in the Item List.
- Lounge Chat (`ui/screens/lounge.ts`), Circle room with points, missions, skins, upgrade, roles and invites (`net/circleRoom.ts`, `ui/screens/circleRoom.ts`), Treasure World with all ten square types, quests, missions, ranking and rewards (`net/treasure.ts`, `ui/screens/treasure.ts`). Circle and Treasure World share `net/gateway.ts` (`AgentLink`).
- Butler skins and Voice Collection (`ui/screens/garden.ts`, `net/zip.ts`).
- Fixed on the way: map packs of versions 2014-02-07, 2016-11-25 and 2017-07-28 were refused, so older Squares and all Circle rooms had no map; a Garden request sent while the Garden reloaded was dropped by the server and timed out.
- Not reached in the lab: a finished Circle point step or mission claim, the season-end screen of Treasure World, the broken-link resume of a Circle room, a full exchange square's Gem reset.

**Third batch, 2026-12-28, done `[V]` in the lab:**
- Logins survive a bridge restart with `sessions.file` set (`internal/bridge/session_file.go`): each entry is AES-256-GCM sealed with a key made from the browser's `SB_SID` cookie; `uniqueCode` and `accessToken` are never written. Saved within 5 s of a change and at shutdown. The cookie now lasts a day from the last visit. Without the option, sessions stay in memory only.
- One tab per login: the newest takes the chat session, the older one stops its rooms and offers "Use here" (bridge message `taken`).
- Garden, room and Square connect again after a lost connection; the studio keeps its unsaved outfit.
- Square fishing on Treasure Island (`net/fishing.ts`, `ui/fishing.ts`, `ui/screens/fishing.ts`): cast, bite, result, paid second try at a lost rare fish, fish book, bait shop; others see the angler. The pole and the float play the original `.aniproj` files (`avatar/effects.ts`).
- Fixed: a one-frame picture in an `.aniproj` vanished between whole frames (also in item effects).
- Limits: the server never tells which bait is in use, so "IN USE" shows only right after choosing it. The float's place in the water is `[I]`. Someone who enters the Square later sees an angler standing: Cherry sends the state only at the cast.

**Fourth batch, 2026-12-28, done `[V]` in the lab with two players:** Boss Raid on Treasure Island (`net/boss.ts`, `ui/bossRaid.ts`): BOSS! sign, waiting room with ready, stickers, removing a member and inviting friends (accepted from any page), the battle, its result pages, the Boss Fish book page. Space or Enter presses at the float.
- The daily tries, the boss and the rewards are Cherry's. Entering the waiting room already costs a try.
- Not built: the combo counter (Cherry sends `ComboApproxMs` 0, with which the original never counts past 1), the souvenir photo, changing the pole in the waiting room. The refill of tries for Gems is written but untested: Cherry's `reset_gems` is 0.
- Square invitations (`FIR`) can be accepted and sent.

**Fifth batch, 2026-12-28, done `[V]` in the lab:**
- MENU, SHOP and Event come from Cherry; so do the Garden event buttons (`home/integrated/info`), the login popups (`popup/isExists`, `popup/list`), the creation categories and the content versions in download addresses (`net/versions.ts`).
- First-launch tutorial, Cherry's closet (`ui/intro.ts`), for an account without an avatar; once per browser tab until the avatar exists.
- Animated items (`.aniproj` of furniture, Garden parts and map props) in Garden, Square and rooms.
- A scene whose connection falls (locked phone) enters again by itself (`recoverScene` in `main.ts`); a Square takes the server's reserved place back (cr3).
- Leaving the Square page leaves the Square, so others no longer see the avatar; opening the page again goes back to it.
- `user-verified` on an iPhone over Wi-Fi (Safari): sound, screen edges, typing above the keyboard, touch, coming back after a lock (the Garden error found there is fixed; the fix itself is not yet checked on the phone).

**Sixth batch, 2026-12-28, done `[V]` in the lab:**
- Safety: report a player from a profile, chat, Lounge, Square, Room Party, Diary entry, comment, guestbook entry or reply (`net/safety.ts`, `ui/report.ts`); block, unblock and the Blocked list.
- Diary: share an entry, delete comments, answer and delete guestbook messages. Friends: My Pins, official accounts (when Cherry lists some).
- Profile: name, Status Message, badge and Diary profile (`ui/screens/profile.ts`); Worn items with purchase; Wish List (only items on sale can be added).
- Recycle (Closet > Recycle, `ui/screens/sell.ts`), Minipet Book (Shop > Pets), Delete Avatar (Settings), Boss Coin exchange on Treasure Island. Avatar Birthday gift: built, not tested (no lab avatar is a year old).
- The bridge pings browsers every 15 s (`ws_watch.go`): a phone that vanished leaves its room within half a minute. A Room Party is joined again after a lost connection.

**Diary header (after `cbbc4e4`) `[V]`:** picture, title, introduction, "Posts / Total / Today", the four tabs (list, photos, guestbook, profile) and Diary Intro Settings. Diary skins other than the default are not drawn yet.

**Profile pictures `[V]` (owner's decision 2026-12-28: done in Strawberry, not in Cherry):** `/api/profile/picture` (`internal/bridge/profile_picture.go`). The browser names only the background; the bridge makes both pictures from Cherry's drawing. Offered after a Closet save and in Edit Profile. Room thumbnails are not uploaded.

**Shops `[V]`:** search over all tabs of the Interior, Pets, Sets, Gifts, Colorant Base, Fashion and Face shops, and names on hover. Most rows come without a name, so the bridge looks them up and keeps them an hour for all players (`/api/item-names`). The Face Shop no longer stops at 60 parts.

**Garden and Squares `[V]`:** no bubbles over NPCs; the figure itself is tapped and the mouse pointer turns into a hand over it. Fishing shop and coin office on Treasure Island keep their sign: they have no figure on the map. Bench, Circle sign, workshop, event balloons, bell and Warp Hole work. The gramophone only sets the Garden's music; a tap does nothing, as in the original. The Square Code is the key button beside GO.

**Scene changes `[V]` (after `b0c329e`):** `web/src/ui/transition.ts`: leaves over a Garden (sign or bell), clouds over a room, the Square's loading page; the Circle's page is built but not seen live. Needs `animation/cloudts*`, `animation/disneysq_loading*` and two UI pictures from the server; without them the scene changes at once.

**Garden `[V]`:** fish in the pond; the profile picture carries the footprint count; no own title, avatar name or "Visit Gardens" (friends' Gardens open from their profile, a random one through the Warp Hole).

**Taps `[V]` (sounds not checked by ear):** a hand taps the ground where the avatar will go; over a thing it walks to, a "!" bounces until it arrives. The yellow gem (Garden and Squares), house, room door, Circle sign, bell and mailbox open their screen while the avatar still walks; nothing has to load here, so it waits 0.5 s (owner's choice) with the original's loading ring. The gem sparkles; both doors open with their sound; the room's door leads to the Garden of the room's owner. The footprint pad lies under avatars. Needs `animation/move_arrow*` and `animation/world_potal*` from the server.

**1:1 Phone Layout (`<= 600px`) `[V]` (2026-12-28):**
- Single phone breakpoint `(max-width: 600px)` (`PHONE_QUERY` in `ui/dom.ts` + `styles.css`, `--pt: min(100vw / 320, 100dvh / 480)`); `#sb-dock` and the web HUD pills (SOUND, Logout — both live in MENU > Settings) are hidden on phones, while small tablets (`768×1024`) and desktops (`1440×900`) keep the dock layout intact. Landscape phones (`> 600px`) currently keep the wide layout.
- **Garden (`HomeNew.plist` + `CommonMoneySpot_380.plist`):** `BTN_PROFILE_AREA` flush upper-left, `NEWS` then `QUEST` flush top immediately left of `CommonMoneySpot_380` (`Cash | Gems`, dynamically positioned per `NaMoneySpotManager::ResetPosMoneySpotGroup` 0x20dd138 `[S]`), `BTN_MORE` (`homenew_btn_menu.png`) flush lower-right with unread red dot, `home_icon` event buttons in right slots `L_BTN_POS_R01`..`R04` and `avatarBirthday` in left slot `L_BTN_POS_01` (`[S]` `ShowEventAniButton` 0x1f862ec). Visiting another Garden uses `CommonHomeRoomTop` (`BTN_BACK` upper-left + `QUEST` + `CommonMoneySpot_380`).
- **MENU (`HomeNew_Menu.plist` + `HomeNew_MenuList_cell.plist`):** full-screen board filling 320 pt width, visible `storygacha_btn_close.png` at upper-right, circular framed player Profile cell, top/foot fade masks, and `homenew_menu_icon_new.png` red badges on Chat (`CHAT`), Friends (`NFRD+IFRD`), and Closet (`CSET+FACE`) (`[S]` `NaHomeMoreViewCell::UpdateBadge` 0x172ff38).
- **My Room (`CommonHomeRoomTop`, `MyroomMenu`, `MyroomMenu_floor`, `Room_party_main_top`, `RoomEdit`):** `BTN_BACK` upper-left, `QUEST` + `CommonMoneySpot_380` upper-right (or `QUEST` + `BTN_SETTING` gear menu in Room Party), stacked `1F`/`2F` floor switcher lower-left, yellow menu button lower-right opening the authentic 1:1 slide-up sheet (4-cell top bar for own/friend room + 3-column illustrated shop grid omitting Story + Visit button).
- **Squares (`WorldMain.plist` + `WorldThemePopup.plist`):** `BTN_BACK` upper-left (plus compact `N/20` roster pill), `BTN_BOSS` center top, `BTN_COLLECT` (Fish Book on Treasure Island) + `BTN_QUEST` upper-right; Square Picker has `BTN_HOME` (`common_top_home_01.png`) on the left to return to Garden and `BTN_CLOSE` on the right when switching from inside a Square.
- **Profile Popup (`Profile_popup_main.plist`, `[S]` `NaProfilePopup` 0x2282a70, `ui/profilePopup.ts`):** tapping `BTN_PROFILE_AREA` (upper-left Garden profile), MENU Profile cell, or any player opens the 1:1 full-screen `Profile_popup_main` overlay right over the active scene without leaving Garden/Room/Square/Chat. Renders `profile_popup_bg.png` gradient (or birthday theme), `TOP_BAR` (`STATE` online/offline badge for others + `BTN_CLOSE`), live full-body rotatable `AvatarEngine` (`scale = 0.6 * pt`), animated `09_profile_heart_give_r` floating heart button for others, worn badge + Name, intro, exact `ADDINFO` stats row (Hearts, Friends, planet Element + Workshop `Lv.`, Footprints), middle pills (`Favorite`, `Block`, `Worn items` for others), GMT+9 `Avatar Birthday YYYY.M.D`, white `75.5pt` bottom action bar (`MY GARDEN` / `FRIENDS` / `DIARY` / `SETTING` for self; `VISIT` / `CHAT|ACCEPT|ADD` / `DIARY` / `GIFT` for others), and cyan Circle bar (`40.5pt`) when in a Circle. Own `Avatar Code`, `Worn items`, and `Wish List` remain accessible via `SETTING` (`editProfile`).
- **All routes & screens 1:1 themed from their `.plist` files (`[S]`/`[V]`):**
  - **Login (`LoginHome_0.plist`):** full-screen `login_new_loading_default.png` splash over `#13de47` green + bottom auth card.
  - **Footprints Visitors (`HomeNew_VisiterPopup.plist` + `_cell.plist`):** framed popup (`homenew_visiterpopup_bg.png` / `_title.png` / `_btn_close.png`), `59pt` visitor cells w/ heart & `homenew_visiterpopup_btn_visit01.png` Visit button, `homenew_visiterpopup_err_cherry.png` empty state.
  - **Chat & Friends (`chatting.plist`, `friends280_friends.plist`, `AvatarChatRoom.plist`, `Left/RightAvatarChatBubbleCell.plist`):** `#00bce2` cyan `50pt` header (`chat_btn_friendslist.png` right), crisp white sub-tabs, `chatting_list_no_contents.png` empty art; 1:1 Chat Room uses `#00bce2` `46pt` header (`chatting_btn_back.png`, `chatting_btn_setting.png` dropdown), `chatting_bg.png` wallpaper, white left & `#58cdf1` aqua right speech bubbles, and `#5685e4` Send button.
  - **Closet / Studio (`Closet.plist`) & Room Edit (`RoomEdit.plist`):** `closet_menutab_bg/on.png` mode tabs, `common_bg_category_menu.png` category bar, `60pt` bottom bar (`common_btn_recycle.png`, `common_btn_big_red_shop.png` `SAVE`/`BUY`, `common_btn_reset.png`); Room Edit has `#213348` navy category strip and collapsible drawer (`myroom_btn_inventory_open/close.png`).
  - **All `ScreenHost` routes:** **Diary** (`Diary2common_top.plist` white header + `#00d095` mint hero + `#e5e5e5` feed), **Today's Best** (`#ff6593` pink), **News & Events** (`whatsnew_title_bg.png` + `news_img_girl_no.png`), **Mailbox & SHOP & Gift Shop** (`#ff4f4b` coral + `gift_img_nomsg.png`), **Settings / Edit Profile / Profile Picture** (`#00bce2` cyan + `#f1f1f0` grouped white cells + `setting_btn_{on,off}.png` switches), **Worn Items & Wish List** (`gachashop_new_collection_title_bg.png` white header + `#d7dadd` grid), **Interior/Sets/Pets/Remodel/Base/Recycle** (`#213348` navy), **Gacha**, **Atelier**, **Bag** and **Edit Garden** (their own pages, see the review above), **Butler / Skins / Voice** (`butler_bg_top.png` damask + `#f8f6f3` parchment), **Circle & Circle Room** (`#00bbe2` cyan + phone `BTN_BACK`), **Lounge Chat** (`#ff7a21` orange + `#fbf9e5` tabs; live room `#00bce2` cyan + `chatting_bg_theme.png`), plus already-1:1 **Quests** (`CommonQuestList.plist`), **Attendance**, **Lucky/Jackpot Spin**, **Fish Book / Bait Shop**, **Boss Raid**, and **Treasure World** (`MarbleMain.plist`).
- Verified `[V]` in Charlotte at `390×844` (iPhone), `360×800` (small Android — exact `scrollWidth: 360`), `768×1024` (small tablet — dock preserved), and `1440×900` (desktop — dock preserved); gate green (81 Vitest tests, Go `-race`, Linux build).

**Next:** user review on real iPhone / Android / iPad (including whether landscape phones should keep the dock or switch to phone layout), plus any remaining secondary phone screens (Diary/Atelier/Circle polish) and Phase 6 hardening.

**Not done:** nothing the owner asked for; the parity gaps are below.

**What Cherry offers and this client does not use yet:** nothing known. 1:1 chat is text only, as in the original (owner, 2026-12-28): photos and stickers there are not a gap. Empty in Cherry today, so nothing to show: story gacha, gacha banners and bonus, more than one gacha, friend invitation link and missions, GM list, Fashionista contests, Circle achievements.

**User decisions 2026-12-28:** goal is feature parity with the official clients. **MENU, SHOP and Event show exactly what Cherry serves** (`GET /v4/home/list/ext/…`, `/v4/home/sublist/shop/…`, `/v4/noti/event/…`): cells, order, names and pictures. Never add, drop or rename a cell in Strawberry; change Cherry's list instead. Only the Profile cell is the client's own, as in the original. A link without a screen here answers "Coming soon."

**Parity gaps, next in order:**
1. Event (MENU) is built and reads `GET /v4/noti/event/en/10.1.0.0/Android.nhn`; Cherry still answers an empty list and the user will populate it. Row keys used: `title`, `description`, `image`, `eventPeriodTxt`, `linkType` (`goSomewhere(<name>)`, mapped in `ui/screens/menu.ts` `linkTarget`; unknown names show but do not open).
2. (done) Butler memories, talk and special orders.
3. Lounge Chat and Circle stickers: no archive holds the `ls_<set>_<n>` art, so both chats are text only and a received sticker reads "Sticker".
4. Circle: notices, achievements and buffs (Cherry answers them empty).
5. (done) Everything about pets.
6. (done) Square race and soccer, selling items back, profile picture and profile editing.
7. Not tested: a real iPhone/Safari, a real `.apk`/`.ipa` in the same room, Discord sign-in.

---

### Prioritized Playability Roadmap

Goal: Seamless real-time interaction and 100% shared progression with `.apk` / `.ipa` players on Cherry, prioritizing playable features with 1:1 binary reconstruction wherever possible and minimal VPS strain.

#### Phase 0 — Foundation, Gate & Thin Go Bridge (`cmd/strawberry`) — COMPLETE `[V]` (2026-12-28)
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

#### Phase 1 — 1:1 Avatar Engine & Dress Up (Closet, Creation, Face, Dye) — COMPLETE `[V]` (2026-12-28)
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

#### Phase 2 — 1:1 DMs & Social Presence (`:10123` LO Channel) — COMPLETE `[V]` (2026-12-28)
- **Go Bridge (`internal/bridge/ws_session.go`, `social_heart.go`, `bridge_test.go`):**
  - Exact `:10123` AvatarChat binary framing (`op=0x0A` `BE16(0) || JSON`, `op=0x1A` `BE16(status) || JSON`, `op=0x1B` JSON push) verified against Cherry `internal/lpn/avatarchat.go` & `themechat.go`; bridge stamps authenticated `userId` (`aid`) on every outbound `chat_req` so browser cannot spoof sender identity.
  - `POST /api/social/heart` dispatches exact TLUP `ct_clientevent_req` `D` frame (`agent=5`, `msgid=1`, `ServiceId=102`, `Eventid=12`, `Param("youraid", targetAid)` — verified against `NaQuestManager::ReqSendHeart @0x22b32ac` & Cherry `hearts_test.go`) over `:10000` while keeping `sessionKey` strictly server-side.
- **TypeScript Client & Authentic LINE PLAY 10.1.0 UI (`web/src/net/sessionWs.ts`, `socialApi.ts`, `socialApi.test.ts`, `web/src/ui/socialView.ts`, `main.ts`, `styles.css`):**
  - Live 1:1 DMs (`1001` create, `1006` sync, `3003` history, `3001` send, `3004` ack + `"Read"` receipt, `1004` hide talk, live `0x1B` command `13001` push ingestion).
  - Friends & Social (`GET /v4/sync/friends/0`, `GET /v4/chat/roomlist/sync/0/0`, `GET /v4/badge/infos/`, `POST /v4/square/friends/search` by Nickname or Avatar Code, friend apply/accept/defer/remove/bookmark, authentic `profile_bg_01..09.png` Profile Popup Modal with live **Send Heart**).
  - Global top push notification toast banner (`FRR`/`FRA`/`HTR`/`13001`) + coral-red unread count badge (`CHAT + IFRD`) on the bottom `Chat` dock icon + mobile `--kb-inset` soft-keyboard composer tracking.
- **Verification (`[V]`):** `scripts/gate.ps1` green (16/16 Vitest, Go `-race`, Linux `amd64` static build, 30.09 kB JS + 4.80 kB CSS gzipped); live two-player end-to-end verification against isolated Cherry `dev-fake` lab (`Berry` + `Peach` + `Mint`) verified real-time `FRR` push toast & dock badge, friend accept, live `:10000` Heart increment (`0→1`), live two-way 1:1 DM send/receive over `:10123` (`13001` push), `"Read"` receipt & history persistence across reload, Find search, and visual inspection across Desktop (`1440×900`) and iPhone (`390×844`) viewports in `charlotte`.

#### Phase 3 — Live Isometric World Engine: Garden (`:10000` Agent 10) — COMPLETE `[V]` (2026-12-28)
- **Go Bridge (`internal/bridge/ws_gateway.go`, `server.go`, `proxy.go`, `bridge_test.go`):**
  - Added server-side `InjectGatewayLogin` on outbound gateway agent login frames (`'G'`, `subtype=0`, `msgid=0`): stamps authenticated `sessionKey` (field 1) and `aid` (field 2) server-side while preserving extra fields (`>= 3`), preventing browser spoofing and keeping `sessionKey` strictly server-side (`CONTRACT.md §1.2`) across Garden, Room Party, and Square agents.
  - Added Cherry proxy & `Cache-Control: immutable` rules for `/garden/`, `/world/`, `/garden01/`, and `/craft01/`.
- **1:1 Isometric World Engine & Agent 10 Client (`web/src/net/{proto,gardenWs}.ts`, `web/src/world/{iso,mworldpack,gardenRenderer,world.test}.ts`, `web/src/ui/gardenView.ts`):**
  - Exact 1:1 `gardenPx` isometric tile projection (`N=60`, `80×40` diamonds, `px=40*(60+tx-ty)`, `py=20*(119-tx-ty)`) and bounded 8-directional A* pathfinder.
  - Clean-room `.mworldpack` binary parser (magic `0x20190712`, Web Streams `DecompressionStream('deflate')`, 40-byte `msector_*` object records, tile PNG atlases) with sunny LINE PLAY isometric fallback terrain and lazy prop sprite loading.
  - Shared `AvatarEngine` renders 1:1 `.avb` skeletal animations (`Idle`/`Walk`, facing flips, emotes, name pills, painter's `py` depth sorting) for both local player and live remote Garden visitors; full Pointer Events touch pan/pinch/tap and desktop drag/wheel/click controls.
  - Live Garden Agent 10 (`0x49` open → `ch 0` login → `ch 1` enter → `ch 3` relay → `hc 3/9/12/13/28/41/43` pushes), interactive Gathering (`ch 12/11/13` Essence 2 taps / Ore 6 taps / Fish 1 HIT → `hc 41` Reward Popup + live Gem sync), Footprints (`ch 36` → `hc 42` visitor list / stamp), and Friend & Random Garden visits (`GET /v4/room/random/hostaid`, Profile modal `"Visit Garden"` jump).
- **Verification (`[V]`):** `scripts/gate.ps1` green (20/20 Vitest, Go `-race`, Linux `amd64` static build, `43.7 kB` JS + `6.4 kB` CSS gzipped); live two-player lab verification (`Berry` + `Peach`) verified simultaneous two-avatar rendering (`2 here · 1908231803`), live Essence gathering (`Dew Essence ×1`, Gems `5,030→5,032`), Peach leaving a Footprint + Berry viewing `● Peach` in Garden Footprints, Berry visiting Peach's Garden (`Gather 5/5`, Gems `5,032→5,072`) and leaving a Footprint, and clean Desktop (`1440×900`) & iPhone (`390×844`) visual screenshots in `charlotte`.

#### Phase 4 — My Room, Room Editing & Room Parties (`:10000` Agent 4) — COMPLETE `[V]` (2026-12-28)
- **My Room REST & Room Party Agent 4 Clients (`web/src/net/{roomApi,roomPartyWs}.ts`, `web/src/world/room.test.ts`):**
  - Exact 1:1 `partyTilePx` isometric projection (`N×N` room grid, `px = 40*(tx-ty+N)`, `py = 20*(2N-1-tx-ty)`, spawn tile `(8, 4)` → `(640, 220)`).
  - Full Cherry room REST client: `GET /v4/room/myroom/LEVEL_<1..3>`, `GET /v4/room/enter/<aid>/LEVEL_<1..3>`, `GET /v4/room/random`, `GET /v4/inven/interior/items/all`, `GET /v4/inven/use/list/interior/dividefloor`, `POST /v4/room/save/new` (exact delta builder for `deleteItems`, `modifiedItems`, `additionItems` including wall/floor surface swaps), and Room Presets (`1..9` list/save/load).
  - Full `:10000` Agent 4 Room Party client (`0x19` open → `cr_login_req` `0` with bridge-injected `sessionKey`+`aid` → `cr_room_enter_req` `1` → `cr_room_relaystart_req` `5` → `rc_floor_relaystart_res` `29` + `rc_floor_adduser_all` `30` / `deluser` `31` + `cr_player_move` `8`/`11` + `cr_common_chat` `9`/`12` + `cr_player_action` `10`/`13` + `cr_friend_invite_req` `7`/`9` + `cr_floor_enter_req` `24`/`28`/`25` + `cr_quest_archive_req` `17`/`21` bow + `cr_room_banish_req` `4` End Party).
- **Isometric Room Renderer, Editor & Party UI (`web/src/world/roomRenderer.ts`, `web/src/ui/roomView.ts`, `main.ts`, `styles.css`):**
  - 60 FPS isometric room cube with wall/floor texture loading (`wall_l_1.png`, `wall_r_1.png`, `tile_1.png` + pastel LINE PLAY fallback), multi-layer rendering (`floorItem` rugs, `wallItem` doors/windows with `z` lift, painter's-sorted `item` furniture with `fr`/`fl`/`bl`/`br` + mirror fallback, pets, live `.avb` avatars, speech bubbles, and emotes).
  - Interactive Room Editor (edit grid overlay, tap-to-select & tap-tile-to-move, wall snapping, Rotate, Store with 1F Door+Diary safety check, inventory filters, multi-floor `dividefloor` awareness, Presets 1–9, Save Room).
  - Live Room Party HUD (Host/Join/End Party, multi-floor switcher, Invite Friends, Visit Friend / Random Room, live speech-bubble chat bar with mobile `--kb-inset` support, emotes, guest Bow & Heart popup).
- **Verification (`[V]`):** `scripts/gate.ps1` green (26/26 Vitest, Go `-race`, Linux `amd64` static build, `59.7 kB` JS + `6.8 kB` CSS gzipped); live lab verification (`Berry` + `Peach`) verified Edit Mode move+rotate+`POST /v4/room/save/new` persistence across reload, live two-player Room Party (`2 here`, Peach join toast, Peach walk & chat, Berry `"Welcome Peach!"` speech bubble round-trip over Agent 4), and clean Desktop (`1440×900`) & iPhone (`390×844`) visual screenshots in `charlotte` (including compact mobile HUD fix).

#### Phase 5 — Squares (`:10000` Agent 7) — COMPLETE `[V]` (2026-12-28)
- **Square Agent 7 Gateway Client & Unit Tests (`web/src/net/squareWs.ts`, `web/src/world/iso.ts`, `web/src/world/square.test.ts`, `web/src/audio/soundEngine.ts`):**
  - Exact 1:1 `squareTileToPx`/`squarePxToTile` projection across variable map sizes (`N=120..220`, `px = 40*(N+tx-ty)`, `py = 20*(2N-1-tx-ty)`).
  - Full `:10000` Agent 7 client (`0x31` open → `cr_login_req` `0` with bridge-injected `sessionKey`+`aid` → `rc_login_res` `131073`/`131074` → `cr_themelist_req` `1` → `cr_room_enter_req` `2` public & secret code rooms `1..9999` → `rc_room_enter_res` `6` → `cr_room_relaystart_req` `5` → `rc_room_relaystart_res` `8` + `adduser`/`deluser` `2`/`3` + `move` `6`/`9` + `chat` `8`/`11` + `action` `9`/`12` + `whisper` `10`/`13` full `eWHISPER_STEP` 0..7 + `highfive` `18`/`26`/`27` + `playerlist` `24` + follow/ride pets `AvatarInfo.pet#23` & `rc_pet_ride_res` `120`).
  - Theme-aware Square BGM (`BGM_square_global`, `BGM_square_cafee`, `BGM_square_island`, `BGM_square_shibuya`, `BGM_square_ocean`, `BGM_square_park`) and SFX (`fx_square_entry`, `fx_square_chatsend`, `fx_square_whispersend`, `fx_square_hifive`).
- **20-Player Isometric Square Renderer & Authentic LINE PLAY UI (`web/src/world/squareRenderer.ts`, `web/src/ui/squareView.ts`, `main.ts`, `styles.css`):**
  - 60 FPS isometric renderer supporting variable `MapSize`, real `/world/<mapFile>.mworldpack` loading + themed LINE PLAY plaza fallback palettes, up to 20 simultaneous `.avb` skeletal avatars + pets, painter's `py` depth sorting, public & private whisper speech bubbles, emote pills, high-five `✋` badges, bounded local A* tap-to-walk, Pointer Events pan/pinch/zoom, and player tap hitboxes.
  - Square Picker (all 20 Cherry visible Squares with live population counts + optional Code Room `1..9999`), live Square HUD (`👥 N/20` roster modal, Switch Square, Center, Leave), non-disruptive public/private chat & emotes bar (`--kb-inset` mobile keyboard aware), incoming Whisper Accept/Decline banner, active Whisper mode toggle, and Player Tap Popup (**✋ High-Five**, **💬 Whisper**, **♥ Heart**, **Garden**, **Room**).
- **Verification (`[V]`):** `scripts/gate.ps1` green (31/31 Vitest, Go `-race`, Linux `amd64` static build, `72.9 kB` JS + `7.2 kB` CSS gzipped); live two-player lab verification (`Berry` + `Peach` in Treasure Island) verified live 20-Square picker, simultaneous two-player join (`2/20`), walking, mutual public chat bubbles, full private 1:1 Whisper handshake (`Accept` → mutual `🔒` private messages), **High-Five** (`cr 18` → `rc 27` `1/5 today` confirmed on both clients), and clean Desktop (`1440×900`) & iPhone (`390×844`, exact `scrollWidth: 390`) visual screenshots in `charlotte`.

#### Phase 6 — VPS Hardening, Cross-Browser Polish & Public Auth Readiness
- Service Worker + IndexedDB LRU asset cache (size cap + graceful recovery from iOS Safari 7-day eviction; zero upfront 293 MB dump).
- Full cross-device matrix pass: Windows/Linux Chrome/Firefox, macOS Safari, Android Chrome, iPhone Safari, iPad Safari (portrait + landscape, virtual keyboard/visualViewport insets, WebAudio unlock on first gesture, safe-area insets).
- Load & VPS profiling (memory per WS session, CPU idle %, CDN cache hit rate).
- Evaluate public `discord` mode auth boundary ([CONTRACT.md](CONTRACT.md) §2) with the user before any production exposure.

#### Phase 7+ — Post-MVP Feature Parity (Incremental)
- Shops (Fashion, Interior, Minipet, Gift, Gacha, Remodeling, Model House), Lounge Chat, Diary & Guestbook, Mailbox, Quests, Daily Calendar, Atelier & Butlers, Square Fishing & Boss Raids, Riding Pet Racing, Circle, Treasure World.

---

## Archived Handoff — 2026-12-29 (Room Deco, Face Shop and News live)

Taken up the same day by the session that closed with the handoff "accessories, Diary, News, Recycle and the Footprint Pad live"; it verified Git but wrote no separate ACCEPTED block, and kept this one up to date while it worked (builds `3151496`, `0848fa4`, `583ede7`).

### HANDOFF INITIATED — 2026-12-29 (Room Deco, Face Shop and News live: wait for the owner)

**Resume here.**
1. Read `.agents/{AGENTS,PLAN,CONTRACT}.md`; [REFERENCE.md](REFERENCE.md) by subject when you need it.
2. Verify Git: `main` = `origin/main`, clean; `git check-ignore -v .opencode/line-play-artifacts`. Cherry and Raspberry are read-only; Cherry's worktree may hold uncommitted work of its own agent.
3. Append **HANDOFF ACCEPTED** below, then ask the owner what is next.

**Where things stand.**
- **Live since 2026-12-28**, on the owner's VPS beside Cherry, for real players. The running build is `583ede7` (since 2026-12-29 15:31); what follows it in Git only touches notes. Where it runs, how it is updated and how it is taken away is in the agent's private memory (`production-deployment`), never in this repository.
- The gate is green: Go race tests, 129 Vitest tests. Nothing runs in the lab, and no IDA copy is left.
- New in that build: Face Shop tickets, the Face Shop's three steps (`ui/faceShop.ts`), Room Deco as in the original, room floors, What's NEW with feed and bell. How the original does each is in REFERENCE, "Room Deco, Face Shop tickets, What's NEW".
- **The owner wants the original's behaviour: ask BEFORE deviating, never decide it alone.** They noticed, and asked why.
- The Face Shop opens on its Sets tab as in the app, which is empty while Cherry lists no sets; buying a set is not built.

**Fixed 2026-12-29, live in `3151496`, not tried in a browser by us; pages opened before need a reload:** Recycle with more than 100 things sold nothing: Cherry refuses such a list whole (`maxShopBatch`), and the player only saw the general error. It now goes in hundreds, as the app's do (REFERENCE, "Recycle"), and the button rests during a sale (`ui/screens/sell.ts`). Nobody lost anything by it: a refused list takes no item.

**Built 2026-12-29, live as `0848fa4`** (tried in the lab as two players, phone and desktop):
- **Comments of the Diary** had never opened once there was one (wrong field names), and **deleting one's own entry** never worked, though it said so (wrong address). Now one page for an entry as in the original, with stickers, comments and their menus. Three players reported this and the Reset button.
- **Closet Reset** asks as in the original; before, it only went back to the last save, so it seemed dead right after one.
- **Recycle** shows the list of what was chosen, the loading ring and the toast; its bar stays in place while the things scroll.
- A fault of the program never reaches a player as text (`errorText`).
- **Sharing another player's entry** and the card of a shared one, as in the original.
- **Diary, the rest of it:** Edit Entry and the write page as in the original, the photo page with zoom and saving, Share on one's own entry, the list of those who shared.
- "Only I can see this" is gone (owner, 2026-12-29: 1:1). An entry made private before stays hidden from others until its player edits it; then it is public.
- LINE Camera answers "This feature is not offered.": that app cannot give its picture to a page.
- **Several accessories at once** (`avatar/equip.ts`): the Closet took off everything of the same kind; now the place on the body decides, as in the original. Worn clothes come off with a second tap.
- **What's NEW and Today's Best** cell by cell: shared card, sizes, whole pictures, stickers, event times, the bell's number; the list shown last comes back. Today's Best opens the entry, not the whole Diary, and has its banner.
- **Diary tabs** (`diary.ts`, `guestbook.ts`, `diaryProfile.ts`): head that the page slides over, sheet of the head, unread number, New Message and Reply pages, Profile tab with pictures, buttons and wish list, album, empty pages, Diary Intro Settings, Design, Received Hearts. Lists load on by themselves.
- **Recycle:** the category bars, four or three to a row, what is in use shown with its flag. Build `0848fa4` also had "Organize" for furniture, which the original has not; removed after it.
- Live as `583ede7`: the bubble over the Footprint Pad, "Reply" in one's own Guestbook only, wish lists of others only while something on them is on sale.
- Not tried: the share sheet and the camera of a real phone; pictures on the Profile tab (nobody in the lab has any).
- Left out: "Share Diary" answers "This feature is not offered." (Cherry makes no links to a Diary); Hearts for profile pictures (Cherry keeps none); pinch zoom steps and LINE Camera (owner, 2026-12-29: ignore).

**Waiting for an answer from outside:**
- The owner looks at Room Deco, the Face Shop and the News taps on a real phone. So far only emulated touch has tried them.
- The two players who asked for these: one could not find where to buy face tickets, the other got an error with every face. Both causes are fixed live; neither has confirmed.
- The player who reported wings, a cut-off crescent moon and decorations floating outside the Garden: fixed in `0a1f6ec`, `57bfba6`; not confirmed yet. The decorations are their weather item, drawn whole as in the original.
- A browser player and an app player in one Square, Garden or Room Party: never watched by us. Both speak the same protocol to the same Cherry; a high five between the two would settle it.

**Not tested:**
- An app player looking at a room with things stacked on the web; sounds by ear; the friend request button in the bell list; hot posts and shared entries in the feed; the update script's way back to the version before.
- The high five's QUEST COMPLETE at 20, the owner's or butler's company at the pond and the tree, and the owner's reaction to petting and Footprints (their logic is covered by `npcBrain.test.ts`).
- Android, iPad, Mac, Firefox and Edge on real devices; landscape phones, which get the wide layout.
- Search in the Pets, Sets, Gifts and Colorant shops; the Circle's loading page live; coming back after a one-minute phone lock on a real iPhone.

**Seen on the way, not asked for. Offer, do not just do:**
- Live, nine hours of web traffic on 2026-12-28/29 had 63 answers 400 on `purchase/gacha/multi` that nobody has looked into. The Face Shop's 1,189 and the Recycle ones were the same kind and turned out to be real faults. Cherry's log needs the owner's permission again; the last one was for one session.
- A sideways swipe where a list ends can set off the browser's back gesture and leave the game; `overscroll-behavior` does not stop it. The Face Shop cancels it in `touchmove` (`ui/faceShop.ts`). Other sideways lists, such as Room Deco's drawer, are not checked.
- `npm audit` names three packages of the test runner (`vitest`, `tinypool`); nothing of them reaches players. A newer Vitest fixes it.
- `web/public/manifest.webmanifest` says "Strawberry" whatever `brand.name` is, and has no icon ("Add to Home Screen" on Android).
- GitHub: no CI workflow runs the gate, private vulnerability reporting is off, and the README has no logo (Cherry's and Raspberry's have one).
- While Cherry is away, the answer of `/api/bootstrap` (`detail`) tells the browser the address Strawberry tried. A fixed text would do.
- `go.mod` calls the WebSocket module "indirect" though it is used directly (`go mod tidy`).
- The parade and firework music of Squares is not played.

**Deploying (only when the owner asks).**
1. Commit and push first (ask; approval counts for one round).
2. Run the update script on the server with the commit's number, detached, with its output in a log file. The server fetches the public `main`, builds that commit as a user without rights and at low priority, and swaps it in. Settings, art and the preview picture stay on the server; the version before stays, too, and comes back by itself when the new one does not answer. No package, nothing for the owner to copy.
3. Check from outside: page, script, `/api/health`, the preview picture.
4. Only Strawberry restarts, for about a second. Never change or restart Cherry.

**Lab.** In `%TEMP%\opencode\strawberry\`, each in its own background shell: `pwsh -NoProfile -File lab.ps1` (Cherry), then `bridge.ps1` (page at `127.0.0.1:18088`). `npm --prefix web run build` updates the page at once; for Go changes stop the bridge and rebuild `strawberry.exe` there. `bridge-wifi.ps1 -Address <Wi-Fi address>` is for the owner's phone, only when they ask.
- Players: `strawberry` = Berry 10, `peach` = Peach 11, `mint` = Mint 12. One login per account.
- `tools\README.txt` there: two scripted browsers side by side, scenes without a server, screenshots. A high five counts once a day for each pair (06:00 JST).
- `node layout.mjs bucket/static/ui/<File>.plist` prints a layout as names, anchors, positions and pictures.
- Port 8080, Strawberry's default, is taken on the development computer. Stop only what you started.
- `tools\tree.mjs <File>` prints a layout with tags, texts and picture sizes; `str.py <id or words>` the original's strings (`PYTHONIOENCODING=utf-8 python -I -X utf8 str.py ...`). `tools\examples\` has the runs for Room Deco (`re_*`, `ro*`), the Face Shop (`fs1`, `fs5`, `fs6`) and News (`news_*`, `nh`).
- `foxy` is an animal account; its page is `localhost:18088`. `POST 127.0.0.1:28099/admin/grant` with `faceTickets` gives or takes tickets.

---

## Archived Handoff Pair — 2026-12-29 (shared links, Write Back, Share Your Room)

### HANDOFF INITIATED — 2026-12-29, 15:45 (accessories, Diary, News, Recycle and the Footprint Pad live: wait for the owner)

**Resume here.**
1. Read `.agents/{AGENTS,PLAN,CONTRACT}.md`; [REFERENCE.md](REFERENCE.md) by subject when you need it.
2. Verify Git: `main` = `origin/main`, clean; `git check-ignore -v .opencode/line-play-artifacts`. Cherry and Raspberry are read-only; Cherry's worktree may hold uncommitted work of its own agent.
3. Append **HANDOFF ACCEPTED** below, then ask the owner what is next.

**Where things stand.**
- **Live since 2026-12-28**, on the owner's VPS beside Cherry, for real players. The running build is `583ede7` (since 2026-12-29 15:31); what follows it in Git only touches notes. Where it runs, how it is updated and how it is taken away is in the agent's private memory (`production-deployment`), never in this repository.
- The gate is green: Go race tests, 150 Vitest tests. Nothing runs in the lab, and no IDA copy is left (only an old crash file of 2026-12-27 in `ida\`, not looked into). No work is half done.
- **Three questions are with Cherry's agent** (the owner carries them; facts in REFERENCE, "Asked of Cherry"). When the owner brings an answer, follow Cherry's format.
- **Players who reported faults** and the texts drafted for them are in the private memory (`player-reports`); the owner writes to them.

**Done on 2026-12-29 in this session** (each tried in the lab; how the original does it is in REFERENCE under the names given):
- **Recycle** ("Recycle"): in hundreds, because Cherry refuses more than 100 at once; list of what was chosen, category bars, things in use with their flag. Build `0848fa4` had "Organize" for furniture for a quarter of an hour, which the original has not: my mistake, gone since `583ede7`.
- **Several accessories at once** ("Clothes worn together"): the place on the body decides, by the original's table (`avatar/equip.ts`). A second tap takes clothes off.
- **Diary** ("Diary entry…", "Diary tabs, What's NEW cells"): comments and deleting one's own entry had never worked; now all pages and tabs as in the original. There are no private entries any more (owner).
- **What's NEW and Today's Best** cell by cell; **Closet Reset** asks what to restore.
- **Footprint Pad** ("Footprint Pad"): the bubble for visitors and owner, the mark over the owner.

**What this session taught:**
- The owner wants 1:1 **recursively**: when one screen is touched, compare everything reachable from it, fix it all, report once. A list of "still different" costs them a round.
- Read the binary to the end before calling something "as in the original". "Organize" was built for the Room because its layout names it; the layer is hidden there and no code shows it. What was not read is `[I]`: say so.
- Hex-Rays garbles this binary's switches: read the instructions for case numbers. Colours, positions and texts are often set in code, not in the `.plist`.

**Waiting for an answer from outside:**
- The owner looks at Room Deco, the Face Shop and the News taps on a real phone. So far only emulated touch has tried them.
- The two players who asked for these: one could not find where to buy face tickets, the other got an error with every face. Both causes are fixed live; neither has confirmed.
- The player who reported wings, a cut-off crescent moon and decorations floating outside the Garden: fixed in `0a1f6ec`, `57bfba6`; not confirmed yet. The decorations are their weather item, drawn whole as in the original.
- A browser player and an app player in one Square, Garden or Room Party: never watched by us. Both speak the same protocol to the same Cherry; a high five between the two would settle it.

**Not tested:**
- On a real phone: everything of this session, above all the share sheet and camera of the Diary, the sliding Diary head, and the bubble over the pad.
- Pictures on the Profile tab (nobody in the lab has any); an animal wearing several accessories; "Pin !" from the Profile tab.
- An app player looking at a room with things stacked on the web; sounds by ear; the friend request button in the bell list; the update script's way back to the version before.
- The high five's QUEST COMPLETE at 20, the owner's or butler's company at the pond and the tree, and the owner's reaction to petting (their logic is covered by `npcBrain.test.ts`).
- Android, iPad, Mac, Firefox and Edge on real devices; landscape phones, which get the wide layout.
- Search in the Pets, Sets, Gifts and Colorant shops; the Circle's loading page live; coming back after a one-minute phone lock on a real iPhone.

**Known differences, on purpose:** "Share Diary" and LINE Camera answer "This feature is not offered."; no Hearts for profile pictures; no Write Back for visitors in a Guestbook (all but LINE Camera are with Cherry); pinch zoom of the photo page follows the fingers instead of going in steps (owner: ignore); the original's pull-down to refresh in lists is not there; the Footprints List shows its Heart button always, the original only while a Heart can be given. The Face Shop opens on its Sets tab as in the app, which is empty while Cherry lists no sets; buying a set is not built.

**Seen on the way, not asked for. Offer, do not just do:**
- Live, nine hours of web traffic on 2026-12-28/29 had 63 answers 400 on `purchase/gacha/multi` that nobody has looked into. The Face Shop's 1,189 and the Recycle ones were the same kind and turned out to be real faults. Cherry's log needs the owner's permission again; the last one was for one session.
- A sideways swipe where a list ends can set off the browser's back gesture and leave the game; `overscroll-behavior` does not stop it. The Face Shop cancels it in `touchmove` (`ui/faceShop.ts`). Other sideways lists, such as Room Deco's drawer, are not checked.
- `npm audit` names three packages of the test runner (`vitest`, `tinypool`); nothing of them reaches players. A newer Vitest fixes it.
- `web/public/manifest.webmanifest` says "Strawberry" whatever `brand.name` is, and has no icon ("Add to Home Screen" on Android).
- GitHub: no CI workflow runs the gate, private vulnerability reporting is off, and the README has no logo (Cherry's and Raspberry's have one).
- While Cherry is away, the answer of `/api/bootstrap` (`detail`) tells the browser the address Strawberry tried. A fixed text would do.
- `go.mod` calls the WebSocket module "indirect" though it is used directly (`go mod tidy`).
- The parade and firework music of Squares is not played.

**Deploying (only when the owner asks).**
1. Commit and push first (ask; approval counts for one round).
2. Run the update script on the server with the commit's number, detached, with its output in a log file. The server fetches the public `main`, builds that commit as a user without rights and at low priority, and swaps it in. Settings, art and the preview picture stay on the server; the version before stays, too, and comes back by itself when the new one does not answer. No package, nothing for the owner to copy.
3. Check from outside: page, script, `/api/health`, the preview picture.
4. Only Strawberry restarts, for about a second. Never change or restart Cherry.

**Lab.** In `%TEMP%\opencode\strawberry\`, each in its own background shell: `pwsh -NoProfile -File lab.ps1` (Cherry), then `bridge.ps1` (page at `127.0.0.1:18088`). `npm --prefix web run build` updates the page at once; for Go changes stop the bridge and rebuild `strawberry.exe` there. `bridge-wifi.ps1 -Address <Wi-Fi address>` is for the owner's phone, only when they ask.
- Players: `strawberry` = Berry 10, `peach` = Peach 11, `mint` = Mint 12. One login per account.
- `tools\README.txt` there: two scripted browsers side by side, scenes without a server, screenshots. A high five counts once a day for each pair (06:00 JST).
- `node layout.mjs bucket/static/ui/<File>.plist` prints a layout as names, anchors, positions and pictures.
- Port 8080, Strawberry's default, is taken on the development computer. Stop only what you started.
- `tools\tree.mjs <File>` prints a layout with tags, texts and picture sizes; `str.py <id or words>` the original's strings (`PYTHONIOENCODING=utf-8 python -I -X utf8 str.py ...`). `tools\examples\` has the runs for Room Deco (`re_*`, `ro*`), the Face Shop (`fs1`, `fs5`, `fs6`) and News (`news_*`, `nh`).
- Two browsers at once need two accounts, or one throws the other out. Of this session: `a1` (News), `a2`, `a4`, `a7` (Diary), `a3` (accessories), `a5`, `a6`, `a9` (Recycle), `a10` (a friend's Diary on a desktop), `a11` (Today's Best), `a12` to `a14` (writing, stickers), `f1` to `f5` (Footprint Pad); `diary1` to `11`, `share1` to `3`, `recycle1` to `5` before them.
- `foxy` is an animal account; its page is `localhost:18088`. `POST 127.0.0.1:28099/admin/grant` with `faceTickets` gives or takes tickets.

### HANDOFF ACCEPTED — 2026-12-29, 16:10

All of `.agents/` read; `main` = `origin/main`, clean at `d035830`; Cherry and Raspberry untouched. Cherry's agent answered the three questions; built and tried in the lab against Cherry's commit `af03cc3` (REFERENCE, "Shared links, profile pictures"):
- **Links** `/?diary=<aid>` and `/?room=<aid>`, kept through the sign-in, with a warning on the start screen. Cherry's setting for them is `links.web-url`; Strawberry is live with it (`3ddab2c`), Cherry's deploy follows.
- **Share Diary** copies the link; while Cherry has no such route it says "This feature is not offered." as before.
- Live as `7b33707`: **Share Your Room** in My Room, and for both the original's tip, note, share sheet and `#<site name>` in the text (REFERENCE, "Shared links").
- **Write Back** opens the Guestbook of who wrote the message, for visitors too. For the owner it used to answer the message, which is what "Reply" does.
- **Profile tab:** square pictures; the Heart count beside them is gone, for the original hides it.
- **Footprint Pad:** its bubble stands before or behind avatars by depth (owner's report).

Not tried: a link through the real Discord; a new player who comes by a link and makes an avatar first; copying and the share sheet on a real phone (a browser may refuse the sheet after the note, for lack of a fresh tap; the link is copied by then).
Lab: `lab-links.ps1` runs that Cherry (`cherry-links.exe`) on a copy of the data (`data-links`); `tools\examples\sl1` to `sl4` (links, sharing), `sr1` to `sr3` (Share Your Room), `pad2` to `pad4` (bubble).

---

## Archived Handoff Pair — 2026-12-29 (Startup Event Popups & Footprint Pad Bubble Photos)

### HANDOFF INITIATED — 2026-12-29, 16:20 (shared links and Share Your Room live: wait for the owner)

**Resume here.**
1. Read `.agents/{AGENTS,PLAN,CONTRACT}.md`; [REFERENCE.md](REFERENCE.md) by subject when you need it.
2. Verify Git: `main` = `origin/main`, clean; `git check-ignore -v .opencode/line-play-artifacts`. Cherry and Raspberry are read-only; Cherry's worktree may hold uncommitted work of its own agent.
3. Append **HANDOFF ACCEPTED** below, then ask the owner what is next.

**Where things stand.**
- **Live since 2026-12-28**, on the owner's VPS beside Cherry, for real players. The running build is `7b33707` (since 2026-12-29 16:11); what follows it in Git only touches notes. Where it runs, how it is updated and how it is taken away is in the agent's private memory (`production-deployment`), never in this repository.
- The gate is green: Go race tests, 154 Vitest tests. Nothing runs in the lab, and no IDA copy is left (only an old crash file of 2026-12-27 in `ida\`, not looked into). No work is half done.
- **Cherry's half of the shared links was not deployed** when this session ended (its commit `af03cc3`, setting `links.web-url` = the site's address). Until then Share Diary and Share Your Room say "This feature is not offered."; the links themselves already open here. Nothing is to be done in Strawberry when it comes. No question to Cherry is open.
- **Players who reported faults** and the texts drafted for them are in the private memory (`player-reports`); the owner writes to them.

**Done in this session** (tried in the lab against that Cherry commit; the original's way is in REFERENCE under the names given):
- **Links** `/?diary=<aid>` and `/?room=<aid>` ("Shared links, profile pictures"): kept for 10 minutes through the sign-in, with a warning on the start screen that logging in ends the session in the app; refused as from the profile.
- **Share Diary, Share Your Room** (same place): text, tip, note and share sheet of the original.
- **Write Back** opens the Guestbook of who wrote the message, for visitors too ("Diary tabs"); before, it answered the message.
- **Profile tab** of the Diary: square pictures, no Heart count.
- **Footprint Pad:** its bubble stands before or behind avatars ("Footprint Pad").

**What this and the last session taught:**
- The owner wants 1:1 **recursively**: when one screen is touched, compare everything reachable from it, fix it all, report once. A list of "still different" costs them a round.
- Read the binary to the end before calling something "as in the original". Share Diary was first built from a note about it and lacked the hashtag, the tip and the share sheet. What was not read is `[I]`: say so.
- Hex-Rays garbles this binary's switches: read the instructions for case numbers. Colours, positions and texts are often set in code, not in the `.plist`.
- Cherry's "not found" is `{"errorCode":"404"}`, so `ApiError.code` is `404`; `http 404` is an answer without JSON.
- Keep commands short: run the parts of the gate and the two test browsers side by side (seconds instead of minutes), and never search Cherry's `.opencode` folder with `grep -r`.

**Waiting for an answer from outside:**
- The owner looks at Room Deco, the Face Shop and the News taps on a real phone. So far only emulated touch has tried them.
- The two players who asked for these: one could not find where to buy face tickets, the other got an error with every face. Both causes are fixed live; neither has confirmed.
- The player who reported wings, a cut-off crescent moon and decorations floating outside the Garden: fixed in `0a1f6ec`, `57bfba6`; not confirmed yet. The decorations are their weather item, drawn whole as in the original.
- A browser player and an app player in one Square, Garden or Room Party: never watched by us. Both speak the same protocol to the same Cherry; a high five between the two would settle it.

**Not tested:**
- A link through the real Discord sign-in, and one made by live Cherry; a new player who comes by a link and makes an avatar first.
- On a real phone: copying and the share sheet (a browser may refuse the sheet after the short note, too long after the tap; the link is copied by then), the camera of the Diary, the sliding Diary head, the bubble over the pad.
- An animal wearing several accessories; "Pin !" from the Profile tab.
- An app player looking at a room with things stacked on the web; sounds by ear; the friend request button in the bell list; the update script's way back to the version before.
- The high five's QUEST COMPLETE at 20, the owner's or butler's company at the pond and the tree, and the owner's reaction to petting (their logic is covered by `npcBrain.test.ts`).
- Android, iPad, Mac, Firefox and Edge on real devices; landscape phones, which get the wide layout.
- Search in the Pets, Sets, Gifts and Colorant shops; the Circle's loading page live; coming back after a one-minute phone lock on a real iPhone.

**Known differences, on purpose:** LINE Camera answers "This feature is not offered."; pinch zoom of the photo page follows the fingers instead of going in steps (owner: ignore); the original's pull-down to refresh in lists is not there; the Footprints List shows its Heart button always, the original only while a Heart can be given. The Face Shop opens on its Sets tab as in the app, which is empty while Cherry lists no sets; buying a set is not built.

**Seen on the way, not asked for. Offer, do not just do:**
- Live, nine hours of web traffic on 2026-12-28/29 had 63 answers 400 on `purchase/gacha/multi` that nobody has looked into. The Face Shop's 1,189 and the Recycle ones were the same kind and turned out to be real faults. Cherry's log needs the owner's permission again; the last one was for one session.
- A sideways swipe where a list ends can set off the browser's back gesture and leave the game; `overscroll-behavior` does not stop it. The Face Shop cancels it in `touchmove` (`ui/faceShop.ts`). Other sideways lists, such as Room Deco's drawer, are not checked.
- `npm audit` names three packages of the test runner (`vitest`, `tinypool`); nothing of them reaches players. A newer Vitest fixes it.
- `web/public/manifest.webmanifest` says "Strawberry" whatever `brand.name` is, and has no icon ("Add to Home Screen" on Android).
- GitHub: no CI workflow runs the gate, private vulnerability reporting is off, and the README has no logo (Cherry's and Raspberry's have one).
- While Cherry is away, the answer of `/api/bootstrap` (`detail`) tells the browser the address Strawberry tried. A fixed text would do.
- `go.mod` calls the WebSocket module "indirect" though it is used directly (`go mod tidy`).
- The parade and firework music of Squares is not played.

**Deploying (only when the owner asks).**
1. Commit and push first (ask; approval counts for one round).
2. Run the update script on the server with the commit's number, detached, with its output in a log file. The server fetches the public `main`, builds that commit as a user without rights and at low priority, and swaps it in. Settings, art and the preview picture stay on the server; the version before stays, too, and comes back by itself when the new one does not answer. No package, nothing for the owner to copy.
3. Check from outside: page, script, `/api/health`, the preview picture.
4. Only Strawberry restarts, for about a second. Never change or restart Cherry.

**Lab.** In `%TEMP%\opencode\strawberry\`, each in its own background shell: `pwsh -NoProfile -File lab.ps1` (Cherry), then `bridge.ps1` (page at `127.0.0.1:18088`). `npm --prefix web run build` updates the page at once; for Go changes stop the bridge and rebuild `strawberry.exe` there. `bridge-wifi.ps1 -Address <Wi-Fi address>` is for the owner's phone, only when they ask.
- Players: `strawberry` = Berry 10, `peach` = Peach 11, `mint` = Mint 12. One login per account.
- `tools\README.txt` there: two scripted browsers side by side, scenes without a server, screenshots. A high five counts once a day for each pair (06:00 JST).
- `node layout.mjs bucket/static/ui/<File>.plist` prints a layout as names, anchors, positions and pictures.
- Port 8080, Strawberry's default, is taken on the development computer. Stop only what you started.
- `tools\tree.mjs <File>` prints a layout with tags, texts and picture sizes; `str.py <id or words>` the original's strings (`PYTHONIOENCODING=utf-8 python -I -X utf8 str.py ...`). `tools\examples\` has the runs for Room Deco (`re_*`, `ro*`), the Face Shop (`fs1`, `fs5`, `fs6`) and News (`news_*`, `nh`).
- Two browsers at once need two accounts, or one throws the other out. Older runs: `a1` (News), `a2`, `a4`, `a7` (Diary), `a3` (accessories), `a5`, `a6`, `a9` (Recycle), `a10` (a friend's Diary on a desktop), `a11` (Today's Best), `a12` to `a14` (writing, stickers), `f1` to `f5` (Footprint Pad); `diary1` to `11`, `share1` to `3`, `recycle1` to `5` before them.
- `foxy` is an animal account; its page is `localhost:18088`. `POST 127.0.0.1:28099/admin/grant` with `faceTickets` gives or takes tickets.
- For anything about shared links use `lab-links.ps1` in place of `lab.ps1`: Cherry's commit `af03cc3` (`cherry-links.exe`) on a copy of the data (`data-links`), with a placeholder for `links.web-url`. Two pictures are on the Profile tab of Peach there. Runs: `sl2`, `sl3` (links), `sr1` to `sr3` (Share Your Room, Share Diary), `pad2` to `pad4` (bubble); `sl1` and `sl4` still expect the sharing popup of before.

### HANDOFF ACCEPTED — 2026-12-29

- **Context read:** `.agents/{AGENTS,PLAN,CONTRACT,REFERENCE,HISTORY,MASTERPROMPT}.md` in full.
- **Git & repo hygiene verified:** `main...origin/main` clean at `e06e763`; `.opencode/line-play-artifacts` confirmed ignored (`.gitignore:17:.opencode/`); `D:\Dev\projects\Cherry` and `D:\Dev\projects\Raspberry` untouched and strictly read-only.
- **Fixed & deployed `[V]` (live build `6ee0149`, 2026-12-29 19:21):** startup event banners/posters (`Event_Popup.plist`) showing up while logged out or before logging in.
  - **Root causes:** (1) `handleBootstrap` (`internal/bridge/auth.go`) returned `loggedIn: true` from a stale/superseded `SB_SID` without checking Cherry's `GET /v4/checkSession`; (2) `greet()` / `arrive()` (`web/src/main.ts`) did not re-check login/Garden state across `await transition.done()` and `signedOut()` did not cancel transitions or close open startup popup dialogs; (3) `handleCherryProxy` (`internal/bridge/proxy.go`) forwarded unauthenticated `/v4/popup/*` requests to Cherry, whose `HandlePopupIsExists` / `HandlePopupList` intentionally return `true` and active rows without `PopupDay` tracking when `AV_AUTH` is absent or invalid.
  - **Fix:** `handleBootstrap` now confirms authenticated sessions against Cherry `GET /v4/checkSession` (matching `NaLoginLayer::CheckAutoLogin` `0x1ca9470` `[S]`), clearing `404` sessions immediately; `handleCherryProxy` rejects unauthenticated or pre-avatar `/v4/popup/*` with `401` and marks `/v4/` and `/v2/` replies `Cache-Control: no-store`; `main.ts` tracks `loginEpoch`, cancels active transitions and closes open login popups on sign-out/kick/tab-takeover, gates popups and attendance to own Garden (`CheckCurMainHomeScene` `0x1f4447c` `[S]`), and re-checks on foreground return after a 06:00 JST day rollover; `showPopups()` (`ui/screens/menu.ts`) now matches `Event_Popup.plist` + `Event_Popup_Cell_*.plist` 1:1 (slate `#373e4d` top bar using the configured brand name, crisp `×` with no stray blue focus ring, per-cell colors, period formatter, ending-soon tag, `cookieTime` tracking per `aid`, clickable cells, synchronous `window.open` on click for iOS Safari, and immediate dialog close resolution).
- **Fixed & deployed `[V]` (live build `6ee0149`, 2026-12-29 19:21):** Footprint Pad NPC bubble intermittently or permanently missing visitor avatar profile pictures.
  - **Root causes:** (1) `EffectSet.replace()` (`web/src/avatar/effects.ts`) did not claim the slot or guard completions with a generation counter, so `draw()` → `image('foot_stamp_node.png')` started a competing fetch for the blank transparent 90×90 placeholder `icon_effect/foot_stamp_node.png` and overwrote the visitor's photo whenever it resolved last; (2) `resolveAssetUrl()` (`web/src/net/urls.ts`) routed `/lineplay/*` player uploads and `/cherry/avatar/*` renders to `cdnHost` when configured (where they 404), and `server.go` did not proxy `/r/lineplay/`; (3) `decodeFootprintIcon()` (`web/src/net/gardenWs.ts`) ignored `last_user_profile` field 1 (`lastAid`), so visitors without a manually uploaded `/lineplay/pr/*` picture (empty `profile#4`) always showed a blank bubble even though Cherry serves their rendered avatar via `/v4/profile/<aid>` → `wholeProfile` (`/cherry/avatar/<aid>-<key>.png`); (4) `GardenRenderer.setPad()` did not reset `this.photo` on `setPad(null)` or load failure, and `decodePng()` (`web/src/world/interior.ts`) forced `image/png` MIME even on JPEG uploads; (5) `AssetCache` could cache `Cache-Control: no-store` fallback responses.
  - **Fix:** Added per-image generation counter, immediate slot claiming in `EffectSet.replace()`, `EffectSet.clear()`, and clean circular cropping (`discCropBox`, with head-crop matching `.sb-ava-circle` for Cherry's 260×260 `/cherry/avatar/` renders); kept `/lineplay/`, `/r/lineplay/`, `/img/read/lineplay/`, and `/cherry/avatar/` off `cdnHost` and proxied `/r/lineplay/` in `internal/bridge/server.go`; decoded `lastAid` + fields 4/6 in `decodeFootprintIcon()` and resolved missing or 404'd visitor photos via `fetchProfile(lastAid)` (`wholeProfile` fallback) in `GardenController`; sniffed PNG/JPEG/WebP/GIF magic bytes in `decodePng()`; respected `Cache-Control: no-store` in `AssetCache`. Verified live in Charlotte across both a visitor without a custom photo (`/cherry/avatar/`) and a visitor with a custom `/lineplay/pr/` photo (live `hc 43` push, cold-cache reload, Closet → Home remount, desktop 1440×900 & mobile 390×844) with zero console/HTTP errors.
- **Not tested:** tapping `GO NOW` (`openWithBrowser`) on a real iPhone Safari device; waiting across an actual wall-clock 06:00 JST boundary on a real phone; a JPEG-encoded `/lineplay/pr/` profile upload on real iOS Safari; a live deployment with `--cdn-host` set (covered by Vitest unit tests in `urls.test.ts` and `effects.test.ts`).

---

## Archived Handoff Pair — 2026-12-29 (Startup popups & Footprint Pad → 2026-12-30 session)

### HANDOFF INITIATED — 2026-12-29, 20:25 (startup event popups & Footprint Pad bubble pictures live: wait for the owner)

**Resume here.**
1. Read `.agents/{AGENTS,PLAN,CONTRACT}.md`; [REFERENCE.md](REFERENCE.md) by subject when you need it.
2. Verify Git: `main` = `origin/main`, clean; `git check-ignore -v .opencode/line-play-artifacts`. Cherry and Raspberry are strictly read-only; Cherry's worktree may hold uncommitted work of its own agent.
3. Append **HANDOFF ACCEPTED** below, then ask the owner what is next.

**Where things stand.**
- **Live since 2026-12-28**, on the owner's VPS beside Cherry, for real players. The running build is `6ee0149` (since 2026-12-29 19:21); what follows it in Git only touches notes. Where it runs, how it is updated and how it is taken away is in the agent's private memory (`production-deployment`), never in this repository.
- **Asset minimalism verified live (2026-12-29):** production serves only the APK-bundled `avatar-data` (~8.7 MB) and APK-only `ui` subset (~4.7 MB, 335 files + `preview.jpg`, no `sound-dir`); everything else (patcher UI, sounds, items, animations, maps, `/cherry/*`, `/lineplay/*`) is served by Cherry. Zero assets were added to the server or repo in this session.
- **Gate green:** `scripts/gate.ps1` passes (`check-repo`, `gofmt`, `go vet`, Go race tests, `CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build`, `tsc --noEmit`, 50 files / 164 Vitest tests, Vite build). Nothing runs in the lab, and no IDA copy is left (only the old 2026-12-27 crash folder in `ida\`, untouched). No work is half done.
- **Cherry's half of the shared links** (`af03cc3`, setting `links.web-url`) was not deployed as of the prior session; until Cherry deploys it, Share Diary and Share Your Room say "This feature is not offered." while incoming links already work in Strawberry. No question to Cherry is open.
- **Players who reported faults** and drafted texts live in private memory (`player-reports`); the owner writes to them.

**Done in this session (`6ee0149`, verified `[S]` in `libgame.so` + Cherry and `[V]` live in Charlotte; details in REFERENCE):**
- **Startup session check & event popups ("Startup session check & event popups"):**
  - `handleBootstrap` (`internal/bridge/auth.go`) now validates stored `SB_SID` against Cherry `GET /v4/checkSession` (`NaLoginLayer::CheckAutoLogin` `0x1ca9470`), clearing `404` sessions immediately instead of reporting stale `loggedIn: true`.
  - `handleCherryProxy` (`internal/bridge/proxy.go`) blocks unauthenticated or pre-avatar (`aid == "" || aid == "0"`) `/v4/popup/*` with `401` (verified live on production) and sets `Cache-Control: no-store` on `/v4/` and `/v2/`.
  - `web/src/main.ts`, `ui/transition.ts`, `ui/gardenView.ts`: added `loginEpoch` guard across `await transition.done()`, cancelled transitions and closed open login popups on sign-out/kick/tab-takeover, gated popups/attendance strictly to own Garden (`CheckCurMainHomeScene` `0x1f4447c`), and added 06:00 JST rollover check on foreground return.
  - `ui/screens/menu.ts` (`showPopups`) + `styles.css`: rebuilt `Event_Popup.plist` + `Event_Popup_Cell_*.plist` 1:1 (slate `#373e4d` top bar with configured `brandName()`, crisp `×`, per-cell colors, period format, ending-soon tag, per-`aid` `cookieTime` tracking, synchronous `window.open` inside click for iOS Safari, immediate dialog close resolution).
- **Footprint Pad bubble visitor profile pictures ("Footprint Pad"):**
  - `web/src/avatar/effects.ts`: added per-slot generation counter and synchronous slot claim in `EffectSet.replace()` + `EffectSet.clear()` so `draw()` → `image('foot_stamp_node.png')` can never overwrite a visitor's photo with the transparent 90×90 placeholder; added `discCropBox()` (centered cover crop for uploaded photos; head-circle crop matching `.sb-ava-circle` for Cherry's 260×260 `/cherry/avatar/` renders).
  - `web/src/net/gardenWs.ts`, `ui/gardenView.ts`, `world/gardenRenderer.ts`: decoded `lastAid` (field 1) and fields 4/6 from `FootprintIconInfo.last_user_profile`; resolved missing or 404'd visitor photos via `/v4/profile/<lastAid>` (`wholeProfile` fallback); reset/cleared pad photo state cleanly on leave/clear/error.
  - `web/src/net/urls.ts`, `internal/bridge/server.go`, `world/interior.ts`, `net/cache.ts`: kept `/lineplay/`, `/r/lineplay/`, `/img/read/lineplay/`, and `/cherry/avatar/` off `cdnHost`; proxied `/r/lineplay/` to Cherry; sniffed PNG/JPEG/WebP/GIF magic bytes in `decodePng()` for Safari; honored `Cache-Control: no-store` in `AssetCache`.

### HANDOFF ACCEPTED — 2026-12-29, 21:38

- **Context read:** `.agents/{AGENTS,PLAN,CONTRACT,REFERENCE,HISTORY,MASTERPROMPT}.md` in full.
- **Git & repo hygiene verified:** `main...origin/main` clean at `0e169d8`; `.opencode/line-play-artifacts` confirmed ignored (`.gitignore:17:.opencode/`); `D:\Dev\projects\Cherry` and `D:\Dev\projects\Raspberry` untouched and strictly read-only. Owner authorized read-only Cherry logs/DB inspection for this session.
- **Deployed live (`7a0ec35`, 2026-12-30):** Shop/Gacha thumbnail blowout fix + multi-strip room wallpapers (`wall_l_1..3` / `wall_r_1..3`), 1:1 Closet (`Closet.plist` / `ClosetCell.plist` / `NaClosetLayer`) with Currently Wearing tab, Makeup, and Styling, plus Custom Room Music (`RUMP*`, cat 34, `BGM.ogg`) and Room Voice (`RUVO*`, cat 35, `INTER_SOUND.ogg`) items — all committed, pushed, deployed, and externally verified.
- **Deployed live (`e01fedc`, 2026-12-30):** 1:1 horizontal scrollbars (`arts::CTableViewScrollBar`), Room Deco mobile 3-tile 1:1 layout, and cross-screen horizontal-strip audit (Room Deco, Face Shop, Edit Garden, Avatar Pic, Atelier, Butler Skin Shop, Emote tray).
- **Deployed live (`2662106`, 2026-12-30):**
  - **Room Deco desktop `Back` button & icon tooltips (`web/src/ui/roomView.ts`):** Verified `[S]` in raw ARM64 disassembly that `NaMyRoomEditLayer::OnPopupButton` (`0x2149bec`, `0x2149c60..0x2149c90`) genuinely stays in Room Edit when `NO` (`W2 == 7`) is tapped on `"Save and move to your room?"` (`1013`), and discarding requires bottom-left `BTN_RESET` → `Reset` (`1094` → `ReloadInObjectdata` `0x20e5a48`) then `BTN_BACK`. Renamed the misleading desktop `CANCEL` button (`#room-btn-exit-edit`) to `Back` (matching `RoomEdit.plist` `BTN_BACK`) and added `title` tooltips to the bottom Room Edit icon buttons (`Reset`, `Recycle`, `Show items`/`Hide items`).
  - **1:1 Live ChatBar expand/minimize & 0.3s slide animation (`web/src/ui/chatBar.ts`, `web/src/styles.css`):** Verified `[S]` in `WorldChatNotificationBg4.plist`, `NaWorldChatListLayer` (`InitUI` `0x1b72530`, `ExpandChattingView` `0x1afa52c`, `MinimalizeChattingView` `0x1b336e8`, `SetVisibleChattingUpDownBtn` `0x1b334cc`, `CButtonHandler` `0x1b337e0`, `NaKeyBackClicked` `0x1b33ac4`), and `NaRoomPartyChatListLayer` (`0x1ef8e48`, `0x1ef9018`, `0x1ef9264`). Moved `.lp-chat-tab` (`world_deco_chat_indicator.png` / `_down.png`) inside the dark `.lp-chat-box` (`world_bg_theme_04.png`) with crisp contrast so the white chevron is clearly visible on bright Squares; enabled clicking `.lp-chat-log` to toggle both expand & minimize (`BTN_BLOCK_BG` tag `109`, ignoring text selection), tapping the scene canvas, or pressing `Escape` (`NaKeyBackClicked`); added the 1:1 `0.3s` slide animation (`CCMoveTo(0.3f)` + `CCEaseOut(0.2f)` `powf(t, 5)` via `cubic-bezier(0.75, 0, 1, 1)` with chevron hidden during the slide and revealed on finish). Verified `[V]` in isolated local lab via Charlotte on Desktop (`1920×911`) and Mobile (`390×844`).
  - **Square-to-Square & Leave-to-Square out-of-bounds spawn fix (`web/src/world/squareRenderer.ts`, `web/src/world/isoView.ts`, `web/src/ui/squareView.ts`, `web/src/world/roomRenderer.ts`, `web/src/ui/roomView.ts`):** Investigated a live player report via authorized read-only Cherry DB/log queries (`2026-12-29 20:24..20:47`): `SquareRenderer.setRoster()` retained `this.actors` across direct Square switches and `Leave` → Square re-entries and called `putActor(..., teleport = false)`, keeping the previous Square's pixel position (and stale seat/pose/pet). Switching from LINE Park (`theme=16`, `180×180`, spawn `(8120, 3920)`) into LINE Café (`theme=3`, `160×160`, spawn `(6480, 2940)`) left the avatar at `(8120, 3920)` → LINE Café tile `(83, 40)`, 18 tiles inside the 26-tile blocked perimeter ring (`y=30..56`), trapping the avatar with 0 possible moves until leaving the Square tab entirely. Verified `[S]` in `libgame.so` (`NaWorldManager::ClearWorldMapSquareToSquare` `0x1879cb0` → `_ClearWorldCommon` `0x1879b70` + `AddHeroToWorld_2_0` `0x18fe9cc`): added `SquareRenderer.clearWorld()`, cleared actors/pets/marks on `setRoster()` and `leaveCurrentSquare()` / `handleEnterResult()`, passed `teleport = true` in `SquareRenderer.upsertPlayer()` and `RoomRenderer.setLocalActor()`, cleared `seat`/`pose`/`action`/`onArrive`/`speed` on `IsoView.putActor(..., true)`, and guarded `IsoView.walkTo()` while `mapLoading` is in flight. Verified `[V]` in isolated local lab via Charlotte (LINE Park → LINE Café direct switch and `Leave` → LINE Park → `Leave` → LINE Café: exact server spawn moves `(8120, 3920)` and `(6480, 2940)` in Cherry logs) plus new unit tests in `web/src/world/square.test.ts`. All external checks passed (`200` on `/`, `index-C6zCvE_-.js`, `index-StvQXOGB.css`, `/api/health`, `/api/bootstrap`, preview image; `401` on `/v4/popup/isExists`).


---

## Archived Handoff Pair — 2026-12-30 (Cherry `e1c4724` web-bridge IP contract & `ClientIP` trusted-proxy hardening)

### HANDOFF INITIATED — 2026-12-30, 03:47 (`470585b` live; expect Cherry's agent to have updated Cherry between sessions)

**Resume here.**
1. Read `.agents/{AGENTS,PLAN,CONTRACT}.md`; [REFERENCE.md](REFERENCE.md) by subject when you need it.
2. Verify Git: `main` = `origin/main`, clean; `git check-ignore -v .opencode/line-play-artifacts`. Cherry and Raspberry are strictly read-only.
3. **Check Cherry (strictly read-only)** on resume (`git -C D:\Dev\projects\Cherry log --oneline -n 5` and Cherry's `.agents/{PLAN,CONTRACT}.md`): Cherry's agent is expected to have worked on Cherry between sessions (in particular, fixing Strawberry players showing as "Unknown" country in Cherry's staff panel — see below — and potentially other changes). Check if Cherry changed its expected bridge header, config, or contract, and conform Strawberry to Cherry if needed.
4. Append **HANDOFF ACCEPTED** below, then ask the owner what is next. (Note: read-only Cherry DB/log authorization was granted per-session only — ask again if a new question needs Cherry logs/DB.)

**Where things stand.**
- **Live since 2026-12-28**, on the owner's VPS beside Cherry, for real players. The running build is `470585b` (deployed 2026-12-30 03:43, externally verified `200` on `/`, `index-CQJ465_8.js`, `index-StvQXOGB.css`, `/api/health`, `/api/bootstrap`, preview image, and `401` on `/v4/popup/isExists`); this handoff commit touches only `.agents/PLAN.md`. Where it runs, how it is updated and how it is taken away is in the agent's private memory (`production-deployment`), never in this repository.
- **Asset minimalism verified live:** production serves only the APK-bundled `avatar-data` (~8.7 MB) and APK-only `ui` subset (~4.7 MB, 335 files + `preview.jpg`, no `sound-dir`); everything else (patcher UI, sounds, items, animations, maps, `/cherry/*`, `/lineplay/*`) is served by Cherry. Zero assets were added to the server or repo in this session.
- **Gate green:** `scripts/gate.ps1` passes (`check-repo`, `gofmt`, `go vet`, Go race tests, `CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build`, `tsc --noEmit`, 52 files / 182 Vitest tests, Vite build). Nothing runs in the lab, no background tasks are active, and no IDA `.i64` copy is left (only the old 2026-12-27 crash folder in `ida\`, untouched). Charlotte has only the owner's live `tab-1` open — never touch, click, or reload it without explicit approval.
- **Expected Cherry-side work between sessions:**
  - **Staff Geography "Unknown" country for Strawberry players:** Owner was given a prompt for Cherry's agent explaining that Cherry records raw loopback `127.77.0.x` in `player_ips` (`internal/web/http.go` `handleCreateSession`/`handleCheckSession` and `internal/lpn/{login,transport}.go`) instead of reading Strawberry's real browser IP (`X-Strawberry: aid=<aid> ip=<client-ip>` from `internal/bridge/tag.go` on loopback `127.77.0.0/24` peers) and avoiding loopback overwrites on `:10000`/`:10123`. Verify what Cherry's agent chose on resume — if Cherry adopted `X-Strawberry` as-is, Strawberry needs no change; if Cherry chose a different header or bridge option, conform Strawberry to it.
  - **Shared links (`af03cc3`, `links.web-url`):** Check if Cherry deployed it too; until deployed on Cherry, Share Diary and Share Your Room say "This feature is not offered." while incoming links already work in Strawberry.
- **Players who reported faults** and drafted texts live in private memory (`player-reports`); the owner writes to them.

**Done in this session (`7a0ec35`, `e01fedc`, `2662106`, `470585b` — all verified `[S]` in `libgame.so` + Cherry and `[V]` in isolated local lab via Charlotte; details in REFERENCE):**
- **Multi-strip Room Wallpapers & Shop/Gacha thumbnails (`7a0ec35`):**
  - Reconstructed multi-strip wallpaper rendering (`wall_l_1..3` / `wall_r_1..3` driven by `1409_iteminfo.artsitem` field 17, `wallStrips`) in `web/src/world/{interior,roomRenderer,wallpaper}.ts` (fixes wallpapers like Soft Blue Dot rendering stretched/weirdly) and fixed Shop/Gacha thumbnail blowout.
- **1:1 Closet (`Closet.plist` / `ClosetCell.plist` / `NaClosetLayer`) & Custom Room Music/Voice (`7a0ec35`):**
  - Rebuilt Closet stage, 3 major tabs (`Closet`, `Makeup`, `Styling`), 8 Closet sub-tabs including the **Wearing** (`50000` hanger) tab (`SetEquipList` `0x204482c` / `SetFaceEquipList` `0x2044af8`), 4-column grid with red checkmarks and trailing `SHOP` filler cells, Makeup unequip restoring `basicFaceList`, and footer controls.
  - Added Custom Room Music (`RUMP*`, cat 34, `<itemFolder>/BGM.ogg`, `PlayInteriorBGM` `0x2283208` + live Room Deco updates + `UENVI` mapped under Audio tab) and Room Voice (`RUVO*`, cat 35, `<itemFolder>/INTER_SOUND.ogg`, `StartInteractionSound` `0x29f78ec`).
- **1:1 Horizontal Scrollbars & Mobile Room Deco 3-tile Strip (`e01fedc`):**
  - Added 1:1 `arts::CTableViewScrollBar` (`web/src/ui/hscroll.ts`) + mobile 3-tile Room Deco strip (`107×149 pt` cells padded to multiples of 3, `BTN_MENU_BACK` pinned left, trailing `SHOP` filler cells) and audited all horizontal strips (Room Deco, Face Shop, Edit Garden, Avatar Pic, Atelier, Butler Skin Shop, Emote tray).
- **Room Deco Desktop `Back` Button & Tooltips (`2662106`):**
  - Confirmed `[S]` in ARM64 disassembly that `NaMyRoomEditLayer::OnPopupButton` (`0x2149bec`) intentionally stays in Room Edit on `NO` (`W2 == 7`) for `"Save and move to your room?"` (`1013`); discarding is via `BTN_RESET` → `Reset` (`1094`) then Back. Renamed desktop `#room-btn-exit-edit` from `CANCEL` to `Back` and added hover `title` tooltips on Room Edit icon buttons.
- **1:1 Live ChatBar Minimize & `0.3s` Slide Animation (`2662106`):**
  - Reconstructed `WorldChatNotificationBg4.plist` / `NaWorldChatListLayer` / `NaRoomPartyChatListLayer` (`web/src/ui/chatBar.ts`, `web/src/styles.css`): moved the chevron inside the dark `.lp-chat-box` with crisp contrast, enabled minimize on top chevron / `.lp-chat-log` (`BTN_BLOCK_BG` tag `109`) / canvas tap / `Escape` (`NaKeyBackClicked` `0x1b33ac4`), and matched the `0.3s` `CCEaseOut(0.2f)` (`t^5`, `cubic-bezier(0.75, 0, 1, 1)`) slide animation hiding the chevron during transition.
- **Square-to-Square & Leave-to-Square Out-of-Bounds Spawn Fix (`2662106`):**
  - Confirmed in Cherry's live logs for a player report that switching directly or via `Leave` from LINE Park (`180×180`, `(8120, 3920)`) into LINE Café (`160×160`, `(6480, 2940)`) kept LINE Park's coordinates (tile `(83, 40)`, deep inside LINE Café's blocked perimeter) because `SquareRenderer.setRoster()` called `putActor(..., teleport = false)` without clearing actors.
  - Matched `NaWorldManager::ClearWorldMapSquareToSquare` (`0x1879cb0`) + `AddHeroToWorld_2_0` (`0x18fe9cc`): added `SquareRenderer.clearWorld()`, cleared actors/pets/marks on `setRoster()` / `leaveCurrentSquare()` / `handleEnterResult()`, teleported on `upsertPlayer()` and `RoomRenderer.setLocalActor()`, cleared `seat`/`pose`/`action`/`onArrive`/`speed` on teleport in `IsoView.putActor()`, and guarded `IsoView.walkTo()` while `mapLoading` is in flight.
- **Square Entry 1:1 Always Opens Square List (`470585b`):**
  - Verified `[S]` in `libgame.so` (`NaGardenInNpcSummonStone::DoInteriorInteraction` `0x1edc080` → `CSceneChange::SceneChangeDirectByType(18)` `0x1ceb5a0` → `ReqPlayDetailWithGameID("lp_sq")`; `ClearWorldMapSquareToHome` `0x1879cb4`; `SCProcess::LoginProcess::ResponseProcess` `0x1fe5dc4` + `NaSquareConnector::OnPopupButton` `0x20525e0` resuming only after an unexpected disconnect `131074`).
  - Removed `this.returnTo = this.activeEnter` from `SquareController.unmount()` (`web/src/ui/squareView.ts`) and reset entry state (`returnTo = null`, `entering = false`, `inSquare = false`, `activeEnter = null`, `activeTheme = null`, `pickerOpen = true`) on intentional unmount so MENU → Square, Garden Warp Stone (Square Gem), and the dock Square tab always open the Square list (`NaWorldEnterThemeLayer`), while keeping dropped-connection recovery (`onStatus('disconnected')` while mounted) intact; added `SquareController.openList()` and routed `go('square')` while already on `'square'` (`web/src/main.ts`) to `openList()` (with `FaceShop.onClose` calling `render()` directly). Verified `[V]` in isolated local lab via Charlotte and unit test in `web/src/world/square.test.ts`.

### HANDOFF ACCEPTED — 2026-12-30, 04:06

- **Context read:** `.agents/{AGENTS,PLAN,CONTRACT,REFERENCE,HISTORY,MASTERPROMPT}.md` in full.
- **Git & repo hygiene verified:** `main...origin/main` clean at `7a30701` (`470585b` live); `.opencode/line-play-artifacts` confirmed ignored (`.gitignore:17:.opencode/`); `D:\Dev\projects\Cherry` and `D:\Dev\projects\Raspberry` strictly read-only and untouched.
- **Cherry check (read-only) & updates recorded:**
  - **Web players "Unknown" country fixed on Cherry (`e1c4724`, deploying today):** verified in Cherry's `internal/httpx/clientip.go` (`PlayerAddr`, `IsWebBridge`) and `.agents/{AGENTS,PLAN}.md`. Cherry reads `ip=` from `X-Strawberry` on `/v4/createSession` and `/v4/checkSession` only for peers in `server.web-bridge` (default `127.77.0.0/24`), and `:10000`/`:10123` sockets from the bridge no longer overwrite it. No Strawberry code changes are needed; locked the rule in `.agents/{AGENTS,CONTRACT}.md` to keep both `X-Strawberry` (`internal/bridge/tag.go`) and `127.77.0.x` (`internal/bridge/upstream.go`) unchanged unless coordinated with the owner first.
  - **Shared links live on Cherry:** Cherry's `PLAN.md` confirms `35f4833` + `d0d0c50` (`links.web-url`) went live on 2026-12-29 16:22 (unconfirmed on a phone yet).
  - **`ClientIP` trusted-proxy hardening deployed live (`8ee8d99`, 2026-12-30 04:15):** added `server.trusted-proxies` (`-trusted-proxies` / `STRAWBERRY_TRUSTED_PROXIES`, default loopback `127.0.0.0/8`, `::1/128` + Cloudflare published IPv4/IPv6 ranges; refuses `/0`, invalid entries, IPv4-mapped CIDRs, and zoned IPs; fails closed on unvalidated invalid config) and hardened `ClientIP` (`internal/bridge/ratelimit.go`) to honor `CF-Connecting-IP` only when `server.trust-cloudflare` is on, the TCP peer is inside the trusted proxies, and the header appears once with a single valid non-zoned IP. Gate green (`scripts/gate.ps1`), pushed, deployed via `strawberry-update.sh`, and externally verified (`200` on `/`, `index-CQJ465_8.js`, `index-StvQXOGB.css`, `/api/health`, `/api/bootstrap`, preview image, and `401` on `/v4/popup/isExists`).

---

## Archived Handoff Pair — 2026-12-30 (Shop tab caching, 1:1 custom avatar item actions, & 1:1 Settings + Delete Avatar)

### HANDOFF INITIATED — 2026-12-30, 04:16 (`8ee8d99` live)

**Resume here.**
1. Read `.agents/{AGENTS,PLAN,CONTRACT}.md`; [REFERENCE.md](REFERENCE.md) by subject when you need it.
2. Verify Git: `main` = `origin/main`, clean; `git check-ignore -v .opencode/line-play-artifacts`. Cherry and Raspberry are strictly read-only.
3. Append **HANDOFF ACCEPTED** below, then ask the owner what is next. (Read-only Cherry DB/log authorization is per-session — ask before inspecting Cherry logs/DB.)

### HANDOFF ACCEPTED — 2026-12-30, 17:33 (`d216a16` live)

Verified `main` = `origin/main` (`b0014f2`), clean working tree, `.opencode/line-play-artifacts` ignored, and read `D:\Dev\projects\Cherry\.agents` comprehensively (strictly read-only).

**Done in this session (`d216a16`, deployed live 2026-12-30 17:33 & externally verified):**
- **Shop tab caching & in-flight deduplication (`web/src/net/shopCache.ts`, `gameApi.ts`, `dressupView.ts`, `ui/screens/shop.ts`, `sell.ts`, `menu.ts`, `main.ts`):**
  - Added `TabCache<T>` keeping loaded tabs in memory per 06:00 JST game day (`gameDayKey`, shared with `menu.ts` `popupDayKey`), sharing in-flight requests between browsing and searching, and dropping failed loads so they can be retried.
  - Fashion Shop (`DressupController`): reuses cached tabs across browsing and searching, continues filtering out owned `closetItems` on every use so purchases vanish immediately without re-downloading tabs, and does not mutate cached rows when filling search names (`findRows`).
  - `tileShop` (`interiorShop`, `petShop`, `setShop`, `baseItemShop`, `giftShop`): reuses cached tabs via `createTileShopLoader` and clears `tileShop` caches after purchases/recycling (`clearTileShopCaches`) because their rows carry `existInven` (without evicting Fashion Shop tabs). `roomSets()` now treats only 404 as empty so network/5xx failures are dropped and retried.
  - Global expiry (`clearShopCaches` / `syncShopSession`): clears all shop caches at 06:00 JST, on error `61003` ("shop updated", both HTTP 4xx and `gift/send` 200 `{ result: { errorCode: '61003' } }`), on sign-out (`signedOut` / `onTaken` + `DressupController.reset()`), and on account or species changes.
- **Coalesced `refreshBalances()` (`RefreshCoalescer` in `web/src/net/shopCache.ts`, wired in `web/src/main.ts`):** combines calls arriving within 1 second into a single Gems/Cash fetch, schedules one final refresh if further changes arrive while a fetch is in flight, cancels pending refreshes on sign-out, and guards against stale post-sign-out responses via `loginEpoch`.
- **Unit tests (`web/src/net/shopCache.test.ts`):** 10 Vitest tests covering two searches in a row loading each tab only once (Fashion Shop and `tileShop`), in-flight deduplication, failed-load retry, owned-item filtering without refetch, `tileShop` purchase clearing, 06:00 JST / `61003` / sign-out / account / species expiry, `roomSets` 404 vs 5xx, and `RefreshCoalescer`.
- **Gate & live verification:** `scripts/gate.ps1` passed (`check-repo`, Go format/vet/race/linux-amd64 build, `tsc --noEmit`, 53 files / 192 Vitest tests, Vite production build). Deployed `d216a16` via detached `strawberry-update.sh`; externally verified `200` on `/`, `index-BioLsvSB.js`, `index-StvQXOGB.css`, `/api/health`, `/api/bootstrap`, preview image, and `401` on `/v4/popup/isExists`. Not yet exercised signed-in in a live browser (unit tests only).

**Done in this session (`5166e02`, deployed live 2026-12-30 18:21 & externally verified `200` on `/`, `index-D1Nm4NbQ.js`, `index-Bjku7F6B.css`, `/api/health`, `/api/bootstrap`, preview image, and `401` on `/v4/popup/isExists`):**
- **1:1 Custom Avatar Item Actions (`web/src/avatar/{artsitem,avc,colors,avatarRenderer}.ts`, `web/src/ui/dressupView.ts`, `avatarAction.test.ts`, `artsitem.test.ts`, `avc.test.ts`):**
  - `[S]` Reconstructed `SbItemTableLoader_Dress_V1..V3` (`0x2ac5640`, `0x2ac5690`, `0x2ac71f8`) → `SbItemTableLoader_ActionLoad` (`0x2ac2f74`) in `parseArtsItem`: reads trailing `hasAnim` PNG list, action state IDs (unconditionally appending `289` `action_preview` when non-empty), and `actionFiles` list.
  - `[S]` Reconstructed `AvActorManager::OpenAVCFile` (`0x29a3084`) item-action extra tracks (`a5 != 0`): `parseAvc(buffer, true)` reads item-owned `sounds2` (`SetSoundInfo` `a4=1`) and `anims2` (`SetAnimationInfo` `eResourceType=1`, `0x29a2be0`) so frame alignment stays intact and item-owned `.aniproj` effects load from the item's folder (`${itemBase}/${itemId}_${stem}.aniproj` or `actionFiles` match).
  - `[S]` Reconstructed `AvAvatar::GetAvatarActionItemCode` (`0x29ac79c`), `IsActionChangeAbleState` (`0x29ac74c`), `AvEquipItem::GetStateMatchItemcode` (`0x29b8cdc` reverse equip-history precedence — last equipped action item wins), and `AvObject::CreateObject` (`0x29b4478`) + `AvActor::CustomizeAction` (`0x29dabf0`) exact node tree: unflipped `actorRoot` holding `node 20` (`z = 0`, behind avatar), `flipRoot` (`z = 255`, flipped by `facingFlip`, containing `root` + `node 18` `-300` + limbs + `chestClone`/`specialNode` `255` + `node 19` `+300`), `node 21` (`z = 999`, in front of avatar), and `node 0`/`15` directly on `actorRoot` at `a.z`. Plays custom `idle_action` and `walk_action` across every scene (Garden, My Room, Room Party, Square, Circle Room, Profile, Magazine) and `action_preview_action` in Closet/Fashion Shop (`DressupController`).
  - `[V]` Verified in local lab Charlotte with real action items (`CUON0096A` using `node 20` background glow + `node 21` foreground feathers/petals in Closet `action_preview_action`, and `CUSH002Z1` Magicbox32 shoes taking reverse-equip precedence in Closet + live `idle_action` in My Garden — zero 404s, zero console errors).
- **1:1 Settings & Delete Avatar (`web/src/ui/screens/settings.ts`, `menu.ts`, `profile.ts`, `host.ts`, `main.ts`, `web/src/net/{cache,gameApi,socialApi}.ts`, `web/src/styles.css`, `settings.test.ts`):**
  - `[S]` Reconstructed the full Settings hierarchy from `libgame.so` + `settings_*.plist` + owner screenshots: cyan `#00bce2` header, `#f1f1f0` 20px group gaps, 54px white rows with inset hairlines and `44×44` `settings_deco_arrow.png` chevrons, all 7 groups in exact `NaSettingMainLayer::SettingData` (`0x19618cc`) order (`Profile`; `My Gems`/`My Cash`/`My Extra Hearts`/`My Items`/`My Tickets`/`My Fairy Dust`/`Lifetime VIP Exp` with original icons, live balances, and detail sub-screens without real-money Charge buttons; `Privacy` → `Diary` & `Global`; `Manage Friends` → `Blocked Avatars` with `Unblock` & `Pending` with `ADD`; `Notifications` with full App-off / App-on master-child coupling; `Do Not Disturb Mode` with Start/Finish time pickers; `Sounds` toggle; `Language Settings`; `Keyboard`; `Privacy Policy`/`Terms of Use`/`Help`/`Notices`; `About <brand>` + `Manage Storage` clearing Cache API via `clearAssetCache()`; `Delete Avatar`).
  - `[S]` Reconstructed `PROFILE` (`NaSettingProfileLayer` `0x195c6b4`: 110px portrait/badge/name/status card → `Edit Profile`, pink GMT+9 `Avatar Birthday`, `Avatar Code` copy screen, `Use Avatar on LINE Camera`, `Profile Background`, `Logout` confirmation) and `DELETE AVATAR` (`NaSettingProfileDeleteAvataPopupLayer`, `settings_profile05_deleteavatar_popup.plist`: warning `8020`, `#f7f7f7` code box with 30px red code, input + clear `X` button, hint `8022`, red `Delete Avatar` button, mismatch alert `8023`, permanent confirmation `15575`, `POST /v4/r/avatar/<aid>/<key>/<code>` + session logout).
  - `[V]` Verified visually in local lab Charlotte on desktop (`1440×900`) and phone (`390×844`) across Settings, Profile, My Items (`40 / 5,000`), Notifications (master-child switch persistence), Manage Storage (`OPTIMIZE`), and end-to-end Delete Avatar on a throwaway lab account (`POST /v4/r/avatar/19/... -> 200 OK` + clean return to sign-in; zero 4xx/5xx, zero console errors).
  - Note: owner's live account (`Discord 176577264555786240`, wearing `CUSH003EO` Magicbox59) was inspected read-only on Cherry to confirm exact `.artsitem`/`.avc` format, not signed in live; `Manage Friends > Blocked Avatars` unblock button with a real blocked account, `Do Not Disturb` time picker on iOS Safari, and non-English devices were not exercised in a browser.

**Done in this session (`84bb096`, deployed live 2026-12-30 18:55 & externally verified `200` on `/`, `index-Cyxfspfk.js`, `index-Bjku7F6B.css`, `/api/health`, `/api/bootstrap`, preview image, and `401` on `/v4/popup/isExists`):**
- **1:1 Custom Item Action Restart, `node 20`/`21` Reverse Flip & Clip Timing (`web/src/avatar/{avb,avc,avatarRenderer,effects}.ts`, `web/src/world/isoView.ts`, `web/src/render/stage.ts`, `web/src/ui/{dressupView,profilePopup,faceShop,intro,transition}.ts`, `web/src/ui/screens/{magazine,treasure}.ts`, `avb.test.ts`, `avc.test.ts`, `avatarAction.test.ts`, `isoView.test.ts`):**
  - `[S]` Reconstructed `AvActorManager::ChangeAction` (`0x29d055c`), `MoveStateAction` (`0x29d2238`), `AvActor::MoveNextActor` (`0x29d9a18`), `AvActor::MoveStop` (`0x29d9320`), `AvAvatar::UpdateEquipSprites` (`0x29ac300`), `_OpenAVBFile` (`0x299efdc`), and `OpenAVCFile` (`0x29a3084`) in `libgame.so`.
  - Added `ClipClock` + `activeClipKey` (`avatarRenderer.ts`), `syncActorAnim` (`isoView.ts`), `EffectSet.settled()` (`effects.ts`), `.avb` footer `totalDuration` (`avb.ts`), `.avc` sequence duration (`avc.ts`), `node 20`/`node 21` horizontal reverse flip (`UpdateEquipSprites`), negative `rAF` skew clamp, and `ClipClock` wiring across all avatar renderers so walking interrupts an item action and arrival restarts it cleanly from frame 0.
  - `[V]` Verified in local lab via Charlotte (`174_magicbox_32` & `487_VipApr_avatar_action`: walk interrupt, arrival restart from frame 0, front/back/left/right mirroring, Closet Rotate, Profile Popup; 0 console errors, 0 4xx/5xx across 1,000 requests).

**Done in this session (`769716b`, deployed live 2026-12-30 19:29 & externally verified `200` on `/`, `index-C4sFdFXA.js`, `index-Bjku7F6B.css`, `/api/health`, `/api/bootstrap`, preview image, and `401` on `/v4/popup/isExists`):**
- **1:1 Room → Garden Cloud Transition & Full Sign-In Garden Transition (`web/src/ui/{transition,transition.test}.ts`, `web/src/main.ts`, `web/src/audio/soundEngine.ts`):**
  - `[S]` Reconstructed `NaMyRoomUI::OnBackBtnTouch` (`0x221e928`), `NaMyRoomBaseScene::MsgProc` (`0x22835a8`), `CSceneManager::changePrev` (`0x1c8cbc8`), `NaSceneLoadingActionLayer::ShowBeginAction` (`0x1c8a8a0`), `ShowHoldAction` (`0x1c85820`), and `ShowEndAction` (`0x1c85dc4`) in `libgame.so`, plus `cloudts.aniproj`, `ct_sound.awd`, `CommonHomeRoomTop.plist`, and `MyroomMenu.plist`.
  - Confirmed `scene_action = 12` (`curtain`) is used ONLY for Interior Set Shop Preview (`depth == 305`); leaving Room (`302`/`303`/`304`) back to Garden plays `scene_action = 11` (`cloud`, with embedded `cloud_in` `dwSoundID="125"` `potal_turn_cloud.ogg` and `cloud_out` sound `119`). Added `resolveTabTransition()` in `transition.ts` and `'cloud_in'` in `soundEngine.ts`.
  - Removed `covered = true` from `loadBootstrap()` in `main.ts` (which skipped `000_garden_in` on Discord OAuth `/?auth=ok` return), deferred `enterAccount()` until `000_garden_in` finishes covering the screen (eliminating premature top-HUD flash), awaited `transition.preload()` in `handleSignIn()`, anchored `t.start`/`t.begun` on the first live `rAF` tick so frame 0 is never clipped, prioritized `mygarden` symbols in `preload()` with per-move symbol checks in `run()`, and rendered the z=5/6 indicator continuously from `in` through `hold` (matching `ShowBeginAction`, cleared on `out`).
  - `[V]` Verified visually in isolated local lab via Charlotte (white clouds + spinning ring on Room → Garden, full `000_garden_in` closing leaves + swaying `MY GARDEN` crest from frame 0 on Login → Garden and `/?auth=ok` reload; 0 console errors, 0 4xx/5xx across 1,269 requests) plus 8 unit tests in `web/src/ui/transition.test.ts` (56 files / 217 Vitest tests passing).

---

## Archived Handoff Pair — 2026-12-30 (`769716b` → `ad42008`)

### HANDOFF INITIATED — 2026-12-30, 19:30 (`769716b` live)

**Resume here.**
1. Read `.agents/{AGENTS,PLAN,CONTRACT}.md`; [REFERENCE.md](REFERENCE.md) by subject when you need it.
2. Verify Git: `main` = `origin/main`, clean; `git check-ignore -v .opencode/line-play-artifacts`. Cherry and Raspberry are strictly read-only.
3. Append **HANDOFF ACCEPTED** below, then ask the owner what is next. (Read-only Cherry DB/log authorization is per-session — ask before inspecting Cherry logs/DB.)

### HANDOFF ACCEPTED — 2026-12-30, 22:32

- **Context read:** `.agents/{AGENTS,PLAN,CONTRACT,REFERENCE,HISTORY,MASTERPROMPT}.md` in full.
- **Git & repo hygiene verified:** `main...origin/main` clean at `c7a0fb7` (`769716b` live); `.opencode/line-play-artifacts` confirmed ignored (`.gitignore:17:.opencode/`); `D:\Dev\projects\Cherry` and `D:\Dev\projects\Raspberry` strictly read-only and untouched.
- **Live deployed (`ad42008`, 2026-12-30 23:24):** pushed to `origin/main` and updated on the VPS via `strawberry-update.sh` (Cherry untouched). Externally verified (unauthenticated GETs only): `200` on `/`, `/assets/index-Bpo9eHBx.js` (696,961 B), `/assets/index-CFLiBNcj.css` (238,266 B), `/api/health` (`{"ok":true}`), `/api/bootstrap` (`loggedIn: false`), preview image (131,345 B), and `401` on `/v4/popup/isExists`.
- **Built (`ad42008`, live): Keep scroll position & loaded items after purchasing across shops (QoL):**
  - **Fashion Shop & Color Shop (`web/src/ui/dressupView.ts`):** `buyCart()` no longer calls `loadFashion(this.fashionTab)` (which reset `fashionShown` to 48, emptied `fashionRows`, cleared active `shopQuery`, rendered `"Loading"`, and clamped `.sb-studio-scroll.scrollTop` to `0`). Instead it filters newly owned items out of `fashionRows` (reusing the cached tab via `fashionOf`) and active search `found` in place, keeping `fashionShown`, `shopQuery`, and `scrollTop` intact (`data-keep="fashion:<tab>:<query>"` resets to top only on tab switch or search change). Extracted `saveOutfit(fromBuy)` to avoid double-renders and `loadDye(keepNotice)` so buying/applying colorants keeps scroll and status notice. Disconnected `shopObserver` on redraw/unmount with `{ root: scrollEl, rootMargin: '200px' }`.
  - **ScreenHost & secondary shops (`web/src/ui/screens/{host,shop,garden}.ts`):** Added `captureScrolls` / `restoreScrolls` to `ScreenHost` so same-screen post-purchase refreshes (`host.show()` in Worn items, Wish List, Bait Shop, Boss Coin Exchange, Ride Exchange, Circle Skin Shop, Atelier Blueprints, Butler Skin Shop) and child-screen returns (`host.open()` → `host.replace()` → `host.back()` in Gifts, Gacha, Atelier) preserve body and inner scroll offsets without double-hiding parent screens. Updated `pagedGrid` (`initialCount`, `onMore(shown)`, observer cleanup) and `tabs` (`initial`), preserved `tileShop` tab/query/pagination/scroll across child screens (`giftShop` → `giftSend` → `host.back()`, `petShop` → `petBookScreen`), marked bought pet rows `existInven = true` locally, kept scroll on `remodelShop` & `petBookScreen` refreshes, tracked `gachaMachine` `Item List` pagination across `gachaResult`, and kept `pickedId` in Butler Skin Shop.
  - **Verified:** 6 new unit tests in `web/src/ui/shopScroll.test.ts`; `scripts/gate.ps1` green (57 files / 223 Vitest tests, Go `-race`, Linux `amd64` build, Vite production build); live `[V]` in isolated local lab via Charlotte on Desktop (`1920×911`) & Phone (`390×844` iframe): Fashion Shop browse (`scrollTop` `2160→2160`), Fashion Shop search (`1800→1800`, 96 tiles kept, query preserved), Phone Fashion Shop (`1400→1400`), Interior Shop (`6830→6830`, 240 tiles), Gifts Shop `Interior` tab (`4230→4230`, 163 tiles + tab kept after sending gift), and Gacha machine (`400→400` after 1x play & OK). Zero JS console errors, zero API 4xx/5xx.
  - **Not tested live in browser (scroll QoL):** Color Shop dye purchase, Worn items / Bait Shop / Boss Coin Exchange / Ride Exchange / Circle Skin Shop / Atelier Blueprint / Butler Skin Shop / Remodel / Minipet Book live purchases (covered by `ScreenHost` unit tests in `shopScroll.test.ts`), and real iOS Safari / Android physical devices.
- **Built (`ad42008`, live): Shop ascending/descending sort (QoL) & 1:1 Fashion Shop / Closet reset (`[S]` + `[V]`):**
  - **1:1 Fashion Shop & Closet Reset + Native Base Hair/Fur Preview (`web/src/avatar/colors.ts`, `web/src/ui/closetLogic.ts`, `web/src/ui/dressupView.ts`):**
    - Verified in `libgame.so` + `FashionShop.plist`: added `BTN_RESET #506` (`common_btn_reset.png`) to Fashion Shop's footer beside `BUY`, opening the 1:1 `CommonActionsheet.plist` bottom sheet (`"Restore last saved version"` / `"Remove all hair and clothes"` — strings `1117` / `1116`, `NaFashionShopLayer::CButtonHandler` `0x173f130` case `506`, click SFX).
    - `"Restore last saved version"` (`ResetAvata` `0x172ae8c`) clears cart and undressed state, restores saved outfit & dyes, keeps tab/sort/search/pagination/scroll intact.
    - `"Remove all hair and clothes"` (`DefaultAvata` `0x172b448` / `DefaultAvatarSet` `0x170ada0`) clears cart and switches Fashion Shop's try-on baseline to face-only (`HE/EB/EY/NO/MO` human, `EY/NO/MO` animal), so subsequent try-ons and buys layer onto the stripped avatar; `saveOutfit` strips all 9 native base codes (`NATIVE_BASE_CODES`, `RequestSaveAvatar` `0x1739438`).
    - Added `withPreviewBase` (`CUHA00001` male, `CUHA00004` female, `CAFA0005O` animal — `InitAvatarBaseItem` `0x29a7f84` / `AvAvatar::_FillEquipBaseSlot` `0x29b0728`) in `DressupController.emitAppearance()` so undressed or hairless avatars in both Closet and Fashion Shop render native base hair/fur + base clothes instead of appearing bald.
    - Tightened Closet's `"Restore last saved version"` to match `NaClosetLayer::ResetAvatar(false)` (`0x2046d2c`, tab-scoped: Closet restores clothes/hair keeping unsaved Makeup, Makeup restores Makeup keeping unsaved clothes, Styling restores all), added `title="Reset"` + click SFX, and stripped synthetic unowned base codes (`stripUnownedBaseCodes`) so Cherry's `AppearanceItemCodes` never pollute Closet's Wearing tab.
  - **Shop Ascending / Descending Sort QoL (`web/src/ui/screens/shop.ts`, `web/src/ui/dressupView.ts`, `web/src/styles.css`):**
    - Added pure `orderRows` (`'asc' | 'desc'`, non-mutating) and compact `.lp-shop-tools` toolbar pairing Search with an `↑ Asc` / `↓ Desc` toggle button across Fashion Shop and every `tileShop` (Interior, Pets, Sets, Gifts, Colorant Base Items).
    - Toggling sort resets to page 1 at scroll `0` while keeping active tab and search query; `Desc` stays active across tab switches inside the same shop, survives purchases in Fashion Shop (preserving scroll) and temporary child screens in `tileShop` (e.g. `giftShop` → `giftSend` → `host.back()`), and resets to `Asc` when leaving/closing the shop.
  - **Verified:** Added unit tests in `web/src/ui/closetLogic.test.ts` (9 tests) and `web/src/ui/shopScroll.test.ts` (11 tests); `scripts/gate.ps1` green (57 files / 229 Vitest tests, Go `-race`, Linux `amd64` build, Vite production build); live `[V]` in isolated local lab via Charlotte across desktop (`1440×900`) and phone (`500×819`) layouts: Closet reset (base hair `CUHA00004` + base tee/jeans/sneakers verified visually, not bald) + restore, Fashion Shop `↑ Asc` ↔ `↓ Desc` (browse & search), Fashion Shop `#fashion-btn-reset` action sheet → `"Remove all hair and clothes"` → try-on + buy (`scrollTop` `1417→1417`, `Desc` kept, saved outfit stripped of old hair/clothes) → `"Restore last saved version"`, Interior Shop `Asc`/`Desc` across tabs (`Recommended` & `Wallpaper`), and Gifts Shop `Desc` + `Interior` tab + `scrollTop: 950` restored across `giftSend` → `Back`. Zero JS console errors, zero `/v4/*` 4xx/5xx.
  - **Not tested live in browser (Round 2):** Animal (`foxy`) and Male accounts live in Fashion Shop / Closet reset (covered by unit tests in `closetLogic.test.ts` and `shopScroll.test.ts`), Pets / Sets / Colorant Base Items `tileShop` sort live (shared `tileShop` implementation covered by unit tests + Interior/Gifts live), Closet Makeup/Styling tab-scoped restore live (covered by unit tests), and real iOS Safari / Android physical devices.
- **Built (`ad42008`, live): 1:1 `"Saved!\nWhat next?"` popup (`NaProfileSaveAndDiarySharePopup`, `[S]` + `[V]`):**
  - Reconstructed `profile_avatar_background_popup.plist` + `NaProfileSaveAndDiarySharePopup` (`0x1ff1dd4`–`0x1ff224c`) as `showSavedNextPopup()` in `web/src/ui/dom.ts`, wired into `offerPicture()` in `web/src/main.ts`, styled in `web/src/styles.css` (300×215 pt `common_bg_popup.png` card, top-right `common_btn_close_new.png` `X` with `FX_delete_st` SFX, `16pt` regular black `"Saved!\nWhat next?"`, coral `profile_btn_go_camera.png` `"Take profile picture"`, mint `profile_btn_go_share_diary.png` `"Share to Diary"`, `rgba(0,0,0,0.6)` backdrop, no bottom `Close` button; all 4 textures served by Cherry `/arts_ui_en_*`).
  - **Verified:** Unit test in `web/src/ui/shopScroll.test.ts` (12 tests); `scripts/gate.ps1` green (57 files / 230 Vitest tests); live `[V]` in isolated local lab via Charlotte (`500×819`, exact 300×215 pt card / 168×42 pt buttons / 7pt gap / 37.5pt top & bottom margins verified visually by screenshot; `X`, `"Take profile picture"` → `Select background`, and `"Share to Diary"` → `Avatar Pic` all verified; 0 console errors, 0 `/v4/*` errors). Temp IDA copy `libgame-saved-popup.i64` closed and deleted.
  - **Not tested live in browser (`Saved!` popup):** Desktop wide viewport (`1440×900`) screenshot and real iOS Safari / Android physical devices (same `--pt` CSS layout verified on `500×819`).
- **Built (`ad42008`, live): 1:1 `CImageNumber` footprint counter spacing & 9-slice count badges (`[S]` + `[V]`):**
  - Reconstructed `arts::CImageNumber` (`0x2b4ca98`/`0x2b4e3ac`/`0x2b4da18`/`0x2b60b68`), `NaGardenUILayer::MsgProc` (`0x1f9e670`)/`SetFootStep` (`0x1f41818`), and `NaAniButton::AttachUnknownCount` (`0x20c33bc`):
    - **Profile footprint counter (`HomeNew.plist` `#614`/`#616`):** fixed `.lp-prints` (`web/src/styles.css`, `footprintDigitsHtml()` in `web/src/ui/dom.ts`, `web/src/main.ts`) to exact `overlapPixel = 5.0 pt` (`margin-right: calc(-5 * var(--pt))`, `:last-child { margin-right: 0 }`), `posY = +1.5 pt` lift, `inset_x = 13 pt` on `homenew_profile_counting_bg.png`, and `9,999+` cap with `homenew_profile_counting_plus.png`.
    - **Footprint Pad NPC bubble (`HomeNew_VisiterBalloon_count.plist` `#113`/`#114`):** updated `drawCount()` & exported `visitorBalloonCountLayout()` (`web/src/world/gardenRenderer.ts`) to exact `overlapPixel = 3.0 pt` (`6px @2x`, step `10.4px`) and pill width `max(38, contentWidth + 10)` (`38px` circle for 1–2 digits, `46.8px` pill for `99+`).
    - **Other 9-slice count badges audited across Strawberry:** fixed `.lp-nw-bell i` (`News.plist` `#33`) and `.lp-recycle-footer b` (`ClosetEdit.plist` `#14`) in `web/src/styles.css` to use `border: 0 solid transparent` + `border-image-width` + compact padding instead of fixed `border-width` under `border-box`.
  - **Verified:** Added 2 unit tests in `web/src/ui/shopScroll.test.ts` (14 tests); `scripts/gate.ps1` green (57 files / 232 Vitest tests); live `[V]` in isolated local lab via Charlotte (`500×819`, visually verified both `[footprints] 2` / `[footprints] 9,999+` in `.lp-prints` at exact `48.5×22 pt` and the live Footprint Pad NPC bubble `1` on the Garden canvas; 0 console errors, 0 `/v4/*` errors). Temp IDA copy `libgame-footprint-nums.i64` closed and deleted.
  - **Not tested live in browser (counters):** Multi-digit (`12`, `99+`) live count on the Footprint Pad NPC bubble (verified via unit test `visitorBalloonCountLayout` and pixel render preview), live News bell & Recycle badges, desktop wide viewport screenshot, and real iOS Safari / Android physical devices.

---

## Archived Handoff Pair — 2026-12-30 / 2026-12-31 (`ad42008` → `ac03eb4`)

### HANDOFF INITIATED — 2026-12-30, 23:27 (`ad42008` live)

**Resume here.**
1. Read `.agents/{AGENTS,PLAN,CONTRACT}.md`; [REFERENCE.md](REFERENCE.md) by subject when you need it.
2. Verify Git: `main` = `origin/main`, clean; `git check-ignore -v .opencode/line-play-artifacts`. Cherry and Raspberry are strictly read-only.
3. Append **HANDOFF ACCEPTED** below, then ask the owner what is next. (Read-only Cherry DB/log authorization is per-session — ask before inspecting Cherry logs/DB.)

### HANDOFF ACCEPTED — 2026-12-31, 02:35 (`44bc53d` clean)

- **Context read:** `.agents/{AGENTS,PLAN,CONTRACT,REFERENCE,MASTERPROMPT}.md` and top of `HISTORY.md`.
- **Git & hygiene verified:** `main` = `origin/main` at `44bc53d`, working tree clean; `.opencode/line-play-artifacts` confirmed ignored by `.gitignore:17`. Cherry and Raspberry untouched (read-only).
- **Live deployed (`ac03eb4`, 2026-12-31 03:36):** pushed to `origin/main` and deployed via detached `strawberry-update.sh` (Cherry untouched). Externally verified (unauthenticated GETs/POST only): `200` on `/`, `/assets/index-CuVObyB5.js` (716,368 B), `/assets/index-D58xIvAb.css` (242,349 B), `/api/health` (`{"ok":true}`), `/api/bootstrap` (`loggedIn: false`), preview image (131,345 B), and `401` on `/v4/popup/isExists` and `/api/room/preset/save/1`.
- **Built (`ac03eb4`, live; `[S]` + `[V]` details in `REFERENCE.md`):**
  1. **Closet Stylings tab 1:1 live avatar previews (`Closet_StylingCell.plist`):** 4-column `80×189 pt` grid rendering the player's actual avatar wearing each saved styling via shared `AvatarEngine` (`shop_idle`, facing left, `0.43`/`0.46` scale, dyes + `basicFaceCodes` + `withPreviewBase`), favorite/delete/unlock/replace (`POST /v4/style/slot/{purchase,modify}`).
  2. **High Five & Room Party bubble tap visual 1:1:** keeps underlying bubble visible with `aniButtonSqueeze` bounce and overlays `19_prograss` on top (`AttachLoadingAni`).
  3. **1:1 Private Chat (DM) live avatars (`AvatarChatRoom.plist`):** no circular portraits on 1:1 DM bubbles; both full-body live animated `idle` avatars stand facing each other above the composer over `chatting_bg.png` + `chat_bg_gra.png`, clickable to open profiles; outgoing `Read` + timestamp right-aligned.
  4. **QoL Enter-to-chat:** pressing unmodified `Enter` in Squares, Room Parties, and Circle Rooms opens & focuses `ChatBar` (guarded by `canOpenChatOnEnter()`).
  5. **Circles UI 1:1 (`Circle_Info_Top_Cell.plist`, `Circle_Join_Hire_Cell.plist`):** hero room-skin banner with dim overlay, rank emblem, `"Circle formation date YYYY/MM/DD"`, centered `20 pt` 9-slice member count + `6 pt` gap + `"Invite Restrictions"` pills, and `is-no-intro` shift on join/hire cards.
  6. **Garden buttons sign-in animation (`mainhome_button.aniproj` `button_00`):** `0.1 → 1.1` sin ease-out (`0–297 ms`), `1.1 → 1.0` linear (`297–429 ms`), `150 ms` per-column stagger, sound `69` (`fx_av_move_6`), triggered after `transition.done()`.
  7. **Unsaved-changes leave prompts (`10056` `"Changes have not been\nsaved. Continue?"`):** prompted leaving Closet (dirty outfit/makeup) and Fashion Shop (non-empty cart or undressed); confirmed `[S]` no other shops have unsaved leave prompts. Fixed `choose()` action sheets in `ui/dom.ts` to resolve synchronously on click/cancel.
  8. **Garden Mailbox NPC new-mail bubble (`icon_effect/23_n_icon`):** shown above `NPC_MAILBOX` in own Garden when `badges.POSTBOX > 0`, opening Mailbox on tap and clearing immediately via `refreshBadges()`.
  9. **Hero random idle animations (`AvAvatar::UpdateRandomIdle` `0x29ae4c0`, `StartRandomIdle` `0x29ae33c`, `ct_actor.awd`):** 40-second heartbeat for singleton hero only (never clones) across all 18 stock clips (`away_*`, `away_dance_01..05`, `away_sleep → away_sleep_idle`, `away_situp → away_situp_idle → idle`, `idle_*`), canceling sleep on movement/action and broadcasting in Squares, Room Parties, and Circle Rooms. Verified live in local lab (`away_dance_04` triggered automatically at 40 s).
  10. **Room Save Slot thumbnails (`SaveToFileRenderTextureImageFromMap` `0x20fba78`, `UploadRoomImgToOBS` `0x1eef414`, `internal/bridge/room_preset.go`):** `200×200` inscribed-square room snapshot over `rgb(240,240,240)` with actors/pets/edit UI hidden, bridge `POST /api/room/preset/save/{slot}` encoding 8-bit RGBA `clientPNG` + native `OBSOBS_` multipart upload to `/lineplay/r/upload.nhn` → `representImagePath`, and `resolveAssetUrl` rendering for both web and APK/IPA slots. Verified live end-to-end against local Cherry (`200 /lineplay/r/upload.nhn`, `200 /v4/room/preset/save/1`, crisp `200×200` slot thumbnail & reload).
- **Verified:** `scripts/gate.ps1` passed (`check-repo`, Go format/vet/race tests including `room_preset_test.go`, Linux amd64 build, `tsc --noEmit`, 58 files / 242 Vitest tests, Vite production bundle). All temp IDA `.i64` copies closed and deleted; local lab daemons stopped; Charlotte lab tab closed (`tab-2` untouched).
- **Follow-up deployed (`88b27fb`, 2026-12-31 03:56):** Fixed 1:1 DM avatar clipping (`AvatarChatRoom.plist`, `NaAvatarChatRoomLayer::InitUI` `0x17260fc`, `ReloadChatTableViewForChangeViewSize` `0x16da1b4`): moved `.lp-dm-stage` to a full-height unclipped overlay (`z = 2`, `inset: 0`) behind `.sb-chat-messages` (`z = 3`, `--dm-reserve` = `126 pt`), raised both avatar feet anchors to `posY = 23 pt` (`62 - 39`) above composer, dynamically aligned hitboxes via `dmStageLayout()` (2 new tests in `unsavedAndUx.test.ts`, 58 files / 244 Vitest tests passing), `[V]` verified visually in local lab (zero console errors, zero 4xx/5xx across 460 requests, click opens profile), and externally verified live (`200` on `/`, `index-CYyS9UcY.js` 717,528 B, `index-DdgEuEaR.css` 242,248 B, `/api/health`, `/api/bootstrap`, `preview.jpg`, `401` on `/v4/popup/isExists`). Temp `libgame-dm-avatars.i64` closed and deleted.
- **Follow-up deployed (`3842bfe`, 2026-12-31 04:36):** 1:1 Fashion Shop mobile/desktop UI (`FashionShop.plist` / `FashionShopCell.plist`, `fashionshop_bg.png` + `fashionshop_deco_stage.png`, `#fashion-descript` item name on select, 6 `IMG_CATEGORY_01` icons, red `BUY` cart-count badge `common_deco_new_number_shop.png`), touch/mouse QoL vertical scrollbar (`bindVScroll` in `ui/hscroll.ts` across Fashion Shop, Closet, and `tileShop`), mobile visible tile names (`fillVisibleTileNames` + single-item `askBuy` art/name), 1:1 `Common_popup.plist` / `NaCommonDialog` confirmation & prompt dialogs (`common_popup_bg_normal.png`, `common_deco_popup_x_1/2.png`, `common_btn_mid_yellow.png` `NO` / `common_btn_mid_red.png` `YES`), and Fashion Shop search fix (`loadItemNames` 5,000-code deduplicated chunking, bridge `nameMaxKept = 250000` + cached answered-unnamed codes, mobile Gboard IME `Enter` & clear `search` handling, in-place `#fashion-grid-host` updates keeping `#sb-shop-search` focused). Gate green (`58` files / `248` Vitest tests, Go `-race`, Linux `amd64` build), `[V]` visually verified in isolated local lab across mobile (`390×844`) and desktop (`1440×900`), and externally verified live (`200` on `/`, `index-Omu2iePc.js` 730,141 B, `index-Dsm8oHqU.css` 249,498 B, `/api/health`, `/api/bootstrap`, `preview.jpg` 131,345 B, `401` on `/v4/popup/isExists` and `/api/item-names`). Temp `libgame-shop-popup.i64` closed and deleted.
- **Follow-up deployed (`1c7a112`, 2026-12-31 05:36):** 1:1 profile picture capture & bridge normalization (`NaSettingProfileBgEditPopupLayer` `0x194d398`/`0x192ed2c`/`0x1972d20`/`0x1979ef0`, `profile_avatar_background.plist`, `ui/screens/profile.ts`, `avatar/avatarRenderer.ts`, `internal/bridge/profile_picture.go`, `styles.css`): replaced fixed bridge cropping of Cherry's `avFit`-shifted `260×260` `wholeProfile` PNG with direct client-side `photo_01` (`SetDir4(0)`, `scale = 1.0`) rendering of `150×150` head (`(75, 218)` Human / `(82, 202)` Animal, `profile_avatar_cover_150.png` shown only in preview and hidden during capture) and `260×260` whole body (`(130, 240)` on white with `profile_avatar_cover_260.png` visible), server-side dimension validation & background/`cover_260` compositing without white-hair flood-fill, `bgUrl = "profilebg/<bg+11>.jpg"` (`12..20`) round-tripping, and centered mobile/desktop `.lp-picture*` layout. Gate green (`58` files / `249` Vitest tests, Go `-race` incl. `profile_picture_test.go`, Linux `amd64` build), `[V]` visually verified in isolated local lab across Human, Animal, and wide aura-backdrop + white-hair outfits (`390×844` & `1440×900`), and externally verified live (`200` on `/`, `index-56iQ7khr.js` 733,452 B, `index-CC4pjbEg.css` 249,689 B, `/api/health`, `/api/bootstrap`, `preview.jpg` 131,345 B, `/avatar_data/ani/{h,a}_f_photo_01.avb`, `401` on `/v4/popup/isExists` and `POST /api/profile/picture`). Temp `libgame-profilepic.i64` closed and deleted.

---

## Archived Handoff Pair — 2026-12-31 (`1c7a112` → New Year Countdown)

### HANDOFF INITIATED — 2026-12-31, 05:38 (`1c7a112` live)

**Resume here.**
1. Read `.agents/{AGENTS,PLAN,CONTRACT}.md`; [REFERENCE.md](REFERENCE.md) by subject when you need it.
2. Verify Git: `main` = `origin/main`, clean; `git check-ignore -v .opencode/line-play-artifacts`. Cherry and Raspberry are strictly read-only.
3. Append **HANDOFF ACCEPTED** below, then ask the owner what is next. (Read-only Cherry DB/log authorization is per-session — ask before inspecting Cherry logs/DB.)

### HANDOFF ACCEPTED — 2026-12-31, 22:08 (`1c7a112` base; LINE City New Year Countdown implemented locally)

- Verified Git at `1c7a112` (`main` = `origin/main`), `.opencode/line-play-artifacts` ignored. Cherry and Raspberry remained strictly read-only.
- **Implemented & lab-verified (`[S]`/`[V]`, committed & pushed; NOT deployed yet per owner):**
  - **`.mworldpack` stacked child objects & `st_fHeight[8] = 700`** (`world/{mworldpack,interior,isoView}.ts`): parses `parentItemId`/`parentIdx` at record offsets `+22/+26` and renders roof-stacked children on top of their parent building (fixing countdown billboard `122003358` on `RUTA001K4` and Hip-Hop `"HAPPY NEW YEAR!"` sign `122005207` on `RUGO003XD` on `1912269000.mworldpack`, plus 10 other stacked LINE City props).
  - **Square New Year Countdown protocol & audio** (`net/{proto,fishing,squareWs}.ts`, `audio/soundEngine.ts`): parses `_SQInteriorNpc` `InteriorID#5`, `TellusEventID#25`, repeated `TellusEventValue#26`, handles `rc_notify_npc_update` (`44`), `rc_notify_begin_event` (`37`), and `rc_notify_end_event` (`38`), and adds `pauseBgm()`/`resumeBgm()`/`playNamedSfx()`/`playEventSound()`/`stopEventSound()` (preserving BGM pause if map music loads mid-fireworks).
  - **1:1 Billboard, 10s Countdown & Fireworks** (`world/{countdown,squareRenderer}.ts`, `avatar/effects.ts`, `ui/squareView.ts`): 1:1 `square_event_2016.plist` 4-city ticking billboard (`[+9, +8, +7, -5]`, status `0`/`1`/`2` with `3rd_anniversary/{02_newyear_display_1,03_newyear_display_2}`), wall-clock synced `serverOffsetMs` (zero background-tab drift), full-screen `firework_3rd_hny/{07_count_bg_ef,06_count_10..01,05_firework_2016}` + `fx_count_10..01.ogg` / `fx_happynewyear.ogg`, `BeginEvent(4)` deduplication, edge-to-edge desktop sky veil, and clean teardown on `remaining<=0` / `BeginEvent(4)` / `EndEvent(9/4)` / Square leave.
  - **Verified `[V]`** in isolated local Cherry + headless Chrome (`tools/ny_live.mjs`) AND live in Charlotte (`1920×911`, Tokyo `+9` midnight cycle: filtered `rc_themelist_res` LINE City only, `1912269000.mworldpack`, late-join at `T - 13s`, looping `07_count_bg_ef` + `06_count_10..01` + all 10 `fx_count_10..01.ogg` `200 OK` spaced 1.00s apart, full-bleed `05_firework_2016` + `fx_happynewyear.ogg` `200 OK` with `BeginEvent(4)` dedup, `EndEvent(9/4)` teardown + unlocked walking, live 4-city billboard + `status = 2` `"HAPPY NEW YEAR! 2024"`, zero console errors) + 9 new unit tests in `world/countdown.test.ts`, `net/fishing.test.ts`, and `audio/soundEngine.test.ts`. Not verified by ear on physical devices (iOS Safari Ogg fallback / Android touch) or on live production.

---

## Archived Handoff Pair — 2026-12-31 (New Year Countdown → `5d12341`)

### HANDOFF INITIATED — 2026-12-31, 22:23 (New Year Countdown pushed on `main`; VPS still on `1c7a112`, deploy held for Cherry last-minute changes)

**Resume here.**
1. Read `.agents/{AGENTS,PLAN,CONTRACT}.md`; [REFERENCE.md](REFERENCE.md) by subject when you need it (full New Year Countdown `[S]`/`[V]` section is at the bottom of `REFERENCE.md`).
2. Verify Git: `main` = `origin/main`, clean; `git check-ignore -v .opencode/line-play-artifacts`. Cherry and Raspberry are strictly read-only.
3. Append **HANDOFF ACCEPTED** above/below per protocol, then ask the owner what changed on Cherry (or whether to adapt & deploy before **23:00 (+08:00) Tokyo/Seoul `+9` midnight**, **00:00 Taipei/Beijing `+8`**, **01:00 Bangkok `+7`**, **13:00 tomorrow New York `-5`**). (Read-only Cherry DB/log authorization is per-session — ask before inspecting Cherry logs/DB.)

**Where things stand.**
- **Git vs Live VPS (IMPORTANT):**
  - **`origin/main` has the LINE City New Year Countdown commit** (gate green, locally & Charlotte verified).
  - **Live production VPS is STILL running `1c7a112`** (deployed 2026-12-31 05:36). **DO NOT deploy until the owner explicitly asks** — the owner held deployment because Cherry is receiving last-minute changes tonight. Where Strawberry runs and how `strawberry-update.sh` works live in private memory (`production-deployment`), never in this repository.
- **Asset minimalism verified:** zero assets were added to the repo or VPS (`ui/UIImage_hd/square_event3_{city,dot,num}.png`, `animation/3rd_anniversary.aniproj`, `animation/firework_3rd_hny.aniproj`, `sound/fx_count_01..10.ogg`, `sound/fx_happynewyear.ogg`, and `world/1912269000.mworldpack` + items `122003358`/`122005207` are all served by Cherry). Note: in the local lab, `square_event3_{city,dot,num}.png` also resolved `200 OK` from `/ui_assets/UIImage_hd/`; on production, `uiImage()` tries `/ui_assets/UIImage_hd/...` and falls back to Cherry `/arts_ui_en_<ver>/UIImage_hd/...` (verified in `isoView.ts`).
- **Gate green:** `scripts/gate.ps1` passed (`check-repo`, `gofmt`, `go vet`, Go `-race` tests, `CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build`, `tsc --noEmit`, 59 files / 259 Vitest tests, Vite production build).
- **Clean environment:** no lab processes running (`lab.ps1` and `bridge.ps1` killed), temp `%TEMP%\opencode\strawberry\cherry-lab\data\config\countdown.json` deleted, Charlotte lab tab (`tab-2`) closed (left `tab-1` untouched), and temp IDA copy `libgame-countdown.i64` closed and deleted. Always check `charlotte_tabs` before touching any browser tab.
- **Cherry sync status (verified read-only 2026-12-31):**
  - **LINE City New Year Countdown (`D:\Dev\projects\Cherry\internal\lpn\countdown.go` & `square.go`):** check Cherry's latest commits on resume if the owner made last-minute changes (e.g., countdown config, `rc_themelist_res` filter, `rc_room_enter_res` `MapFileName`, `TellusEventValue`, `BeginEvent`/`EndEvent` timing or sound name).
  - **Web-player Geography & IP (`e1c4724`):** keep `X-Strawberry` (`internal/bridge/tag.go`) and `127.77.0.x` loopback slots (`internal/bridge/upstream.go`) unchanged — if either ever has to change, tell the owner first so Cherry can follow.
  - **Shared links (`35f4833` + `d0d0c50`, `links.web-url`):** live on Cherry since 2026-12-29 16:22 (unconfirmed on a phone yet).
  - **VPS CPU load mitigation (`d216a16`):** live.
- **Players who reported faults** and drafted texts live in private memory (`player-reports`); the owner writes to them.

**Done in the outgoing session (committed & pushed on `main`, NOT deployed yet; full `[S]`/`[V]` breakdown in [REFERENCE.md](REFERENCE.md) & [HISTORY.md](HISTORY.md)):**
- **`.mworldpack` stacked roof/child objects & `st_fHeight[8] = 700` (`world/{mworldpack,interior,isoView}.ts`):**
  - Discovered that both LINE City New Year signs — countdown billboard `122003358` (`RUGO002LA`, `parentIdx 439` `RUTA001K4`, `top = 400`) and Hip-Hop `"HAPPY NEW YEAR!"` sign `122005207` (`RUGO0040N`, `parentIdx 409` `RUGO003XD`, `top = 700`) — are stacked child objects in `global_00003_00004.msector`.
  - Parsed `parentItemId` (`+22`) / `parentIdx` (`+26`) in `mworldpack.ts`, added missing `HEIGHTS[8] = 700` in `interior.ts` (`CInObjectStatic::st_fHeight` `0x3007840`), split root vs child objects in `isoView.ts` so children render atop their parent's `sprite.info.top` (with `tx/ty` swap when `parent.dir % 2 === 0` per `CalculateSlotFromFLSolt` `0x29df9f0`), and invoked `drawOnTop` on children too.
- **Square New Year Countdown protocol & event audio (`net/{proto,fishing,squareWs}.ts`, `audio/soundEngine.ts`):**
  - Added `pbAllNumbers()` (handles unpacked & packed varints), extended `SquareNpc` / `decodeSquareNpcs()` with `interiorId` (`#2 -> #5`), `tellusEventId` (`#25`), and `tellusEventValues` (`#26`).
  - Wired `rc_notify_npc_update` (`44`), `rc_notify_begin_event` (`37`), and `rc_notify_end_event` (`38`) in `SquareClient` (`SQUARE_EVENT_FIREWORK_NEWYEAR = 4`, `SQUARE_EVENT_COUNTDOWN = 9`, default `fx_happynewyear.ogg`).
  - Added `pauseBgm()`, `resumeBgm()`, `playNamedSfx()`, `playEventSound()`, and `stopEventSound()` to `soundEngine.ts`, with `bgmPausedByEvent` guarding async `setMapBgm()` completion mid-fireworks until `resumeBgm()`.
- **1:1 Countdown Billboard, 10s Countdown & Fireworks (`world/{countdown,squareRenderer}.ts`, `avatar/effects.ts`, `ui/squareView.ts`):**
  - Reconstructed `NewYearCountdownState` (`world/countdown.ts`): processes back-to-back `[status=0, status=1]` resync entries in order, tracks wall-clock `serverOffsetMs = currentTime*1000 - Date.now()` so background-tab throttling never drifts, computes 4-city remaining seconds `[+9 Tokyo/Seoul, +8 Taipei/Beijing, +7 Bangkok, -5 New York]` in exact lockstep (`Math.ceil`) with `10..1`, deduplicates `BeginEvent(4)` after local `T = 0` transition, and tears down cleanly on `remaining <= 0`, `BeginEvent(4)`, `EndEvent(9/4)`, or leaving/destroying Square (never leaving a stuck input lock).
  - Rendered 1:1 `square_event_2016.plist` billboard on `122003358` (`status 0` `3rd_anniversary/02_newyear_display_1`, `status 1` `square_event3_{city,dot,num}.png` at `posY = [142, 52, -37, -127] pt`, `status 2` `3rd_anniversary/03_newyear_display_2`), full-screen `firework_3rd_hny/{07_count_bg_ef, 06_count_10..01, 05_firework_2016}`, and full-bleed `ms_bg_black.png` sky veil via `EffectSet.draw()` `cover` option on widescreen desktop viewports.
- **Verified `[V]` locally (unit tests + headless Chrome + Charlotte):**
  - 9 new tests in `world/countdown.test.ts` + updated `net/fishing.test.ts` and `audio/soundEngine.test.ts` (59 files / 259 tests passing).
  - Headless Chrome (`%TEMP%\opencode\strawberry\tools\ny_live.mjs`) + live Charlotte browser (`1920×911` desktop, Tokyo `+9` midnight cycle) against freshly built local Cherry lab (`%TEMP%\opencode\strawberry\cherry-lab\cherry-new.exe`): filtered `rc_themelist_res` (`["LINE City"]`), `1912269000.mworldpack` + stacked roof signs, late-join at `T - 13s`, looping `07_count_bg_ef` + `06_count_10..01` + all 10 `fx_count_10..01.ogg` (`200 OK`, spaced 1.00 s apart), full-bleed `05_firework_2016` + `fx_happynewyear.ogg` (`200 OK`) with `BeginEvent(4)` dedup, `EndEvent(9/4)` teardown + unlocked walking, live 4-city ticking billboard (`Bangkok 01:58:54`, `New York 13:58:54`), and `status = 2` (`"HAPPY NEW YEAR! 2024"`). Zero console errors and zero 4xx/5xx on countdown assets.

### HANDOFF ACCEPTED — 2026-12-31, 22:47 (countdown adapted to Cherry's last change)

- Git verified: `85ae734` = `origin/main`, clean at the start; the archive folder is ignored.
- **Correction to the block above:** Cherry `ec03b97` moved the countdown from its own NPC (`0x3010005`, no longer sent) to the race pole's (`0x3010035`, interior `122003296`). `applyNpcs()` now always uses billboard `122003358` and knows the event by `TellusEventID` alone. `85ae734` by itself would leave the billboard black: never deploy it alone.
- **Found while checking the bubbles:** `!n.event` hid only the bubble. A tap on the ground within 45×28 px of the pole or the Ride Point shop still opened the Ride Point shop, and one at the ball's place the Bait Shop. `opens()` in `world/squareRenderer.ts` lets those taps through to the ground.
- The two "2027" pictures (Cherry `9409d82`): the live site served them byte for byte under the announced animation version (plain GETs, 22:46).
- **Live as `5d12341`** since 22:52:21 (owner's go; Cherry untouched). Checked from outside: page, script (byte for byte the gated build), styles, health, bootstrap, preview picture, `401` on `/v4/popup/isExists`.
- **`[V]` in the lab against Cherry `9409d82`** (headless Chrome, 1440 × 900): four timers on the billboard, 10 to 1 in step with it, fireworks, the board afterwards, and "HAPPY NEW YEAR! 2027" once New York has passed; taps at the pole and at the Ride Point shop only walk.
- The real Tokyo midnight (23:00) ran in the lab with Cherry's default settings: numbers, "2027" fireworks, both `EndEvent`s. The live site was up right after it.
- **Not tested:** signed in on the live site; a real phone; the sounds by ear.
- Lab: this Cherry reads `countdown.json` only when it starts. `tools\ny_cfg.mjs <seconds until Tokyo midnight>` writes it (0 removes it), then start `lab.ps1` and run `ny_run.mjs`; `ny_verify.mjs` and `ny_live.mjs` still expect a hot reload. `lab_stop.sh` stops the lab's Cherry alone.

---

## Archived Handoff Pair — 2027-01-01 (`5d12341` → `b9702e1`)

### HANDOFF INITIATED — 2027-01-01, 01:55 (`5d12341` live and quiet; the New Year event is winding down)

**Resume here.**
1. Read `.agents/{AGENTS,PLAN,CONTRACT}.md`; [REFERENCE.md](REFERENCE.md) by subject when you need it.
2. Verify Git: `main` = `origin/main`, clean; `git check-ignore -v .opencode/line-play-artifacts`. Cherry and Raspberry are strictly read-only.
3. Append **HANDOFF ACCEPTED** below this block, then ask the owner what is next. Nothing is broken and nothing waits for a deploy.

**Where things stand.**
- **Live: `5d12341`** since 2026-12-31 22:52:21; `main` is ahead by documents only. At 01:51 the page, `/api/health` and `/api/bootstrap` answered 200, and the page named that build's script and styles. Where it runs and how to update it: private memory (`production-deployment`), never this repository.
- **Gate:** passed in full on that code (59 files / 261 Vitest tests); only documents changed since.
- **New Year event.** Tokyo, Taipei and Bangkok went out on time on live Cherry (its PLAN, 01:20). At about 01:50 the owner said the event is pretty much over and that they are **reverting everything back**, as there are not many Western players. They did not name the settings; Cherry's PLAN lists two as temporary: only LINE City in the Square list (`listed_squares`) and a room cap of 60 (`square.room-cap`, default 20). Ask before assuming which are back.
  - **This is the owner's work on Cherry. Revert nothing here:** the countdown code stays for the next New Year and sleeps without the event.
  - **No change needed here for it `[S]`:** the Square list comes from `rc_themelist_res`, the map from the room entry, the room cap from the player list (`handlePlayerList`), the billboard from the NPC's `TellusEventID`.
  - If the countdown stays on, New York runs at 13:00 on 2027-01-01 (+08:00), and the billboard then says "HAPPY NEW YEAR! 2027" until the New Year map ends (Cherry's season, up to 01-05). Do not restart Strawberry within 5 minutes of 13:00.
  - If the countdown is switched off while that map is still in use, the billboard stays dark: not a fault of Strawberry.
- **Cherry, facts to keep:** `X-Strawberry` (`internal/bridge/tag.go`) and the `127.77.0.x` addresses (`internal/bridge/upstream.go`) stay as they are; if either has to change, tell the owner first. Shared links (`links.web-url`) are live since 2026-12-29, not confirmed on a phone. Its database and logs need the owner's permission each session.
- **Lab:** stopped. `cherry-new.exe` there is a build of Cherry `9409d82`; its `countdown.json` is removed. Four Square list icons are missing in the lab's bucket (404 there, not live).
- **Players who reported faults** and drafted texts live in private memory (`player-reports`); the owner writes to them.

**Done in the outgoing session** (details: [HISTORY.md](HISTORY.md), pair "New Year Countdown → `5d12341`"; protocol: [REFERENCE.md](REFERENCE.md), last section):
- The countdown follows Cherry `ec03b97`: the event rides on the race pole's NPC, the timers always go on billboard `122003358` (`world/countdown.ts`).
- Taps near the race pole, the Ride Point shop and the ball no longer open a shop unless a bubble shows (`opens()` in `world/squareRenderer.ts`).
- Watched in the lab through the real Tokyo midnight, then deployed with the owner's go.

**What recent sessions taught:**
- The owner wants 1:1 **recursively**: when one screen is touched, compare everything reachable from it, fix it all, report once.
- Read the binary to the end before calling something "as in the original". What was not read is `[I]`: say so.
- Hex-Rays garbles this binary's switches: read the instructions for case numbers. Colours, positions and texts are often set in code, not in the `.plist`.
- For `border-image` pills/buttons under `box-sizing: border-box`, use `border: 0 solid transparent` + `border-image: url(...) <slice> fill / <width> stretch` + `padding` so fixed border widths never eat inner content width or break Safari `border-image` rendering.
- `scripts/check-repo.ps1` rejects any literal `data:` media URI prefix in tracked/staged source files (even for stripping `toDataURL` headers) — slice after `','` (`indexOf(',')` / `strings.Cut(..., ",")`) instead.
- Cherry's "not found" is `{"errorCode":"404"}`, so `ApiError.code` is `404`; `http 404` is an answer without JSON.
- In headless/background Charlotte tabs (`document.visibilityState === 'hidden'`), `requestAnimationFrame` pauses and `HTMLDialogElement.close()` can defer the `close` event; resolve dialog promises inside the `submit`/`cancel` handler (as in `ask()`, `choose()`, and `showSavedNextPopup()`) and pump `rAF` gently when capturing canvas screenshots. Always check `charlotte_tabs` before calling `charlotte_reload` / `charlotte_evaluate` so any live owner tab is never mutated.
- On VPS deploys, the server update script does not have `+x`; run it detached via `sh` with output redirected to a log file (exact path and flags live in private memory `production-deployment`).
- Keep commands short, never search Cherry's `.opencode` folder with `grep -r`, and always copy `%TEMP%\opencode\cherry\libgame.so.i64` to `%TEMP%\opencode\strawberry\ida\libgame-<job>.i64`, close via `ida-mcp`, and delete the copy when done.

**Waiting for an answer from outside:**
- The owner and reporting player are verifying `1c7a112` (1:1 profile picture capture with oversized accessories/white hair/animal avatars) and `3842bfe` / `88b27fb` / `ac03eb4` (1:1 Fashion Shop mobile/desktop UI, item names on select & tile shops, `Common_popup.plist` confirmation dialogs, mobile Fashion Shop search & QoL vertical scrollbar, Closet Stylings avatars, High Five overlay, 1:1 DM unclipped live avatars, Enter-to-chat, Circles UI, Garden sign-in animation, unsaved leave prompts, Mailbox bubble, hero random idles, Room Save Slot thumbnails) and earlier `ad42008` / `5166e02` / `84bb096` / `769716b` live, as well as Room Deco, Closet, ChatBar, the Face Shop, and News taps on a real phone. So far only emulated touch has tried them.
- Players who reported: Closet Wearing tab + Custom Room Music (fixed live in `7a0ec35`), LINE Café out-of-bounds spawn (fixed live in `2662106`), Face Shop tickets/errors, and Garden wings/weather (`0a1f6ec`/`57bfba6`) — unconfirmed on live by reporters.
- A browser player and an app player in one Square, Garden or Room Party: never watched live together; a high five, random idle broadcast, or cross-viewed room save slot thumbnail between the two would settle it.

**Not tested:**
- Cherry's Tips on a real phone and its sounds by ear; a tip with a picture from a foreign host (lab: periods and a picture of our own, by a patched answer).
- LINE City New Year Countdown signed in on the live site, on a real phone (iPhone/iPad Safari with the Ogg Vorbis WASM fallback, Android Chrome), and its sounds by ear.
- Live signed-in verification of `1c7a112` on production with the reporting player's exact 14-item outfit (never sign in or mutate live accounts without approval), and real physical iPhone/iPad Safari and Android Chrome devices (verified `[V]` in isolated local lab across Human, Animal, and wide aura-backdrop + white-hair outfits on mobile `390×844` and desktop `1440×900`, plus Go & Vitest unit tests).
- Live signed-in verification of `3842bfe` on production (never sign in live without approval); real physical iOS Safari / Android Chrome soft keyboards & touch-dragging the vertical QoL scrollbar (verified via emulated mobile viewport + synthetic IME events + unit tests in `unsavedAndUx.test.ts` and `hscroll.test.ts`), and a live 20,000+ item production Fashion Shop catalog search (chunking at 5,000 codes verified via unit test over 10,123 codes in `itemNames.test.ts` and against the local lab catalog).
- Live signed-in verification of `88b27fb` / `ac03eb4` on production (never sign in live without approval); in local lab, not exercised live in browser: DM avatars with tall custom action auras/magic circles on real phone/short landscape viewports (layout math covered by `unsavedAndUx.test.ts`; desktop lab verified live), multi-player broadcast of hero random idle animations from a second player / APK/IPA client and the 17 other idle clips beyond `away_dance_04` (all 18 states + clock math covered by `isoView.test.ts`), cross-viewing web-saved Room Save Slot thumbnails in the native app (and vice versa) + Cherry 503 uploads-disabled fallback live (covered by `room_preset_test.go`), High Five / Room Party greeting overlay mid-flight against a slow/unresponsive peer, animal (`foxy`) accounts in Closet Stylings & 1:1 DM live avatars, and Unlocking/Replacing a Styling slot live against Cherry.
- Live signed-in verification of `ad42008` on production; in local lab, not exercised live in browser: Color Shop dye purchase & secondary `ScreenHost` shops (Worn items, Bait Shop, Exchanges, Circle Skin, Atelier Blueprints, Butler Skin, Remodel, Minipet Book), Male/Animal (`foxy`) accounts in Fashion Shop/Closet reset, Makeup/Styling tab-scoped Closet restore, Pets/Sets/Colorant Base Items `tileShop` sort, multi-digit (`12`, `99+`) Footprint Pad NPC bubble count, News bell & Recycle count badges live, and desktop `1440×900` screenshot of the `"Saved! What next?"` popup (all covered by unit tests in `shopScroll.test.ts` and `closetLogic.test.ts`).
- Live signed-in verification of `d216a16`, `5166e02` / `84bb096` (`CUSH003EO` live on owner's account, `Manage Friends > Blocked Avatars` unblocking a real blocked user, `Do Not Disturb Mode` time picker on iOS Safari), and `769716b` (live Discord OAuth `/?auth=ok` round-trip, audio playback by ear for `potal_turn_cloud.ogg`/`fx_loading_open.ogg`/`fx_loading_close.ogg`/`fx_av_move_6.ogg`, Interior Set Shop Preview `depth == 305`).
- `server.trusted-proxies` against a live Cloudflare edge or remote (non-loopback) reverse proxy (covered by unit tests in `ratelimit_test.go` and `config_test.go`).
- Square reconnect/resume (`cr_room_enter_resume_req`) and switching via Boss Raid / Pet Race / invite accept in a live multi-player room; real iOS Safari / Android touch scrolling on the horizontal scrollbars and ChatBar slide; tapping `GO NOW` (`openWithBrowser`), wall-clock 06:00 JST rollover, and JPEG `/lineplay/pr/` profile uploads on a real iPhone Safari device; live deployment with `--cdn-host` set (covered by unit tests).
- A link through the real Discord sign-in, and one made by live Cherry; a new player who comes by a link and makes an avatar first.
- On a real phone: copying and the share sheet, the camera of the Diary, the sliding Diary head, the bubble over the pad.
- An animal wearing several accessories; "Pin !" from the Profile tab.
- An app player looking at a room with things stacked on the web; sounds by ear; the friend request button in the bell list; the update script's rollback path.
- The high five's QUEST COMPLETE at 20, the owner's or butler's company at the pond and the tree, and the owner's reaction to petting (`npcBrain.test.ts` covers their logic).
- Android, iPad, Mac, Firefox and Edge on real devices; landscape phones, which get the wide layout.
- Search in the Pets, Sets, Gifts and Colorant shops; the Circle's loading page live; coming back after a one-minute phone lock on a real iPhone.

**Known differences, on purpose:** LINE Camera answers "This feature is not offered."; pinch zoom of the photo page follows the fingers instead of going in steps (owner: ignore); the original's pull-down to refresh in lists is not there; the Footprints List shows its Heart button always, the original only while a Heart can be given. The Face Shop opens on its Sets tab as in the app, which is empty while Cherry lists no sets; buying a set is not built.

**Seen on the way, not asked for. Offer, do not just do:**
- 2026-12-31, 21:50 to 23:00: the VPS lost 38 to 50 % of its CPU time to other machines on the same host (`sar`, `%steal`), before and after the deploy alike; `/api/health` took 0.1 to 2 s on the server itself. The many `context canceled` lines in Strawberry's log are browsers that dropped requests, in bursts under the build before, too. The owner knows the host's CPU limit and does not want to write to the provider for now (Cherry's PLAN).
- Live, nine hours of web traffic on 2026-12-28/29 had 63 answers 400 on `purchase/gacha/multi` that nobody has looked into. Cherry's log needs the owner's permission again.
- A sideways swipe where a list ends can trigger the browser's back gesture; the Face Shop cancels it in `touchmove` (`ui/faceShop.ts`), other sideways lists (such as Room Deco's drawer) are not checked.
- Production `assets/ui/` still has ~21 `.plist` files (~1 MB) copied from APK `UIResource` that the browser never fetches; harmless on disk, removable anytime if desired.
- `npm audit` names three dev-only test-runner packages (`vitest`, `tinypool`); nothing of them reaches players.
- `web/public/manifest.webmanifest` says "Strawberry" whatever `brand.name` is, and has no icon.
- GitHub: no CI workflow runs the gate, private vulnerability reporting is off, and the README has no logo.
- While Cherry is away, `/api/bootstrap` (`detail`) exposes the upstream error string; a fixed text would do.
- `go.mod` marks the WebSocket module `indirect` though it is imported directly (`go mod tidy`).
- Non-New-Year Square parade music is not played (New Year fireworks `fx_happynewyear.ogg` and `fx_count_01..10.ogg` are now played).

**Deploying (only when the owner asks).**
1. Commit and push first (ask; approval counts for one round).
2. Run the update script on the server with the commit's number, detached, with its output in a log file (exact command in private memory `production-deployment`). Settings, art and the preview picture stay on the server; the previous version stays too and rolls back automatically if health fails.
3. Check from outside (unauthenticated GETs only): page, script/CSS bundles, `/api/health`, `/api/bootstrap`, `/v4/popup/isExists` (401), and the preview picture.
4. Only Strawberry restarts, for about a second. Never change or restart Cherry.

**Lab.** In `%TEMP%\opencode\strawberry\`, each in its own background shell: `pwsh -NoProfile -File lab.ps1` (Cherry), then `bridge.ps1` (page at `127.0.0.1:18088`). `npm --prefix web run build` updates the page at once; for Go changes stop the bridge and rebuild `strawberry.exe` there. `bridge-wifi.ps1 -Address <Wi-Fi address>` is for the owner's phone, only when they ask.
- Players: `strawberry` = Berry 10, `peach` = Peach 11, `mint` = Mint 12 (plus lab test accounts `OwnerTwo` 17 / `WithPhotoVis` 18 created in `cherry-lab\data`). One login per account.
- `tools\README.txt` there: two scripted browsers side by side, scenes without a server, screenshots. `tools\tree.mjs <File>` prints a layout (omit `.plist`); `node layout.mjs bucket/static/ui/<File>.plist` prints anchors/positions/pictures; `str.py <id or words>` prints original strings (`PYTHONIOENCODING=utf-8 python -I -X utf8 str.py ...`).
- Port 8080, Strawberry's default, is taken on the development computer. Stop only what you started.
- `foxy` is an animal account; its page is `localhost:18088`. `POST 127.0.0.1:28099/admin/grant` grants currencies/tickets.
- New Year countdown: this Cherry reads `countdown.json` only when it starts. `tools\ny_cfg.mjs <seconds until Tokyo midnight>` writes it (0 removes it), then start `lab.ps1` and run `ny_run.mjs`; `ny_verify.mjs` and `ny_live.mjs` still expect a hot reload. `lab_stop.sh` stops the lab's Cherry alone.
- For shared links use `lab-links.ps1` (`cherry-links.exe` / `data-links`).

### HANDOFF ACCEPTED — 2027-01-01, 15:40 (Strawberry follows Cherry `7d3294e` to `2254987`)

- Git verified: `082ce5c` = `origin/main`, clean at the start; the archive folder is ignored. Cherry only read (its 11 "modified" files are line endings).
- **What Cherry changed, and what it means here:**
  - **Room chores and cravings** (`7b33df1`, `a52e3db`, `377adda`, `bddae1d`; live there since 04:42): built here, see below.
  - **The MENU's cells are a live document** (`70d56d3`): the list is asked for at every opening, so nothing to do there. The operator can now put any link type in; `addfriends`, `profileedit` and `randomGarden` had a screen here but no link, and have one now. Left at "Coming soon.": `otherRoom`, `invitation`, `subMoreGame`, `roompartyInvite`, `viplounge`.
  - **`prices`, `gacha`, `news`, `popups`, `squares` are live documents** (`2755caa`): nothing to do. Shop tabs kept for the day are dropped when Cherry answers 61003.
  - The Hearts quest has another picture: it comes from Cherry.
- **Live as `b9702e1`** since 2027-01-01 15:55:57 (owner's go; Cherry untouched): Cherry's Tips 1:1. Checked from outside: page, script and styles (byte for byte the gated build), health, bootstrap, preview picture, `401` on `/v4/popup/isExists`, the tip list and all its pictures.
- Before it, `80af9d0` since 2027-01-01 15:35:43 (owner's go; Cherry untouched). Checked from outside: page, script and styles (byte for byte the gated build), health, bootstrap, preview picture, `401` on `/v4/popup/isExists` and `POST /api/social/room`. The host lost about 41 % of its CPU time to others before the deploy.
- **Built** (REFERENCE, last section):
  - Chores: buttons on the furniture, the thought over the avatar with its own idle, the way, the work, the card, the Gem, the "QUEST COMPLETE" popup; in the own room, in others', at parties, after Room Deco.
  - The same popup takes the place of a plain message at the twentieth high five in Squares.
  - 696 ornaments play their own animation when they are cleaned.
- **Found and mended on the way:** at a party, a visitor's screen let the computer go on steering the room's owner, so they wandered about; a random room showed neither its owner nor their Heart button nor pets.
- **Gate green** (266 Vitest tests, Go race tests, Linux build). **`[V]` in the lab** against Cherry `2254987`, headless Chrome, phone and desktop, human and animal: all six chores, the popup to its end, a friend's room with its owner, a party seen from both sides, a failed answer, Room Deco, the three MENU links, a Square.
- **Not tested:** the live site signed in, a real phone, an app player at the same party, sounds by ear, the popup's Escape key, the high five popup at 20 (same code as the chores').
- **Lab:** `lab-chores.ps1` runs `cherry-chores.exe` on `data-chores`; `tools\examples\choredoc.mjs <goal> <cravings a day>` and `menudoc.mjs all` publish documents live; `ch4.mjs` furnishes a room in the test page only. charlotte's tabs stay hidden, so the sign-in does not get on there: use the headless browsers of `tools\README.txt`.

---

## Archived Handoff Pair — 2027-01-01 to 2027-01-02 (`b9702e1` → `f5bae2e`)

### HANDOFF INITIATED — 2027-01-01, 16:10 (`b9702e1` live; nothing open)

**Resume here.**
1. Read `.agents/{AGENTS,PLAN,CONTRACT}.md`; [REFERENCE.md](REFERENCE.md) by subject when you need it.
2. Verify Git: `main` = `origin/main`, clean; `git check-ignore -v .opencode/line-play-artifacts`. Cherry and Raspberry are strictly read-only.
3. Append **HANDOFF ACCEPTED** below this block, then ask the owner what is next. Nothing is broken and nothing waits for a deploy.

**Where things stand.**
- **Live: `b9702e1`** since 2027-01-01 15:55:57; `main` is ahead by documents only. Checked from outside after the deploy: page, script and styles (byte for byte the local build), health, bootstrap, preview picture, `401` on `/v4/popup/isExists`, the tip list and all pictures of its screen. Where it runs and how to update it: private memory (`production-deployment`), never this repository.
- **Gate:** passed in full on that code (61 files / 269 Vitest tests, Go race tests, Linux build, check-repo); only documents changed since.
- **Cherry is followed up to its `2254987`.** When the owner asks to follow it again, start with `git log 2254987..` there. Its "modified" files in the working copy are line endings, not work in progress.

### HANDOFF ACCEPTED — 2027-01-02

- **Git verified:** started clean on `main` = `origin/main` (`b3cd2ef`), `.opencode/line-play-artifacts` confirmed ignored.
- **Done & deployed (`df1b041` live 2027-01-02 18:30:55 +08:00 / 10:30:55 UTC; `f5bae2e` live 2027-01-02 19:08:28 +08:00 / 11:08:28 UTC; gate passed — 62 files / 279 Vitest tests, Go race tests + Linux build, `check-repo OK`):**
  - `df1b041`: Rebuilt **Interior Shop** (`ui/screens/interiorShop.ts`) 1:1 with all 18 native categories across 7 icons (restoring missing `UPROD` Appliances and `UPROP` Accessories + Recently Viewed, full 18-tab search, tap-to-rotate preview, formatted `sellingEnd` deadline pill, checkmark hiding sale/rare/limit/new/hot flags, animation icon, Room Party guard `1120`, post-purchase Edit Room prompt `2000`). Rebuilt **Remodeling Shop** (`ui/screens/remodelShop.ts`) 1:1 with `/v4/room/groundlevel/status/<aid>` floor gating, auto-selecting the player's currently viewed My Room floor, `GET /v4/room/inventory/change/<invenSeq>` owned-size apply (fixing `61009`), same-origin 2F/3F preview art, Room Party guard `1321`, `2230`/`2231` resize + Room Deco flow, `RemodelingShop_popup.plist` `"Purchased"` overlay, and `tileSize` cap raised to `54`. Fixed **Diary photo stored URL** (`uploadDiaryPhoto` returning `lineplay/d/download.nhn?oid=<oid>&ctime=<ctime>&userid=<aid>` without leading slash + Go bridge `normalizeDiaryImageURLs` on `/v4/diary2/ext/{write,modify}` for un-reloaded tabs).
  - `f5bae2e`: Fixed **Atelier PC crafting & layout** (`net/gardenItems.ts`, `ui/screens/garden.ts`, `styles.css`): rebuilt `craftScreen` 1:1 inside scrollable `.lp-atl-make-body` (`M_TYPE_1..6` orbiting material bubbles with `craft_material_check.png`, `"Items you can craft"` ribbon, `<< / < / N / > / >>` `1..99` batch stepper, `craft_clothes_bg.png` / `craft_clothes_infobox.png`, `craft_btn_pink_3_dim.png` with `opacity: 1`), scaled `.lp-atl` local `--pt` to fit desktop height above the `57 px` dock, and raised `.lp-atl-nav` to `z-index: 4`.
  - **External verification:** both deploys verified byte-for-byte against local gated builds (`/`, `/assets/index-*.js`, `/assets/index-*.css`, `/api/health`, `/api/bootstrap`, `/ui_assets/preview.jpg`, `401` on `/v4/popup/isExists`); Cherry untouched.
  - **IDA & lab hygiene:** all temp `.i64` copies closed via `ida-mcp` and deleted; all local lab servers stopped.
