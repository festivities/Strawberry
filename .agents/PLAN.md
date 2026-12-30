# Strawberry — Plan (PLAN.md)

Handoff protocol, current state, decisions and open work. Rules and architecture live in [AGENTS.md](AGENTS.md); upstream conformance rules in [CONTRACT.md](CONTRACT.md); binary & browser technical references in [REFERENCE.md](REFERENCE.md); dated evidence and earlier versions of this file in [HISTORY.md](HISTORY.md).

Last revision: 2026-12-30, 18:22 (`5166e02` live).

---

## Handoff Protocol

When the user moves to a new conversation with zero prior context, the outgoing agent MUST record a self-sufficient **HANDOFF INITIATED** block at the top of this file, and the receiving agent MUST append **HANDOFF ACCEPTED** (dated, with Git verification and any corrections) after loading context. Move accepted older pairs verbatim into [HISTORY.md](HISTORY.md).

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

**Where things stand.**
- **Live since 2026-12-28**, on the owner's VPS beside Cherry, for real players. The running build is `8ee8d99` (deployed 2026-12-30 04:15, externally verified `200` on `/`, `index-CQJ465_8.js`, `index-StvQXOGB.css`, `/api/health`, `/api/bootstrap`, preview image, and `401` on `/v4/popup/isExists`); this handoff commit touches only `.agents/{PLAN,HISTORY}.md`. Where it runs, how it is updated and how it is taken away is in the agent's private memory (`production-deployment`), never in this repository.
- **Asset minimalism verified live:** production serves only the APK-bundled `avatar-data` (~8.7 MB) and APK-only `ui` subset (~4.7 MB, 335 files + `preview.jpg`, no `sound-dir`); everything else (patcher UI, sounds, items, animations, maps, `/cherry/*`, `/lineplay/*`) is served by Cherry. Zero assets were added to the server or repo.
- **Gate green:** `scripts/gate.ps1` passed on `8ee8d99` (`check-repo`, `gofmt`, `go vet`, Go `-race` tests, `CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build`, `tsc --noEmit`, 52 files / 182 Vitest tests, Vite build). Nothing runs in the lab, no background tasks are active, and no IDA `.i64` copy is left (only the old 2026-12-27 crash folder in `ida\`, untouched).
- **Cherry sync status (verified read-only 2026-12-30):**
  - **Web-player Geography & IP (`e1c4724`, deploying on Cherry today):** Cherry's `httpx.PlayerAddr` reads `ip=` from `X-Strawberry` on `/v4/createSession` and `/v4/checkSession` only for peers in `server.web-bridge` (default `127.77.0.0/24`), and `:10000`/`:10123` bridge sockets no longer overwrite that address. **Contract locked in [AGENTS.md](AGENTS.md) & [CONTRACT.md](CONTRACT.md): keep `X-Strawberry` (`internal/bridge/tag.go`) and `127.77.0.x` loopback slots (`internal/bridge/upstream.go`) unchanged — if either ever has to change, tell the owner first so Cherry can follow.**
  - **Shared links (`35f4833` + `d0d0c50`, `links.web-url`):** live on Cherry since 2026-12-29 16:22 (unconfirmed on a phone yet).
- **Players who reported faults** and drafted texts live in private memory (`player-reports`); the owner writes to them.

**Done in this session (`8ee8d99`, deployed live & externally verified):**
- **Recorded Cherry `e1c4724` web-bridge IP contract** in `.agents/{AGENTS,CONTRACT}.md` (Strawberry needs no changes for `X-Strawberry` / `127.77.0.x`).
- **`ClientIP` trusted-proxy hardening (`8ee8d99`):**
  - Added operator setting `server.trusted-proxies` (`-trusted-proxies` / `STRAWBERRY_TRUSTED_PROXIES`) in `internal/config/config.go` (`DefaultTrustedProxies()` = loopback `127.0.0.0/8`, `::1/128` + Cloudflare's published IPv4/IPv6 ranges; `ParseTrustedProxies()` refuses `/0`, invalid entries, IPv4-mapped CIDRs, and zoned IPv6; `EffectiveTrustedProxies()` fails closed on unvalidated invalid config).
  - Hardened `ClientIP` in `internal/bridge/ratelimit.go` (wired through `Server.clientIP()` in `server.go`, `proxy.go`, `social_heart.go`, `ws_gateway.go`, `ws_session.go`): honors `CF-Connecting-IP` only when `server.trust-cloudflare` is on, the TCP peer (unmapping IPv4-in-IPv6) is inside the trusted proxies, and the header appears exactly once with a single valid non-zoned IP; falls back to the peer address otherwise. Existing production config needs no change (`cloudflared` connects on loopback).
  - Updated `strawberry.example.json`, `README.md`, and unit tests (`internal/config/config_test.go`, `internal/bridge/{ratelimit,tag,upstream}_test.go`).

**What recent sessions taught:**
- The owner wants 1:1 **recursively**: when one screen is touched, compare everything reachable from it, fix it all, report once.
- Read the binary to the end before calling something "as in the original". What was not read is `[I]`: say so.
- Hex-Rays garbles this binary's switches: read the instructions for case numbers. Colours, positions and texts are often set in code, not in the `.plist`.
- Cherry's "not found" is `{"errorCode":"404"}`, so `ApiError.code` is `404`; `http 404` is an answer without JSON.
- In headless/background Charlotte tabs (`document.visibilityState === 'hidden'`), `requestAnimationFrame` pauses and `HTMLDialogElement.close()` can defer the `close` event; resolve dialog promises inside the button/cancel handler and pump `rAF` gently when capturing canvas screenshots. Always check `charlotte_tabs` before calling `charlotte_reload` / `charlotte_evaluate` so any live owner tab is never mutated.
- On VPS deploys, the server update script does not have `+x`; run it detached via `sh` with output redirected to a log file (exact path and flags live in private memory `production-deployment`).
- Keep commands short, never search Cherry's `.opencode` folder with `grep -r`, and always copy `%TEMP%\opencode\cherry\libgame.so.i64` to `%TEMP%\opencode\strawberry\ida\libgame-<job>.i64`, close via `ida-mcp`, and delete the copy when done.

**Waiting for an answer from outside:**
- The owner looks at Room Deco, Closet, ChatBar, the Face Shop, and News taps on a real phone. So far only emulated touch has tried them.
- Players who reported: Closet Wearing tab + Custom Room Music (fixed live in `7a0ec35`), LINE Café out-of-bounds spawn (fixed live in `2662106`), Face Shop tickets/errors, and Garden wings/weather (`0a1f6ec`/`57bfba6`) — unconfirmed on live by reporters.
- A browser player and an app player in one Square, Garden or Room Party: never watched live together; a high five between the two would settle it.

**Not tested:**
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

---

## State of the Client (2026-12-29)

Feature parity with the app is reached for everything Cherry offers, apart from "Open and impossible" below. `[V]` in the lab unless noted; how and when each part was verified is in [HISTORY.md](HISTORY.md).

| Area | What is there | Where |
| :--- | :--- | :--- |
| **Sign-in, sessions** | Discord through the site itself, `user-verified` live for web and app; logins survive a restart; one device per account, one tab per login ("Use here"); every scene enters again after a lost connection | `internal/bridge/{auth,session_store,session_file,ws_*}.go`, `main.ts` `recoverScene` |
| **Avatars** | All clips with faces, tools, balloons and sounds; dyes, tints, item animations with rotation, alpha and glow | `avatar/` |
| **Scenes** | One engine for all: depth sort, camera limits, walking, taps, chairs, beds, baths, scene changes | `world/{iso,isoView,interior,mworldpack}.ts`, `ui/transition.ts` |
| **Garden** | Mood and weather, buttons, Footprints with the bubble over their pad, the gathering games and the pond, Edit Garden, Atelier, Bag | `world/{gardenRenderer,gatherGame,wallpaper}.ts`, `ui/gardenView.ts`, `ui/screens/garden.ts` |
| **People without a player** | Owners in visited rooms and Gardens, the chief butler in one's own Garden | `world/npcBrain.ts` |
| **Butlers** | Hire, gather, chat, special orders, skins, voices, Memories | `ui/screens/{butler,garden}.ts` |
| **Rooms** | Editor as in the original with things on furniture, presets, Room Party, greeting and heart buttons, pets of the room | `world/{roomEdit,roomRenderer}.ts`, `ui/roomView.ts` |
| **Squares** | List, code rooms, chat, whispers, high five with its quest card, emotes, invitations, fishing, Boss Raid, stadium ball, Ride Exchange | `world/{squareRenderer,ball}.ts`, `ui/{squareView,fishing,bossRaid,questProgress,invite}.ts` |
| **Pets** | The original's behaviour trees, riding, Minipet Book, petting, adopting | `world/{pets,petBrain,petPack}.ts`, `ui/petPopups.ts` |
| **Look** | Creation with the tutorial, Closet with several accessories at once, Face Shop in three steps with its tickets, Colorant, Avatar Pic, Style Magazine, profile pictures | `avatar/equip.ts`, `ui/{dressupView,faceShop,faceTickets,intro}.ts`, `ui/screens/{avatarPic,magazine}.ts`, `internal/bridge/profile_picture.go` |
| **Shops, games of chance** | All shops of Cherry's list with search, Recycle, Gacha, both spins | `ui/screens/{shop,sell,spin}.ts` |
| **Social** | Friends, 1:1 chat, Lounge, Diary, links to a Diary or room (`net/sharedLink.ts`, `ui/screens/shareLink.ts`), Circle and its room, What's NEW (feed and bell), Mailbox, profile, reports and blocking | `ui/{socialView,profilePopup,report}.ts`, `ui/screens/{news,diary,diaryWrite,diaryProfile,guestbook,shareCard,photo,circle,circleRoom,lounge,profile}.ts` |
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
