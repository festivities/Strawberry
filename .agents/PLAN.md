# Strawberry — Plan (PLAN.md)

Handoff protocol, current state, decisions and open work. Rules and architecture live in [AGENTS.md](AGENTS.md); upstream conformance rules in [CONTRACT.md](CONTRACT.md); binary & browser technical references in [REFERENCE.md](REFERENCE.md); dated evidence and earlier versions of this file in [HISTORY.md](HISTORY.md).

Last revision: 2026-12-30, 04:12 (`470585b` live; handoff accepted; `ClientIP` trusted-proxy hardening implemented, uncommitted).

---

## Handoff Protocol

When the user moves to a new conversation with zero prior context, the outgoing agent MUST record a self-sufficient **HANDOFF INITIATED** block at the top of this file, and the receiving agent MUST append **HANDOFF ACCEPTED** (dated, with Git verification and any corrections) after loading context. Move accepted older pairs verbatim into [HISTORY.md](HISTORY.md).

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

**What recent sessions taught:**
- The owner wants 1:1 **recursively**: when one screen is touched, compare everything reachable from it, fix it all, report once.
- Read the binary to the end before calling something "as in the original". What was not read is `[I]`: say so.
- Hex-Rays garbles this binary's switches: read the instructions for case numbers. Colours, positions and texts are often set in code, not in the `.plist`.
- Cherry's "not found" is `{"errorCode":"404"}`, so `ApiError.code` is `404`; `http 404` is an answer without JSON.
- In headless/background Charlotte tabs (`document.visibilityState === 'hidden'`), `requestAnimationFrame` pauses and `HTMLDialogElement.close()` can defer the `close` event; resolve dialog promises inside the button/cancel handler and pump `rAF` gently when capturing canvas screenshots. Always check `charlotte_tabs` before calling `charlotte_reload` / `charlotte_evaluate` so live `tab-1` is never mutated.
- On VPS deploys, the server update script does not have `+x`; run it detached via `bash` with output redirected to a log file (exact path and flags live in private memory `production-deployment`).
- Keep commands short, never search Cherry's `.opencode` folder with `grep -r`, and always copy `%TEMP%\opencode\cherry\libgame.so.i64` to `%TEMP%\opencode\strawberry\ida\libgame-<job>.i64`, close via `ida-mcp`, and delete the copy when done.

**Waiting for an answer from outside:**
- The owner looks at Room Deco, Closet, ChatBar, the Face Shop, and News taps on a real phone. So far only emulated touch has tried them.
- Players who reported: Closet Wearing tab + Custom Room Music (fixed live in `7a0ec35`), LINE Café out-of-bounds spawn (fixed live in `2662106`), Face Shop tickets/errors, and Garden wings/weather (`0a1f6ec`/`57bfba6`) — unconfirmed on live by reporters.
- A browser player and an app player in one Square, Garden or Room Party: never watched live together; a high five between the two would settle it.

**Not tested:**
- Signed-in flows on production (never sign in live without approval); Square reconnect/resume (`cr_room_enter_resume_req`) and switching via Boss Raid / Pet Race / invite accept in a live multi-player room; real iOS Safari / Android touch scrolling on the new horizontal scrollbars and ChatBar slide; tapping `GO NOW` (`openWithBrowser`), wall-clock 06:00 JST rollover, and JPEG `/lineplay/pr/` profile uploads on a real iPhone Safari device; live deployment with `--cdn-host` set (covered by unit tests).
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

### HANDOFF ACCEPTED — 2026-12-30, 04:06

- **Context read:** `.agents/{AGENTS,PLAN,CONTRACT,REFERENCE,HISTORY,MASTERPROMPT}.md` in full.
- **Git & repo hygiene verified:** `main...origin/main` clean at `7a30701` (`470585b` live); `.opencode/line-play-artifacts` confirmed ignored (`.gitignore:17:.opencode/`); `D:\Dev\projects\Cherry` and `D:\Dev\projects\Raspberry` strictly read-only and untouched.
- **Cherry check (read-only) & updates recorded:**
  - **Web players "Unknown" country fixed on Cherry (`e1c4724`, deploying today):** verified in Cherry's `internal/httpx/clientip.go` (`PlayerAddr`, `IsWebBridge`) and `.agents/{AGENTS,PLAN}.md`. Cherry reads `ip=` from `X-Strawberry` on `/v4/createSession` and `/v4/checkSession` only for peers in `server.web-bridge` (default `127.77.0.0/24`), and `:10000`/`:10123` sockets from the bridge no longer overwrite it. No Strawberry code changes are needed; locked the rule in `.agents/{AGENTS,CONTRACT}.md` to keep both `X-Strawberry` (`internal/bridge/tag.go`) and `127.77.0.x` (`internal/bridge/upstream.go`) unchanged unless coordinated with the owner first.
  - **Shared links live on Cherry:** Cherry's `PLAN.md` confirms `35f4833` + `d0d0c50` (`links.web-url`) went live on 2026-12-29 16:22 (unconfirmed on a phone yet).
  - **`ClientIP` trusted-proxy hardening implemented (owner approved, uncommitted, `scripts/gate.ps1` green):** added operator setting `server.trusted-proxies` (`-trusted-proxies` / `STRAWBERRY_TRUSTED_PROXIES`, defaulting to loopback `127.0.0.0/8`, `::1/128` + Cloudflare's published IPv4/IPv6 ranges; refuses `/0`, invalid entries, IPv4-mapped CIDRs, and zoned IPs; fails closed if unvalidated invalid). `ClientIP` (`internal/bridge/ratelimit.go`) now honors `CF-Connecting-IP` only when `server.trust-cloudflare` is enabled, the TCP peer falls within the trusted proxies (unmapping IPv4-in-IPv6), and the header appears exactly once with a valid non-zoned IP; otherwise it uses the peer address. Updated `internal/bridge/{server,proxy,social_heart,ws_gateway,ws_session}.go`, `strawberry.example.json`, `README.md`, and unit tests (`internal/config/config_test.go`, `internal/bridge/{ratelimit,tag,upstream}_test.go`). Production needs no config change (`cloudflared` connects over loopback). Not tested against a live non-loopback proxy or deployed.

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
