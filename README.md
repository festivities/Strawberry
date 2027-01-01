<a id="readme-top"></a>

<div align="center">

<h1>Strawberry</h1>

<p><b>Play discontinued LINE PLAY (10.1.0) in your browser, on any <a href="https://github.com/festivities/Cherry">Cherry</a> server, together with the players of the app.</b></p>

[![Discord][discord-shield]][discord-url]
[![License][license-shield]][license-url]
[![Last commit][commit-shield]][commit-url]
[![Issues][issues-shield]][issues-url]
[![Stars][stars-shield]][stars-url]

<a href="#getting-started"><strong>Get started »</strong></a>
<br />
<a href="https://github.com/festivities/Strawberry/issues/new?labels=bug">Report a bug</a>
&middot;
<a href="https://github.com/festivities/Cherry">Cherry server</a>
&middot;
<a href="https://github.com/festivities/Raspberry">Raspberry patcher</a>
&middot;
<a href="https://discord.gg/E9NNwhJmqN">Join the Discord</a>

</div>

> [!NOTE]
> For setup help and support, join our [Discord server](https://discord.gg/E9NNwhJmqN).

## Table of contents

- [About](#about)
- [Features](#features)
- [One account, app and browser](#one-account-app-and-browser)
- [How it fits together](#how-it-fits-together)
- [Getting started](#getting-started)
- [Configuration](#configuration)
- [Assets](#assets)
- [Operations](#operations)
- [Browser support](#browser-support)
- [Repository layout](#repository-layout)
- [Known gaps](#known-gaps)
- [Troubleshooting](#troubleshooting)
- [Reporting issues](#reporting-issues)
- [Contributing](#contributing)
- [Documentation](#documentation)
- [License and legal](#license-and-legal)
- [Acknowledgments](#acknowledgments)

## About

LINE PLAY was LINE's avatar social game. It ran from 2012 until its servers closed in 2024. [Cherry](https://github.com/festivities/Cherry) rebuilds the server, [Raspberry](https://github.com/festivities/Raspberry) patches your own copy of the app to reach it, and Strawberry is the third way in: the same game in a browser tab, with nothing to install.

It has two parts: a web client that draws the whole game on your device, and a small Go program that carries its traffic to a Cherry server, because a browser cannot open the raw TCP connections the game uses.

- **The same account.** Browser and app players share accounts, progress, Gardens, rooms and Squares (see [One account, app and browser](#one-account-app-and-browser)).
- **As close to the original as possible.** Movement, animations, layouts, sounds and wording follow what the final client itself does, down to its numbers. Everything is written from scratch.
- **Cherry decides.** Balances, items, prices, menus and rules come from the server. Strawberry has no database.
- **No LINE files.** This repository has no LINE binaries, pictures, sounds or fonts. Whoever hosts Strawberry brings the assets from their own copies (see [Assets](#assets)).
- **Endpoint-agnostic.** No server address is hard-coded anywhere.

> [!IMPORTANT]
> Strawberry is an unofficial fan preservation project. It is not affiliated with, endorsed by, or connected to LINE Corporation (now LY Corporation), NAVER, or any of their affiliates. See [License and legal](#license-and-legal).

### Built with

- [TypeScript](https://www.typescriptlang.org) and Canvas 2D, bundled with [Vite](https://vite.dev) — the web client, without a UI framework
- [Go](https://go.dev) with one module, [`coder/websocket`](https://github.com/coder/websocket) — the program that serves the client and talks to Cherry
- [Roboto](https://fontsource.org/fonts/roboto), and an [Ogg decoder](https://github.com/eshaz/wasm-audio-decoders) for browsers that cannot play the game's sound files

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## Features

What a feature offers in detail (shops, prices, quests, Squares, events) depends on the Cherry server you play on. The status of each part, with evidence, is in [.agents/PLAN.md](.agents/PLAN.md).

<details open>
<summary><b>Avatar</b></summary>

- **Avatar creation** with the original tutorial, for new players without the app.
- **Closet:** equip, several accessories at once, save, styling slots, dyes, Recycle, and the avatar drawn live with its original animations, faces and item effects.
- **Face Shop, Colorant and Fashion shops**, with everything tried on before you buy.
- **Avatar Pic** and **Style Magazine**.

</details>

<details>
<summary><b>Garden</b></summary>

- Your Garden and other people's, with Footprints, the Warp Hole, music, weather and the Garden Mood around it.
- **Gathering:** the original games for ore, the tree and the pond.
- **Atelier, Bag, Edit Garden** and the event buttons.
- **Butlers:** hire, gather, chat, special orders, skins, voices and Memories. Your chief butler walks around your Garden and cheers you on.
- **The owner is at home:** visit a Garden or room while its owner is away, and their avatar is there, busy with its own things, as in the original.

</details>

<details>
<summary><b>My Room and Room Party</b></summary>

- **Room editor** by finger or mouse, with floors, walls, things on tables, presets and storage. Chairs, beds and baths can be used.
- **Room Party:** walk, chat, emotes, greetings, hearts, pets and invitations.

</details>

<details>
<summary><b>Squares</b></summary>

- Every Square the server opens, in rooms of usually 20 players, and private rooms by code.
- Chat, whispers, emotes, High Fives, invitations and riding your pet.
- **Treasure Island:** fishing, the Fish Book, the bait shop and Boss Raids, alone or with friends.
- The ball in LINE Stadium.

</details>

<details>
<summary><b>Pets, shops and games of chance</b></summary>

- Pets with their original behaviour, the Minipet Book, petting and adopting.
- Interior, Pets, Sets, Remodeling, Gifts and the other shops, with search.
- Gacha, Lucky Spin and Jackpot Spin. All of it is paid with what you earn in the game; there is no real money anywhere.

</details>

<details>
<summary><b>Social</b></summary>

- Friends, 1:1 chat, Lounge Chat, News, Mailbox and hearts.
- **Diary** with photos, comments, guestbook and designs.
- **Circle:** search, found or join one, its room, missions and roles.
- **Safety:** report a player almost anywhere you meet one, block and unblock.

</details>

<details>
<summary><b>Daily things</b></summary>

- Quests, requests and episodes, the daily gifts, events and login popups.
- Room chores: cleaning, watering and what your avatar craves, in your own room and in others'.
- **Treasure World**, the dice board game, with its seasons and rewards.

</details>

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## One account, app and browser

To Cherry, Strawberry is simply another client. You sign in with the same Discord account as in the app and get the same avatar, Closet, Gems, Garden, rooms, friends and chats. What you do in one is there in the other, and both meet in the same places.

One thing to know: **an account is signed in on one device at a time**, as in the original game. Signing in here signs you out there, and the other device says so.

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## How it fits together

```
 browser (PC, Mac, phone, tablet)                patched app (Android / iOS)
      │ HTTPS and WebSocket                                 │
      ▼                                                     │
┌────────────────────────────────────────┐                  │
│ strawberry                             │                  │
│   the web client                       │                  │
│   game API and files ──── HTTPS ───────┼──┐               │
│   chat and pushes ─────── TCP ─────────┼──┤               │
│   live places ─────────── TCP ─────────┼──┤               │
└────────────────────────────────────────┘  ▼               ▼
                              ┌──────────────────────────────────────┐
                              │ cherry: accounts · economy · database │
                              └──────────────────────────────────────┘
```

| Path | What it is |
| --- | --- |
| `/` | The web client (`web/dist`). |
| `/api/…`, `/auth/v1/discord/callback` | Strawberry's own: sign-in, health, hearts, profile pictures, item names. |
| `/v4/…`, `/notice/…`, `/arts_…` and the other game paths | Passed on to Cherry's HTTPS listener. |
| `/ws/session` | Cherry's session listener: chat, pushes and presence. |
| `/ws/gateway` | Cherry's gateway listener: Garden, Room Party, Squares, Circle, Treasure World. |
| `/ui_assets/…`, `/avatar_data/…`, `/sound_assets/…` | The host's own asset folders. What `/ui_assets/` lacks comes from Cherry. |

The browser holds one cookie and nothing else. The game's session key and login tokens stay inside Strawberry, which adds them to each request.

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## Getting started

### Prerequisites

- **Go 1.27 or newer** (the version in `go.mod`).
- **Node.js 20 or newer** with npm, to build the web client. The server that runs Strawberry does not need it.
- **A Cherry server** you run or may connect to.
- To see more than the menus: your own assets ([Assets](#assets)).
- For [the gate](#2-run-the-gate): PowerShell 7, and a C compiler for `go test -race`.

### 1. Build

```sh
git clone https://github.com/festivities/Strawberry.git
cd Strawberry
npm --prefix web ci
npm --prefix web run build                       # writes web/dist
go build -o strawberry ./cmd/strawberry          # strawberry.exe on Windows
./strawberry -h                                  # every setting, its flag, environment name and default
```

Cross-compiling works without a C toolchain:

```sh
CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -o strawberry ./cmd/strawberry
```

### 2. Run the gate

Every commit passes these checks: repository hygiene, Go formatting, vet, race tests and a static Linux build, then the web client's type check, tests and bundle.

```sh
pwsh -NoProfile -File scripts/gate.ps1
```

### 3. Try it on your own computer

Start Cherry's [local sandbox](https://github.com/festivities/Cherry#3-try-a-local-sandbox-no-client-no-assets) first, then, in Strawberry's folder:

```sh
./strawberry \
  -upstream-https https://127.0.0.1:18443 -upstream-insecure-tls \
  -upstream-session 127.0.0.1:20123 -upstream-gateway 127.0.0.1:20000
```

Open `http://127.0.0.1:8080`, choose any test account name and press START. In the sandbox (`dev-fake`) every name is an account of its own, so two browsers with two names can meet.

The sandbox has no art, so most pictures are missing and the shops are empty. With the folders from [Assets](#assets) you see at least the start screen, the tutorial and moving avatars; the rest needs a Cherry server with its asset bucket.

> [!WARNING]
> `-upstream-insecure-tls` is for a sandbox with a self-signed certificate only. Never use it with a server you reach over a network.

### 4. A public site

1. **HTTPS in front.** Strawberry itself speaks plain HTTP on `listen`, which should stay a loopback address. Put a reverse proxy or a Cloudflare Tunnel before it that passes everything on, WebSockets included, and sets `X-Forwarded-Proto: https`.
2. **Visitors' addresses.** Behind Cloudflare set `server.trust-cloudflare`, so that limits count each visitor and not the proxy. `CF-Connecting-IP` is only accepted from trusted proxies — loopback and Cloudflare's published ranges by default, and ignored from any other peer. Another reverse proxy on the same host can set `CF-Connecting-IP` (overwriting whatever the visitor sent); if your proxy connects from another host or network, list its address or CIDR in `server.trusted-proxies`.
3. **Discord sign-in.** Players sign in through the Discord application your Cherry server already has:
   - add `https://<your site>/auth/v1/discord/callback` to the application's redirects, and keep Cherry's own,
   - set Cherry's `auth.discord.redirect` to that address and restart Cherry,
   - set `upstream.public-https` to Cherry's address as players' browsers reach it.

   New sign-ins of the app pass through your site too from then on and are handed to Cherry unchanged. To undo it, put Cherry's old redirect back.
4. **Keep players signed in** over a restart with `sessions.file`.
5. **Shared links.** Set Cherry's `links.web-url` to `https://<your site>`: Share Diary and Share Your Room then make links to `/?diary=<avatar id>` and `/?room=<avatar id>`, which open that Diary or room here after signing in.

<details>
<summary>An example <code>strawberry.json</code> for one host with Cherry (every value is a placeholder)</summary>

```json
{
  "listen": "127.0.0.1:8080",
  "brand.name": "LINE PLAY",
  "web.dir": "/opt/strawberry/web",
  "upstream.https": "https://cherry.example.org",
  "upstream.public-https": "https://cherry.example.org",
  "upstream.session": "127.0.0.1:10123",
  "upstream.gateway": "127.0.0.1:10000",
  "assets.avatar-data-dir": "/opt/strawberry/assets/avatar-data",
  "assets.ui-assets-dir": "/opt/strawberry/assets/ui",
  "sessions.file": "/var/lib/strawberry/sessions.json",
  "server.trust-cloudflare": true
}
```

On one host, let `cherry.example.org` point to `127.0.0.1` in the hosts file. Cherry counts connections and requests per address; over loopback Strawberry spreads its visitors over many local addresses, so Cherry's limits need no change. Over a network all of them arrive from one address, and Cherry's `limits.*` must allow for that.

</details>

<details>
<summary>A minimal systemd unit</summary>

```ini
[Unit]
Description=Strawberry (LINE PLAY in the browser)
Wants=network-online.target
After=network-online.target

[Service]
User=strawberry
ExecStart=/opt/strawberry/strawberry -config /opt/strawberry/strawberry.json
Restart=on-failure
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
StateDirectory=strawberry
StateDirectoryMode=0700

[Install]
WantedBy=multi-user.target
```

</details>

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## Configuration

Every setting has a file key, a flag and an environment variable. When a setting is given more than once, the first source in this list wins:

1. command-line flag: `-brand-name "LINE PLAY"`
2. environment variable: `STRAWBERRY_BRAND_NAME`
3. JSON file given with `-config` or `STRAWBERRY_CONFIG`: `{"brand.name": "LINE PLAY"}`
4. built-in default

[strawberry.example.json](strawberry.example.json) lists every key, and `strawberry -h` explains them.

| Keys | What they control |
| --- | --- |
| `listen` | The address of the web server. Default `127.0.0.1:8080`. |
| `brand.name` | The name players see, in the title, on the start screen and in link previews. |
| `web.dir` | The built web client. Default `web/dist`. |
| `upstream.https`, `upstream.session`, `upstream.gateway` | Cherry's three listeners. `upstream.https` is required. |
| `upstream.public-https` | Cherry's address for players' browsers. It turns on Discord sign-in for a public site; without it, only this computer can sign in. |
| `upstream.insecure-tls` | Accept a self-signed certificate. For a local sandbox only. |
| `cdn.host` | An HTTPS host that serves Cherry's unchanging files directly to the browser. Optional. |
| `assets.avatar-data-dir`, `assets.ui-assets-dir`, `assets.sound-dir` | Your asset folders ([Assets](#assets)). |
| `sessions.file` | Keeps players signed in over a restart. Each entry is encrypted with a key that only that player's browser has. |
| `auth.loopback-port` | The port of the local sign-in callback. Default: any free one. |
| `server.trust-cloudflare` | Take the visitor's address from `CF-Connecting-IP` when the peer is in `server.trusted-proxies`. |
| `server.trusted-proxies` | Comma-separated proxy IPs or CIDRs allowed to set `CF-Connecting-IP` when `server.trust-cloudflare` is on. Empty = loopback plus Cloudflare's published ranges. |
| `limits.*` | WebSockets, API requests, files and socket frames for each visitor's address. |

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## Assets

Almost everything comes from the Cherry server: items, maps, interface pictures, layouts and sounds. Two things were built into the app itself, so no server has them, and whoever hosts Strawberry takes them from their own copy of the Android client (10.1.0.0). An APK is a zip file; unpack it and copy:

| From the APK | To |
| --- | --- |
| `assets/avatar_data/ani`, `assets/avatar_data/body` | `<avatar-data>/ani`, `<avatar-data>/body` |
| the contents of `assets/UIResource`, then of `assets/en/UIResource` | `<ui>/` |
| `assets/animation` | `<ui>/animation` |

```sh
unzip -q client.apk -d apk
mkdir -p avatar-data ui
cp -r apk/assets/avatar_data/ani apk/assets/avatar_data/body avatar-data/
cp -r apk/assets/UIResource/. apk/assets/en/UIResource/. apk/assets/animation ui/
```

Then point `assets.avatar-data-dir` and `assets.ui-assets-dir` at the two folders. Together they are about 12 MB.

- **Link previews:** a picture named `preview.jpg` in the UI folder is what chat apps show for a link to your site. Without it they show one of the app's own.
- **Sounds:** `assets.sound-dir` is only for a Cherry server without the game's sounds.

> [!CAUTION]
> Never commit any of these files. `scripts/check-repo.ps1` refuses pictures, sounds, fonts, layouts and archives of every kind.

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## Operations

- **Updates:** replace the program and `web/dist` together and restart. It takes about a second. Open pages reconnect on their own, and with `sessions.file` nobody has to sign in again. Cherry and the app's players notice nothing.
- **Health check:** `/api/health` answers `{"ok":true}`.
- **Size:** all drawing happens in the browser. In our load test 150 players walking around in Squares took at most 92 MB of memory and about an eighth of one processor core.
- **Player limit:** Cherry's `limits.max-players` counts app and browser players together.
- **In Cherry's log** a browser player's requests carry `User-Agent: Strawberry/<build> (<device>)` and `X-Strawberry: aid=<player> ip=<address>`. That is a help for debugging, not proof: anyone who reaches Cherry directly can send the same.
- **Security:** a sign-in can only be finished in the browser that began it. The player a request acts for is taken from the session and never from the page, and WebSockets from other sites are refused. Keep `sessions.file` where only the service user can read it.

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## Browser support

A current browser is enough. There is nothing to install and no large first download: each scene loads what it needs and keeps it on the device.

| Browser | Status |
| --- | --- |
| Chrome on Windows | Used for every test. |
| Safari on iPhone | Played on a real one. |
| Edge, Firefox, Android, iPad, Mac | Built for, less tested. Please [tell us](https://github.com/festivities/Strawberry/issues) what breaks. |

Phones in portrait get the app's own layout; tablets and computers get a wider one with a bar at the bottom.

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## Repository layout

| Path | What it is |
| --- | --- |
| `cmd/strawberry` | The program: configuration, web server, shutdown. |
| `internal/config` | Settings from flags, environment and file. |
| `internal/bridge` | Sign-in, sessions, the way to Cherry (HTTPS and both sockets), limits, profile pictures. |
| `web/src/avatar` | Avatars: skeletons, animations, item files, dyes, effects. |
| `web/src/world` | Places: maps, depth, walking, furniture, pets, Garden, room and Square. |
| `web/src/net` | The game's API and socket protocols. |
| `web/src/ui` | Screens and windows. |
| `web/src/audio` | Music and sounds. |
| `scripts/` | `gate.ps1` (all checks) and `check-repo.ps1` (keeps assets and secrets out). |
| `.agents/` | Detailed engineering notes: rules, feature status, protocol and client reference. |

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## Known gaps

- **Riding Pet Race** is built but has no way in yet; its place in the original is still being looked for.
- **Stickers** in Lounge Chat and Circles show as the word "Sticker", since the originals were not found.
- **Square parades and fireworks:** their music is not played.
- **The souvenir photo** after a Boss Raid is missing.
- **English only.** Other languages show where the server sends them.
- **Paid features** of the original (Charge, VIP, season passes) are left out on purpose.

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## Troubleshooting

- **It does not start** — read the one-line message. Most often `upstream.https` is missing, or another program already uses the port: choose another one with `-listen 127.0.0.1:8090`.
- **"Cannot connect to server. Please check your network."** — Strawberry cannot reach Cherry. Check `upstream.https` and Cherry's certificate. If only chat or the live places do not connect, check `upstream.session` and `upstream.gateway`.
- **Avatars are missing** — `assets.avatar-data-dir` does not point at the folder that holds `ani` and `body`.
- **Pictures are missing** — Cherry's asset bucket lacks those files, or `assets.ui-assets-dir` is not set.
- **Discord returns to a dead `127.0.0.1` page** — the sign-in ended in another browser than it began in, for example the one inside the Discord app. Open the site in your normal browser and sign in there. If it happens to everyone, `upstream.public-https` is not set.
- **"This account was signed in on another device"** — an account is signed in on one device at a time, app and browser counted together.
- **Everybody hits the limits at once** — all visitors seem to come from one address. Set `server.trust-cloudflare` and see [A public site](#4-a-public-site).
- **No sound** — browsers stay silent until the first tap.

For anything else, join [our Discord server](https://discord.gg/E9NNwhJmqN) and ask in the support channel.

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## Reporting issues

Report bugs on the [GitHub issue tracker](https://github.com/festivities/Strawberry/issues). Search existing issues first to avoid duplicates.

Please include what you did, what you expected and what happened, your device and browser, a screenshot if it is something you see, and whether the app does it differently: where the two differ, the app is right. **Never attach** cookies, tokens, raw logs, game assets or your server's private details.

Problems that the app has too belong to [Cherry](https://github.com/festivities/Cherry/issues) (the server) or [Raspberry](https://github.com/festivities/Raspberry/issues) (patching and installing).

> [!CAUTION]
> Security issues: please don't post the details in a public issue. Write to a maintainer privately on [our Discord server](https://discord.gg/E9NNwhJmqN).

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## Contributing

Pull requests are welcome. Before opening one:

1. Run [the gate](#2-run-the-gate).
2. Follow the original. Behaviour, numbers and wording come from the final client, written down with their source in [.agents/REFERENCE.md](.agents/REFERENCE.md); do not guess where it can be looked up. Write your own code: no decompiler output.
3. Leave the server alone. Strawberry adapts to Cherry and to the app, never the other way round ([.agents/CONTRACT.md](.agents/CONTRACT.md)).
4. Keep the dependencies as they are. Discuss any new module or package first.
5. Keep code and docs endpoint-agnostic. **Never commit** a real host name, port, address or secret, and never commit game assets, client binaries, databases or logs. The repository is public.

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## Documentation

- [.agents/AGENTS.md](.agents/AGENTS.md) — rules and architecture
- [.agents/PLAN.md](.agents/PLAN.md) — feature status, open work and decisions
- [.agents/REFERENCE.md](.agents/REFERENCE.md) — what is known about the original client, by subject
- [.agents/CONTRACT.md](.agents/CONTRACT.md) — what Strawberry owes Cherry and the patched app
- [.agents/HISTORY.md](.agents/HISTORY.md) — dated evidence and earlier notes

## License and legal

Distributed under the **GNU General Public License v3.0**; see [LICENSE](LICENSE). The web client is sent to every visitor's browser, so if you run a modified one, offer your players its source code.

Strawberry is an independent, non-commercial fan project for game preservation and interoperability. It is **not affiliated with, endorsed by, or sponsored by** LINE Corporation (now LY Corporation), NAVER Corporation, or any of their affiliates. LINE, LINE PLAY and related names and logos are trademarks of their owners. Other names that appear in game content belong to their respective owners.

This repository contains only original code. It does not distribute LINE's client, binaries, APKs or game assets. Operators must provide their own copies and are responsible for complying with the laws that apply to them.

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## Acknowledgments

- The players who donated device backups of their game files, and those who reported what looked wrong in the browser.
- [Cherry](https://github.com/festivities/Cherry), the server, and [Raspberry](https://github.com/festivities/Raspberry), the patcher of the app.
- [`coder/websocket`](https://github.com/coder/websocket), [`wasm-audio-decoders`](https://github.com/eshaz/wasm-audio-decoders), [Fontsource](https://fontsource.org) and [Roboto](https://fonts.google.com/specimen/Roboto).
- [Best-README-Template](https://github.com/othneildrew/Best-README-Template), which this layout follows.

<p align="right">(<a href="#readme-top">back to top</a>)</p>

<!-- MARKDOWN LINKS & IMAGES -->
[discord-shield]: https://img.shields.io/discord/894925535870865498?style=for-the-badge&logo=discord&logoColor=white&label=Discord&color=5865F2
[discord-url]: https://discord.gg/E9NNwhJmqN
[license-shield]: https://img.shields.io/github/license/festivities/Strawberry?style=for-the-badge
[license-url]: https://github.com/festivities/Strawberry/blob/main/LICENSE
[commit-shield]: https://img.shields.io/github/last-commit/festivities/Strawberry?style=for-the-badge
[commit-url]: https://github.com/festivities/Strawberry/commits/main
[issues-shield]: https://img.shields.io/github/issues/festivities/Strawberry?style=for-the-badge
[issues-url]: https://github.com/festivities/Strawberry/issues
[stars-shield]: https://img.shields.io/github/stars/festivities/Strawberry?style=for-the-badge
[stars-url]: https://github.com/festivities/Strawberry/stargazers
