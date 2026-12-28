# Strawberry — Technical Reference (REFERENCE.md)

Read on demand by subsystem. Every binary/protocol claim must carry an evidence tag (`[S]` static-confirmed, `[V]` runtime-confirmed, `[I]` inferred, `[?]` unverified). Never paste raw Hex-Rays decompiler dumps or LINE asset bytes here — record symbol names, addresses, formulas, and clean field tables only.

---

## 1 Binary Subsystem Map (`libgame.so` arm64-v8a)

Verified read-only `[S]` on `LINE+PLAY+-+Our+Avatar+World_10.1.0.0_APKPure.apk` (`lib/arm64-v8a/libgame.so`, 62,736,024 B, `.text` 27,991,452 B):
- **121,430 defined functions in `.dynsym`** covering **93.3% of `.text`** (`.symtab` and DWARF stripped, default symbol visibility preserved).

| Subsystem | `.dynsym` functions | Code size | Key C++ prefixes / namespaces |
| :--- | ---: | ---: | :--- |
| Game & NHN engine | 51,523 | 12.88 MB | `Na*`, `Av*`, `Sb*`, `Pf*`, `arts::`, `XInNetwork::`, `XSystem::` |
| Protobuf & wire messages | 34,418 | 4.75 MB | `SQUARE::`, `CIRCLE::`, `LPNP::`, `TLUP::`, `GAMEBASE::`, `GARDEN::`, `google::protobuf::` |
| Other C++ | 18,291 | 4.16 MB | Helpers, adapters, game glue |
| Cocos2d-x 2.2.5 + Spine | 10,831 | 2.09 MB | `cocos2d::`, `CocosDenshion::`, `spine::` |
| Third-party & stdlib | 6,367 | 2.24 MB | `libcurl/7.60.0`, `OpenSSL 1.0.2h`, `sqlite3`, `libpng`, `libjpeg`, `FreeType`, `std::` |

### Key Starting Symbols for 1:1 Reconstruction `[S]`
- **Avatar rendering & animation:**
  - `AvObject::CreateObject` (`0x29b4478`), `AvSprite::AddChild` (`0x29b2e7c` — if `parent.z >= child.z`, child z becomes `z - 255`).
  - `AvActorManager::_OpenAVBFile` (`0x299efdc`): 12-byte header (`u16 nodeCount`, `u8 isBase`, `u8 hasScale`, `u8 hasTranslate`, `u8 hasFlip`, `u8 hasExtra`, 5B pad); per-node `16B name + 16B parent + 1B pad + 5×f32 (px,py,z,ax,ay)`, followed by rotation (`u16 + count×8B`), translate (`none_body` or `hasTranslate`: `u16 + count×12B`), extra (`hasExtra`: two `u16 + count×8B`), flip (`hasFlip`: `u16 + count×8B`), scale (`hasScale`: `u16 + count×12B`).
  - `AvActorManager::MakeRotateIntervalSequence` (`0x29cfd9c`): key 0 is `CCRotateTo(dur, deg)` (absolute), keys 1+ are `CCRotateBy(dur, deltaDeg)` (relative); angles negated when horizontally flipped.
  - `AvActorManager::MakeTranslateIntervalSequence` (`0x29cfee8`): key 0 is `CCMoveTo(dur, (x,y))` (absolute — replaces base pos, do NOT add to base pos!), keys 1+ are `CCMoveBy(dur, (dx,dy))` (relative); `x` negated when horizontally flipped.
  - `AvActorManager::MakeScaleIntervalSequence` (`0x29d0054`): all keys are `CCScaleTo(dur, sx, sy)`.
  - `AvActorManager::MakeFlipingIntervalSequence` (`0x29d0178`): `CCDelayTime(delay)` then `val < -0.001 ? FlipNode : ReturnFilpNode`.
  - `g_akHBC` (`0x3c11950`, 17 human skin tones), `g_mapABC` (`0x3c11920`, 74 animal body tones), `byte_30062F8` (front node z-table), `cc2ToneShader_Dye_frag` (`0x30ea460`), `ArtsSb::GetInterpolationData` (`0x2ae1a68`).
- **Dress Up / Closet:** `NaCloset*`, `CNaClosetDelLayer`, `NaCreateLayer`, `NaDye*` (`NaDyeInvenBaseItemSelectPopup`), `NaFaceShop*`.
- **Garden & World maps:** `NaLogicWorldMap::*`, `NaGarden*`, `NaGardenSkinEditLayer`.
- **My Room & Room Editing:** `NaMyRoomBaseScene`, `NaMyRoomEditLayer`, `NaObjectInterior::*`.
- **Squares & Chat:** `NaSquare*`, `NaWorldChatListLayer`, `NaWorldManager::IsInSquare`, `NaCircle*`, `NaChat*`.
- **Networking / Queues:** `ADIManager`, `ADIRequest`, `ADIGetRequest`, `ADIPostRequest`, `ADIPutRequest`, `ADICMDThread` (FIFO = 1), `XInNetwork::*`, `TransactionGenerator::Transaction`.
- **Android Java/DEX (`classes.dex`–`classes4.dex`, inspect via `jadx-mcp`):** `jp.naver.lineplay.android.*` (306 classes), `com.nhnarts.*` (`ArtsEditTextLayout`, `ArtsTouchLayout`, `ArtsWebViewLayout`, `PfQueueEvent` — 104 JNI symbols).
  - **Typography `[S]`:** Neither APK nor IPA bundles a custom UI typeface (only AndroidX `roboto_medium_numbers.ttf`). All UI `.plist` layouts use `LP_SYSTEM`, `LP_SYSTEM_B`, or `Arial`. Verified in `org.cocos2dx.lib.Cocos2dxBitmap.newPaint` (L513–533) and `com.nhnarts.ArtsEditTextLayout.setTypeface` (L444–452): `LP_SYSTEM` maps directly to system sans-serif regular (`Typeface.SANS_SERIF`, style 0 = `400`, Roboto on Android / Helvetica Neue on iOS) and `LP_SYSTEM_B` to system sans-serif bold (style 1 = `700`).

---

## 2 Authoritative Read-Only Pointers in Cherry (`D:\Dev\projects\Cherry`)

Read these BEFORE opening IDA for any feature — Cherry has already solved and verified large parts of the asset formats and wire protocols in pure Go:

| Feature / Domain | Cherry source files (READ-ONLY) | What is already solved there |
| :--- | :--- | :--- |
| **Avatar rendering & `.avb`/`.avc`** | `internal/thumbs/{avatar,avatar_colors,dpskel,dpanim,dpframe,dpimage,dpmask,dppet,mirror}.go` | Parent-relative `<h|a>_f_base.avb` node tree, z-order, dyes, masks, human/animal skins, pets, mirrored furniture facings |
| **Isometric maps & Garden packs** | `internal/thumbs/{landscape,landscape_pack,landscape_raster,garden_artsitem}.go` | `.mworldpack` / `.mworld` parsing, floor tiles, fences, walls, skies, props |
| **Item codes & numeric archive IDs** | `internal/itemcode/`, `internal/assets/{items,manifest,r2,egress,store}.go` | 9-char symbolic code ↔ numeric archive ID conversion, CDN/static URL structure, manifests |
| **Auth & Discovery** | `internal/auth/auth.go`, `.agents/CONTRACT.md` | `/cherry/v1/info`, `/auth/v1/discord/{start,callback}`, `/auth/v1/exchange`, `AV_AUTH`, `sessionKey`, `dev-fake` |
| **REST `/v4/*` & Dress Up / Social** | `internal/web/{http,dressup,social,profileedit,profileimage,avatarpicture,guestbook,hearts,media}.go` | Bootstrap, creation, Closet save (`PUT /v4/avatar/save/v2`), friends, profiles, media uploads (`OBSOBS_`) |
| **Session `:10123` & 1:1 DMs** | `internal/lpn/{transport,avatarchat,themechat,push_noti,online}.go` | `[S]`/`[V]` Banner/hello bytes, `LO` `0x00`/`0x10`/`0x1F` frames; AvatarChat (`op=0x0A` `BE16(0) \|\| JSON`, `op=0x1A` `BE16(status) \|\| JSON`, `op=0x1B` JSON push with `command: 13001` for DMs and `pType: FRR/FRA/HTR/PHR` for social/heart pushes); commands `1001` create, `1004` delete/hide, `1006` syncRoom (`peerAckMsgSn`), `3001` send, `3003` getMsgs, `3004` ack. Friend statuses (`social.go`): `0` received, `1` accepted, `3` sent, `4` blocked, `-1` removed. |
| **Gateway `:10000` & Keyring** | `internal/lpn/{sckey,observer,login,broadcast,framelimit}.go`, `hearts_test.go`, `.agents/JICAMA.md` | `[S]`/`[V]` Cherry `:10000` sends the same 15-byte `sessionBanner` and expects the 11-byte `sessionHello`, then speaks plaintext 4-byte BE length-prefixed `G`/`D`/`M` frames (`MS` keepalive, `MU` disconnect — no `HI`/AES on Cherry's TCP gateway). Avatar Heart (`NaQuestManager::ReqSendHeart @0x22b32ac`): `D` frame `agent=5`, `msgid=1` (`ct_clientevent_req`) with `ClientSession(sessionKey, aid)`, `packetNo`, `EventRequestData(ServiceId=102, Eventid=12, Param("youraid", targetAid))`. |
| **Garden live protocol** | `internal/lpn/{garden,garden_gather,garden_footprint,garden_landscape,garden_quest,garden_butler,garden_craft}.go` | `[S]`/`[V]` Agent 10 (`byte1 = ((10-1)<<3)\|subtype`: `0x49` open, `0x48` data): `ch 0` login (bridge injects `sessionKey#1`, `aid#2`), `ch 1` enter (`owner_aid#1` → `hc 1` `result=197377`, `npc_info#2`, `map_stem#4`, `owner_aid#5`), `ch 3` relay (`hc 3` remote players, NPCs, `GatheringInfo#4`, `FootprintIconInfo#5`), `hc 9` leave, `hc 12` move, `hc 13` emote, `ch 12/11/13` gather (`hc 17/16/18/41/28`), `ch 36` footprints (`hc 42/43`). Projection (`N=60`): `px = 40*(60+tx-ty)`, `py = 20*(119-tx-ty)`. |
| **My Room Edit & Room Party** | `internal/room/{roomdecor,pets,starter}.go`, `internal/lpn/roomparty.go` | `[S]`/`[V]` REST: `/v4/room/{myroom,enter/<aid>}/LEVEL_<n>`, `/v4/room/random`, `/v4/inven/interior/items/all`, `/v4/inven/use/list/interior/dividefloor`, `POST /v4/room/save/new`, `/v4/room/preset/{list,save,find,remove}`. Projection (`N=tileSize`, default 12): `px = 40*(tx-ty+N)`, `py = 20*(2N-1-tx-ty)`, spawn `(8,4)`. Agent 4 (`0x19` open, `0x18` data): `cr 0` login (bridge injects `sessionKey#1`+`aid#2`), `cr 1` enter (`rc 5`), `cr 5` relaystart (`rc 6` + `rc 29` floor roster + pets), `rc 30/31` floor join/leave, `cr 8/rc 11` move, `cr 9/rc 12` chat bubbles, `cr 10/rc 13` action, `cr 7/rc 7/rc 9` invite, `cr 24/rc 28/cr 25` floor switch, `cr 17/rc 21` bow, `cr 4` banish/explode, `cr 3` exit. |
| **Squares** | `internal/lpn/{square,squares,square_whisper,square_highfive,square_pets,square_invite,square_fishing,square_boss*}.go`, `data/squares.json` | `[S]`/`[V]` Agent 7 (`0x31` open, `0x30` data): `cr 0` login (bridge injects `sessionKey#1`+`aid#2`, `rc 0` `131073`/`131074`), `cr 1` themelist (`rc 1` all visible Squares with `ThemeId#1`, `IconPath#7`, `ThemeIndex#8`, `ThemeName#9`, `UserCount#16`, `ThemeListName#17`), `cr 2` enter (`theme#1`, optional secret `squareCode#2` `1..9999` → `rc 6` `result=196609`, `squareCode#3`, `theme#4`, `mapFile#6`), `cr 5` relaystart (`rc 8` `result=196623`, repeated `PlayerInfo#2` with follow/ride `AvatarInfo.pet#23`), `rc 2/3` adduser/deluser, `cr 6/rc 9` move, `cr 8/rc 11` public chat, `cr 9/rc 12` action, `cr 10/rc 13` whisper (`eWHISPER_STEP` `0..7`; `step=6` + non-empty `msg` for private chat), `cr 18/rc 26/rc 27` high-five targets & achieve, `cr 24/rc 24` player list, `cr 4/rc 4` exit. Projection (`N=map_size`, `120..220`): `px = 40*(N+tx-ty)`, `py = 20*(2N-1-tx-ty)`. |
| **Master protocol notes** | `.agents/REFERENCE.md`, `.agents/JICAMA.md`, `.agents/DATASET.md` | Per-feature protocol rules and client-inherent limits |

---

## 3 Cross-Platform Browser Compatibility Matrix (PC, Mac, Android, iPhone, iPad)

Every UI and rendering slice MUST respect these platform constraints from day one:

| Area | Constraint | Strawberry rule |
| :--- | :--- | :--- |
| **Rendering** | iOS Safari WebGL memory limits & context loss; older GPUs | Primary renderer **WebGL2** with automatic **Canvas2D** fallback (or PixiJS v8 WebGL/Canvas). Cap texture atlas memory (LRU evict unused room/avatar textures); handle `webglcontextlost` cleanly by rebuilding GPU textures from cached blobs. |
| **Touch, Mouse & Keyboard** | Phones/tablets have touch only; iPad has touch + optional trackpad/keyboard; PC/Mac have mouse + wheel + keyboard | Use **Pointer Events** (`pointerdown`/`move`/`up`/`cancel`) with `touch-action: none` on the game canvas; support pinch-to-zoom + 1-finger pan/tap on touch AND wheel-zoom + drag-pan + click on desktop. Never rely on hover-only controls. |
| **Viewport & Virtual Keyboard** | iOS Safari `100vh` bugs, notches/Dynamic Island, soft keyboard covering DM/chat inputs | Use `100dvh` + `env(safe-area-inset-*)` + `window.visualViewport` resize listeners so DM and room chat inputs stay visible above the mobile soft keyboard on iPhone/iPad/Android. Support portrait (phones) and landscape (tablets/desktop). |
| **Caching & Storage** | iOS Safari evicts non-PWA script-writable storage after ~7 days of inactivity and caps quota | Never force a 293 MB upfront download. Lazy-load per screen/room; store immutable assets in Service Worker Cache API / IndexedDB with a bounded LRU budget (e.g., ~150–250 MB cap) and automatic transparent re-fetch from CDN on eviction. Support "Add to Home Screen" PWA manifest for durable iOS caching. |
| **Audio** | iOS Safari & Chrome block audio until a user gesture; `.ogg` is NOT natively playable in Safari/iOS WebKit! | `[S]`/`[V]` Implemented in `web/src/audio/soundEngine.ts`: exact `ct_sound.awd` BGM/SFX filenames (`BGM_intro`, `BGM_create_mono`, `BGM_home_mono`, `BGM_main_garden`, `BGM_myroom_mono`, `BGM_square_park`, `FX_click_st`, `FX_chat`, `heart_1`, `fx_gd_essence`, etc.) served from CDN/Cherry `/arts_sound_en_<ver>/` or optional `-sound-dir` (`/sound_assets/*`), unlocked on first pointer/key gesture, auto-paused on `visibilitychange`, native `decodeAudioData` on Chrome/Firefox/Edge with lazy client-side WASM fallback (`@wasm-audio-decoders/ogg-vorbis`) on iOS/macOS Safari so VPS never transcodes! |
| **Networking** | No raw TCP; mixed content (`http://` on `https://`) blocked; backgrounded mobile tabs suspend WebSockets | All browser traffic uses HTTPS + WSS only. Handle `visibilitychange` / `pageshow` gracefully: detect dropped sockets on mobile tab resume, re-verify session (`checkSession`), and cleanly reconnect live rooms without duplicating entities. |
| **Text & Fonts** | LINE PLAY supports EN / JA / KO / TH / ZH-TW | Use system UI font stack + clean CJK/Thai fallback; never bundle huge multi-script font files into initial JS load. |

---

## 4 VPS Strain, Co-Location & Performance Budgets

Target host profile: **co-located on the same Linux `x86_64` VPS as Cherry** (Ubuntu 24.04 LTS, 6 vCPU / 16 GiB RAM / 200 GB disk class; exact IPs/hostnames stay private outside Git).

- **Target binary build:** `CGO_ENABLED=0 GOOS=linux GOARCH=amd64` static Go binary (`cmd/strawberry`) + prebuilt static `web/dist/` bundle (never run `npm`/Vite builds on the live VPS).
- **Process isolation beside Cherry:** Run Strawberry as its own unprivileged systemd service on its own configurable listen address/port, bounded by systemd `MemoryMax` / `CPUQuota` / `TasksMax` so a Strawberry bug or traffic spike can **never** starve Cherry or affect live `.apk`/`.ipa` players.
- **Zero duplicate asset storage on disk:** Never copy Cherry's ~1.1M-file asset tree for Strawberry. Browser clients fetch immutable game assets directly via the operator's CDN/static origin (with `Cache-Control: public, max-age=31536000, immutable`) and cache them locally in Cache API / IndexedDB.
- **Loopback Cherry hop (`127.0.0.1`):** Sub-millisecond latency between `cmd/strawberry` and Cherry's local HTTPS/session/gateway listeners; use pooled HTTP connections and enforce strict per-real-browser-IP rate/connection caps at Strawberry's public ingress (supporting `CF-Connecting-IP` when behind Cloudflare) before forwarding to Cherry.
- **Bridge RAM per online browser player:** target **< 100 KB** per active user (1 session WS + 1 gateway WS + small read/write buffers in Go — e.g. 1,000 concurrent browser players ≈ 50–100 MB RAM).
- **Bridge CPU:** zero image rendering, zero audio transcoding, zero heavy JSON rewrites; Go bridge only relays frames, performs lightweight AES-128-CFB128 (`crypto/aes` AES-NI on `x86_64`), and proxies REST.
- **Startup bundle size:** keep initial JS/CSS lean (target **< 300 KB gzipped** before lazy chunks) so mobile devices on cellular load quickly.
- **Network cadence:** match native client movement/chat rates; never poll endpoints in tight loops.

---

## Native facts recovered 2026-12-28 `[S]` (libgame.so 10.1.0 arm64 unless noted)

**Movement.** `SbActor` ctor 0x2b1e614 sets a 0.02 s step; `GetSpeedFromNextPos` 0x2b1d4fc = `dist / 5 * 0.02 s`, so every actor walks **250 world px/s** (a mount divides by its speed rate). Paths are cut to straight segments (`MpPathManager::ToSimplifyPathFind_LineCollision` 0x2ba9fbc), one move message per segment, action 1. `CalcDir4WithTargetPos` 0x2b1ec10: 0 right-front, 1 right-back, 2 left-back, 3 left-front; `UpdateCurReverse` 0x29d7954 mirrors 0 and 2 (front art looks left, back art right). Avatar scale 1.0; the screen is 640 units wide.

**Avatar tracks.** `_OpenAVBFile` 0x299efdc ends, for every clip that is not a base rig, by copying the `chest` track to `none_chest` and `head` to `none_head`: clips never key those two nodes, which carry the far arm and the back hair. `CloneNode::update` 0x29b2b8c mirrors position, rotation and scale onto the anchor-17 (hat) copy each frame. Hair parts name their own node (front 4, back hair 5).

**Item file back view.** `1409_iteminfo.artsitem` holds a second part list (`1_*.png`); back z rows at 0x3006308 / 0x3006328; clips `h_b_*` / `a_b_*`.

**Map packs.** World record: spawn, zoom limits, palette, collision byte blocked if `(v & 4) == 0 && (v & 3) != 0`. Sector: 20x20 tile bytes (index + 1) and 40-byte objects (dir at +38); an object spanning sectors repeats under one index. Atlas cell `(a % cols * 84 + 1, a / cols * 42 + 1, 82, 41)` (`GetTextureRect` 0x2ba60d0, `AddTile` 0x2ba6668).

Pack magics 0x20140207, 0x20161125, 0x20170728 and 0x20190712 share this layout (checked on 35 packs: map size, spawn and objects read alike). Circle rooms are `/circle/<stem>.mworldpack`, mostly in the older versions.

**Interior sprites.** Fields [4]/[5] size, [18] direction mask (2 bits per direction: layers l0, l1), [19..34] offsets; a missing direction uses its mirror `3 - dir`. `CalculateImageOffset` 0x29df888; z = `100 * (tx + 1000 * ty)`, categories 15 and 17 always lowest. Room walls: 80x356 strips repeating every 2 tiles, 7 rows of 45 px; `FloorPattern` 0x2ba0e00.

**Pets.** DragonBones 2.3: bone transforms are global, back view is armature `<name>_b`, a rider sits in slot `ride_pos` between the pet's layers and plays `{h,a}_{f,b}_ride_idle_action.avb` from the pet's folder. World scale 1 is `[I]`.

**Actor states** (`ct_actor.awd` record order): 1 idle, 2 walk, 14 joy, 30 love, 31 smile, 33 cry, 43 wave, 54 dance, 89 high five.

**MENU.** `HomeNew_Menu.plist` (board), `HomeNew_MenuList_cell.plist` (4 x 64x84). Icons are server art cached in `hmmn_icn_img/<row>_dp.png` and `mdsp_icn_img/<row>_dp.png`.

**Gateway agents.** Byte 1 is `((agent - 1) << 3) | kind`: kind 1 open, 0 data, 5 closed by the server. Circle is agent 8, Treasure World agent 9; `InjectGatewayLogin` stamps the login (message 0) of every agent. Request and reply numbers differ; the tables are in Cherry `lpn/circle.go`, `lpn/treasure.go` and `lpn/treasure_points.go`.

**Treasure World board.** `MarbleMain.plist`: 28 squares of 36.5 pt on a 292 pt ring; square 0 is the bottom left, 1-7 run right, 8-14 up, 15-21 left, 22-27 down. Types: 0 start, 1 coin, 2 exchange, 3 buff, 4 bonus, 5 secret quest, 6 trap, 7 Mystery Card, 8 broom, 9 mini-game. Cherry posts a player's quests at the first quest list request, so the board asks on entry.

**Square fishing.** `NaWorldFishing::Casting` 0x1dca6a4: 1.5 s in the hand, then the float flies 1 s. `NaFSBitingGame` (`Update` 0x1dca940, `OnBtnTouched` 0x1dc7404): state 3 from 2 s, bite at `HitTime` (whole seconds), then `Difficult` ms to press; a press before the bite or none in time sends `Result` false. Float symbols of `fish.aniproj` (`NaFObjBobber::Init` 0x1e2baa8): `float_casting`, `02_float_ready`, `17_rare_fish`, `04_float_hit`, `15_success_water`, `16_fish_out`. Actor states 147 `fish_casting_1`, 148 `_2`, 149 `fish_wait`, 150 `fish_hit`, 155 `fish_success_1`, 157 `fish_fail`, 158 `fish_strike`, 193 `fish_idle`.

**Animated items.** `1409_iteminfo.artsitem` of rooms and Gardens: field 41 counts the picture names, then a count and records of seven: direction, depth, x, y, symbol number, 0, 0 (all 841 animated items in the archives parse). `CInObject::UpdateAnimationDir` 0x29f036c loops symbol `IA_<n>` of `<id>.aniproj` at (x, y) up from the object's node, for its exact direction. Depths (`st_arrAniZorder` 0x3007830): 0 behind layer 0, 1 over it, 3 behind layer 1, 2 over it.

**First-launch tutorial.** `NaExperienceOfApp`: scenes `01_…sc1` to `04_…sc4` of `cherry_closet.aniproj` (2.7 s each) with strings 282 to 285, answers 294 and 295 (`IntroAnimation` 0x1ca4a74, `OnNextIntroAni` 0x1ca4bc8); closet line 286, reactions 287 to 292 with states 424 to 428 (`selectshop_pose_01` to `05`), her own outfit 297 with state 423 (`selectshop_npc_05`) (`ChangeAction` 0x1ca4cc0); after SAVE 293, button 296, state 17 `welcome` (`CButtonHandler` 0x1ccf13c). The 48 pieces are in the constructor 0x1cfac48, her own set in `InitUI` 0x1cfcfc0. Lost art: no archive holds `CUTO0014S` and `CUTO0015U`; `CUHA002Z3`, `CUHA003IN`, `CUHA003Q5`, `CUHA003S5`, `CUON005LZ` and `CUON005OE` survive as thumbnails only. The closet leaves these eight out.

**Boss Raid battle.** Board 320 x 300 points, its middle 90 below the screen's; notes 298 x 42. A note falls `BOARD / NoteArrive` points a second and the next starts once it is wholly on the board (`NaFishingHitButtonMgr::OnUpdate` 0x1e41068, `NaFishingHitButton::StartMove` 0x1dbd6d8, `OnUpdate` 0x1d226b0), so Cherry's 30 notes of 10 s fill 43 of its 45 s. A press counts when it and the float lie on the same note (`IsTouchedButton` 0x1dbdc54); a used-up note swallows it; anything else is a miss, which blocks 1.5 s and plays state 157 (`OnFailed` 0x1e060ac). The float drifts at 100 points/s between random points of `FLOAT_POS` (`NaFishingBossFloat::StartMove` 0x1dbe0ac). The line shows in states 148 to 151, 155, 158 (`DrawFishingLine` 0x1e52e78). Order: rc71, 2 s, cr55, rc73, `02_ingame_ready_go`, fight, cr58 at HP 0 or time 0 (`OnUpdate` 0x1eca290). Effects: `treasureisland_ef.aniproj`; the float `101_float_ready` and `102_float_casting` of `ncraft_effect`. The server shows the BOSS! sign (rc58) only after cr59.

**Clip effects (`.avc`).** A clip's `.avc` lists `<file>/<symbol>`, the avatar node, an f32 offset and a delay; fishing clips put a symbol of `avatar_effect/avatar_effect_world.aniproj` on node 7 (`r_arm_1`) at (-11, -11). `.aniproj` keys: 0 picture (shown through frame + keep), 2 anchor, 3 position, 4 scale, 5 rotation, 7 colour; y points up.

**Spins.** Slot `p` stops under the arrow with the wheel turned `(9 - p) * 45 - 22.5` degrees clockwise.

**Cherry behaviour worth knowing.** Garden move requests (agent 10 ch 7) are ignored from every client and Cherry simulates wandering, so Strawberry sends none. Skin tone is `"000"`..`"016"`; anything else is tone 0. A shop purchase takes one currency per request. Diary photos: multipart field `filedata`, `params` JSON with `name == oid == <aid>_<unix seconds>`, post with `imageTypeKind: "obs"`.
- **Diary header** (`NaDiaryMainView::SetIntroduceData` 0x1d6efbc `[S]`): from `GET /v4/diary2/intro/<aid>`, top to bottom: picture, `diaryName`, `introduce` (left out when empty), counter line; the settings button only for the owner. Colours are the skin's (`DiarySkin/<n>/UIImage_hd/skin_info.json`); which id colours which text is `[I]`. The white icons are tinted by the skin.
- **Profile picture screen** (`NaSettingProfileBgEditPopupLayer::Init` 0x194d398 `[S]`): a copy of the player's avatar always plays actor state 159; no pose choice. Opened from the profile settings and from the "Saved! What next?" popup (`NaProfileSaveAndDiarySharePopup` 0x1ff224c). Cherry's `wholeProfile` drawing follows the same layout.
- **Placed objects, `1409_iteminfo.artsitem` columns (from 0) `[S]`:** 35 tap type (5 = chair), 36/37 seat point from the upper left corner (`CInObject::GetInteractonPosition` 0x29f1058; box height from `st_fHeight` 0x3007840), 40 bit 0: the still picture is hidden while the object's animation for that direction plays (`UpdateAnimationDir` 0x29f036c). Sitting is actor state 3 (`sit_chair`), or 5 when column 9 is 0; it is client-local.
- **`.aniproj` process 6 is skew** in degrees (`CAnProcessSkew::UpdateProcess` 0x298d2f0), applied before scale and rotation; 247 item files use it.
- **Garden fishing spots are no objects of their own:** the NPC's `interior_id` is the number of a map object (`MapPackObject.idx`).
- **Square list:** `WorldThemePopupCell.plist` has the key button `BTN_SECRET`, which opens `WorldSecretSquare.plist` (four digits) for that Square.
- **Scene changes** (`NaSceneLoadingActionLayer` `[S]`): `GetActionAniSymbolName` 0x1c8535c maps the action to `cloudts` symbols: 11 `cloud_in/_hold/_out`, 12 `curtain_*`, 17 (own) and 18 (friend's Garden) `000_garden_*` with `00_loading_mygarden` or `01_loading_friendgarden` in the middle (0x1c8a6ec); sounds 387 `fx_loading_open`, 388 `fx_loading_close`, 389 `fx_loading_bell`, 119 `cloud_out`. Drawn for 640 x 1136 and scaled by max(w/640, h/1136), so they cover any screen shape. Squares and Circles use `WorldLoading.plist` and `Circle_Loading.plist`.
- **Garden fish** (`NaFishingGameManager` `[S]`): as many spots hold a fish as there are tries left (0x1f50f90); every 12 s each moves to a free spot beside it (0x1f88a08; how far "beside" reaches is `[I]`). The fish is the water tile's own second animation list, behind the loops in `1409_iteminfo.artsitem` (`PlayInteractionAnimation`).
- **Tap marks** (`NaNonameManager::ShowArrow` 0x1943a00 and 0x19437d4, `NaGardenActorManager::ShowArrow` 0x1f2c5ac `[S]`): `move_arrow.aniproj`, `arrow_01` once on the ground (sound 123 `move_point`), `arrow_02_roop` over a thing until arrival (sound 122 `move_ex_point`), 30 world px above the point: the seat of a chair, else `GetIconPos` (ours: top of the object's box, `[I]`).
- **Yellow gem** (item 122800010, `NaWorldStoneInterior::DoInteriorInteraction` 0x1860704 `[S]`): sound 95 `fx_square_backstone`, `world_potal` symbol `01_patal_vitality` on the object. Its origin 30 px under the object's corner is `[V]` by eye.
- **Garden taps** (`NaGardenNpcManager::MsgInterceptProc` 0x1f97854 `[S]`): `StartInteraction` calls the NPC's `DoInteriorInteraction`, a stop (message 10117) its `MoveStopInteriorInteraction`. Only the pad, drops, ore and fishing spots act on the stop. Circle 0x1edc0a0 and mailbox 0x1f47024 play sound 14 `FX_click_st`; the bell 0x1f4719c plays 380 `fx_quest_bellhit`, in the own Garden only. `NaGardenInNpcMusicPlayer` overrides neither, and the base (0x1ed77bc) only returns 1: a tap on the gramophone does nothing.
- **Sound numbers** are positions in the name list of `ct_sound.awd` (from 0).
- **Doors `[S]`:** sound 20 `FX_open_door_st` for both. House (`NaGardenInNpcHouse::DoInteriorInteraction` 0x1f46838): the item's second animation list. Room: items with 8 in column 35 (all `RUDO…`), picture `fl_l0_a01.png` is the open door; `NaMyRoomBaseScene::MsgProc` 0x22835a8 then changes to the owner's Garden. Column 35 = 9 is the diary album (sound 21 `FX_open_photoalbum_st`), not built.
- **`GET /v4/room/random/hostaid`** answers `result.hostAvatarId`.

## Phone layout files

The original draws every screen on a page 320 points wide from NHNArts `.plist` files (operator's `/ui_assets/`, never in Git; almost all come from the server, not from the APK). `[S]` for names and numbers, `[I]` for the meaning of `coordi`.

- **`coordi` is the corner a part hangs on**, laid out like a number pad: 0 lower left, 1 lower middle, 2 lower right, 3 to 5 middle row, 6 upper left, 7 upper middle, 8 upper right. `posX`/`posY` count inwards from that corner of the parent.
- **`HomeNew.plist` (own Garden):** `BTN_NEWES` 8 (131, 0) `homenew_topmenu_news.png`; `BTN_QUEST` 8 (97, 0) `homenew_topmenu_quest.png`; each with a red dot 8 (0, 5) `homenew_topmenu_red.png`. `BTN_MORE` 2 (0, 0) `homenew_btn_menu.png`. `BTN_PROFILE_AREA` 6 (0, 0), picture inside at (9, 9). Buttons on the left `L_BTN_POS_01` to `05`, all 6: x 34, y 138.5, 196.5, 254.5, 312.5, 370.5. On the right `L_BTN_POS_R01` to `R04`, all 8: x 34, y 99, 161, 223, 285. Buff button 6 (36.5, 91.5).
- **`HomeNew_Menu.plist` (MENU):** background over the whole screen; board `MENU_FRAME` 1 (0, 0) with title `homenew_menu_title.png`; list 265 x 250 at 1 (0, 26); event area 7, 320 x 130; `BTN_CLOSE` 8 (0, 0) `storygacha_btn_close.png`.
- **`CommonHomeRoomTop.plist` (rooms, other Gardens):** `BTN_BACK` 6 (8, 9) `home_380_btn_back.png`, `BTN_QUEST` 8 (97, 0).
- **`MyroomMenu.plist`:** menu button 2 (5, 1); chat button 0 (7, 5) `myroom_btn_chat01.png`; a row of four cells of 80 x 56 at height 223 (own room: Closet, Room Deco, Pet Book, Room Party; a friend's: their Garden, Home, My Room, Random) over a shop board 320 x 223. Floors: `MyroomMenu_floor.plist`.
- **`WorldMain.plist` (Squares):** `BTN_BACK` 6 (8, 8), `BTN_QUEST` 8 (5, 0), `BTN_COLLECT` 8 (45, 0), `BTN_BOSS` 7 (0, 0).
- Others by name: `RoomEdit*`, `Room_party_*`, `RoomChat`, `AvatarChatRoom`, `Closet_*`, `Friends*`, `Circle_*`, `WorldThemePopup*`.
