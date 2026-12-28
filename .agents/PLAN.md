# Strawberry — Plan (PLAN.md)

Handoff protocol, current state, and prioritized playability roadmap. Rules and architecture live in [AGENTS.md](AGENTS.md); upstream conformance rules in [CONTRACT.md](CONTRACT.md); binary & browser technical references in [REFERENCE.md](REFERENCE.md); dated archive in [HISTORY.md](HISTORY.md).

Last revision: 2026-12-29 (live beside Cherry since 2026-12-28; buttons over avatars, Garden Mood, depth sort and camera limits done, see REFERENCE's last section; Phase 6 not started). Not tested: the high five's QUEST COMPLETE at the goal, a web and an app player in one Square or party.

---

## Handoff Protocol

When the user moves to a new conversation with zero prior context, the outgoing agent MUST record a self-sufficient **HANDOFF INITIATED** block at the top of this file, and the receiving agent MUST append **HANDOFF ACCEPTED** (dated, with Git verification and any corrections) after loading context. Move accepted older pairs verbatim into [HISTORY.md](HISTORY.md).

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

## State of the Client (2026-12-28)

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

## Prioritized Playability Roadmap

Goal: Seamless real-time interaction and 100% shared progression with `.apk` / `.ipa` players on Cherry, prioritizing playable features with 1:1 binary reconstruction wherever possible and minimal VPS strain.

### Phase 0 — Foundation, Gate & Thin Go Bridge (`cmd/strawberry`) — COMPLETE `[V]` (2026-12-28)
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

### Phase 1 — 1:1 Avatar Engine & Dress Up (Closet, Creation, Face, Dye) — COMPLETE `[V]` (2026-12-28)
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

### Phase 2 — 1:1 DMs & Social Presence (`:10123` LO Channel) — COMPLETE `[V]` (2026-12-28)
- **Go Bridge (`internal/bridge/ws_session.go`, `social_heart.go`, `bridge_test.go`):**
  - Exact `:10123` AvatarChat binary framing (`op=0x0A` `BE16(0) || JSON`, `op=0x1A` `BE16(status) || JSON`, `op=0x1B` JSON push) verified against Cherry `internal/lpn/avatarchat.go` & `themechat.go`; bridge stamps authenticated `userId` (`aid`) on every outbound `chat_req` so browser cannot spoof sender identity.
  - `POST /api/social/heart` dispatches exact TLUP `ct_clientevent_req` `D` frame (`agent=5`, `msgid=1`, `ServiceId=102`, `Eventid=12`, `Param("youraid", targetAid)` — verified against `NaQuestManager::ReqSendHeart @0x22b32ac` & Cherry `hearts_test.go`) over `:10000` while keeping `sessionKey` strictly server-side.
- **TypeScript Client & Authentic LINE PLAY 10.1.0 UI (`web/src/net/sessionWs.ts`, `socialApi.ts`, `socialApi.test.ts`, `web/src/ui/socialView.ts`, `main.ts`, `styles.css`):**
  - Live 1:1 DMs (`1001` create, `1006` sync, `3003` history, `3001` send, `3004` ack + `"Read"` receipt, `1004` hide talk, live `0x1B` command `13001` push ingestion).
  - Friends & Social (`GET /v4/sync/friends/0`, `GET /v4/chat/roomlist/sync/0/0`, `GET /v4/badge/infos/`, `POST /v4/square/friends/search` by Nickname or Avatar Code, friend apply/accept/defer/remove/bookmark, authentic `profile_bg_01..09.png` Profile Popup Modal with live **Send Heart**).
  - Global top push notification toast banner (`FRR`/`FRA`/`HTR`/`13001`) + coral-red unread count badge (`CHAT + IFRD`) on the bottom `Chat` dock icon + mobile `--kb-inset` soft-keyboard composer tracking.
- **Verification (`[V]`):** `scripts/gate.ps1` green (16/16 Vitest, Go `-race`, Linux `amd64` static build, 30.09 kB JS + 4.80 kB CSS gzipped); live two-player end-to-end verification against isolated Cherry `dev-fake` lab (`Berry` + `Peach` + `Mint`) verified real-time `FRR` push toast & dock badge, friend accept, live `:10000` Heart increment (`0→1`), live two-way 1:1 DM send/receive over `:10123` (`13001` push), `"Read"` receipt & history persistence across reload, Find search, and visual inspection across Desktop (`1440×900`) and iPhone (`390×844`) viewports in `charlotte`.

### Phase 3 — Live Isometric World Engine: Garden (`:10000` Agent 10) — COMPLETE `[V]` (2026-12-28)
- **Go Bridge (`internal/bridge/ws_gateway.go`, `server.go`, `proxy.go`, `bridge_test.go`):**
  - Added server-side `InjectGatewayLogin` on outbound gateway agent login frames (`'G'`, `subtype=0`, `msgid=0`): stamps authenticated `sessionKey` (field 1) and `aid` (field 2) server-side while preserving extra fields (`>= 3`), preventing browser spoofing and keeping `sessionKey` strictly server-side (`CONTRACT.md §1.2`) across Garden, Room Party, and Square agents.
  - Added Cherry proxy & `Cache-Control: immutable` rules for `/garden/`, `/world/`, `/garden01/`, and `/craft01/`.
- **1:1 Isometric World Engine & Agent 10 Client (`web/src/net/{proto,gardenWs}.ts`, `web/src/world/{iso,mworldpack,gardenRenderer,world.test}.ts`, `web/src/ui/gardenView.ts`):**
  - Exact 1:1 `gardenPx` isometric tile projection (`N=60`, `80×40` diamonds, `px=40*(60+tx-ty)`, `py=20*(119-tx-ty)`) and bounded 8-directional A* pathfinder.
  - Clean-room `.mworldpack` binary parser (magic `0x20190712`, Web Streams `DecompressionStream('deflate')`, 40-byte `msector_*` object records, tile PNG atlases) with sunny LINE PLAY isometric fallback terrain and lazy prop sprite loading.
  - Shared `AvatarEngine` renders 1:1 `.avb` skeletal animations (`Idle`/`Walk`, facing flips, emotes, name pills, painter's `py` depth sorting) for both local player and live remote Garden visitors; full Pointer Events touch pan/pinch/tap and desktop drag/wheel/click controls.
  - Live Garden Agent 10 (`0x49` open → `ch 0` login → `ch 1` enter → `ch 3` relay → `hc 3/9/12/13/28/41/43` pushes), interactive Gathering (`ch 12/11/13` Essence 2 taps / Ore 6 taps / Fish 1 HIT → `hc 41` Reward Popup + live Gem sync), Footprints (`ch 36` → `hc 42` visitor list / stamp), and Friend & Random Garden visits (`GET /v4/room/random/hostaid`, Profile modal `"Visit Garden"` jump).
- **Verification (`[V]`):** `scripts/gate.ps1` green (20/20 Vitest, Go `-race`, Linux `amd64` static build, `43.7 kB` JS + `6.4 kB` CSS gzipped); live two-player lab verification (`Berry` + `Peach`) verified simultaneous two-avatar rendering (`2 here · 1908231803`), live Essence gathering (`Dew Essence ×1`, Gems `5,030→5,032`), Peach leaving a Footprint + Berry viewing `● Peach` in Garden Footprints, Berry visiting Peach's Garden (`Gather 5/5`, Gems `5,032→5,072`) and leaving a Footprint, and clean Desktop (`1440×900`) & iPhone (`390×844`) visual screenshots in `charlotte`.

### Phase 4 — My Room, Room Editing & Room Parties (`:10000` Agent 4) — COMPLETE `[V]` (2026-12-28)
- **My Room REST & Room Party Agent 4 Clients (`web/src/net/{roomApi,roomPartyWs}.ts`, `web/src/world/room.test.ts`):**
  - Exact 1:1 `partyTilePx` isometric projection (`N×N` room grid, `px = 40*(tx-ty+N)`, `py = 20*(2N-1-tx-ty)`, spawn tile `(8, 4)` → `(640, 220)`).
  - Full Cherry room REST client: `GET /v4/room/myroom/LEVEL_<1..3>`, `GET /v4/room/enter/<aid>/LEVEL_<1..3>`, `GET /v4/room/random`, `GET /v4/inven/interior/items/all`, `GET /v4/inven/use/list/interior/dividefloor`, `POST /v4/room/save/new` (exact delta builder for `deleteItems`, `modifiedItems`, `additionItems` including wall/floor surface swaps), and Room Presets (`1..9` list/save/load).
  - Full `:10000` Agent 4 Room Party client (`0x19` open → `cr_login_req` `0` with bridge-injected `sessionKey`+`aid` → `cr_room_enter_req` `1` → `cr_room_relaystart_req` `5` → `rc_floor_relaystart_res` `29` + `rc_floor_adduser_all` `30` / `deluser` `31` + `cr_player_move` `8`/`11` + `cr_common_chat` `9`/`12` + `cr_player_action` `10`/`13` + `cr_friend_invite_req` `7`/`9` + `cr_floor_enter_req` `24`/`28`/`25` + `cr_quest_archive_req` `17`/`21` bow + `cr_room_banish_req` `4` End Party).
- **Isometric Room Renderer, Editor & Party UI (`web/src/world/roomRenderer.ts`, `web/src/ui/roomView.ts`, `main.ts`, `styles.css`):**
  - 60 FPS isometric room cube with wall/floor texture loading (`wall_l_1.png`, `wall_r_1.png`, `tile_1.png` + pastel LINE PLAY fallback), multi-layer rendering (`floorItem` rugs, `wallItem` doors/windows with `z` lift, painter's-sorted `item` furniture with `fr`/`fl`/`bl`/`br` + mirror fallback, pets, live `.avb` avatars, speech bubbles, and emotes).
  - Interactive Room Editor (edit grid overlay, tap-to-select & tap-tile-to-move, wall snapping, Rotate, Store with 1F Door+Diary safety check, inventory filters, multi-floor `dividefloor` awareness, Presets 1–9, Save Room).
  - Live Room Party HUD (Host/Join/End Party, multi-floor switcher, Invite Friends, Visit Friend / Random Room, live speech-bubble chat bar with mobile `--kb-inset` support, emotes, guest Bow & Heart popup).
- **Verification (`[V]`):** `scripts/gate.ps1` green (26/26 Vitest, Go `-race`, Linux `amd64` static build, `59.7 kB` JS + `6.8 kB` CSS gzipped); live lab verification (`Berry` + `Peach`) verified Edit Mode move+rotate+`POST /v4/room/save/new` persistence across reload, live two-player Room Party (`2 here`, Peach join toast, Peach walk & chat, Berry `"Welcome Peach!"` speech bubble round-trip over Agent 4), and clean Desktop (`1440×900`) & iPhone (`390×844`) visual screenshots in `charlotte` (including compact mobile HUD fix).

### Phase 5 — Squares (`:10000` Agent 7) — COMPLETE `[V]` (2026-12-28)
- **Square Agent 7 Gateway Client & Unit Tests (`web/src/net/squareWs.ts`, `web/src/world/iso.ts`, `web/src/world/square.test.ts`, `web/src/audio/soundEngine.ts`):**
  - Exact 1:1 `squareTileToPx`/`squarePxToTile` projection across variable map sizes (`N=120..220`, `px = 40*(N+tx-ty)`, `py = 20*(2N-1-tx-ty)`).
  - Full `:10000` Agent 7 client (`0x31` open → `cr_login_req` `0` with bridge-injected `sessionKey`+`aid` → `rc_login_res` `131073`/`131074` → `cr_themelist_req` `1` → `cr_room_enter_req` `2` public & secret code rooms `1..9999` → `rc_room_enter_res` `6` → `cr_room_relaystart_req` `5` → `rc_room_relaystart_res` `8` + `adduser`/`deluser` `2`/`3` + `move` `6`/`9` + `chat` `8`/`11` + `action` `9`/`12` + `whisper` `10`/`13` full `eWHISPER_STEP` 0..7 + `highfive` `18`/`26`/`27` + `playerlist` `24` + follow/ride pets `AvatarInfo.pet#23` & `rc_pet_ride_res` `120`).
  - Theme-aware Square BGM (`BGM_square_global`, `BGM_square_cafee`, `BGM_square_island`, `BGM_square_shibuya`, `BGM_square_ocean`, `BGM_square_park`) and SFX (`fx_square_entry`, `fx_square_chatsend`, `fx_square_whispersend`, `fx_square_hifive`).
- **20-Player Isometric Square Renderer & Authentic LINE PLAY UI (`web/src/world/squareRenderer.ts`, `web/src/ui/squareView.ts`, `main.ts`, `styles.css`):**
  - 60 FPS isometric renderer supporting variable `MapSize`, real `/world/<mapFile>.mworldpack` loading + themed LINE PLAY plaza fallback palettes, up to 20 simultaneous `.avb` skeletal avatars + pets, painter's `py` depth sorting, public & private whisper speech bubbles, emote pills, high-five `✋` badges, bounded local A* tap-to-walk, Pointer Events pan/pinch/zoom, and player tap hitboxes.
  - Square Picker (all 20 Cherry visible Squares with live population counts + optional Code Room `1..9999`), live Square HUD (`👥 N/20` roster modal, Switch Square, Center, Leave), non-disruptive public/private chat & emotes bar (`--kb-inset` mobile keyboard aware), incoming Whisper Accept/Decline banner, active Whisper mode toggle, and Player Tap Popup (**✋ High-Five**, **💬 Whisper**, **♥ Heart**, **Garden**, **Room**).
- **Verification (`[V]`):** `scripts/gate.ps1` green (31/31 Vitest, Go `-race`, Linux `amd64` static build, `72.9 kB` JS + `7.2 kB` CSS gzipped); live two-player lab verification (`Berry` + `Peach` in Treasure Island) verified live 20-Square picker, simultaneous two-player join (`2/20`), walking, mutual public chat bubbles, full private 1:1 Whisper handshake (`Accept` → mutual `🔒` private messages), **High-Five** (`cr 18` → `rc 27` `1/5 today` confirmed on both clients), and clean Desktop (`1440×900`) & iPhone (`390×844`, exact `scrollWidth: 390`) visual screenshots in `charlotte`.

### Phase 6 — VPS Hardening, Cross-Browser Polish & Public Auth Readiness
- Service Worker + IndexedDB LRU asset cache (size cap + graceful recovery from iOS Safari 7-day eviction; zero upfront 293 MB dump).
- Full cross-device matrix pass: Windows/Linux Chrome/Firefox, macOS Safari, Android Chrome, iPhone Safari, iPad Safari (portrait + landscape, virtual keyboard/visualViewport insets, WebAudio unlock on first gesture, safe-area insets).
- Load & VPS profiling (memory per WS session, CPU idle %, CDN cache hit rate).
- Evaluate public `discord` mode auth boundary ([CONTRACT.md](CONTRACT.md) §2) with the user before any production exposure.

### Phase 7+ — Post-MVP Feature Parity (Incremental)
- Shops (Fashion, Interior, Minipet, Gift, Gacha, Remodeling, Model House), Lounge Chat, Diary & Guestbook, Mailbox, Quests, Daily Calendar, Atelier & Butlers, Square Fishing & Boss Raids, Riding Pet Racing, Circle, Treasure World.
