# Strawberry — Plan (PLAN.md)

Handoff protocol, current state, decisions and open work. Rules and architecture live in [AGENTS.md](AGENTS.md); upstream conformance rules in [CONTRACT.md](CONTRACT.md); binary & browser technical references in [REFERENCE.md](REFERENCE.md); dated evidence and earlier versions of this file in [HISTORY.md](HISTORY.md).

Last revision: 2026-12-31, 22:47 (HANDOFF ACCEPTED; New Year Countdown adapted to Cherry `ec03b97` / `9409d82`; deploy waits for the owner's go).

---

## Handoff Protocol

When the user moves to a new conversation with zero prior context, the outgoing agent MUST record a self-sufficient **HANDOFF INITIATED** block at the top of this file, and the receiving agent MUST append **HANDOFF ACCEPTED** (dated, with Git verification and any corrections) after loading context. Move accepted older pairs verbatim into [HISTORY.md](HISTORY.md).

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
- Tested by unit tests with Cherry's new wire form. **Not tested:** the new NPC form in a browser against a Cherry with `ec03b97`.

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
- LINE City New Year Countdown on real physical iPhone/iPad Safari (Ogg Vorbis WASM fallback on `fx_count_01..10.ogg` and `fx_happynewyear.ogg`) and Android Chrome touch devices, audio playback by ear, or live production (pending deployment after Cherry's last-minute changes).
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
- For shared links use `lab-links.ps1` (`cherry-links.exe` / `data-links`).

---

## State of the Client (2026-12-29)

Feature parity with the app is reached for everything Cherry offers, apart from "Open and impossible" below. `[V]` in the lab unless noted; how and when each part was verified is in [HISTORY.md](HISTORY.md).

| Area | What is there | Where |
| :--- | :--- | :--- |
| **Sign-in, sessions** | Discord through the site itself, `user-verified` live for web and app; logins survive a restart; one device per account, one tab per login ("Use here"); every scene enters again after a lost connection | `internal/bridge/{auth,session_store,session_file,ws_*}.go`, `main.ts` `recoverScene` |
| **Avatars** | All clips with faces, tools, balloons and sounds; dyes, tints, item animations with rotation, alpha and glow; 1:1 custom item actions (`idle`/`walk`/`action_preview` `.avb`/`.avc`/`.aniproj` + `node 20`/`21` layers); 1:1 40s hero random idle animations across all 18 clips with live broadcast | `avatar/`, `world/isoView.ts` |
| **Scenes** | One engine for all: depth sort, camera limits, walking, taps, chairs, beds, baths, scene changes | `world/{iso,isoView,interior,mworldpack}.ts`, `ui/transition.ts` |
| **Garden** | Mood and weather, entrance-animated buttons, Footprints with the bubble over their pad, Mailbox new-mail bubble, the gathering games and the pond, Edit Garden, Atelier, Bag | `world/{gardenRenderer,gatherGame,wallpaper}.ts`, `ui/gardenView.ts`, `ui/screens/garden.ts` |
| **People without a player** | Owners in visited rooms and Gardens, the chief butler in one's own Garden | `world/npcBrain.ts` |
| **Butlers** | Hire, gather, chat, special orders, skins, voices, Memories | `ui/screens/{butler,garden}.ts` |
| **Rooms** | Editor as in the original with things on furniture, presets with 200×200 OBS thumbnails, Room Party, greeting and heart buttons, Enter-to-chat, pets of the room | `world/{roomEdit,roomRenderer}.ts`, `ui/roomView.ts`, `internal/bridge/room_preset.go` |
| **Squares** | List (dynamic `rc_themelist_res`), code rooms, chat (Enter-to-chat), whispers, high five with tap overlay & quest card, emotes, invitations, fishing, Boss Raid, stadium ball, Ride Exchange, LINE City New Year Countdown (stacked roof signs, 4-city billboard, 10s countdown, fireworks & audio) | `world/{squareRenderer,countdown,ball}.ts`, `ui/{squareView,fishing,bossRaid,questProgress,invite}.ts` |
| **Pets** | The original's behaviour trees, riding, Minipet Book, petting, adopting | `world/{pets,petBrain,petPack}.ts`, `ui/petPopups.ts` |
| **Look** | Creation with the tutorial, Closet with several accessories at once & live Stylings avatars, unsaved leave prompts, Face Shop in three steps with its tickets, Colorant, Avatar Pic, Style Magazine, profile pictures | `avatar/equip.ts`, `ui/{closetLogic,dressupView,faceShop,faceTickets,intro}.ts`, `ui/screens/{avatarPic,magazine}.ts`, `internal/bridge/profile_picture.go` |
| **Shops, games of chance** | All shops of Cherry's list with search, asc/desc sort, scroll preservation, and 06:00 JST tab caching, Recycle, Gacha, both spins | `net/shopCache.ts`, `ui/screens/{shop,sell,spin}.ts` |
| **Social** | Friends, 1:1 chat with live avatars, Lounge, Diary, links to a Diary or room (`net/sharedLink.ts`, `ui/screens/shareLink.ts`), Circle and its room, What's NEW (feed and bell), Mailbox, profile, reports and blocking | `ui/{socialView,profilePopup,report}.ts`, `ui/screens/{news,diary,diaryWrite,diaryProfile,guestbook,shareCard,photo,circle,circleRoom,lounge,profile}.ts` |
| **Settings** | 1:1 7-group Settings, Profile (GMT+9 birthday, Avatar Code, Background, Logout), asset/currency summaries (no paid charge buttons), Privacy/Diary/Global, Manage Friends, Notifications, Do Not Disturb, Manage Storage (Cache API clear), Delete Avatar | `ui/screens/settings.ts`, `net/cache.ts` |
| **Daily** | Quests, attendance, login popups, Avatar Birthday, Treasure World | `ui/screens/{quest,treasure}.ts` |
| **Phone** | `<= 600px`: the original's own 320-point layouts; wider windows keep a dock | `ui/dom.ts` `PHONE_QUERY`, `styles.css` |
| **Site** | Name, link preview, start screen, limits for each visitor, marks in Cherry's log | `internal/bridge/{server,ratelimit,upstream,tag}.go` |

Measured: 150 walking players = at most 92 MB and about 12 % of one core for the bridge; a gateway socket takes 71 kB. A Square on a desktop drew at 149 frames a second.

---

## The Owner's Decisions (do not regress)

- **MENU, SHOP and Event show exactly what Cherry serves:** cells, order, names, pictures. Never add, drop or rename one here. Rely on Cherry wherever possible, and say so when it lacks something. A link without a screen answers "Coming soon."
- **1:1 with the original, also where it looks odd, and recursively:** all that is reachable from a screen, at once. Read the binary instead of estimating, and ask BEFORE deviating (2026-12-29). Weather is drawn whole, beyond the map too, and zoom ends where the map file says (2026-12-29). One difference on purpose: opening a thing waits 0.5 s with the loading ring, because nothing has to load here.
- **No LINE asset ever goes to the public repository**; whoever hosts Strawberry brings their own.
- **The name is configurable** (live: "LINE REPLAY"). No "Cherry" in the interface, except as the name of the mascot. The original's wording, sounds and type (Roboto 400 and 700, the system font on Apple devices).
- **Start screen (2026-12-29):** plain white name on a deeper sky, no outline; "Dress up, hang out, make friends." above the button. The text of the link preview stays as it is and does not say "fan-run"; its picture is the owner's own banner on the server.
- **Left out on purpose:** VIP, Charge, Notices, LINE Official Account, "Cherry's Special Lesson", "Cherry's Tips", Story and Select in the shop, "Visit Gardens", the "My Garden" title. 1:1 chat is text only, as in the original.
- **The Riding Pet Race stays hidden** until the owner has found its Square. It opens from an NPC `0x3010035` with event 4.
- Order NEWS, then QUEST. A tap on the gramophone does nothing. No bubbles over the Garden's things, **except the Footprint Pad** (owner, 2026-12-29) and **the Mailbox NPC new-mail bubble** (`23_n_icon`, owner, 2026-12-31).
- **Never open the reference screenshots and recordings** in the archives (AGENTS).
- Many sign-ins of the app from few addresses are players trading Hearts, not a fault to chase.
- Work directly without subagents unless the owner says otherwise. Commit, push and deploy only when asked, each time.
- Write to the owner in plain words, say what was not tested, and put a question for approval in a paragraph of its own at the end.

---

## Open and Impossible

**Cherry has nothing to show yet:** the Event list (read from `GET /v4/noti/event/en/10.1.0.0/Android.nhn`; the owner will fill it; rows `title`, `description`, `image`, `eventPeriodTxt`, `linkType` = `goSomewhere(<name>)`, mapped in `ui/screens/menu.ts` `linkTarget`), story gacha, gacha banners, friend invitation missions, GM list, Fashionista contests, Circle notices, achievements and buffs.

**Not possible with Cherry as it is:** pets beside the avatar in the profile (`petProfiles` is always empty); the Workshop shop; recycling Garden parts (no request for it); which bait is in use, except right after choosing it; the state of an angler for someone who enters the Square later; the butler's own idle actions (`ButlerAction` is not sent); the Boss Raid's combo counter (`ComboApproxMs` 0) and refill of tries (`reset_gems` 0, written, untested).

**No original found:** sticker art of Lounge Chat and Circles (`ls_<set>_<n>`); a received sticker reads "Sticker".

**Not built:** non-New-Year Square parade music, the souvenir photo of the Boss Raid, changing the pole in its waiting room.

**Not reached in the lab:** a finished Circle point step or mission claim, Treasure World's season end and full exchange square, the broken-link resume of a Circle room. To test birthdays: `accounts.data_hash` is `sha256(guest_code_hash + "\n" + data)`.

---

## Roadmap

Phases 0 to 5 (gate and bridge, Dress Up, chat and presence, Garden, rooms and parties, Squares) and the features after them are done; their records are in [HISTORY.md](HISTORY.md), "PLAN.md as of 2026-12-29".

**Phase 6 — hardening:** done are load tests, public Discord sign-in, limits for each visitor, the store on the device (at most 4,000 files) and the public deployment. Left: the devices under "Not tested", and whatever players report.
