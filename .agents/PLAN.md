# Strawberry — Plan (PLAN.md)

Handoff protocol, current state, and prioritized playability roadmap. Rules and architecture live in [AGENTS.md](AGENTS.md); upstream conformance rules in [CONTRACT.md](CONTRACT.md); binary & browser technical references in [REFERENCE.md](REFERENCE.md); dated archive in [HISTORY.md](HISTORY.md).

Last revision: 2026-12-28 (handoff accepted: Phases 0–5 reviewed, UI rebuilt on original art and strings, native walking/facing, pets, MENU + SHOP and their screens, quests, attendance, spins, Lounge Chat, Circle room, Treasure World, butler skins and voices; Phase 6 not started).

---

## Handoff Protocol

When the user moves to a new conversation with zero prior context, the outgoing agent MUST record a self-sufficient **HANDOFF INITIATED** block at the top of this file, and the receiving agent MUST append **HANDOFF ACCEPTED** (dated, with Git verification and any corrections) after loading context. Move accepted older pairs verbatim into [HISTORY.md](HISTORY.md).

### HANDOFF INITIATED — 2026-12-28 (Post-Phase 5 Comprehensive Audit, De-Vibecoding & Authentic Asset Reuse)

**Resume here.**
1. Read `.agents/{AGENTS,PLAN,CONTRACT,REFERENCE}.md` completely.
2. Verify repo state: `git status --short --branch`, `git log -10 --oneline`, `git check-ignore -v .opencode/line-play-artifacts`, and confirm `D:\Dev\projects\Cherry` and `D:\Dev\projects\Raspberry` are untouched and strictly read-only.
3. Append **HANDOFF ACCEPTED** below.
4. Execute the **Comprehensive Review + Visual De-Vibecoding & Authentic Asset Reuse Pass** detailed below before moving on to Phase 6.

**Current State (verified 2026-12-28):**
- Repository: `D:\Dev\projects\Strawberry` (GPLv3), branch `main`, all Phases **0–5** implemented, `[V]` live-verified against an isolated Cherry `dev-fake` lab (`Berry` `aid=10`, `Peach` `aid=11`, `Mint` `aid=12`), gate green (`scripts/gate.ps1`: `check-repo`, `gofmt`, `go vet`, `go test -race`, `CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build`, `tsc --noEmit`, 31/31 Vitest tests, Vite production bundle `72.88 kB` JS + `7.20 kB` CSS gzipped + `69.57 kB` lazy Safari `ogg-vorbis` WASM chunk), and pushed to `origin/main`.
- **Locked-in user preferences (DO NOT regress):**
  - **Configurable Brand Name:** `brand.name` / `-brand-name` / `STRAWBERRY_BRAND_NAME` (default `"LINE PLAY"`, user's project name is **`"LINE REPLAY"`** — always launch local lab with `-brand-name "LINE REPLAY"` and never hardcode `"Cherry"` in user-facing UI text).
  - **Typography:** Unified **Noto Sans** (`@fontsource-variable/noto-sans` self-hosted + Google Fonts on-demand `unicode-range` CJK/Thai subsets in `web/index.html`, weights `400`/`700` matching `LP_SYSTEM` / `LP_SYSTEM_B`).
  - **Original Audio:** `web/src/audio/soundEngine.ts` using authentic `ct_sound.awd` `.ogg` tracks (CDN/Cherry `/arts_sound_en_<ver>/` + local `-sound-dir` `/sound_assets/*`) with lazy `@wasm-audio-decoders/ogg-vorbis` Safari fallback.
  - **Visual Direction (PRIMARY FOCUS OF THIS HANDOFF):** User explicitly noted earlier that the UI felt "vibecoded" and wants Strawberry to **look genuinely like original LINE PLAY 10.1.0**, **reusing original binary assets, `.plist` layouts, textures, icons, sprites, and code/algorithms wherever possible** (loaded at runtime from `-ui-assets-dir` / `-avatar-data-dir` / `-sound-dir` or Cherry/CDN static paths — **never committed into Git**).
- **Background processes:** None left running from the outgoing session (lab daemons stopped cleanly before handoff).
- **Reusable scratch assets on disk (`%TEMP%\opencode\strawberry\`, outside Git):**
  - `cherry-lab\cherry.exe` + `data\` + `cache\` (isolated Cherry `dev-fake` lab with seeded `Berry` `aid=10`, `Peach` `aid=11` accepted friend, `Mint` `aid=12`).
  - `avatar-data\` (103 extracted `.avb` skeletons & body PNGs from the read-only APK).
  - `ui-assets\UIImage_hd\` (**410** extracted LINE PLAY 10.1.0 HD UI PNGs: `common_*` 127, `login_*` 60, `home_*` 42, `settings_*` 18, `fashion_*` 18, `language_*` 16, `webview_*` 14, `profile_*` 9, `closet_*` 7, `intro_*` 7, `loading_*` 6, `shop_*` 5, `avatar_*` 3, `create_*` 3, `closetedit_*` 3, `fashionshop_*` 2, `main_*` 2, `fashionshop_select_on.png`, `chatting_bg_system_msg.png`, `diary_tooltip_bg.png`, `btn_square_quest.png`, etc.).
  - `sound-assets\` (`BGM_create_mono.ogg`, `FX_click_st.ogg`, `push_aos.ogg`, `ct_sound.awd`, `ce_sound.awd`).
  - **Lab relaunch commands (for Charlotte verification):**
    - Cherry lab: `& "$env:TEMP\opencode\strawberry\cherry-lab\cherry.exe" -listen-https 127.0.0.1:28443 -listen-http 127.0.0.1:28080 -listen-session 127.0.0.1:30123 -listen-gateway 127.0.0.1:30000 -listen-admin 127.0.0.1:28099 -listen-dns="" -server-hostnames "localhost,127.0.0.1" -server-name "Strawberry Lab" -auth-mode dev-fake -data-dir "$env:TEMP\opencode\strawberry\cherry-lab\data" -cache-dir "$env:TEMP\opencode\strawberry\cherry-lab\cache"`
    - Strawberry bridge: `go build -o "$env:TEMP\opencode\strawberry\strawberry.exe" ./cmd/strawberry && & "$env:TEMP\opencode\strawberry\strawberry.exe" -listen 127.0.0.1:18088 -brand-name "LINE REPLAY" -web-dir D:\Dev\projects\Strawberry\web\dist -avatar-data-dir "$env:TEMP\opencode\strawberry\avatar-data" -ui-assets-dir "$env:TEMP\opencode\strawberry\ui-assets" -sound-dir "$env:TEMP\opencode\strawberry\sound-assets" -upstream-https https://127.0.0.1:28443 -upstream-session 127.0.0.1:30123 -upstream-gateway 127.0.0.1:30000 -upstream-insecure-tls=true`

**Next Steps for Incoming Handoff Agent (in priority order):**
1. **End-to-End Code & Protocol Review (Phases 0–5):**
   - Audit Go bridge (`cmd/strawberry`, `internal/bridge/*`, `internal/config/*`) and frontend (`web/src/{avatar,audio,net,render,world,ui}/*`) for bugs, race conditions, stale listeners, protocol edge cases against Cherry, memory leaks, or missing error handling.
   - Audit every screen visually in `charlotte` (Desktop `1440×900`, Tablet `768×1024`, iPhone `390×844`) — Login, Avatar Creation, Home, Closet / Slots / Face Shop / Dye, 1:1 Chat & Friends & Profile Modal, Garden, My Room & Room Editor & Party, Square Picker & Live Square.
2. **De-Vibecoding & Maximum Authentic Asset Reuse Pass (Core Goal):**
   - **Inspect what's already inside the APK & Cherry asset catalog** (copy APK/assets to `%TEMP%\opencode\strawberry\` only; read `.plist` UI layouts in APK `assets/asset/plist/` + `UIImage_hd/*.png` + `ct_sound.awd` + Cherry's `/cherry/menu/*.png`, `/img/read/*`, `/world/*`, `animation/world_icon/*`, `arts_item_*`) to replace generic CSS pills, emoji icons, and hand-drawn canvas shapes with real LINE PLAY 10.1.0 artwork & authentic layout proportions:
     - **Replace Unicode emojis across HUD/UI/Canvas** (`🔊/🔇`, `👥`, `✋`, `💬`, `🐾`, `🦄`, `🔒`, `👋/😊/✨`, `🏝️/🏙️/☕`, `✕`, `↻`) with real `UIImage_hd/*.png` and `/cherry/menu/*.png` icons (with crisp SVG/CSS fallback only if an asset 404s).
     - **Authentic 9-slice buttons, popups, headers, speech bubbles, and tabs:** Use real `UIImage_hd` textures (`home_380_btn_{green,blue,pink,back}.png`, `common_btn_*`, `common_bg_*`, `closet_menutab_bg.png`, `closet_img_textdescript_bg.png`, `fashionshop_select_on.png`, `avatar_closet_txt_bubble.png`, `diary_tooltip_bg.png`, `chatting_bg_system_msg.png`, `login_*`, `loading_*`, `notice_deco_board.png`) via CSS `border-image` / textured backgrounds rather than generic rounded white Tailwind-ish cards.
     - **Closet, Face Shop, Room Editor & Square Picker thumbnails:** Audit how item icons (`arts_item_*`), furniture thumbnails, Square icons (`animation/world_icon/*.png`), profile avatars, and pet sprites are resolved and cached (ensuring bridge proxies any needed static paths like `/animation/*` or `/ui/*` cleanly to Cherry/CDN so real thumbnails load whenever Cherry/CDN has them, rather than falling back to plain text boxes or emoji!).
     - **World & Avatar Canvas Fidelity:** Check why newly spawned avatars on fresh `dev-fake` accounts look bare if base clothes/face items aren't cached locally, polish Garden/Room/Square ground/prop/speech-bubble/nameplate styling to match original `libgame.so` / `.plist` visuals, and inspect whether `ct_sound.awd` extraction or on-demand `.awd` parsing in `cmd/strawberry` (or browser) can serve ALL `ct_sound.awd` BGM/SFX tracks locally in dev too (not just the 3 standalone OGGs!).
     - **Home Screen & Navigation:** Currently the `Home` tab is a minimal banner card — make it look and feel like LINE PLAY's authentic Home screen (`main_bg_home.png`, avatar standing centered on stage, authentic top/side/bottom game icon layout from `Main*.plist` / `UIImage_hd/home_*`).
3. **Verify Every Change Visually & Run Gate:**
   - Capture before/after Desktop (`1440×900`) and iPhone (`390×844`) screenshots in `charlotte` across every tab.
   - Ensure `scripts/gate.ps1` passes 100%, zero forbidden assets enter Git (`scripts/check-repo.ps1`), update `.agents/{AGENTS,PLAN,REFERENCE}.md`, and commit cleanly.
4. **Proceed to Phase 6 (after review & visual polish are signed off):**
   - Service Worker + IndexedDB LRU asset cache, VPS memory/load profiling, full cross-browser/iOS Safari pass, and public `discord` auth readiness evaluation.


### HANDOFF ACCEPTED — 2026-12-28

Repo was clean at `b9b6b65` (= `origin/main`), Cherry and Raspberry untouched. Committed and pushed on 2026-12-28 at the user's request. Gate green: 49 Vitest tests, Go race tests, Linux build, bundle 82 kB JS + 8 kB CSS gzip.

**Corrections to the block above:** the scratch `ui-assets\` / `sound-assets\` folders are superseded by `bucket\` (AGENTS "Local lab"); there is no separate `Home` tab any more, because the 10.1.0 home screen is the player's own Garden.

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
- Square invitations (`FIR`) can be accepted; sending one from a Square is not built.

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

**Garden and Squares `[V]`:** no bubbles over NPCs; the figure itself is tapped and the mouse pointer turns into a hand over it. Fishing shop and coin office on Treasure Island keep their sign: they have no figure on the map. Bench, Circle sign, workshop, event balloons, bell, Warp Hole and gramophone work. The Square Code is the key button beside GO.

**Not done:** chairs in My Room and Squares, "Share to Diary" after a save, Diary skins.

**What Cherry offers and this client does not use yet:** Riding Pet race and Ride Points (LINE City), LINE Stadium soccer, sending Square invitations, butler memories and special orders, Avatar Pic frames, Style Magazine, who sent hearts, chat stickers and photos. Empty in Cherry today, so nothing to show: story gacha, gacha banners and bonus, more than one gacha, friend invitation link and missions, GM list, Fashionista contests, Circle achievements.

**User decisions 2026-12-28:** goal is feature parity with the official clients. **MENU, SHOP and Event show exactly what Cherry serves** (`GET /v4/home/list/ext/…`, `/v4/home/sublist/shop/…`, `/v4/noti/event/…`): cells, order, names and pictures. Never add, drop or rename a cell in Strawberry; change Cherry's list instead. Only the Profile cell is the client's own, as in the original. A link without a screen here answers "Coming soon."

**Parity gaps, next in order:**
1. Event (MENU) is built and reads `GET /v4/noti/event/en/10.1.0.0/Android.nhn`; Cherry still answers an empty list and the user will populate it. Row keys used: `title`, `description`, `image`, `eventPeriodTxt`, `linkType` (`goSomewhere(<name>)`, mapped in `ui/screens/menu.ts` `linkTarget`; unknown names show but do not open).
2. Butler memories (69/70), talk (48/49) and special orders (64-66).
3. Lounge Chat and Circle stickers: no archive holds the `ls_<set>_<n>` art, so both chats are text only and a received sticker reads "Sticker".
4. Circle: notices, achievements and buffs (Cherry answers them empty), the emblem and interest editor.
5. Pets in the own Garden and solo My Room; pet behaviour tree and `pet_move` relay; mounting a pet (display works, no button).
6. Square race, soccer; selling items back; profile picture and profile editing.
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
