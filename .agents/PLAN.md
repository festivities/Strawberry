# Strawberry — Plan (PLAN.md)

Handoff protocol, current state, decisions and open work. Rules and architecture live in [AGENTS.md](AGENTS.md); upstream conformance rules in [CONTRACT.md](CONTRACT.md); binary & browser technical references in [REFERENCE.md](REFERENCE.md); dated evidence and earlier versions of this file in [HISTORY.md](HISTORY.md).

Last revision: 2026-12-30, 23:25 (`ad42008` live & externally verified).

---

## Handoff Protocol

When the user moves to a new conversation with zero prior context, the outgoing agent MUST record a self-sufficient **HANDOFF INITIATED** block at the top of this file, and the receiving agent MUST append **HANDOFF ACCEPTED** (dated, with Git verification and any corrections) after loading context. Move accepted older pairs verbatim into [HISTORY.md](HISTORY.md).

### HANDOFF INITIATED — 2026-12-30, 19:30 (`769716b` live)

**Resume here.**
1. Read `.agents/{AGENTS,PLAN,CONTRACT}.md`; [REFERENCE.md](REFERENCE.md) by subject when you need it.
2. Verify Git: `main` = `origin/main`, clean; `git check-ignore -v .opencode/line-play-artifacts`. Cherry and Raspberry are strictly read-only.
3. Append **HANDOFF ACCEPTED** below, then ask the owner what is next. (Read-only Cherry DB/log authorization is per-session — ask before inspecting Cherry logs/DB.)

**Where things stand.**
- **Live since 2026-12-28**, on the owner's VPS beside Cherry, for real players. The running build is **`769716b`** (deployed 2026-12-30 19:29, externally verified `200` on `/`, `index-C4sFdFXA.js`, `index-Bjku7F6B.css`, `/api/health`, `/api/bootstrap`, preview image, and `401` on `/v4/popup/isExists`). Where it runs, how it is updated and how it is taken away is in the agent's private memory (`production-deployment`), never in this repository.
- **Asset minimalism verified live:** production serves only the APK-bundled `avatar-data` (~8.7 MB) and APK-only `ui` subset (~4.7 MB, 335 files + `preview.jpg`, no `sound-dir`); everything else (patcher UI, sounds, items, animations, maps, `/cherry/*`, `/lineplay/*`) is served by Cherry. Zero assets were added to the server or repo.
- **Gate green:** `scripts/gate.ps1` passed (`check-repo`, `gofmt`, `go vet`, Go `-race` tests, `CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build`, `tsc --noEmit`, 56 files / 217 Vitest tests, Vite build). Nothing runs in the lab, no background tasks are active, and no IDA `.i64` copy is left (`libgame-transitions.i64` closed and deleted; only the old 2026-12-27 crash folder in `ida\`, untouched). In `charlotte`, `tab-1` is open at the live site for the owner — always check `charlotte_tabs` and never touch, reload, or evaluate an owner tab.
- **Cherry sync status (verified read-only 2026-12-30):**
  - **Web-player Geography & IP (`e1c4724`):** Cherry's `httpx.PlayerAddr` reads `ip=` from `X-Strawberry` on `/v4/createSession` and `/v4/checkSession` only for peers in `server.web-bridge` (default `127.77.0.0/24`), and `:10000`/`:10123` bridge sockets no longer overwrite that address. **Contract locked in [AGENTS.md](AGENTS.md) & [CONTRACT.md](CONTRACT.md): keep `X-Strawberry` (`internal/bridge/tag.go`) and `127.77.0.x` loopback slots (`internal/bridge/upstream.go`) unchanged — if either ever has to change, tell the owner first so Cherry can follow.**
  - **Shared links (`35f4833` + `d0d0c50`, `links.web-url`):** live on Cherry since 2026-12-29 16:22 (unconfirmed on a phone yet).
  - **VPS CPU load mitigation (`d216a16`):** implemented per Cherry session's request (in-memory shop tab caching per 06:00 JST game day, in-flight dedup, `61003` invalidation, and 1-second `refreshBalances()` coalescing).
- **Players who reported faults** and drafted texts live in private memory (`player-reports`); the owner writes to them.

**Done in the outgoing session (`d216a16`, `5166e02`, `84bb096`, & `769716b`, all live & externally verified; full breakdown in [HISTORY.md](HISTORY.md) & [REFERENCE.md](REFERENCE.md)):**
- **1:1 Room → Garden Cloud & Full Sign-In Garden Transition (`769716b`, `[S]` + `[V]` in local lab):** Reconstructed `NaMyRoomUI::OnBackBtnTouch` (`0x221e928`), `NaMyRoomBaseScene::MsgProc` (`0x22835a8`), `CSceneManager::changePrev` (`0x1c8cbc8`), `NaSceneLoadingActionLayer::ShowBeginAction` (`0x1c8a8a0`), `ShowHoldAction` (`0x1c85820`), and `ShowEndAction` (`0x1c85dc4`) in `libgame.so`. Confirmed `scene_action = 12` (`curtain`) is only used for Interior Set Shop Preview (`depth == 305`); returning from Room (`302`/`303`/`304`) to Garden plays `scene_action = 11` (`cloud`, with `cloud_in` sound `125` `potal_turn_cloud.ogg` and `cloud_out` sound `119`). Fixed `resolveTabTransition` (`web/src/ui/transition.ts`, wired in `web/src/main.ts`) to play `'cloud'` on Room → Garden. Fixed Sign-in → Garden starting midway: removed `covered = true` in `loadBootstrap()`, deferred `enterAccount()` until `000_garden_in` finishes covering the screen (preventing premature top-HUD flash during `in`), awaited `preload` in `handleSignIn()`, anchored `t.start`/`t.begun` on the first live `rAF` tick so frame 0 is never clipped by page-load stalls, prioritized `mygarden` symbols in `preload()` and checked per-move symbols in `run()`, and matched `ShowBeginAction` z=5/6 indicator layering continuously across `in → hold` (cleared on `out`). Added 8 unit tests in `web/src/ui/transition.test.ts` and verified `[V]` in isolated local lab via Charlotte (cloud transition on Room → Garden, full `000_garden_in` from frame 0 on Login → Garden and `/?auth=ok` reload; 0 console errors, 0 4xx/5xx).
- **1:1 Custom Item Action Restart & Lifecycle (`84bb096`):** Reconstructed `AvActorManager::ChangeAction` (`0x29d055c`), `MoveStateAction` (`0x29d2238`), `AvActor::MoveNextActor` (`0x29d9a18`), `AvActor::MoveStop` (`0x29d9320`), `AvAvatar::UpdateEquipSprites` (`0x29ac300`), `_OpenAVBFile` (`0x299efdc`), and `OpenAVCFile` (`0x29a3084`) from `libgame.so`. Added `ClipClock` + `activeClipKey` (`avatarRenderer.ts`), `syncActorAnim` (`isoView.ts`), `EffectSet.settled()` (`effects.ts`), `.avb` footer `totalDuration` (`avb.ts`), `.avc` sequence duration (`avc.ts`), `node 20`/`node 21` horizontal reverse flip (`UpdateEquipSprites`), negative `rAF` skew clamp, and `ClipClock` wiring across `isoView.ts`, `stage.ts`, `dressupView.ts`, `profilePopup.ts`, `faceShop.ts`, `intro.ts`, `transition.ts`, `magazine.ts`, and `treasure.ts`. Verified `[V]` in local lab via Charlotte (`174_magicbox_32` & `487_VipApr_avatar_action`: walk interrupt, arrival restart from frame 0, front/back/left/right mirroring, Closet Rotate, Profile Popup; 0 console errors, 0 4xx/5xx across 1,000 requests) and unit tests (`avb.test.ts`, `avc.test.ts`, `avatarAction.test.ts`, `isoView.test.ts`).
- **Shop tab caching & `refreshBalances()` coalescing (`d216a16`):** `TabCache<T>` + `RefreshCoalescer` (`web/src/net/shopCache.ts`), wired across Fashion Shop (`dressupView.ts`), `tileShop` (`ui/screens/shop.ts`), `gameApi.ts`, `sell.ts`, and `main.ts`; 10 tests in `web/src/net/shopCache.test.ts`.
- **1:1 Custom Avatar Item Actions (`5166e02`):** `parseArtsItem` dress V1–V3 `SbItemTableLoader_ActionLoad` tail (`actions` + implicit `289` + `actionFiles`), `parseAvc(..., true)` item-owned `sounds2`/`anims2`, reverse equip-history precedence (`findActionItem`), exact `AvObject::CreateObject` unflipped `actorRoot`/`node 20`/`flipRoot`/`node 21` node tree in `avatarRenderer.ts`, and `action_preview` in `dressupView.ts`. Verified `[V]` in local lab with `CUON0096A` (`node 20` + `node 21`) and `CUSH002Z1` (Magicbox32 in Closet + My Garden), plus tests in `artsitem.test.ts`, `avc.test.ts`, and `avatarAction.test.ts`.
- **1:1 Settings & Delete Avatar (`5166e02`):** full 7-group Settings hierarchy, `PROFILE` (GMT+9 `Avatar Birthday`, `Avatar Code`, `Profile Background`, `Logout`), currency/item/ticket/dust/VIP detail pages (no real-money Charge buttons), `Privacy` (`Diary` & `Global`), `Manage Friends` (`Blocked Avatars` + `Pending`), `Notifications` (App-off/App-on master-child sync), `Do Not Disturb Mode`, `Language Settings`, `Keyboard`, `About <brand>`, `Manage Storage` (`OPTIMIZE` clearing Cache API via `clearAssetCache()`), and 1:1 `DELETE AVATAR` (`settings_profile05_deleteavatar_popup.plist`, verified `[V]` end-to-end on throwaway local lab account `POST /v4/r/avatar/19/... -> 200`). Unit tests in `web/src/ui/screens/settings.test.ts`.

**What recent sessions taught:**
- The owner wants 1:1 **recursively**: when one screen is touched, compare everything reachable from it, fix it all, report once.
- Read the binary to the end before calling something "as in the original". What was not read is `[I]`: say so.
- Hex-Rays garbles this binary's switches: read the instructions for case numbers. Colours, positions and texts are often set in code, not in the `.plist`.
- Cherry's "not found" is `{"errorCode":"404"}`, so `ApiError.code` is `404`; `http 404` is an answer without JSON.
- In headless/background Charlotte tabs (`document.visibilityState === 'hidden'`), `requestAnimationFrame` pauses and `HTMLDialogElement.close()` can defer the `close` event; resolve dialog promises inside the button/cancel handler and pump `rAF` gently when capturing canvas screenshots. Always check `charlotte_tabs` before calling `charlotte_reload` / `charlotte_evaluate` so any live owner tab is never mutated.
- On VPS deploys, the server update script does not have `+x`; run it detached via `sh` with output redirected to a log file (exact path and flags live in private memory `production-deployment`).
- Keep commands short, never search Cherry's `.opencode` folder with `grep -r`, and always copy `%TEMP%\opencode\cherry\libgame.so.i64` to `%TEMP%\opencode\strawberry\ida\libgame-<job>.i64`, close via `ida-mcp`, and delete the copy when done.

**Waiting for an answer from outside:**
- The owner is testing `5166e02` / `84bb096` / `769716b` live (custom action item `CUSH003EO` Magicbox59 + walk restart, 1:1 Settings & Delete Avatar, Room → Garden cloud transition, and full Sign-in → Garden transition), as well as Room Deco, Closet, ChatBar, the Face Shop, and News taps on a real phone. So far only emulated touch has tried them.
- Players who reported: Closet Wearing tab + Custom Room Music (fixed live in `7a0ec35`), LINE Café out-of-bounds spawn (fixed live in `2662106`), Face Shop tickets/errors, and Garden wings/weather (`0a1f6ec`/`57bfba6`) — unconfirmed on live by reporters.
- A browser player and an app player in one Square, Garden or Room Party: never watched live together; a high five between the two would settle it.

**Not tested:**
- Live signed-in verification of `d216a16` (shop tab caching / `refreshBalances()` coalescing), `5166e02` / `84bb096` (`CUSH003EO` live on owner's account, `Manage Friends > Blocked Avatars` unblocking a real blocked user, `Do Not Disturb Mode` time picker on iOS Safari), and `769716b` (live Discord OAuth `/?auth=ok` round-trip, audio playback by ear for `potal_turn_cloud.ogg`/`fx_loading_open.ogg`/`fx_loading_close.ogg`, Interior Set Shop Preview `depth == 305`); never sign in live without approval.
- `server.trusted-proxies` against a live Cloudflare edge or remote (non-loopback) reverse proxy (covered by unit tests in `ratelimit_test.go` and `config_test.go`).
- Signed-in flows on production (never sign in live without approval); Square reconnect/resume (`cr_room_enter_resume_req`) and switching via Boss Raid / Pet Race / invite accept in a live multi-player room; real iOS Safari / Android touch scrolling on the horizontal scrollbars and ChatBar slide; tapping `GO NOW` (`openWithBrowser`), wall-clock 06:00 JST rollover, and JPEG `/lineplay/pr/` profile uploads on a real iPhone Safari device; live deployment with `--cdn-host` set (covered by unit tests).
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
- The parade and firework music of Squares is not played.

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

## State of the Client (2026-12-29)

Feature parity with the app is reached for everything Cherry offers, apart from "Open and impossible" below. `[V]` in the lab unless noted; how and when each part was verified is in [HISTORY.md](HISTORY.md).

| Area | What is there | Where |
| :--- | :--- | :--- |
| **Sign-in, sessions** | Discord through the site itself, `user-verified` live for web and app; logins survive a restart; one device per account, one tab per login ("Use here"); every scene enters again after a lost connection | `internal/bridge/{auth,session_store,session_file,ws_*}.go`, `main.ts` `recoverScene` |
| **Avatars** | All clips with faces, tools, balloons and sounds; dyes, tints, item animations with rotation, alpha and glow; 1:1 custom item actions (`idle`/`walk`/`action_preview` `.avb`/`.avc`/`.aniproj` + `node 20`/`21` layers) | `avatar/` |
| **Scenes** | One engine for all: depth sort, camera limits, walking, taps, chairs, beds, baths, scene changes | `world/{iso,isoView,interior,mworldpack}.ts`, `ui/transition.ts` |
| **Garden** | Mood and weather, buttons, Footprints with the bubble over their pad, the gathering games and the pond, Edit Garden, Atelier, Bag | `world/{gardenRenderer,gatherGame,wallpaper}.ts`, `ui/gardenView.ts`, `ui/screens/garden.ts` |
| **People without a player** | Owners in visited rooms and Gardens, the chief butler in one's own Garden | `world/npcBrain.ts` |
| **Butlers** | Hire, gather, chat, special orders, skins, voices, Memories | `ui/screens/{butler,garden}.ts` |
| **Rooms** | Editor as in the original with things on furniture, presets, Room Party, greeting and heart buttons, pets of the room | `world/{roomEdit,roomRenderer}.ts`, `ui/roomView.ts` |
| **Squares** | List, code rooms, chat, whispers, high five with its quest card, emotes, invitations, fishing, Boss Raid, stadium ball, Ride Exchange | `world/{squareRenderer,ball}.ts`, `ui/{squareView,fishing,bossRaid,questProgress,invite}.ts` |
| **Pets** | The original's behaviour trees, riding, Minipet Book, petting, adopting | `world/{pets,petBrain,petPack}.ts`, `ui/petPopups.ts` |
| **Look** | Creation with the tutorial, Closet with several accessories at once, Face Shop in three steps with its tickets, Colorant, Avatar Pic, Style Magazine, profile pictures | `avatar/equip.ts`, `ui/{dressupView,faceShop,faceTickets,intro}.ts`, `ui/screens/{avatarPic,magazine}.ts`, `internal/bridge/profile_picture.go` |
| **Shops, games of chance** | All shops of Cherry's list with search and 06:00 JST tab caching, Recycle, Gacha, both spins | `net/shopCache.ts`, `ui/screens/{shop,sell,spin}.ts` |
| **Social** | Friends, 1:1 chat, Lounge, Diary, links to a Diary or room (`net/sharedLink.ts`, `ui/screens/shareLink.ts`), Circle and its room, What's NEW (feed and bell), Mailbox, profile, reports and blocking | `ui/{socialView,profilePopup,report}.ts`, `ui/screens/{news,diary,diaryWrite,diaryProfile,guestbook,shareCard,photo,circle,circleRoom,lounge,profile}.ts` |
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
- Order NEWS, then QUEST. A tap on the gramophone does nothing. No bubbles over the Garden's things, **except the Footprint Pad** (owner, 2026-12-29).
- **Never open the reference screenshots and recordings** in the archives (AGENTS).
- Many sign-ins of the app from few addresses are players trading Hearts, not a fault to chase.
- Work directly without subagents unless the owner says otherwise. Commit, push and deploy only when asked, each time.
- Write to the owner in plain words, say what was not tested, and put a question for approval in a paragraph of its own at the end.

---

## Open and Impossible

**Cherry has nothing to show yet:** the Event list (read from `GET /v4/noti/event/en/10.1.0.0/Android.nhn`; the owner will fill it; rows `title`, `description`, `image`, `eventPeriodTxt`, `linkType` = `goSomewhere(<name>)`, mapped in `ui/screens/menu.ts` `linkTarget`), story gacha, gacha banners, friend invitation missions, GM list, Fashionista contests, Circle notices, achievements and buffs.

**Not possible with Cherry as it is:** pets beside the avatar in the profile (`petProfiles` is always empty); the Workshop shop; recycling Garden parts (no request for it); which bait is in use, except right after choosing it; the state of an angler for someone who enters the Square later; the butler's own idle actions (`ButlerAction` is not sent); the Boss Raid's combo counter (`ComboApproxMs` 0) and refill of tries (`reset_gems` 0, written, untested).

**No original found:** sticker art of Lounge Chat and Circles (`ls_<set>_<n>`); a received sticker reads "Sticker".

**Not built:** parade and firework music in Squares, the souvenir photo of the Boss Raid, changing the pole in its waiting room.

**Not reached in the lab:** a finished Circle point step or mission claim, Treasure World's season end and full exchange square, the broken-link resume of a Circle room. To test birthdays: `accounts.data_hash` is `sha256(guest_code_hash + "\n" + data)`.

---

## Roadmap

Phases 0 to 5 (gate and bridge, Dress Up, chat and presence, Garden, rooms and parties, Squares) and the features after them are done; their records are in [HISTORY.md](HISTORY.md), "PLAN.md as of 2026-12-29".

**Phase 6 — hardening:** done are load tests, public Discord sign-in, limits for each visitor, the store on the device (at most 4,000 files) and the public deployment. Left: the devices under "Not tested", and whatever players report.
