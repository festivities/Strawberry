# Strawberry — Plan (PLAN.md)

Handoff protocol, current state, decisions and open work. Rules and architecture live in [AGENTS.md](AGENTS.md); upstream conformance rules in [CONTRACT.md](CONTRACT.md); binary & browser technical references in [REFERENCE.md](REFERENCE.md); dated evidence and earlier versions of this file in [HISTORY.md](HISTORY.md).

Last revision: 2026-12-29, 20:25 (`6ee0149` live; handoff initiated).

---

## Handoff Protocol

When the user moves to a new conversation with zero prior context, the outgoing agent MUST record a self-sufficient **HANDOFF INITIATED** block at the top of this file, and the receiving agent MUST append **HANDOFF ACCEPTED** (dated, with Git verification and any corrections) after loading context. Move accepted older pairs verbatim into [HISTORY.md](HISTORY.md).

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

**What recent sessions taught:**
- The owner wants 1:1 **recursively**: when one screen is touched, compare everything reachable from it, fix it all, report once.
- Read the binary to the end before calling something "as in the original". What was not read is `[I]`: say so.
- Hex-Rays garbles this binary's switches: read the instructions for case numbers. Colours, positions and texts are often set in code, not in the `.plist`.
- Cherry's "not found" is `{"errorCode":"404"}`, so `ApiError.code` is `404`; `http 404` is an answer without JSON.
- In headless/background Charlotte tabs (`document.visibilityState === 'hidden'`), `requestAnimationFrame` pauses and `HTMLDialogElement.close()` can defer the `close` event; resolve dialog promises inside the button/cancel handler and pump `rAF` gently (e.g. 33 ms `setInterval`, not a tight `MessageChannel` spin loop) when capturing canvas screenshots.
- Keep commands short, never search Cherry's `.opencode` folder with `grep -r`, and always copy `%TEMP%\opencode\cherry\libgame.so.i64` to `%TEMP%\opencode\strawberry\ida\libgame-<job>.i64`, close via `ida-mcp`, and delete the copy when done.

**Waiting for an answer from outside:**
- The owner looks at Room Deco, the Face Shop and the News taps on a real phone. So far only emulated touch has tried them.
- The two players who asked for Face Shop tickets / face errors: fixed live, unconfirmed.
- The player who reported wings, crescent moon and weather decorations: fixed in `0a1f6ec`, `57bfba6`; unconfirmed.
- A browser player and an app player in one Square, Garden or Room Party: never watched live together; a high five between the two would settle it.

**Not tested:**
- Signed-in flows on production (never sign in live without approval); tapping `GO NOW` (`openWithBrowser`), wall-clock 06:00 JST rollover, and JPEG `/lineplay/pr/` profile uploads on a real iPhone Safari device; live deployment with `--cdn-host` set (covered by unit tests in `urls.test.ts` and `effects.test.ts`).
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
2. Run the update script on the server with the commit's number, detached, with its output in a log file. Settings, art and the preview picture stay on the server; the previous version stays too and rolls back automatically if health fails.
3. Check from outside (unauthenticated GETs only): page, script bundle, `/api/health`, `/api/bootstrap`, `/v4/popup/isExists` (401), and the preview picture.
4. Only Strawberry restarts, for about a second. Never change or restart Cherry.

**Lab.** In `%TEMP%\opencode\strawberry\`, each in its own background shell: `pwsh -NoProfile -File lab.ps1` (Cherry), then `bridge.ps1` (page at `127.0.0.1:18088`). `npm --prefix web run build` updates the page at once; for Go changes stop the bridge and rebuild `strawberry.exe` there. `bridge-wifi.ps1 -Address <Wi-Fi address>` is for the owner's phone, only when they ask.
- Players: `strawberry` = Berry 10, `peach` = Peach 11, `mint` = Mint 12 (plus lab test accounts `OwnerTwo` 17 / `WithPhotoVis` 18 created in `cherry-lab\data`). One login per account.
- `tools\README.txt` there: two scripted browsers side by side, scenes without a server, screenshots. `tools\tree.mjs <File>` prints a layout (omit `.plist`); `node layout.mjs bucket/static/ui/<File>.plist` prints anchors/positions/pictures; `str.py <id or words>` prints original strings (`PYTHONIOENCODING=utf-8 python -I -X utf8 str.py ...`).
- Port 8080, Strawberry's default, is taken on the development computer. Stop only what you started.
- `foxy` is an animal account; its page is `localhost:18088`. `POST 127.0.0.1:28099/admin/grant` grants currencies/tickets.
- For shared links use `lab-links.ps1` (`cherry-links.exe` / `data-links`).

### HANDOFF ACCEPTED — 2026-12-29, 21:38

- **Context read:** `.agents/{AGENTS,PLAN,CONTRACT,REFERENCE,HISTORY,MASTERPROMPT}.md` in full.
- **Git & repo hygiene verified:** `main...origin/main` clean at `0e169d8`; `.opencode/line-play-artifacts` confirmed ignored (`.gitignore:17:.opencode/`); `D:\Dev\projects\Cherry` and `D:\Dev\projects\Raspberry` untouched and strictly read-only. Owner authorized read-only Cherry logs/DB inspection for this session.
- **Deployed live (`7a0ec35`, 2026-12-30):** Shop/Gacha thumbnail blowout fix + multi-strip room wallpapers (`wall_l_1..3` / `wall_r_1..3`), 1:1 Closet (`Closet.plist` / `ClosetCell.plist` / `NaClosetLayer`) with Currently Wearing tab, Makeup, and Styling, plus Custom Room Music (`RUMP*`, cat 34, `BGM.ogg`) and Room Voice (`RUVO*`, cat 35, `INTER_SOUND.ogg`) items — all committed, pushed, deployed, and externally verified.
- **Deployed live (`e01fedc`, 2026-12-30):** 1:1 horizontal scrollbars (`arts::CTableViewScrollBar`), Room Deco mobile 3-tile 1:1 layout, and cross-screen horizontal-strip audit (Room Deco, Face Shop, Edit Garden, Avatar Pic, Atelier, Butler Skin Shop, Emote tray).
- **Fixed `[S]` `[V]` (2026-12-30):**
  - **Room Deco desktop `Back` button & icon tooltips (`web/src/ui/roomView.ts`):** Verified `[S]` in raw ARM64 disassembly that `NaMyRoomEditLayer::OnPopupButton` (`0x2149bec`, `0x2149c60..0x2149c90`) genuinely stays in Room Edit when `NO` (`W2 == 7`) is tapped on `"Save and move to your room?"` (`1013`), and discarding requires bottom-left `BTN_RESET` → `Reset` (`1094` → `ReloadInObjectdata` `0x20e5a48`) then `BTN_BACK`. Renamed the misleading desktop `CANCEL` button (`#room-btn-exit-edit`) to `Back` (matching `RoomEdit.plist` `BTN_BACK`) and added `title` tooltips to the bottom Room Edit icon buttons (`Reset`, `Recycle`, `Show items`/`Hide items`).
  - **1:1 Live ChatBar expand/minimize & 0.3s slide animation (`web/src/ui/chatBar.ts`, `web/src/styles.css`):** Verified `[S]` in `WorldChatNotificationBg4.plist`, `NaWorldChatListLayer` (`InitUI` `0x1b72530`, `ExpandChattingView` `0x1afa52c`, `MinimalizeChattingView` `0x1b336e8`, `SetVisibleChattingUpDownBtn` `0x1b334cc`, `CButtonHandler` `0x1b337e0`, `NaKeyBackClicked` `0x1b33ac4`), and `NaRoomPartyChatListLayer` (`0x1ef8e48`, `0x1ef9018`, `0x1ef9264`). Moved `.lp-chat-tab` (`world_deco_chat_indicator.png` / `_down.png`) inside the dark `.lp-chat-box` (`world_bg_theme_04.png`) with crisp contrast so the white chevron is clearly visible on bright Squares (previously floated invisibly outside above the box); enabled clicking `.lp-chat-log` to toggle both expand & minimize (`BTN_BLOCK_BG` tag `109`, ignoring text selection), tapping the scene canvas, or pressing `Escape` (`NaKeyBackClicked`); added the 1:1 `0.3s` slide animation (`CCMoveTo(0.3f)` + `CCEaseOut(0.2f)` `powf(t, 5)` via `cubic-bezier(0.75, 0, 1, 1)` with chevron hidden during the slide and revealed on finish). Verified `[V]` in isolated local lab via Charlotte on Desktop (`1920×911`) and Mobile (`390×844`).
  - **Square-to-Square & Leave-to-Square out-of-bounds spawn fix (`web/src/world/squareRenderer.ts`, `web/src/world/isoView.ts`, `web/src/ui/squareView.ts`, `web/src/world/roomRenderer.ts`, `web/src/ui/roomView.ts`):** Investigated live report from Discord ID `779259125338472489` (`aid=2292`, on `Strawberry/6ee0149`) via authorized read-only Cherry DB/log queries (`2026-12-29 20:24..20:47`): `SquareRenderer.setRoster()` retained `this.actors` across direct Square switches and `Leave` → Square re-entries and called `putActor(..., teleport = false)`, keeping the previous Square's pixel position (and stale seat/pose/pet). Switching from LINE Park (`theme=16`, `180×180`, spawn `(8120, 3920)`) into LINE Café (`theme=3`, `160×160`, spawn `(6480, 2940)`) left the avatar at `(8120, 3920)` → LINE Café tile `(83, 40)`, 18 tiles inside the 26-tile blocked perimeter ring (`y=30..56`), trapping the avatar with 0 possible moves until leaving the Square tab entirely. Verified `[S]` in `libgame.so` (`NaWorldManager::ClearWorldMapSquareToSquare` `0x1879cb0` → `_ClearWorldCommon` `0x1879b70` + `AddHeroToWorld_2_0` `0x18fe9cc`): added `SquareRenderer.clearWorld()`, cleared actors/pets/marks on `setRoster()` and `leaveCurrentSquare()` / `handleEnterResult()`, passed `teleport = true` in `SquareRenderer.upsertPlayer()` and `RoomRenderer.setLocalActor()`, cleared `seat`/`pose`/`action`/`onArrive`/`speed` on `IsoView.putActor(..., true)`, and guarded `IsoView.walkTo()` while `mapLoading` is in flight. Verified `[V]` in isolated local lab via Charlotte (LINE Park → LINE Café direct switch and `Leave` → LINE Park → `Leave` → LINE Café: exact server spawn moves `(8120, 3920)` and `(6480, 2940)` in Cherry logs) plus new unit tests in `web/src/world/square.test.ts`.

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
