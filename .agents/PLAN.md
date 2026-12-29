# Strawberry — Plan (PLAN.md)

Handoff protocol, current state, decisions and open work. Rules and architecture live in [AGENTS.md](AGENTS.md); upstream conformance rules in [CONTRACT.md](CONTRACT.md); binary & browser technical references in [REFERENCE.md](REFERENCE.md); dated evidence and earlier versions of this file in [HISTORY.md](HISTORY.md).

Last revision: 2026-12-29, 16:10 (shared links, Write Back, Profile tab pictures, depth of the pad's bubble).

---

## Handoff Protocol

When the user moves to a new conversation with zero prior context, the outgoing agent MUST record a self-sufficient **HANDOFF INITIATED** block at the top of this file, and the receiving agent MUST append **HANDOFF ACCEPTED** (dated, with Git verification and any corrections) after loading context. Move accepted older pairs verbatim into [HISTORY.md](HISTORY.md).

### HANDOFF ACCEPTED — 2026-12-29, 16:10

All of `.agents/` read; `main` = `origin/main`, clean at `d035830`; Cherry and Raspberry untouched. Cherry's agent answered the three questions; built and tried in the lab against Cherry's commit `af03cc3` (REFERENCE, "Shared links, profile pictures"):
- **Links** `/?diary=<aid>` and `/?room=<aid>`, kept through the sign-in, with a warning on the start screen. Cherry's setting for them is `links.web-url`; Strawberry is live with it (`3ddab2c`), Cherry's deploy follows.
- **Share Diary** copies the link; while Cherry has no such route it says "This feature is not offered." as before.
- After `3ddab2c`, **not deployed yet:** **Share Your Room** in My Room, and for both the original's tip, note, share sheet and `#<site name>` in the text (REFERENCE, "Shared links").
- **Write Back** opens the Guestbook of who wrote the message, for visitors too. For the owner it used to answer the message, which is what "Reply" does.
- **Profile tab:** square pictures; the Heart count beside them is gone, for the original hides it.
- **Footprint Pad:** its bubble stands before or behind avatars by depth (owner's report).

Not tried: a link through the real Discord; a new player who comes by a link and makes an avatar first; copying and the share sheet on a real phone (a browser may refuse the sheet after the note, for lack of a fresh tap; the link is copied by then).
Lab: `lab-links.ps1` runs that Cherry (`cherry-links.exe`) on a copy of the data (`data-links`); `tools\examples\sl1` to `sl4` (links, sharing), `sr1` to `sr3` (Share Your Room), `pad2` to `pad4` (bubble).

### HANDOFF INITIATED — 2026-12-29, 15:45 (accessories, Diary, News, Recycle and the Footprint Pad live: wait for the owner)

**Resume here.**
1. Read `.agents/{AGENTS,PLAN,CONTRACT}.md`; [REFERENCE.md](REFERENCE.md) by subject when you need it.
2. Verify Git: `main` = `origin/main`, clean; `git check-ignore -v .opencode/line-play-artifacts`. Cherry and Raspberry are read-only; Cherry's worktree may hold uncommitted work of its own agent.
3. Append **HANDOFF ACCEPTED** below, then ask the owner what is next.

**Where things stand.**
- **Live since 2026-12-28**, on the owner's VPS beside Cherry, for real players. The running build is `3ddab2c` (since 2026-12-29 16:06); what follows it in Git only touches notes. Where it runs, how it is updated and how it is taken away is in the agent's private memory (`production-deployment`), never in this repository.
- The gate is green: Go race tests, 150 Vitest tests. Nothing runs in the lab, and no IDA copy is left (only an old crash file of 2026-12-27 in `ida\`, not looked into). No work is half done.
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
- Two browsers at once need two accounts, or one throws the other out. Of this session: `a1` (News), `a2`, `a4`, `a7` (Diary), `a3` (accessories), `a5`, `a6`, `a9` (Recycle), `a10` (a friend's Diary on a desktop), `a11` (Today's Best), `a12` to `a14` (writing, stickers), `f1` to `f5` (Footprint Pad); `diary1` to `11`, `share1` to `3`, `recycle1` to `5` before them.
- `foxy` is an animal account; its page is `localhost:18088`. `POST 127.0.0.1:28099/admin/grant` with `faceTickets` gives or takes tickets.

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
| **Social** | Friends, 1:1 chat, Lounge, Diary, Circle and its room, What's NEW (feed and bell), Mailbox, profile, reports and blocking | `ui/{socialView,profilePopup,report}.ts`, `ui/screens/{news,diary,diaryWrite,diaryProfile,guestbook,shareCard,photo,circle,circleRoom,lounge,profile}.ts` |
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
