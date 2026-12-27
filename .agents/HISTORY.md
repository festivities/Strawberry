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
