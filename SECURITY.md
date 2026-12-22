# Security Policy — PoE2 Nexus

## Supported Versions

Only the latest release on [`Egoshix13/poe2-nexus`](https://github.com/Egoshix13/poe2-nexus/releases/latest) receives security updates.

## Security Architecture & Controls

1. **Zero Game-Process Tampering (GGG Third-Party Policy)**
   - Read-only consumption of GGG's documented public APIs (`web.poecdn.com/api/endgame-castles`, `web.poecdn.com/api/currency-exchange/poe2`, OAuth 2.1) and of the trade website's own endpoints (`pathofexile.com/api/trade2/*`, not part of GGG's documented developer API), plus official PoE2 Steam announcements (`api.steampowered.com`, `appid=2694490`), official GGG skilltree export (`raw.githubusercontent.com/grindinggear/poe2-skilltree-export`), and GitHub Releases (`api.github.com` / `github.com/Egoshix13/poe2-nexus/releases`).
   - Zero memory reading, zero DLL injection, zero game-file tampering, zero automated gameplay macros.
   - `Ctrl+E` reads the hovered item strictly via one standard OS clipboard copy (`Ctrl+Alt+C`) per key press, only when the Path of Exile 2 window is active, then restores the user's previous clipboard.
2. **Tauri v2 Least-Privilege Capabilities & Strict CSP**
   - Separate least-privilege capability profiles per window plus Rust per-window IPC enforcement: `main-window` (`capabilities/default.json`, interactive Command Center), `overlay-window` (`capabilities/overlay.json`, floating overlay drag + listen only; non-`main` windows enforce stored `poe2_fs` paths and cannot invoke `compare_items_batch_with_pob2`), `hud-window` (drag + position + session read/reset), `toast-window` (read-only event listener — `allow-listen`/`allow-unlisten` only), `pricecheck-window` (cursor popup + Trade2/clipboard/URL only).
   - Unused shell-execution plugins (`tauri-plugin-shell`) are excluded completely.
   - Strict CSP in production (`connect-src 'self' ipc: http://ipc.localhost; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`), routing all external HTTP traffic through the hardened Rust backend.
3. **Rust Backend Network & Storage Hardening**
   - SSRF protection on user-configurable `workerUrl`: HTTPS required on remote hosts (`http://localhost` / `http://127.0.0.1` permitted for local dev only), credentials/query/fragment rejected, private/link-local/cloud-metadata IPs blocked, automatic HTTP redirects disabled (`redirect::Policy::none()`).
   - Strict allowlist validation on league names, `Metadata/Items/...` IDs, and GitHub Release URLs (`https://github.com/Egoshix13/poe2-nexus/releases/...`).
   - Streaming HTTP response size caps (`2 MB` Castles, `12 MB` Alva hourly digest, `4 MB` Worker JSON, `2 MB` Steam News, `14 MB` skilltree, `256 KB` release check, `64 KB` `SHA256SUMS.txt`, `45 MB` SHA-256-verified installer download) preventing memory exhaustion.
   - SHA-256 verified auto-updater (`updater.rs`): semver downgrade guard, server-side release asset re-resolution, CSPRNG temp directory + `create_new`, single-flight lock, error cleanup, absolute PowerShell path, and pre-launch SHA-256 re-verification.
   - Parameterized SQLite queries exclusively + row retention caps and payload byte limits.
   - Global hotkey modifier enforcement preventing bare gameplay keys from being hijacked.
4. **Cloudflare Worker Hardening**
   - Explicit league, `itemId`, `hours`, and HTTP method validation (`400` / `405`).
   - Defense-in-depth HTTP security headers (`nosniff`, `DENY`, `no-referrer`, `CSP`, `HSTS`).
   - Cloudflare Edge Cache API (`caches.default`) with `s-maxage` + `stale-while-revalidate` and per-route allowlisted canonical query keys to absorb public traffic spikes safely.
   - Timing-safe SHA-256 Bearer auth for optional `/api/admin/sync` (disabled by default; minimum 24-character token enforced).
   - Strictly validated secret-only Discord webhooks (`allowed_mentions: { parse: [] }`), never stored in source control.
5. **Local Integrations & OAuth 2.1 PKCE Hardening**
   - **Confined Local File I/O (`poe2_fs.rs`):** `.build` and `.filter` filenames are strictly single-segment allowlisted (`[A-Za-z0-9 _\-().]`), canonicalized to stay inside `BuildPlanner/` or the PoE2 Documents root, size-capped (`512 KB` / `4 MB`), written atomically, with automatic `.nexus-backups/` snapshots before overwriting filters.
   - **Read-Only `Client.txt` Tailing:** Strictly read-only, bounded to the last `768 KB`, exact filename verified (`Client.txt`).
   - **Allowlisted Browser Launch (`trade2.rs`):** Win32 `ShellExecuteW` accepts exclusively `https://` URLs on official GGG (`pathofexile.com`, `pathofexile2.com`), PoE2 reference tools (`poe2db.tw`, `poe2wiki.net`, `craftofexile.com`, `maxroll.gg`, `mobalytics.gg`, `poe-vault.com`, `www.poe-vault.com`, `poe.ninja`), official Steam announcements (`steamcommunity.com`, `store.steampowered.com`), official Discord invite (`discord.gg/SF8yBt2559`), official Ko-fi (`ko-fi.com/egoshix`), and official GitHub paths (`/grindinggear/`, `/Egoshix13/poe2-nexus`, `/sponsors/Egoshix13`).
   - **OAuth 2.1 PKCE + Windows DPAPI (`oauth.rs`):** OS CSPRNG (`getrandom`) `code_verifier` & `state`, RFC 7636 `S256` challenge, loopback-only `127.0.0.1` callback with 180s timeout and constant-time state verification, tokens encrypted at rest via **Windows DPAPI (`CryptProtectData`)**.

## Reporting a Vulnerability

Please report security issues privately using either:
- **GitHub Security Advisories:** <https://github.com/Egoshix13/poe2-nexus/security/advisories/new>
- **Direct Contact Email:** `egoshix30@gmail.com`

Please do **not** open a public GitHub issue with exploit details before we have had a chance to investigate and patch it.
