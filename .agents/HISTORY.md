# Strawberry — History (HISTORY.md)

Dated evidence, superseded snapshots, and archived handoff pairs (verbatim; never overrides `AGENTS.md`, `PLAN.md`, `CONTRACT.md`, or `REFERENCE.md`).

---

## 2026-12-27 — Initial Project Bootstrap

- Evaluated feasibility of turning `LINE+PLAY+-+Our+Avatar+World_10.1.0.0_APKPure.apk` directly into a browser client:
  - Verified `[S]` read-only that the APK has zero game web assets (only `res/raw/omsdk_v_1_0.js`), is a compiled Cocos2d-x 2.2.5 C++ native app (`lib/arm64-v8a/libgame.so` 62.7 MB, `.text` 28.0 MB), and has 121,430 unstripped `.dynsym` functions covering 93.3% of `.text` (with `.symtab` and DWARF stripped).
  - Rejected automated binary-to-WASM lifting and full C++ recompilation of all 51,523 `Na*`/`Av*` functions due to missing DWARF struct layouts, 32/64-bit ABI mismatch, blocking `libcurl`/OpenSSL/POSIX-thread/JNI/AirArmor coupling, and clean-room repo hygiene.
  - Selected **clean-room browser client ("Strawberry") + thin Go bridge** architecture using `ida-mcp` (on temp copies of Cherry's `.i64`), `jadx-mcp`, and Cherry's existing `internal/thumbs/` + `internal/lpn/` implementations as exact references for 1:1 reconstruction wherever possible.
- Confirmed `[S]` read-only in Cherry (`D:\Dev\projects\Cherry\internal\auth\auth.go` and `internal/config/config.go`):
  - Cherry's `validReturn` strictly allows `raspberry://auth` and `http://127.0.0.1:<1024..65535>/raspberry/cb` (so Strawberry's Go bridge can authenticate against an isolated `dev-fake` Cherry instance via local loopback with zero Cherry changes; public `discord` browser callback is deferred to Phase 6).
  - Cherry identity-mode defaults include `limits.conns-per-address=256`, `limits.api-rate=30/s`, `limits.frame-rate=100/s`, and `CF-Connecting-IP` trust only from Cloudflare edge CIDRs.
- Initialized `.gitignore`, `.opencode/.gitignore`, root `AGENTS.md` / `CLAUDE.md`, and `.agents/{AGENTS,PLAN,CONTRACT,REFERENCE,HISTORY,MASTERPROMPT}.md` in `D:\Dev\projects\Strawberry`.
- Updated target deployment profile to co-located Linux `x86_64` (`Ubuntu 24.04 LTS`, `GOOS=linux GOARCH=amd64`, 6 vCPU / 16 GiB RAM / 200 GB disk class) alongside Cherry — keeping all actual IPs/hostnames strictly out of tracked files.
- Verified `D:\Dev\projects\Cherry` and `D:\Dev\projects\Raspberry` remained strictly untouched (read-only).

---

## Archived Handoff Pair — 2026-12-27 (Bootstrap)

### HANDOFF INITIATED — 2026-12-27 (Bootstrap: Initial Context & Masterprompt Ready)

**Resume here.**
1. Read `.agents/{AGENTS,PLAN,CONTRACT,REFERENCE}.md` completely.
2. Verify repo state: `git status --short --branch`, `git log -1`, `git check-ignore -v .opencode/line-play-artifacts`.
3. Confirm `D:\Dev\projects\Cherry` and `D:\Dev\projects\Raspberry` are untouched and strictly read-only.
4. Append **HANDOFF ACCEPTED** below and begin **Phase 0**.

**State:**
- Repository: `D:\Dev\projects\Strawberry` (GPLv3, initial commit `5753f81`).
- Untracked context/config files created in this bootstrap: `.gitignore`, `.opencode/.gitignore`, `AGENTS.md`, `CLAUDE.md`, `.agents/{AGENTS,PLAN,CONTRACT,REFERENCE,HISTORY,MASTERPROMPT}.md`. Not yet committed — review and commit once verified (or right after adding `scripts/check-repo`).
- Read-only artifacts present in `.opencode/line-play-artifacts/`: Android APK (`10.1.0.0`, 63,962,807 B) and decrypted iOS IPA (`10.1.0`, 27,000,608 B).
- No subagent, background task, IDA database lease, or emulator task is active.

**Next steps (Phase 0):**
1. Confirm toolchain availability (`go`, `node`/`npm`/`pnpm`, MCP servers `ida-mcp`, `jadx-mcp`, `charlotte`) and ask the user before installing any missing global tool or adding non-stdlib dependencies.
2. Create `scripts/check-repo.ps1` + `scripts/gate.ps1` so forbidden binary/asset/secret files can never enter Git.
3. Spin up an isolated local Cherry test peer (built outside Cherry's repo into `%TEMP%\opencode\strawberry\cherry-lab\`, running `-auth-mode dev-fake` on Strawberry's own loopback ports, DNS off, throwaway data/cache) and verify `GET /cherry/v1/info`.
4. Scaffold `cmd/strawberry` (Go WebSocket + REST bridge) and `web/` (TypeScript + Vite + WebGL2/Canvas2D responsive SPA shell), proving clean `dev-fake` sign-in → `createSession` → `charlotte` desktop + mobile screenshot smoke test.

### HANDOFF ACCEPTED — 2026-12-27

- **Context read:** `.agents/{AGENTS,PLAN,CONTRACT,REFERENCE,HISTORY,MASTERPROMPT}.md`, `.gitignore`, `.opencode/.gitignore`, and read-only `D:\Dev\projects\Cherry\.agents\CONTRACT.md` & `go.mod`.
- **Git & repo hygiene verified:** `main...origin/main` at `5753f81 Initial commit`; untracked bootstrap files (`.agents/`, `.gitignore`, `AGENTS.md`, `CLAUDE.md`) present; `.opencode/line-play-artifacts` confirmed ignored by `.gitignore:12:.opencode/`.
- **Sister repos & archives verified read-only:** `D:\Dev\projects\Cherry`, `D:\Dev\projects\Raspberry`, and `%TEMP%\opencode\cherry\libgame.so.i64` present and untouched.
- **Toolchain & MCP check:**
  - `go 1.27.1` (`windows/amd64`), `node v24.16.0`, `npm 11.13.0` installed (`pnpm` not installed — `npm` is sufficient).
  - `ida-mcp`: **reachable** (`list_databases` responded cleanly; headless `idalib` ready for temp `.i64` copies).
  - `jadx-mcp`: **reachable** (`get_cache_stats` responded cleanly with 29,798 cached classes).
  - `charlotte`: **timed out** after 3m0s on `charlotte_tabs` (reported to user).
- **Status:** Ready to execute **Phase 0** pending dependency confirmation (`github.com/coder/websocket` on Go side; `vite` + `typescript` + `vitest` on `web/` side, zero heavy JS UI/render framework or user's preference).
