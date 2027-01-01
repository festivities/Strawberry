# Strawberry — Plan (PLAN.md)

Handoff protocol, current state, decisions and open work. Rules and architecture live in [AGENTS.md](AGENTS.md); upstream conformance rules in [CONTRACT.md](CONTRACT.md); binary & browser technical references in [REFERENCE.md](REFERENCE.md); dated evidence and earlier versions of this file in [HISTORY.md](HISTORY.md).

Last revision: 2027-01-01, 16:00 (`b9702e1` is live: Cherry's Tips 1:1; nothing waits for a deploy).

---

## Handoff Protocol

When the user moves to a new conversation with zero prior context, the outgoing agent MUST record a self-sufficient **HANDOFF INITIATED** block at the top of this file, and the receiving agent MUST append **HANDOFF ACCEPTED** (dated, with Git verification and any corrections) after loading context. Move accepted older pairs verbatim into [HISTORY.md](HISTORY.md).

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

**Not built:** the own animation of 54 chairs that carry the sitting avatar along (REFERENCE, "Room chores"), non-New-Year Square parade music, the souvenir photo of the Boss Raid, changing the pole in its waiting room.

**Not reached in the lab:** a finished Circle point step or mission claim, Treasure World's season end and full exchange square, the broken-link resume of a Circle room. To test birthdays: `accounts.data_hash` is `sha256(guest_code_hash + "\n" + data)`.

---

## Roadmap

Phases 0 to 5 (gate and bridge, Dress Up, chat and presence, Garden, rooms and parties, Squares) and the features after them are done; their records are in [HISTORY.md](HISTORY.md), "PLAN.md as of 2026-12-29".

**Phase 6 — hardening:** done are load tests, public Discord sign-in, limits for each visitor, the store on the device (at most 4,000 files) and the public deployment. Left: the devices under "Not tested", and whatever players report.
