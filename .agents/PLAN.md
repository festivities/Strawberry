# Strawberry — Plan (PLAN.md)

Handoff protocol, current state, decisions and open work. Rules and architecture live in [AGENTS.md](AGENTS.md); upstream conformance rules in [CONTRACT.md](CONTRACT.md); binary & browser technical references in [REFERENCE.md](REFERENCE.md); dated evidence and earlier versions of this file in [HISTORY.md](HISTORY.md).

Last revision: 2026-12-31, 05:38 (`1c7a112` live & externally verified; handoff initiated).

---

## Handoff Protocol

When the user moves to a new conversation with zero prior context, the outgoing agent MUST record a self-sufficient **HANDOFF INITIATED** block at the top of this file, and the receiving agent MUST append **HANDOFF ACCEPTED** (dated, with Git verification and any corrections) after loading context. Move accepted older pairs verbatim into [HISTORY.md](HISTORY.md).

### HANDOFF INITIATED — 2026-12-31, 05:38 (`1c7a112` live)

**Resume here.**
1. Read `.agents/{AGENTS,PLAN,CONTRACT}.md`; [REFERENCE.md](REFERENCE.md) by subject when you need it.
2. Verify Git: `main` = `origin/main`, clean; `git check-ignore -v .opencode/line-play-artifacts`. Cherry and Raspberry are strictly read-only.
3. Append **HANDOFF ACCEPTED** below, then ask the owner what is next. (Read-only Cherry DB/log authorization is per-session — ask before inspecting Cherry logs/DB.)

**Where things stand.**
- **Live since 2026-12-28**, on the owner's VPS beside Cherry, for real players. The running build is **`1c7a112`** (deployed 2026-12-31 05:36, externally verified `200` on `/`, `index-56iQ7khr.js` 733,452 B, `index-CC4pjbEg.css` 249,689 B, `/api/health`, `/api/bootstrap`, preview image 131,345 B, `/avatar_data/ani/h_f_photo_01.avb` 953 B, `/avatar_data/ani/a_f_photo_01.avb` 898 B, and `401` on `/v4/popup/isExists` and `POST /api/profile/picture`). Where it runs, how it is updated and how it is taken away is in the agent's private memory (`production-deployment`), never in this repository.
- **Asset minimalism verified live:** production serves only the APK-bundled `avatar-data` (~8.7 MB) and APK-only `ui` subset (~4.7 MB, 335 files + `preview.jpg`, no `sound-dir`); everything else (patcher UI, sounds, items, animations, maps, `/cherry/*`, `/lineplay/*`) is served by Cherry. Zero assets were added to the server or repo.
- **Gate green:** `scripts/gate.ps1` passed (`check-repo`, `gofmt`, `go vet`, Go `-race` tests including `profile_picture_test.go`, `room_preset_test.go`, and `item_names_test.go`, `CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build`, `tsc --noEmit`, 58 files / 249 Vitest tests, Vite build). Nothing runs in the lab, no background tasks are active, and no IDA `.i64` copy is left (`libgame-profilepic.i64`, `libgame-shop-popup.i64`, `libgame-dm-avatars.i64`, `libgame-idle-dance.i64`, `libgame-room-slots.i64`, and earlier temp copies all closed and deleted; only the old 2026-12-27 crash folder in `ida\`, untouched). Always check `charlotte_tabs` before touching any browser tab.
- **Cherry sync status (verified read-only 2026-12-30):**
  - **Web-player Geography & IP (`e1c4724`):** Cherry's `httpx.PlayerAddr` reads `ip=` from `X-Strawberry` on `/v4/createSession` and `/v4/checkSession` only for peers in `server.web-bridge` (default `127.77.0.0/24`), and `:10000`/`:10123` bridge sockets no longer overwrite that address. **Contract locked in [AGENTS.md](AGENTS.md) & [CONTRACT.md](CONTRACT.md): keep `X-Strawberry` (`internal/bridge/tag.go`) and `127.77.0.x` loopback slots (`internal/bridge/upstream.go`) unchanged — if either ever has to change, tell the owner first so Cherry can follow.**
  - **Shared links (`35f4833` + `d0d0c50`, `links.web-url`):** live on Cherry since 2026-12-29 16:22 (unconfirmed on a phone yet).
  - **VPS CPU load mitigation (`d216a16`):** live (in-memory shop tab caching per 06:00 JST game day, in-flight dedup, `61003` invalidation, and 1-second `refreshBalances()` coalescing).
- **Players who reported faults** and drafted texts live in private memory (`player-reports`); the owner writes to them.

**Done in the outgoing session (`ac03eb4` + `88b27fb` + `3842bfe` + `1c7a112`, live & externally verified; full `[S]`/`[V]` breakdown in [REFERENCE.md](REFERENCE.md) & [HISTORY.md](HISTORY.md)):**
- **1:1 Profile Picture client-side capture & bridge normalization (`NaSettingProfileBgEditPopupLayer` `0x194d398`/`0x192ed2c`/`0x1972d20`/`0x1979ef0`, `profile_avatar_background.plist`, `1c7a112`):** fixed off-center/shrunk profile heads caused by cropping Cherry's `avFit`-shifted `260×260` `wholeProfile` PNG. `pictureScreen` (`ui/screens/profile.ts`) now preselects the saved background (`profilebg/12..20.jpg` → `1..9`), waits for `AvatarEngine.isReady()` (`avatar/avatarRenderer.ts`), renders live `photo_01` (`SetDir4(0)`, `scale = 1.0`) inside `profile_avatar_cover_150.png`, and captures both `150×150` head (`(75, 218)` Human / `(82, 202)` Animal, without `cover_150`) and `260×260` whole body (`(130, 240)` on white with `profile_avatar_cover_260.png`). Bridge (`internal/bridge/profile_picture.go`) validates exact PNG dimensions, composites over server-loaded `settings_img_profile_bg_%02d.png` (preserving pure-white hair, no cover baked in) / white + `cover_260`, uploads stock 8-bit RGBA `clientPNG`s, and saves `bgUrl = "profilebg/<bg+11>.jpg"` (`12..20`). Fixed `.lp-picture*` margins in `styles.css` so the top preview spans full width and the 3×3 grid centers symmetrically on mobile and desktop. `[V]` verified in local lab across Human, Animal, and wide aura-backdrop + white-hair outfits.
- **1:1 Fashion Shop mobile/desktop UI + QoL vertical scrollbar (`FashionShop.plist`, `FashionShopCell.plist`, `3842bfe`):** pink boutique backdrop `fashionshop_bg.png` + `fashionshop_deco_stage.png`, top-left `home_380_btn_back.png`, top-right MoneySpot, `#fashion-descript` (`TX_DESCRIPT #23`, default `"Dress yourself in all new styles"`, updated immediately on item tap), pinned `common_bg_category_menu.png` category icons (`HAIR`, `DRESS`, `TOPS`, `BTTM`, `SHOE`, `ACC`, animal head icon), pinned compact search + `↑ Asc` / `↓ Desc` toolbar, 4-col `80×90 pt` hairline grid (`fashionshop_select_on.png`, SALE/RARE flags, gem/cash icons, sale ex-price), touch/mouse-draggable right-edge vertical scrollbar (`bindVScroll` in `ui/hscroll.ts`, shared with Closet and `tileShop`), and 1:1 `BUY` button (`common_btn_big_red_shop.png`/`common_btn_big_gray_shop.png`) with top-right red cart-count badge (`common_deco_new_number_shop.png`) + `common_btn_reset.png`.
- **Mobile item names & 1:1 `Common_popup.plist` confirmation dialogs (`3842bfe`):** `fillVisibleTileNames()` populates `.lp-tile-name` under prices in `tileShop` (Interior, Pets, Sets, Gifts, Colorant Base Items; 3-col on mobile) and single-item `askBuy()` displays item thumbnail + name; `ask()`, `tell()`, `promptText()`, and `choose(text, ...)` now render the exact 309 pt `common_popup_bg_normal.png` card with top-right `X`, 15 pt regular `#333` message, yellow cancel (`common_btn_mid_yellow.png`), and red confirm (`common_btn_mid_red.png`) buttons (`NO`/`YES` for `NaMessageBox(10056, 8)` unsaved leave). Dark hover tooltip restricted to fine mouse pointers (and off selected Fashion / named tiles).
- **Fixed Fashion Shop search `"No results found."` on mobile & >20k catalogs (`3842bfe`):** `loadItemNames()` deduplicates and chunks `POST /api/item-names` at `ITEM_NAME_CHUNK = 5000` (preventing `HTTP 400 invalid codes` when all 6 Fashion tabs exceed `nameMaxAsk = 20000`), bridge raises `nameMaxKept` to `250000` and caches answered-unnamed codes; `onSearch()` submits immediately on mobile Gboard/Safari `Enter` while composing (deduping blur `compositionend`) and clears on `search`; Fashion Shop refreshes `#fashion-grid-host` in place without recreating `#sb-shop-search`.
- **1:1 Closet Stylings tab live avatar previews (`Closet_StylingCell.plist`, `ac03eb4`):** 4-col `80×189 pt` grid rendering the player's actual avatar in each saved styling via `AvatarEngine` (`shop_idle`, facing left, `0.43`/`0.46` scale, dyes + `basicFaceCodes` + `withPreviewBase`), favorite/delete/unlock/replace (`POST /v4/style/slot/{purchase,modify}`).
- **1:1 High Five & Room Party bubble tap visual (`ac03eb4`):** keeps underlying bubble visible with `aniButtonSqueeze` bounce and overlays `19_prograss` on top (`AttachLoadingAni`).
- **1:1 Private Chat (DM) unclipped live avatars (`AvatarChatRoom.plist`, `NaAvatarChatRoomLayer` `0x17260fc`/`0x16da1b4`, finalized in `88b27fb`):** no circular portraits on 1:1 DM bubbles; full-height unclipped `.lp-dm-stage` overlay (`z = 2`, `inset: 0`) renders both live `idle` avatars **behind** `.sb-chat-messages` (`z = 3`, stopped `126 pt` above composer via `--dm-reserve`) over `chatting_bg.png` + `chat_bg_gra.png`, with feet at exact `posY = 23 pt` (`62 - 39`) above composer and clickable profile hitboxes aligned via `dmStageLayout()`. Right-aligned outgoing `Read` + time.
- **QoL Enter-to-chat (`ac03eb4`):** pressing unmodified `Enter` in Squares, Room Parties, and Circle Rooms opens & focuses `ChatBar` (`canOpenChatOnEnter()`).
- **1:1 Circles UI (`Circle_Info_Top_Cell.plist`, `Circle_Join_Hire_Cell.plist`, `ac03eb4`):** hero room-skin banner + dim overlay, rank emblem, `"Circle formation date YYYY/MM/DD"`, centered `20 pt` 9-slice member count + `6 pt` gap + `"Invite Restrictions"` pills, and `is-no-intro` shift.
- **1:1 Garden buttons sign-in animation (`mainhome_button.aniproj` `button_00`, `ac03eb4`):** `0.1 → 1.1` sin ease-out (`0–297 ms`), `1.1 → 1.0` linear (`297–429 ms`), `150 ms` per-column stagger, sound `69` (`fx_av_move_6`), firing after `transition.done()`.
- **1:1 Unsaved-changes leave prompts (`10056` `"Changes have not been\nsaved. Continue?"`, `ac03eb4` + `3842bfe`):** prompted leaving Closet (dirty outfit/makeup) and Fashion Shop (non-empty cart or undressed); confirmed `[S]` no other shops have unsaved leave prompts. Fixed `choose()` action sheets in `ui/dom.ts` to resolve synchronously on click/cancel.
- **1:1 Garden Mailbox NPC new-mail bubble (`icon_effect/23_n_icon`, `ac03eb4`):** shown above `NPC_MAILBOX` in own Garden when `badges.POSTBOX > 0`, opening Mailbox on tap and clearing immediately via `refreshBadges()`.
- **1:1 Hero random idle animations (`AvAvatar::UpdateRandomIdle` `0x29ae4c0`, `StartRandomIdle` `0x29ae33c`, `ct_actor.awd`, `ac03eb4`):** 40-second heartbeat for singleton hero only (never clones) across all 18 stock clips (`away_*`, `away_dance_01..05`, `away_sleep → away_sleep_idle`, `away_situp → away_situp_idle → idle`, `idle_*`), canceling sleep on movement/action and broadcasting in Squares, Room Parties, and Circle Rooms (`[V]` verified `away_dance_04` at 40 s in local lab).
- **1:1 Room Save Slot thumbnails (`SaveToFileRenderTextureImageFromMap` `0x20fba78`, `UploadRoomImgToOBS` `0x1eef414`, `internal/bridge/room_preset.go`, `ac03eb4`):** `200×200` inscribed-square room snapshot over `rgb(240,240,240)` with actors/pets/edit UI hidden, bridge `POST /api/room/preset/save/{slot}` encoding 8-bit RGBA `clientPNG` + native `OBSOBS_` multipart upload to `/lineplay/r/upload.nhn` → `representImagePath`, and `resolveAssetUrl` rendering for both web and APK/IPA slots (`[V]` end-to-end verified against local Cherry).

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
| **Squares** | List, code rooms, chat (Enter-to-chat), whispers, high five with tap overlay & quest card, emotes, invitations, fishing, Boss Raid, stadium ball, Ride Exchange | `world/{squareRenderer,ball}.ts`, `ui/{squareView,fishing,bossRaid,questProgress,invite}.ts` |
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

**Not built:** parade and firework music in Squares, the souvenir photo of the Boss Raid, changing the pole in its waiting room.

**Not reached in the lab:** a finished Circle point step or mission claim, Treasure World's season end and full exchange square, the broken-link resume of a Circle room. To test birthdays: `accounts.data_hash` is `sha256(guest_code_hash + "\n" + data)`.

---

## Roadmap

Phases 0 to 5 (gate and bridge, Dress Up, chat and presence, Garden, rooms and parties, Squares) and the features after them are done; their records are in [HISTORY.md](HISTORY.md), "PLAN.md as of 2026-12-29".

**Phase 6 — hardening:** done are load tests, public Discord sign-in, limits for each visitor, the store on the device (at most 4,000 files) and the public deployment. Left: the devices under "Not tested", and whatever players report.
