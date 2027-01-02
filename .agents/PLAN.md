# Strawberry — Plan (PLAN.md)

Handoff protocol, current state, decisions and open work. Rules and architecture live in [AGENTS.md](AGENTS.md); upstream conformance rules in [CONTRACT.md](CONTRACT.md); binary & browser technical references in [REFERENCE.md](REFERENCE.md); dated evidence and earlier versions of this file in [HISTORY.md](HISTORY.md).

Last revision: 2027-01-02, 19:09 (`f5bae2e` is live; handoff initiated, nothing open).

---

## Handoff Protocol

When the user moves to a new conversation with zero prior context, the outgoing agent MUST record a self-sufficient **HANDOFF INITIATED** block at the top of this file, and the receiving agent MUST append **HANDOFF ACCEPTED** (dated, with Git verification and any corrections) after loading context. Move accepted older pairs verbatim into [HISTORY.md](HISTORY.md).

### HANDOFF INITIATED — 2027-01-02, 19:09 (`f5bae2e` live; nothing open)

**Resume here.**
1. Read `.agents/{AGENTS,PLAN,CONTRACT}.md`; [REFERENCE.md](REFERENCE.md) by subject when you need it.
2. Verify Git: `main` = `origin/main`, clean; `git check-ignore -v .opencode/line-play-artifacts`. Cherry and Raspberry are strictly read-only.
3. Append **HANDOFF ACCEPTED** below this block, then ask the owner what is next. Nothing is broken and nothing waits for a deploy.

**Where things stand.**
- **Live: `f5bae2e`** since 2027-01-02 19:08:28 +08:00 (`11:08:28 UTC`); `main` is ahead by documents only. Checked from outside after the deploy: page, script (`index-CE7ayY5q.js`, 773,647 B) and styles (`index-9VQUctuT.css`, 264,488 B) — both byte for byte the local gated build — health, bootstrap, preview picture (131,345 B), and `401` on `/v4/popup/isExists`. Where it runs and how to update it: private memory (`production-deployment`), never this repository.
- **Gate:** passed in full on `f5bae2e` (62 files / 279 Vitest tests, Go race tests, Linux build, `check-repo OK`); only documents changed since.
- **Cherry is followed up to its `2254987`.** When the owner asks to follow it again, start with `git log 2254987..` there. Its "modified" files in the working copy are line endings, not work in progress.
- **Cherry, facts to keep:** `X-Strawberry` (`internal/bridge/tag.go`) and the `127.77.0.x` addresses (`internal/bridge/upstream.go`) stay as they are; if either has to change, tell the owner first. Shared links (`links.web-url`) are live since 2026-12-29, not confirmed on a phone. Its database and logs need the owner's permission each session.
- **New Year event:** the owner took it back on Cherry in the night to 2027-01-01. The countdown code stays here for the next New Year and sleeps without the event; revert nothing.
- **Players who reported faults** and drafted texts live in private memory (`player-reports`); the owner writes to them.

**Done in the outgoing session** (details: [HISTORY.md](HISTORY.md), pair "`b9702e1` → `f5bae2e`"; findings: [REFERENCE.md](REFERENCE.md), last section):
- `df1b041` (live 2027-01-02 18:30:55 +08:00 / 10:30:55 UTC):
  - **1:1 Interior Shop** (`ui/screens/interiorShop.ts`): all 18 native categories across 7 icons (restoring missing `UPROD` Appliances and `UPROP` Accessories + Recently Viewed), 2-depth category bar, full 18-tab search (fixing exact `RUGO*`/`RUPR*` code search), tap-to-rotate preview, formatted `sellingEnd` deadline pill, selection checkmark hiding flags, animation icon, Room Party guard (`1120`), and post-purchase `EDIT ROOM` prompt (`2000`).
  - **1:1 Remodeling Shop** (`ui/screens/remodelShop.ts`, `net/{gameApi,roomApi}.ts`, `ui/roomView.ts`): `/v4/room/groundlevel/status/<aid>` floor gating, auto-selecting the player's currently viewed My Room floor, `GET /v4/room/inventory/change/<invenSeq>` owned-size apply (fixing `61009`), same-origin 2F/3F preview art, `IN USE`/`OWNED` badges, Room Party guard (`1321`), `2230`/`2231` resize + Room Deco flow, `RemodelingShop_popup.plist` `"Purchased"` overlay, and `tileSize` cap raised to `54`.
  - **Native Diary photo URL** (`net/gameApi.ts`, `internal/bridge/proxy.go`): `uploadDiaryPhoto()` returns `lineplay/d/download.nhn?oid=<oid>&ctime=<ctime>&userid=<aid>` (no leading slash, `oid` first), audited every display/reuse path and every other stored URL sent to Cherry, and added `normalizeDiaryImageURLs()` on `/v4/diary2/ext/{write,modify}` in the bridge so un-reloaded old browser tabs cannot send malformed URLs.
- `f5bae2e` (live 2027-01-02 19:08:28 +08:00 / 11:08:28 UTC):
  - **1:1 Atelier Craft Screen & PC layout/scroll fix** (`net/gardenItems.ts`, `ui/screens/garden.ts`, `styles.css`): rebuilt `craftScreen` inside scrollable `.lp-atl-make-body` (`M_TYPE_1..6` orbiting material bubbles + checkmarks, `"Items you can craft"` ribbon, `<< / < / N / > / >>` `1..99` batch stepper, `craft_clothes_bg.png` / `craft_clothes_infobox.png`, `craft_btn_pink_3_dim.png` with `opacity: 1`), scaled `.lp-atl` local `--pt` to fit desktop height above the `57 px` dock, and raised `.lp-atl-nav` above theme cards (`z-index: 4`). All 15 newly referenced Atelier textures confirmed served from Cherry (none stored locally in `/opt/strawberry/assets/ui/`).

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
- `CommonUtilFN::SetString(int)` takes one off the string number; `NaMessageBox(int)` and `tableIdx` in a `.plist` do not.
- `button:disabled` is half transparent everywhere (`styles.css`); a disabled button that carries a picture needs its own `opacity: 1`.
- The lab's asset folder is complete, the live one is not: pictures of the interface come from Cherry there. Ask the live site for each new file by a plain GET/HEAD before a deploy.
- Desktop `.lp-screens` sits above the `57 px` `.sb-dock`, so full-screen `--pt` layouts (`100dvh / 480`) overflow on landscape laptops (`1280×720`) unless they either scroll inside a `flex: 1; min-height: 0; overflow-y: auto` body or scale local `--pt` against `100dvh - 57px`.
- In Git Bash, never start `python` with a bare `-` and no input, and run long checks side by side (the owner asked for quick commands).

**Waiting for an answer from outside:**
- Reporting players for `df1b041` / `f5bae2e`: Interior Shop Appliances/Accessories (`516070878749130753`), Remodeling Shop owned-size switch & current-floor default (`832608644465950720` — not found under that Discord ID in Cherry's `accounts`), and Atelier PC crafting (`747860471482286162`).
- The owner and reporting player are verifying `1c7a112` (1:1 profile picture capture with oversized accessories/white hair/animal avatars) and `3842bfe` / `88b27fb` / `ac03eb4` (1:1 Fashion Shop mobile/desktop UI, item names on select & tile shops, `Common_popup.plist` confirmation dialogs, mobile Fashion Shop search & QoL vertical scrollbar, Closet Stylings avatars, High Five overlay, 1:1 DM unclipped live avatars, Enter-to-chat, Circles UI, Garden sign-in animation, unsaved leave prompts, Mailbox bubble, hero random idles, Room Save Slot thumbnails) and earlier `ad42008` / `5166e02` / `84bb096` / `769716b` live, as well as Room Deco, Closet, ChatBar, the Face Shop, and News taps on a real phone. So far only emulated touch has tried them.
- Players who reported: Closet Wearing tab + Custom Room Music (fixed live in `7a0ec35`), LINE Café out-of-bounds spawn (fixed live in `2662106`), Face Shop tickets/errors, and Garden wings/weather (`0a1f6ec`/`57bfba6`) — unconfirmed on live by reporters.
- A browser player and an app player in one Square, Garden or Room Party: never watched live together; a high five, random idle broadcast, or cross-viewed room save slot thumbnail between the two would settle it.

**Not tested:**
- `df1b041` & `f5bae2e` signed in on the live site: Interior Shop (Appliances/Accessories, Room Party guard `1120`, Recently Viewed across reloads), Remodeling Shop (Room Party guard `1321`, 3F unlock purchase live), Diary posting/editing & viewing a newly posted web diary photo in the native `.apk`/`.ipa` app, and Atelier crafting (batch material `count > 1` and clothing craft end-to-end live); real physical PC/Mac/iOS/Android devices and Firefox/Safari scrolling; audio by ear.
- Room chores and cravings, and the "QUEST COMPLETE" popup: the live site signed in, a real phone, an app player at the same party, sounds by ear, the popup's Escape key, the popup at the twentieth high five in a Square (same code).
- Cherry's Tips signed in on the live site, on a real phone and its sounds by ear; a tip with a picture from a foreign host (lab: periods and a picture of our own, by a patched answer).
- LINE City New Year Countdown signed in on the live site, on a real phone (iPhone/iPad Safari with the Ogg Vorbis WASM fallback, Android Chrome), and its sounds by ear.
- Live signed-in verification of `1c7a112` on production with the reporting player's exact 14-item outfit (never sign in or mutate live accounts without approval), and real physical iPhone/iPad Safari and Android Chrome devices (verified `[V]` in isolated local lab across Human, Animal, and wide aura-backdrop + white-hair outfits on mobile `390×844` and desktop `1440×900`, plus Go & Vitest unit tests).
- Live signed-in verification of `3842bfe` on production (never sign in live without approval); real physical iOS Safari / Android Chrome soft keyboards & touch-dragging the vertical QoL scrollbar (verified via emulated mobile viewport + synthetic IME events + unit tests in `unsavedAndUx.test.ts` and `hscroll.test.ts`), and a live 20,000+ item production Fashion Shop catalog search (chunking at 5,000 codes verified via unit test over 10,123 codes in `itemNames.test.ts` and against the local lab catalog).
- Live signed-in verification of `88b27fb` / `ac03eb4` on production (never sign in live without approval); in local lab, not exercised live in browser: DM avatars with tall custom action auras/magic circles on real phone/short landscape viewports (layout math covered by `unsavedAndUx.test.ts`; desktop lab verified live), multi-player broadcast of hero random idle animations from a second player / APK/IPA client and the 17 other idle clips beyond `away_dance_04` (all 18 states + clock math covered by `isoView.test.ts`), cross-viewing web-saved Room Save Slot thumbnails in the native app (and vice versa) + Cherry 503 uploads-disabled fallback live (covered by `room_preset_test.go`), High Five / Room Party greeting overlay mid-flight against a slow/unresponsive peer, animal (`foxy`) accounts in Closet Stylings & 1:1 DM live avatars, and Unlocking/Replacing a Styling slot live against Cherry.
- Live signed-in verification of `ad42008` on production; in local lab, not exercised live in browser: Color Shop dye purchase & secondary `ScreenHost` shops (Worn items, Bait Shop, Exchanges, Circle Skin, Atelier Blueprints, Butler Skin, Minipet Book), Male/Animal (`foxy`) accounts in Fashion Shop/Closet reset, Makeup/Styling tab-scoped Closet restore, Pets/Sets/Colorant Base Items `tileShop` sort, multi-digit (`12`, `99+`) Footprint Pad NPC bubble count, News bell & Recycle count badges live, and desktop `1440×900` screenshot of the `"Saved! What next?"` popup (all covered by unit tests in `shopScroll.test.ts` and `closetLogic.test.ts`).
- Live signed-in verification of `d216a16`, `5166e02` / `84bb096` (`CUSH003EO` live on owner's account, `Manage Friends > Blocked Avatars` unblocking a real blocked user, `Do Not Disturb Mode` time picker on iOS Safari), and `769716b` (live Discord OAuth `/?auth=ok` round-trip, audio playback by ear for `potal_turn_cloud.ogg`/`fx_loading_open.ogg`/`fx_loading_close.ogg`/`fx_av_move_6.ogg`, Interior Set Shop Preview `depth == 305`).
- `server.trusted-proxies` against a live Cloudflare edge or remote (non-loopback) reverse proxy (covered by unit tests in `ratelimit_test.go` and `config_test.go`).
- Square reconnect/resume (`cr_room_enter_resume_req`) and switching via Boss Raid / Pet Race / invite accept in a live multi-player room; real iOS Safari / Android touch scrolling on the horizontal scrollbars and ChatBar slide; tapping `GO NOW` (`openWithBrowser`), wall-clock 06:00 JST rollover, and JPEG `/lineplay/pr/` profile uploads on a real iPhone Safari device; live deployment with `--cdn-host` set (covered by unit tests).
- A link through the real Discord sign-in, and one made by live Cherry; a new player who comes by a link and makes an avatar first.
- On a real phone: copying and the share sheet, the camera of the Diary, the sliding Diary head, the bubble over the pad.
- An animal wearing several accessories; "Pin !" from the Profile tab.
- An app player looking at a room with things stacked on the web; sounds by ear; the friend request button in the bell list; the update script's rollback path.
- The owner's or butler's company at the pond and the tree, and the owner's reaction to petting (`npcBrain.test.ts` covers their logic).
- Android, iPad, Mac, Firefox and Edge on real devices; landscape phones, which get the wide layout.
- Search in the Pets, Sets, Gifts and Colorant shops; the Circle's loading page live; coming back after a one-minute phone lock on a real iPhone.

**Known differences, on purpose:** LINE Camera answers "This feature is not offered."; pinch zoom of the photo page follows the fingers instead of going in steps (owner: ignore); the original's pull-down to refresh in lists is not there; the Footprints List shows its Heart button always, the original only while a Heart can be given. The Face Shop opens on its Sets tab as in the app, which is empty while Cherry lists no sets; buying a set is not built.

**Seen on the way, not asked for. Offer, do not just do:**
- MENU → Event is still drawn as the plain list Cherry's Tips had (`eventScreen` in `ui/screens/menu.ts`). It has not been compared with the original's code; As far as we know Cherry's list is still empty.
- A tip whose `linkType` is `event` would open a web page in the original; not built, as Cherry never sends one.
- The host lost about 41 % of its CPU time to others on 2027-01-01 at 15:30 as well.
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

**Lab.** All stopped, no port in use. In `%TEMP%\opencode\strawberry\`, each in its own background shell: `pwsh -NoProfile -File lab-chores.ps1` (the newest Cherry there, `2254987`, on `data-chores`), then `bridge.ps1` (page at `127.0.0.1:18088`). `npm --prefix web run build` updates the page at once; for Go changes stop the bridge and rebuild `strawberry.exe` there. `bridge-wifi.ps1 -Address <Wi-Fi address>` is for the owner's phone, only when they ask.
- **Browsers:** charlotte works cleanly for `127.0.0.1:18088` UI/layout tests (sign in via `POST /api/auth/start` `{"as":"strawberry"}` and check `charlotte_tabs` first); note hidden tabs pause `rAF`, so use the headless browsers of `tools\README.txt` (ports 9333 and 9334) when continuous canvas animation is needed.
- **Players:** `strawberry` = Berry 10, `peach` = Peach 11, `mint` = Mint 12, `foxy` is an animal. One login per account; `localhost:18088` keeps a second login apart. `POST 127.0.0.1:28099/admin/grant` grants currencies and tickets.
- **Documents:** `tools\examples\choredoc.mjs <goal> <cravings a day>` and `menudoc.mjs all` publish live; `ch4.mjs` furnishes a room in the test page only; `cherrytips.json` is read only at the start.
- **Layouts and words:** `node tools/tree.mjs <File>` (omit `.plist`, run from `%TEMP%\opencode\strawberry`) prints a layout, `node layout.mjs bucket/static/ui/<File>.plist` its anchors and pictures, `PYTHONIOENCODING=utf-8 python -I -X utf8 str.py <id or words>` the original's strings.
- **Older labs:** `lab.ps1` (`cherry-new.exe`, Cherry `9409d82`; for the countdown `tools\ny_cfg.mjs <seconds until Tokyo midnight>` before the start, then `ny_run.mjs`), `lab-links.ps1` for shared links. Four Square list icons are missing in the bucket (404 there, not live).
- Port 8080, Strawberry's default, is taken on the development computer. Stop only what you started. All IDA copies of this session are closed and deleted.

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
| **Rooms** | Chores and cravings with their card and popup, editor as in the original with things on furniture, presets with 200×200 OBS thumbnails, Room Party, greeting and heart buttons, Enter-to-chat, pets of the room | `world/{roomEdit,roomRenderer}.ts`, `net/chores.ts`, `ui/{roomView,questComplete}.ts`, `internal/bridge/{room_preset,social_heart}.go` |
| **Squares** | List (dynamic `rc_themelist_res`), code rooms, chat (Enter-to-chat), whispers, high five with tap overlay & quest card, emotes, invitations, fishing, Boss Raid, stadium ball, Ride Exchange, LINE City New Year Countdown (stacked roof signs, 4-city billboard, 10s countdown, fireworks & audio) | `world/{squareRenderer,countdown,ball}.ts`, `ui/{squareView,fishing,bossRaid,questProgress,invite}.ts` |
| **Pets** | The original's behaviour trees, riding, Minipet Book, petting, adopting | `world/{pets,petBrain,petPack}.ts`, `ui/petPopups.ts` |
| **Look** | Creation with the tutorial, Closet with several accessories at once & live Stylings avatars, unsaved leave prompts, Face Shop in three steps with its tickets, Colorant, Avatar Pic, Style Magazine, profile pictures | `avatar/equip.ts`, `ui/{closetLogic,dressupView,faceShop,faceTickets,intro}.ts`, `ui/screens/{avatarPic,magazine}.ts`, `internal/bridge/profile_picture.go` |
| **Shops, games of chance** | All shops of Cherry's list with search, asc/desc sort, scroll preservation, and 06:00 JST tab caching; 1:1 Interior Shop (all 18 categories + Recently Viewed) and 1:1 Remodeling Shop (per-floor gating, current-floor default, owned-size apply), Recycle, Gacha, both spins | `net/shopCache.ts`, `ui/screens/{shop,interiorShop,remodelShop,sell,spin}.ts` |
| **Social** | Friends, 1:1 chat with live avatars, Lounge, Diary, links to a Diary or room (`net/sharedLink.ts`, `ui/screens/shareLink.ts`), Circle and its room, What's NEW (feed and bell), Mailbox, profile, reports and blocking | `ui/{socialView,profilePopup,report}.ts`, `ui/screens/{news,diary,diaryWrite,diaryProfile,guestbook,shareCard,photo,circle,circleRoom,lounge,profile}.ts` |
| **Settings** | 1:1 7-group Settings, Profile (GMT+9 birthday, Avatar Code, Background, Logout), asset/currency summaries (no paid charge buttons), Privacy/Diary/Global, Manage Friends, Notifications, Do Not Disturb, Manage Storage (Cache API clear), Delete Avatar | `ui/screens/settings.ts`, `net/cache.ts` |
| **Daily** | Quests, attendance, login popups, Avatar Birthday, Treasure World, Cherry's Tips | `ui/screens/{quest,treasure}.ts`, `ui/cherrysTips.ts` |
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
- **Left out on purpose:** VIP, Charge, Notices, LINE Official Account, "Cherry's Special Lesson", Story and Select in the shop, "Visit Gardens", the "My Garden" title. 1:1 chat is text only, as in the original.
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

**MENU links that answer "Coming soon."** if the operator puts them in: `otherRoom`, `invitation`, `subMoreGame`, `roompartyInvite`, `viplounge`.

**Not built:** the own animation of 54 chairs that carry the sitting avatar along (REFERENCE, "Room chores"), non-New-Year Square parade music, the souvenir photo of the Boss Raid, changing the pole in its waiting room.

**Not reached in the lab:** a finished Circle point step or mission claim, Treasure World's season end and full exchange square, the broken-link resume of a Circle room. To test birthdays: `accounts.data_hash` is `sha256(guest_code_hash + "\n" + data)`.

---

## Roadmap

Phases 0 to 5 (gate and bridge, Dress Up, chat and presence, Garden, rooms and parties, Squares) and the features after them are done; their records are in [HISTORY.md](HISTORY.md), "PLAN.md as of 2026-12-29".

**Phase 6 — hardening:** done are load tests, public Discord sign-in, limits for each visitor, the store on the device (at most 4,000 files) and the public deployment. Left: the devices under "Not tested", and whatever players report.
