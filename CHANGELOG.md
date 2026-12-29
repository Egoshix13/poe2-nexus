# Changelog

All notable changes to **PoE2 Nexus** are documented in this file.

## [1.9.0] — 2026-12-29 — GGG PoE2 1.0.0 Schema Parity, 1-Click PoB2 → `.build` Export, Alva Craft Lab, Multi-Session Archive, Mini-HUD v2 & Node 24 CI

### Added
- **1-Click `PoB2 → .build` Official In-Game Build Planner Converter (`pob2.rs`, `build-planner.ts`, `Pob2AuditPanel.tsx`):**
  - Added bounded, XXE-safe XML extraction in `pob2.rs` for active `<Tree>/<Spec>` passives (including `<WeaponSet1|2>` weapon sets) and active `<Skills>/<SkillSet>/<Skill>/<Gem>` skill + support groups directly from PoB2 `.xml` builds.
  - Added `convertPob2DetailToNativeBuild` & `validateNativeBuild` in `@poe2-nexus/shared` (sanitizing PoE2 ascendancies, verifying passive node IDs against the official skill tree, mapping skills & gear notes) plus a 1-click **Export `.build`** button in `Pob2AuditPanel.tsx` writing straight into PoE2's `BuildPlanner/` directory.
- **Alva Craft Lab & Live "Craft vs Buy" Calculator (`craftLabStore.ts`, `CraftLabPanel.tsx`, `AlvaView.tsx`):**
  - Added a 4th **Craft Lab / Labo Craft** sub-tab inside Alva with 6 curated PoE2 `1.0.1` crafting presets (15 verified catalog metadata IDs: Fracturing, Omens of Whittling / Greater / Sinistral / Dextral Exaltation, Perfect Jeweller's, Corruption), persistent custom user recipes (max 20, cross-window synced), live cost per try & expected total (`× N` attempts) in Divine/Exalted/Chaos, step cost-share bars, 1-click jump to Alva Market inspector, and an instant **Craft vs Buy on Trade2** verdict with Divine/% savings and break-even tries.
- **Multi-Session Farming Archive & Strategy Comparator (`sessionArchiveStore.ts`, `SessionTrackerView.tsx`):**
  - Automatically archives active farming sessions before reset (plus manual 1-click **Archive**), supports strategy tags (`General`, `Breach`, `Delirium`, `Ritual`, `Expedition`, `Boss Rush`, `Citadel`), and adds a collapsible **Session Archive** panel with cumulative KPIs (`Total Div`, `Avg Div/h`, `Maps`, `Best Div/h`), clickable per-strategy `Div/h` comparison pills, inline strategy editing, and 2-click clear confirmation.
- **Mini-HUD v2 (`HudWindow.tsx`, `overlay.rs`):**
  - Added rolling 5-map clear-time trend pill, unobtrusive 1-click **`+1D`** quick-drop button (`addSessionLootDrop`), and an ephemeral Sniper/Alva alert banner delivered via targeted `emit_to("hud", "nexus://toast", ...)`.

### Changed & Fixed
- **GGG PoE2 `1.0.0` API schema parity (`trade2.rs`, `oauth.rs`, `price-check.ts`, `build-audit.ts`):**
  - Upgraded Trade2 listing mod parsing to read `veiledMods` (both GGG `1.0.0` `{ description, domain, flags }` objects and legacy string arrays), detect `forgemarked` items and `forgemark`/`forgemarked`/`veiled`/`breach` mod flags, and read `frameTypeId` with fallback to deprecated `frameType` across Trade2 & OAuth stash/character parsers (138 automated tests passing).
- **CI/CD Node.js 24 upgrade & Web/README parity (`.github/workflows/{ci,release}.yml`, `apps/web/`, `README*.md`):**
  - Upgraded all 5 JavaScript GitHub Actions (`checkout`, `setup-node`, `upload-artifact`, `download-artifact`, `action-gh-release`) to verified 40-char Node 24 commit SHAs, eliminating Node.js 20 deprecation warnings while preserving all CI security invariants; refreshed EN/FR landing page & README highlights.

## [1.8.0] — 2026-12-28 — Price Check v2, PoE2 1.0.1 Catalog, Upgrade Sniper Thresholds & PoB2 Progression, Alva Craft Watchlist & Session Card v2

### Added
- **Price Check v2 & Side-by-Side Item Comparator (`usePriceCheckEngine.ts`, `ItemCompareModal.tsx`, `PriceCheckView.tsx`, `PriceCheckPopup.tsx`, `ModFilterMatrix.tsx`):**
  - **PoB2-weighted smart mod auto-select:** Automatically pre-checks the 3–4 highest-impact affixes for your active PoB2 build on rare items instead of all-or-nothing selection.
  - **Listing efficiency badges (`+X% DPS/Div`):** Displays direct DPS/EHP gain per Divine right on Trade2 listings.
  - **Filterable 40-item history & 2-item Comparator (`ItemCompareModal.tsx`):** Search/filter recent price checks and compare any two items side by side with PoB2 delta highlights.
  - **Taller in-game popup (`480×780`):** Expanded vertical height for cleaner visibility of Trade2 mods, listings, and PoB2 delta without crowding.
- **Upgrade Sniper Thresholds & PoB2 Progression Tracker (`sniperStore.ts`, `useUpgradeSniperMonitor.ts`, `pob2ProgressStore.ts`, `BuildProgressCard.tsx`, `Pob2AuditPanel.tsx`):**
  - Persistent Sniper alert thresholds (`DPS ≥ %`, `EHP ≥ %`, `≤ D` max price), optional Web Audio chime, gain/Divine toast callouts, and 1-click **`Test PoB2`** local equip on candidate cards.
  - Per-build persistent **PoB2 Progression Tracker** (`BuildProgressCard.tsx`, max 30 snapshots/build with 10-min auto-dedupe + manual `+ Snapshot`), dual-series SVG sparkline (DPS & EHP), delta badges since snapshot #1, and row management.
- **Alva Craft Watchlist & Smart Price Alerts (`alvaWatchlistStore.ts`, `AlvaView.tsx`):**
  - Persistent **Craft Watchlist** pre-seeded with PoE2 `1.0.1` crafting staples (Divine, Exalted, Chaos, Annul, Fracturing, Perfect Jeweller's, Omens of Whittling / Greater / Sinistral / Dextral Exaltation), 1-click `★` pinning from rows or inspector, `★ Craft` table filter, and unified **Craft Costs / 24h Movers** strip.
  - 1-click **`-10%` / `-5%` / `+5%` / `+10%`** price alert presets with live % delta vs market price, immediate-trigger warning, row alert-bell badges, and collapsible league-wide active alerts drawer.
- **Session Share Card v2 & Discord Markdown Recap (`shareCards.ts`, `SessionTrackerView.tsx`):**
  - Upgraded `1200×630` Discord PNG card with visual **Combat vs Hideout % bar**, labeled dashed average line (`Moy`/`Avg`), rolling 5-map trend badge, color legend, **Sales / Drops / Dump Tab** breakdown chips, and `SALE` / `DUMP` / `DROP` tags.
  - Added 1-click **Preview Modal (`Eye`)** with PNG preview, **Copy PNG**, **Download PNG**, and **Copy Discord Text (Markdown)** (`buildSessionDiscordSummary`).

### Changed & Fixed
- **PoE2 Patch `1.0.1` item catalog sync (`packages/shared/src/data/items-catalog.json`):** Updated to `1,717` entries (`705/705` active Alva Currency Exchange items named, `616/705` icons + FR names).
- **Waystone & Trade2 mod clarity (`price-check.ts`, `ModFilterMatrix.tsx`):** Filtered Waystone header properties (`Monster Level`, `Revives Available`, `Item Rarity`, `Pack Size`, `Monster Rarity`) out of `parsed.mods` and collapsed unmapped non-filterable Trade2 lines by default so real explicit mods stay visible without scrolling.
- **Live Alva valuation for all Session currencies (`SessionTrackerView.tsx`):** Passed live `alvaOverview` into `computeSessionProfitSummary` so Annul, Vaal, Mirror, Chance, Alchemy, and Regal entries use live Alva Exchange rates instead of static fallbacks.

## [1.7.1] — 2026-12-22 — Full-Stack Audit, Tailwind v4 & WebView2 Fixes, PoB2 Job Object, Unified Price Check & 6-Locale Parity

### Fixed
- **Tailwind v4 CSS cascade (`apps/desktop/src/styles.css`):** Wrapped all `.nx-*` component classes in `@layer components` so utility classes (`border-loss`, `hover:border-accent`, `text-gain-hi`, etc.) are never overridden; removed legacy `.nx-btn-gold` alias and all non-canvas hardcoded hex/`rgba` colors.
- **Background CPU/GPU burn in WebView2 (`useWindowVisible.ts`, `lib.rs`, `WarMapCanvas.tsx`):** Replaced `document.hidden` checks (always `false` in tray/minimized WebView2) with `nexus://overlay-visibility` for `main`, `overlay`, and `hud`, pausing 4 Hz War Map repaints and timers while hidden.
- **PoB2 warm daemon shutdown & crash safety (`pob2.rs`, `lua/pob2_headless.lua`):** Attached Win32 `Pob2JobObject` (`KILL_ON_JOB_CLOSE`) to prevent orphaned LuaJIT children, made `shutdown_pob2_daemon()` strictly non-blocking on app quit/update, added `collectgarbage("collect")` on build switch, raised `MAX_POB2_ITEMS` to `2048`, and restored fallback on corrupt `Settings.xml`.
- **`Client.txt` truncation & UTF-8 splits (`poe2_fs.rs`):** Bounded truncation rewind to `CLIENT_DELTA_MAX_BYTES` (eliminating duplicate map/death/whisper replay) and preserved split multi-byte UTF-8 sequences across chunk boundaries.
- **6-locale engine & numeric parsing (`packages/shared`):** Extracted canonical `normalizeEuNumbers()` (fixing `0,125 → 125` inflation), fixed newline-eating `extractHeaderNum` regex in `build-audit.ts`, fixed multi-orb FR/DE/ES/PT whisper currencies, localized Waystone `Notiz:`/`Nota:`/`Примечание:` notes, `amount: 0` price-fixer false positives, `currency.*` Normal-rarity verdicts, and forwarded `exaltedPerDivine` into `buildWeightedSlotUpgradeQuery`.
- **Cloudflare Worker (`apps/worker`):** Fixed Migration 0004 fast-path `queryAlvaOverview` truncating `hours > 24` to 25 digests (`LIMIT Math.min(169, clampedHours + 1)`), added quiet-period Castles freshness heartbeat so `/api/health` never false-alarms `degraded`, and bumped `compatibility_date` to `2026-12-22`.
- **Landing page (`apps/web`):** Fixed `prefers-reduced-motion` startup race for FR visitors, unified `~5.5 MB` size hydration across H1 and CTA, removed static `innerHTML`, and added immutable `/fonts/*` + SWR `/shots/*` cache rules in `_headers`.

### Changed & Added
- **Unified Price Check engine & cross-window history (`usePriceCheckEngine.ts`, `priceCheckHistory.ts`):** Shared Trade2/PoB2/Verdict/Craft orchestration between `PriceCheckView` and `PriceCheckPopup` (~975 net lines removed), restored `Q20`/`× T2` parity, synced history across windows, and stopped replaying stale `Ctrl+E` captures.
- **Rust async offload & least-privilege hardening (`commands.rs`, `capabilities/`, `oauth.rs`, `trade2.rs`, `skilltree.rs`):** Converted 15 sync FS/XML/filter commands to `async fn` + `spawn_blocking`, added index-only `db::has_cached_alva_hours`, cached `clientLogPath` in `AppState`, replaced three 80 ms polling loops with `tokio::sync::Notify`, split `main-window` and `overlay-window` capabilities, enforced stored `poe2_fs` paths outside `main`, and rejected duplicate hotkey bindings.
- **Multi-predicate `.filter` simulator & MCP v2.1 (`filter-engine.ts`, `packages/mcp`):** Added stacked range condition support (`ItemLevel`, `AreaLevel`, `WaystoneTier`, `GemLevel`, `StackSize`, `Rarity`) + `unmodeledPredicates`, exposed `apiQuery` + `exaltedPerDivine` in MCP tools, tightened schema validation, and added real child-process stdio framing tests (**132/132** automated tests passing).
- **UX, a11y & DX:** `Ctrl+K` Command Palette v2 (Regex presets visible immediately, Sniper pins & recent Price Checks), inline 2-step confirmations for Session/Ledger/HUD Reset, Build Planner dirty-state guard, modal focus traps, keyboard-navigable tables, AZERTY hotkey display, `scripts/verify-web.mjs` full token/SVG/asset gate, `scripts/bump-version.mjs`, and `npm run check`.

## [1.7.0] — 2026-12-22 — New Interface, Upgrade Sniper Repaired & One Copy per `Ctrl+E`

### Fixed
- **Upgrade Sniper — searches were refused when signed out:** GGG's trade API answers "Query is too complex" to any Weighted Sum search sent without a login. The background scan now sends a "at least N of these stats" search that GGG accepts. Links that open the trade website still use the Weighted Sum and need you to be signed in there.
- **Upgrade Sniper — every candidate was dropped:** GGG now returns item mods as objects instead of plain text, so listings reached the comparison without any mods. Both formats are read, including fractured and desecrated mods, which are now listed among the explicit ones.
- **Upgrade Sniper:** Each Auto pin is refreshed every 5 minutes instead of sharing one 5-minute slot.
- **Upgrade Sniper:** Searches now include listings priced in any currency (Exalted, Chaos…), not only Divine. Prices are converted with live rates for the pin's league; when a rate is unknown, no gain per Divine is shown.
- **Price Check:** One `Ctrl+E` press now sends a single `Ctrl+Alt+C` copy. The automatic second `Ctrl+C` attempt was removed to follow GGG's one-action-per-key-press rule.

### Changed
- **New interface:** Every screen is now one click away in a left rail, with labels, instead of being split between the title bar and a "Tools" sub-menu. The title bar keeps the search (`Ctrl+K`), the Divine rate, the overlay and the HUD.
- **War front strip:** A thin bar under the title bar shows the live share of citadels held by each faction. Click it to open the War Map.
- **Colours and type:** Dark petrol base with bone-coloured controls; strong colours are kept for game data (gains, losses, factions, rarity). Fira Sans Condensed for the interface, Grenze for titles, JetBrains Mono for regex and code only. Small text is larger (11 px minimum) and all windows, share cards and canvases follow the same palette.
- README, website, SECURITY.md and in-app texts no longer describe the trade website endpoints as an official GGG API, and the non-affiliation notice is now shown in the app (Settings and Welcome Guide).

## [1.6.0] — 2026-12-21 — Persistent Warm PoB2 Daemon (~31 ms), PoE2 Auto-Pause, Global `Ctrl+K` Palette, MCP v2 (17 Tools), 6-Locale Parity & Full-Stack Hardening

### Added
- **Persistent Warm PoB2 Headless Daemon, Batch Compare & Jewel Sockets (`pob2.rs`, `lua/pob2_headless.lua`, `commands.rs`):**
  - Replaced cold process spawning with a resident sandboxed `--pob2-headless --daemon` NDJSON worker (in-VM SHA-256 build cache, 5-min idle reaping, auto-restart on crash/timeout, classic one-shot fallback), slashing warm item compares from ~5.8 s down to **~31 ms** (~187× faster).
  - Added `batch_compare` / `compare_items_batch_with_pob2` (up to 12 items per call for Upgrade Sniper) and **Jewel Socket comparison** across allocated passive tree jewel sockets (`slot.nodeId`).
- **Automatic PoE2 Game Presence Detection & Event-Driven `Client.txt` Delta Tailer (`trade2.rs`, `poe2_fs.rs`, `lib.rs`, `useSessionTracker.ts`, `SessionTrackerView.tsx`, `HudWindow.tsx`):**
  - Detects live PoE2 window presence (`POEWindowClass`, strictly excluding PoE1 and browser titles), automatically pauses Session Tracker & Mini-HUD chronos/polling/whispers when PoE2 closes (`GAME CLOSED` / `JEU FERMÉ`), holds offline gaps cleanly on relaunch, and dynamically unregisters `priceCheck` when `priceCheckOnlyInGame` is enabled so `Ctrl+E` never hijacks browsers or IDEs.
  - Added a 500 ms handle-based incremental `ClientLogDeltaWatcher` emitting targeted `nexus://client-log-lines` events to `main`, `overlay`, and `hud` (auto-paused when closed with a final drain on close).
- **Global Command Palette (`Ctrl+K`) & Modular Price Check Parity (`CommandPaletteModal.tsx`, `components/pricecheck/*`, `PriceCheckView.tsx`):**
  - Added fuzzy `Ctrl+K` Command Palette across tabs, live Alva items, War Map citadels/accounts, saved Regex presets, and quick commands.
  - Modularized `PriceCheckPopup` into 7 memoized components and brought full PoB2 Delta + Equip, 1-Second Verdict, Craft Advisor, Waystone Radar, and Fair-Median Trade2 pricing parity into the main window `PriceCheckView`.
- **Always-On Background Upgrade Sniper, Interactive Hotkey Recorder & Single-Instance Tray Guard (`useUpgradeSniperMonitor.ts`, `HotkeyRecorderInput.tsx`, `SettingsView.tsx`, `overlay.rs`, `lib.rs`):**
  - Lifted Upgrade Sniper polling into the main shell with batch PoB2 scoring, unread upgrade badge in `TopBar`, and cross-build pin manager.
  - Added click-to-record hotkeys with self-bricking combo protection (`Ctrl+C`/`Ctrl+Alt+C`/`Ctrl+V`/`Alt+F4`), duplicate conflict detection, sticky Discard/Save bar, `minimizeToTray` (`CloseRequested` hide + left-click tray restore), and a Win32 Named Mutex single-instance guard.
- **Live Loot Filter Drop Simulator, 6-Locale Regex & MCP v2 — 17 Tools (`filter-engine.ts`, `waystone-regex.ts`, `price-check.ts`, `LootFiltersView.tsx`, `ToolsRegexView.tsx`, `packages/mcp`):**
  - Added `simulateFilterForItem` and a live **Drop Simulator** sub-tab in `LootFiltersView` alongside clickable `L<line>` editor jump and Before/After override diff preview.
  - Extended Waystone & Vendor Regex builders to 6 locales (`EN/FR/DE/ES/RU/PT`), added Fair-Median IQR price-fixer exclusion (`fairMedianVal`/`fixerExcludedCount`) + live Alva pricing on `analyzeTrade2Listings`, and expanded `@poe2-nexus/mcp` from 11 to **17 deterministic tools** (Craft Plan, Item Verdict, PoB2 Translate, Filter Audit & Simulator, Vendor Regex, Meta Builds).
- **Landing Page Overhaul & Cloudflare Worker Freshness Telemetry (`apps/web`, `apps/worker`):**
  - Unified `apps/web` to *Warm Obsidian & Burnished Brass*, removed external Google Fonts CDN (true zero-telemetry), stripped `'unsafe-inline'` from CSP `style-src`, swapped 2.59 MB eager `demo.gif` for 293 KB HD `<video>` (`demo.mp4` + `prefers-reduced-motion`), added interactive PoB2 DPS Delta tab, live edge-cached Wraeclast Pulse strip, full ARIA/keyboard/mobile polish, JSON-LD, `robots.txt`, and `sitemap.xml`.
  - Upgraded `/api/health` with `sync_state` freshness telemetry (`status: 'ok' | 'degraded'`), added `HEAD` support, smart per-endpoint edge cache TTLs, and a 38-test Worker suite backed by real in-memory `node:sqlite` migrations `0001..0004` + `EXPLAIN QUERY PLAN` index checks.

### Fixed & Hardened
- **PoB2 Sandbox & Non-ASCII Paths (`pob2.rs`, `lua/pob2_headless.lua`):** Fixed LuaJIT ACP path failures on non-ASCII Windows usernames via `GetShortPathNameW`; closed remaining sandbox escapes (`io.input`/`output`/`lines`/`tmpfile`, `dofile`, `package.preload`, `\27LJ` bytecode rejection in `load`/`loadstring`, drive-relative `C:foo`, stripped `LUA_PATH`/`LUA_CPATH`/`LUA_INIT`, `CREATE_NO_WINDOW` + `Stdio::null()`); moved `BusyGuard` inside `spawn_blocking`, switched stat-weights cache validation to SHA-256 content hashes, and fixed Corrupted/Mirrored/Sanctified XML mod handling & EU 3-decimal verification.
- **Rust Networking, SQLite & Overlay (`db.rs`, `trade2.rs`, `oauth.rs`, `overlay.rs`, `updater.rs`, `poe2_fs.rs`, `alva.rs`, `news.rs`, `skilltree.rs`):** Added gzip compression (`flate2`) on `local_alva_hours`, `auto_vacuum = INCREMENTAL`, corrupt-DB auto-recovery, live persisted Trade2 league registry, 6-locale Trade2 property extraction, `PolicyBucket.in_flight` rate-budget guard, OAuth stash rate-slot spacing & 401 refresh retry, lock-free `GetClipboardSequenceNumber()` polling, `WS_EX_NOACTIVATE` non-focus-stealing HUD, mixed-DPI popup scaling, MSI-vs-NSIS relaunch detection, and targeted `emit_to` everywhere (0 global `.emit()` calls).
- **Cloudflare Worker D1 & CI/Release (`apps/worker`, `scripts/`, `.github/workflows/`):** Fixed missing `await` on `withEdgeCache` routes (preventing unhandled async 500 bypasses), bounded `pruneOldRecords` chunked deletes (protecting D1 Free's 100k `rows_written`/day cap), prevented out-of-order castle overwrites via conditional SQL `INSERT ... WHERE NOT EXISTS`, eliminated Alva `:05:00` cron boundary skew and 404 stalls, dropped redundant fast-path `COUNT(*)` reads, added 6-hour 7d baselines, fixed P0 missing `files-folder-recurse: true` on Azure Trusted Signing in `release.yml`, added `scripts/verify-web.mjs`, `cargo clippy -D warnings`, `wrangler deploy --dry-run`, and `npm audit --omit=dev` to CI (**115/115 automated tests passing**, 0 warnings/errors).

## [1.5.0] — 2026-12-20 — Multi-Locale PoB2 Translator, 1-Click `pobb.in` Import, Live Alva Craft Advisor, Dump Tab `Div/h` & PoB2 Upgrade Sniper

### Added
- **Deterministic Multi-Locale → EN PoB2 Item Translator (`price-check.ts`, `PriceCheckPopup.tsx`, `commands.rs`):**
  - Translates `FR / DE / ES / RU / PT` PoE2 clipboard items into valid English PoB2 item text in **0 ms with zero LLM** using the already-loaded multi-locale GGG Trade2 stat dictionary, including multi-line mods (2–4 lines), EU decimals/thousands (`0,125` / `1 250`), fixed rolls `10(10)`, Unicode `Requires:` boundaries (`Força` → `Str`, Cyrillic), and catalyst quality headers.
  - Enforces strict 1:1 numeric verification on both TypeScript and Rust sides (`verifyTranslatedItemNumbers` / `verify_translated_numbers`), guards against lossy Lv 1 synthetic bases on non-EN armour/attack weapons (automatically falling back to accurate Q20 deterministic comparison), and unlocks 1-click local `Equip` for verified non-EN items.
- **1-Click PoB2 Build Importer (`pob2.rs`, `Pob2AuditPanel.tsx`):**
  - Imports builds directly from `https://pobb.in/<id>`, `https://pobb.in/u/<user>/<id>`, or raw PoB2 Base64+zlib export codes into a confined `%APPDATA%/dev.poe2nexus.app/pob2_imports/` library without ever touching PoB2's own `Builds/` XMLs.
  - Hardened with strict HTTPS `pobb.in` allowlist (no redirects), 2 MB bounded zlib decompression inside `spawn_blocking` (anti-zip-bomb), XXE/DOCTYPE rejection, Windows reserved device-name sanitization (`CON`/`PRN`/`AUX`/`NUL`/`COM1..9`/`LPT1..9`), atomic `create_new` collision handling, and live cross-window sync.
- **Live Alva Craft Advisor & Slam Cost Calculator (`build-audit.ts`, `PriceCheckPopup.tsx`):**
  - Computes real-time Alva Exchange crafting costs right inside `Ctrl+E` (`Exalt Slam`, `Sinistral / Dextral Exalt`, `Omen of Greater Exaltation`, `Omen of Whittling + Chaos`, `Regal + Exalt`) crossed against your active PoB2 build weights and Trade2 market median for instant **Craft vs Buy** guidance.
- **Auto-Loot Dump Tab `Div/h` Snapshot (`oauth.rs`, `session-engine.ts`, `sessionLedger.ts`, `SessionTrackerView.tsx`):**
  - Added official read-only GGG OAuth `account:stashes` scope with per-endpoint smooth `1.8s` rate spacing, HTTP `429 Retry-After` tracking, Folder-only tab flattening, and 60s tab-list caching.
  - Captures baseline & diff snapshots for any stash tab (including Quad tabs and Uncut Skill Gems by level), values positive fungible loot deltas via live Alva Exchange rates, filters white non-Alva equipment, namespaces baselines (`dump:<tab>:<epoch>:`) so resets never erase prior session profit, and feeds live `Div/h` across Session & Mini-HUD.
- **PoB2-Scored Trade2 Upgrade Sniper (`trade2.rs`, `sniperStore.ts`, `Pob2AuditPanel.tsx`):**
  - Pin up to 3 build-scoped slots in **PoB2 Audit** using live Weighted Sum queries (`statgroup.0` DESC), synthesize full English PoB2 item text (`Item Class`, `Sockets`, `Grants Skill`, multi-line tagged mods) directly from Trade2 `/fetch` listings, score the top 3 candidates via PoB2 headless (or deterministic fallback) with `score / Divine`, copy whispers in 1 click (100% ToS-safe, zero macros), and optionally run a conservative 5-minute `Auto 5m` scan with desktop toast alerts on fresh upgrades.

### Hardening & Bug-Hunting Sweep (35 Fixes)
- Isolated `trade2_req_seqs` per channel (`:sniper` vs `pricecheck`) so Sniper scans never cancel `Ctrl+E` popups; raised PoB2 concurrency slot timeout to `18s`; replaced global `nexus://pob2-build-updated` broadcast with targeted `emit_to` (`main`, `overlay`, `pricecheck`) without leaking filesystem paths; added targeted `nexus://oauth-status-updated` sync.
- Fixed EU 3-decimal `0,125` collapsing bug in both Rust & TS number verifiers; preserved GGG `statgroup.0` DESC ranking in Sniper without price-ASC re-sorting or bargain fixer-dropping; fixed cold-start & Settings locale-change stats races in `PriceCheckPopup`; synced Dump Tab baselines across clear/reset/windows (`subscribeDumpTabBaseline`); added 4 new comprehensive test suites (**72/72 tests passing**, 0 `clippy -D warnings`, 0 unused TS locals/params, 0 prod `npm audit` vulnerabilities).

## [1.4.1] — 2026-12-20 — PoB2 Auto-Select & Full-Stack Stability, Bug Sweep & Dead-Code Cleanup

### Added & Improved
- **Zero-Click PoB2 Build Auto-Selection (`pob2.rs`, `PriceCheckPopup.tsx`):** Automatically selects and persists the user's last opened PoB2 build from `Settings.xml` (falling back to the most recently modified `Builds/*.xml`) on the very first `Ctrl+E` or PoB2 Audit open, eliminating manual build selection while respecting explicit user choices.
- **Multi-Locale Trade Whisper Support (`session-engine.ts`):** Extended whisper parsing to DE/ES/PT/RU (`@Von`/`@От кого`, `вкладка`, Cyrillic currency stems), FR apostrophe currencies (`Orbe d'exaltation`), bulk exchange whispers (`I'd like to buy ... for my ...`), and thousands separators (`1,200`).

### Fixed
- **Rust / Windows & PoB2 Engine (`pob2.rs`, `poe2_fs.rs`, `trade2.rs`, `pob2_headless.lua`, `commands.rs`, `overlay.rs`, `db.rs`, `news.rs`, `oauth.rs`):**
  - Stripped Windows canonical verbatim drive prefixes (`\\?\X:\`) cleanly across `pob2.rs` & `poe2_fs.rs` (fixing custom `pob2InstallDir` overrides and canonical build paths while keeping UNC/device prefixes strictly blocked).
  - Switched symlink checks to `file_type().is_symlink()` so Windows 10/11 OneDrive Files On-Demand cloud placeholders work seamlessly.
  - Added Ritualist `Ring 3` slot support, self-closing `<ItemSet id="1"/>` parsing, XML fingerprint (`size:mtime`) cache invalidation for PoB2 stat weights, skipped disabled ring slots (`Kalandra's Touch` / `Thief's Torment`) and `Jewel Socket` in Lua probes.
  - Unified `SlidingWindowRule` window padding (`+500ms`) between `prune()` and `required_wait_ms()` so waking Trade2 queued searches never hit a fake full-window cooldown; handled empty clipboard (`raw_size == 0`) cleanly.
  - Hardened `save_settings` ordering & targeted `emit_settings_updated` (redacting `toast` payloads), persisted HUD coordinates on fresh installs, guarded `audit_pob2_build_items` against concurrent build switches, wrapped `save_castle_snapshot_and_diff` in a SQLite transaction, and released DB locks before JSON parsing in `news.rs`.
- **Shared Engines, MCP & Cloudflare Worker (`session-engine.ts`, `build-audit.ts`, `price-check.ts`, `news-engine.ts`, `filter-engine.ts`, `waystone-regex.ts`, `server.ts`, `apps/worker`):**
  - Replaced line-index `Client.txt` whisper/zone/milestone IDs with deterministic FNV-1a content IDs so confirmed sales and HUD dismissals survive 768 KB tail rollover.
  - Fixed weapon Local Attack Speed (`explicit.stat_210067635`) vs Gloves/Quiver Global (`explicit.stat_681332047`), realistic heuristic Life/ES EHP weights (removed ~5× inflation), slot-first `classifySlotBucket` (`Crowned Staff` / `Hooded Vest`), `0.05–0.84 Div` verdict formatting and `[2.0, 3.0]` sidegrade routing, leveled `Uncut Skill Gem (Level 20)` Alva priority matching, dual-element resistance extraction, BBCode `[b][url=...]` / `&amp;` decoding, leveling `minIlvl`, Worker `/api/admin/sync` `Allow: POST` & no-CORS 500 handler, stale-hour FX recalculation, and guarded MCP JSON parsing.
- **Desktop UI & Web (`PriceCheckPopup.tsx`, `Pob2AuditPanel.tsx`, `App.tsx`, `PriceCheckView.tsx`, `SessionTrackerView.tsx`, `HudWindow.tsx`, `shareCards.ts`, `sessionLedger.ts`, `apps/web`):**
  - Prevented self-triggered `Equip` clicks in `Ctrl+E` from wiping the PoB2 strip & `✓ Saved` flash; made `isEquippable` locale-independent.
  - Fixed `Balanced / DPS / Tank` active button styling and prevented unrelated settings events from reloading `Pob2AuditPanel`; routed overlay update clicks to main window; wired active `alvaLeague` & live Alva rates to `SessionTrackerView`; fixed 5-minute Mini-HUD whisper auto-expiry, early-session `Div/h` sync, `sessionLedger` `.slice(0, 100)` retention, and PNG card average-line clamping & dynamic label width.

### Cleanup
- Removed dead Rust commands (`toggle_overlay`, `set_hud_visible`, `read_client_log_tail`), unused capabilities, 30 unused EN/FR i18n keys, 18 unused CSS variables + `.nx-surface`/`.nx-panel`, unused exports across `shared`/`mcp`/`desktop`, and resolved all `cargo clippy --all-targets -- -D warnings` & `tsc --noUnusedLocals --noUnusedParameters` warnings (68/68 unit tests passing).

## [1.4.0] — 2026-12-20 — PoB2 Weighted Sum & Ctrl+E Verdict, Trade Whisper Companion & Div/h HUD, Shareable Cards & PoB2→Filter Loop

### Phase 1 — PoB2 Marginal Stat-Weight Engine, 1-Click Trade2 Weighted Sum & 1-Second Ctrl+E Verdict
- **Native PoB2 Marginal Stat-Weight Probe (`pob2_headless.lua`, `pob2.rs`, `commands.rs`):** Extended the sandboxed `audit` action to probe **25 canonical PoE2 item stats** on a neutral equipment slot (`Ring 2` → `Belt` → `Ring 1`, avoiding amulet/quiver bonus multipliers) to measure exact marginal `% DPS` and `% EHP` per stat unit, cached cleanly in SQLite (`pob2_stat_weights_v1`, 128 KB cap, auto-invalidated on build switch or local equip/undo) and synced across windows via targeted `emit_to` (`nexus://pob2-weights-updated`).
- **Authentic Trade2 Weighted Sum Generator (`build-audit.ts`, `Pob2AuditPanel.tsx`):** Added **25 live-verified GGG PoE2 Trade2 stat IDs** with per-slot eligibility filtering, `Balanced / DPS / Tank` focus toggle, automatic boots movement-speed floor, hybrid heuristic DPS backfill when PoB2 reports `baseDps === 0`, and authentic `type: "weight"` + `sort: { "statgroup.0": "desc" }` Trade2 queries capped by character level and Divine budget across every upgrade button.
- **Instant 1-Second `Ctrl+E` Decision Verdict (`PriceCheckPopup.tsx`):** Crosses real PoB2 deltas, Trade2/Alva market value, Divine budget, and open prefixes/suffixes (`Ctrl+Alt+C`) into an instant decision banner (`MAJOR UPGRADE / EQUIP`, `SELL / SELL FOR UPGRADES`, `CRAFT POTENTIAL`, `SIDEGRADE`, `SKIP / VENDOR`) with build-weighted craft hints and a 1-click **`Weighted ≤ X D`** upgrade button.

### Phase 2 — Trade Whisper Companion (`Client.txt`) & Live `Div/h` Session / Mini-HUD Tracker
- **Multi-Locale Trade Whisper Stash Locator (`session-engine.ts`, `SessionTrackerView.tsx`, `HudWindow.tsx`):** Parses EN/FR/DE/ES/PT/RU Trade2 whispers for normalized currency amounts, league, **stash tab**, and **`(x, y)` coordinates**, rendering a compact **12×12 (auto 24×24 Quad) visual stash grid**, Alva Divine conversions, ToS-safe `/tradewith` clipboard replies, and a live incoming Trade Whisper banner directly inside the transparent Mini-HUD.
- **Live Alva `Div/h` Earnings Ledger (`sessionLedger.ts`, `SessionTrackerView.tsx`, `HudWindow.tsx`):** Tracks 1-click confirmed whisper sales (`Sold ✓`) and quick drops (`+1D`, `+10E`, custom) across windows using live Alva rates to display real-time `Div/h`, total Divine, and `Ex/map` in both the Session Tracker and Mini-HUD.

### Phase 3 — Shareable Warm Obsidian Cards, PoB2→Filter Loop & Worker D1 Optimization
- **Shareable 2× Warm Obsidian PNG Cards (`shareCards.ts`, `SessionTrackerView.tsx`, `Pob2AuditPanel.tsx`):** Zero-dependency local HTML5 Canvas (`1200×630` @2×) card renderer with 1-click PNG clipboard copy (`Ctrl+V` into Discord / Reddit) and `.png` download for both **Session Summaries** and **PoB2 Build Audits**.
- **Closed Loop `Active PoB2 Build → Loot Filter` (`filter-engine.ts`, `LootFiltersView.tsx`):** Automatically recommends and injects high-iLvl Cyan crafting base highlights for the active PoB2 build's weakest non-unique slots (`< 80%`) with linear $O(n)$ idempotent block replacement and automatic `.bak` backups.
- **Cloudflare Worker D1 Optimization (`apps/worker`, `0004_alva_digest_items.sql`):** Stored compact hourly item & top-pair snapshots directly inside `alva_hourly_digests`, switched War Map history to `WHERE c.id IN (...)`, and ran retention pruning once daily at `03:05 UTC` (~97% fewer D1 writes and ~99.7% fewer D1 reads).

## [1.3.2] — 2026-12-20 — Warm Obsidian Visual Redesign, Trade2 Rate-Limit Overhaul & Full Monorepo Bug/Perf Pass

### Visual Redesign (*Warm Obsidian & Burnished Brass*)
- **Unified Desktop Design System (`styles.css`, all views & floating windows):** Replaced mismatched legacy dark themes with a cohesive warm stone & burnished brass palette (`#111110` canvas, `#161614` chrome, `#1a1a18` cards, `#131311` inset inputs, `#ece9e2` alabaster ink, `#c99c5e` brass accent distinct from `#d85c5c` danger), natural Sentence Case typography, aligned custom `<select>` controls with single hairline chevrons, and clean `TopBar` overflow guards.

### Trade2 Price Checker HTTP & Rate-Limit Overhaul
- **Dual-Policy Sliding-Window Budget & Cancellable Auto-Queue (`trade2.rs`, `ggg.rs`):** Separated `/search` and `/fetch` rate-limit buckets, stopped artificially blocking long `5m`/`6h` GGG windows, reserved smart short-window headroom (~25% free for browser), added smooth cancellable auto-queuing up to `12s` (`stage: "queued"` live countdown), tracked `/fetch` rate-limit headers, `429 Retry-After`, and retries, removed idle HTTP/2 keepalive pings that triggered Cloudflare resets, added single-flight `/data/stats` deduplication + in-memory cache, and expanded result cache (`180s` fresh / `900s` stale / `128` entries).
- **Zero-Burst UI & Parsing Fixes (`PriceCheckPopup.tsx`, `PriceCheckView.tsx`, `price-check.ts`, `waystone-regex.ts`):** Added `500ms` filter-click debounce, `1.5s` cold-start `/stats` readiness gate (eliminating cold-start double searches), accurate `fallbackKind` (`rate_limit` / `gateway` / `base_broadened`) + offline seller badges, and fixed `(augmented)` phantom +2 sockets, FR item classes/stats, EU decimal commas, unidentified `Superior` items, Uncut Gem levels, and `Magic`/`Gem`/`Currency` query types.

### Fixed & Optimized
- **Auto-Updater (`updater.rs`):** Matched spaced `SHA256SUMS.txt` filenames (`PoE2 Nexus_...`) against GitHub dot-normalized release asset names (`PoE2.Nexus_...`) in the fallback SHA-256 parser.
- **Desktop Canvas & UI Performance:** Fixed `PassiveTreeCanvas` React StrictMode/remount `rAF` ref leak that left the tree blank, switched `WarMapCanvas` to demand-driven rendering (`0%` idle CPU) with collision-free citadel labels, isolated 1s `SessionTrackerView` live clocks, and eliminated async race conditions across `Pob2AuditPanel`, `LootFiltersView`, `ToolsRegexView`, `BuildPlannerView`, and `NewsPatchesView`.
- **Rust Backend, Worker D1 & MCP:** Fixed Worker D1 72h/168h truncation (`ORDER BY hour_ts DESC LIMIT 25000` + chronological per-item sort), guarded empty War Map maintenance responses, capped `adminAttemptsByIp` at 512, drained MCP stdin queue on EOF + strict numeric arg validation, serialized OAuth token refreshes, cached `Client.txt` & skilltree in memory (parsing outside SQLite lock), and sped up Rust Alva triangular arbitrage lookup to O(1).

## [1.3.1] — 2026-12-20 — Security Audit Remediation (P0/P1/P2), Auto-Updater Fix & Brutalist Steel UI Polish

### Security (P0 / P1)
- **PoB2 Headless & CLI Hardening (`pob2.rs`, `pob2_headless.lua`, `main.rs`, `commands.rs`):** Blocked UNC/SMB/device/symlink/reparse/semicolon/system/`Downloads` paths on both save (`main` window only) and load with canonicalization; switched to `SetDefaultDllDirectories` + `LoadLibraryExW(LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR | LOAD_LIBRARY_SEARCH_SYSTEM32)`; confined `--pob2-headless` request/response/user paths strictly to `%TEMP%/poe2_nexus_pob2_*` using `create_new(true)`; switched `main.rs` to `args_os()`; sandboxed LuaJIT (`os.execute`/`io.popen`/`debug`/`package.loadlib` disabled, `io.open` confined, case-insensitive `require` blocking `lcurl`/`ffi`/`socket`, bytecode `\27` rejected); guarded blocking pool with `AtomicBool`.
- **PoB2 XML Parser & Translation Verifier (`pob2.rs`, `build-audit.ts`):** Eliminated OOB/UTF-8 slicing panics, enforced attribute boundary checks and `activeItemSet` selection, capped `<PlayerStat>`/`<Item>`/`<Slot>`/cloned bytes, rejected extra DTD/XInclude/UTF-16/UTF-7 declarations, and hardened `verifyTranslatedItemNumbers`/`verify_translated_numbers` (sign polarity, scientific notation rejected, Unicode decimal digits, `.5`→`0.5`, multi-group thousands, EU decimal commas, per-line pairing).
- **MCP Server Hardening (`packages/mcp`):** Allowlisted `POE2_NEXUS_WORKER_URL` (opt-in `POE2_NEXUS_ALLOW_LOCALHOST=1`), set `redirect: 'error'` with bounded 5 MB JSON reads, replaced `readline` with a bounded 2 MB line reader, enforced JSON-RPC 2.0 validation (objects, batches `-32600`, notification silence), added `EPIPE`/EOF abort handling, validated `required`/types/`league` (`..` rejected), and expanded `test:mcp` to cover all 11 tools.
- **GitHub Actions CI & Release (`ci.yml`, `release.yml`):** Added `persist-credentials: false`, `concurrency`, `timeout-minutes`, `--locked`, `ref:` on `workflow_dispatch`, split `build` (`contents: read`) vs `publish` (`contents: write`) using SHA-pinned `upload-artifact`/`download-artifact`, validated all workspace `package.json`s + `brand.ts`, signed `poe2-nexus.exe` before bundling when all 6 `AZURE_*` secrets are set (warning on partial config), and switched RFC 3161 timestamping to HTTPS.
- **Worker, D1 & Shared Hardening:** Enforced strict `hours` regex (`/^[1-9]\d{0,2}$/`) + normalized cache keys, loaded `top_pairs_json` for `latestHourTs` only (`LIMIT 25000`), split CORS (none on `/api/admin/sync`), uniform `401` + IP throttle on admin sync, deterministic castle event IDs (`lastUpdate` + `changes > 0` + chunked batches), `0003_timestamp_indexes.sql`, fixed polynomial/cubic ReDoS across `packages/shared`, hardened `alva-engine.ts` (`Map` $O(1)$, `hasOwnProperty`, `NaN`/`Inf`), `trade2.rs` (`Trade2RateBudget` 429 cooldown/penalty/in-flight/true LRU), `poe2_fs.rs` (anti-symlink/UNC + ms backups), `oauth.rs`, `ggg.rs` (IPv6 edge cases), and Tauri capabilities (`pricecheck.json`, `default.json`, minimal `toast` settings).

### Fixed
- **Auto-Updater (`H2`):** Fixed `install_latest_update` reading `"hasUpdate"` instead of `"updateAvailable"` (updates now verify and install properly).
- **Desktop Async Races & Validation:** Added stale-request sequence guards and `nexus://settings-updated` sync across `Pob2AuditPanel`, `PriceCheckPopup`, and `PriceCheckView`; fixed `supportDrafts` leak in `BuildPlannerView`; hardened `equipLocalPob2Item` (double-click, flash timer, EN-only check, `weapon_set` update); aligned `SettingsView` validation with Rust (`workerUrl`, modifier-only hotkeys, `pob2InstallDir` UNC, `upgradeBudgetDivine` clamp); guarded `openPoeUrl` browser fallback (`https:`) and rejections.
- **Brutalist Steel UI Regressions (`1b2fbda`) & Web Polish:** Raised WCAG AA dim contrast (`#8b939d`), fixed alert badge contrast (`text-white`), restored rarity/status semantics (Rare/Currency borders, reversed Hideout ratio bar, Hideout/Info steel blue, mid roll-perfection amber, online seller emerald, `OK` tier amber, Worker error rose), removed unused `@fontsource/cinzel`, aligned `tauri.conf.json` `#111315`, updated `apps/web` copy (`4.7 MB`), CSP (`media-src 'self'`, `base-uri 'none'`), and resized `apps/web/logo.png` (`383 KB → 26 KB`).

## [1.3.0] — 2026-12-19 — Native PoB2 Headless Engine, Level-Aware Gear Audit, Buy-Now vs Wait Advisor, 7-Locale Trade2 & TypeScript MCP Server

### Added
- **Read-Only Native PoB2 Headless Engine (`pob2.rs` + `lua/pob2_headless.lua`):**
  - Launches an isolated `poe2-nexus.exe --pob2-headless` child process loading the user's installed x64 Path of Building 2 `lua51.dll` directly in pure Rust (zero Python, zero extra binary, zero writes to real PoB2 files).
  - Supports `inspect`, `compare` (Weapon Sets I/II/III), and `audit` (per-slot removal impact), with `GetUserPath()` sandboxed to a throwaway temp dir, `lcurl`/process/updater blocked, 2 MB XML cap, and `<!DOCTYPE`/`<!ENTITY` rejection.
  - Integrated live PoB2 delta strip (`DPS % · EHP · Life/ES · Fire/Cold/Light/Chaos Res · WS I/II/III`) directly inside the `Ctrl+E` `PriceCheckPopup`, running in parallel with Trade2 price checks (with stale-request race guard and deterministic fallback when PoB2 isn't active).
- **Level-Aware Gear Ratings & "Buy Now vs Wait" Advisor (`build-audit.ts` + `Pob2AuditPanel.tsx`):**
  - New **Build Planner → PoB2 Audit** sub-tab auto-detects PoB2 installs and `Builds/*.xml`, scores every slot progressively (`4` good mods ≤ Lv40 → `6` at Lv80+, flagging unmeasured mods at `0.25`), displays live remove-slot EHP/Life impacts, and provides 1-click pre-filled **Find Upgrade on Trade2** queries.
  - Crosses +5-level mod-tier breakpoints and uncapped resistances against the player's editable **Alva budget** (`Div` + live `Ex`/`Chaos` equivalents) to recommend **Buy Now** vs **Wait N levels**.
- **Local `"Equipped"` State Tracker:**
  - Persists temporary gear swaps in SQLite (`kv_store` `pob2_local_changes_v1`) without ever mutating the user's PoB2 XML.
  - Includes inline multi-slot disambiguation (`Ring 1/2/3`, etc.) in `PriceCheckPopup`, `Local changes (N)` badge with `Undo all` and per-slot rollback in `Pob2AuditPanel`, and live cross-window sync via `nexus://pob2-build-updated`.
- **Verified Multi-Locale Trade2 (`EN / FR / DE / ES / RU / PT / KO`) & Strict Translation Verifier:**
  - Extended clipboard header/rarity parsing and verified regional Trade2 hosts (`www`/`fr`/`de`/`es`/`ru`/`br`, with `ko` safely routed to `www` because `ko.pathofexile.com` does not resolve on global DNS).
  - Enforces strict 1:1 multiset numeric equality (`verifyTranslatedItemNumbers` / `verify_translated_numbers`) before feeding any translated item text into PoB2.
- **Trade2 50% Soft Rate-Limit Budget:**
  - Added `Trade2RateBudget` (`respectHalfRateLimit`, enabled by default) to leave ≥50% of GGG rate-limit headroom free for the player's browser.
- **Zero-Dependency TypeScript MCP Server (`@poe2-nexus/mcp`):**
  - New `packages/mcp` workspace exposing 11 deterministic PoE2 Nexus & read-only Worker tools over `stdio` JSON-RPC 2.0 (wired into CI, release checks, and `typecheck`).

### Fixed
- Fixed PoB2 2026 `new("Item"):Item(cleaned)` construction API (guarding against `Modules/Common.lua:194` extra-arg errors, with fallback for older PoB2 builds).
- Fixed `pob2.rs` `parse_item_raw_block` to parse both PoB2 XML item blocks and `Ctrl+C` clipboard overrides (preserving `rarity`, `implicits`, and `mods`), and added a 32 KB limit on `translated_text` in `compare_item_with_pob2`.
- Fixed `compareClipboardItemDeterministic` to compare raw item stats rather than mixing Q20-projected values against raw XML stats.
- Reloads Trade2 stats dynamically when `tradeStatsLocales` changes, re-detects PoB2 immediately after saving custom paths in `SettingsView`, and aligned `@poe2-nexus/mcp` tool schemas with `@poe2-nexus/shared` types.

## [1.2.2] — 2026-12-19 — Security Hardening, Audit Fixes & Performance Pass

### Security (P0)
- Hardened `.github/workflows/ci.yml` and `.github/workflows/release.yml`: pinned all GitHub Actions to verified full commit SHAs, guarded PowerShell expression injection on `tag`, fixed dead Azure Trusted Signing condition, narrowed workflow permissions (`contents: read` default), and verified tag/version parity across manifests.
- Upgraded `vitest` to `^5.1.2` in `@poe2-nexus/worker` to resolve `@vitest/mocker` and `tinypool` audit advisories.
- Hardened Rust auto-updater (`updater.rs` / `commands.rs`) with semver downgrade guard, server-side release asset re-resolution, CSPRNG temp directory + `create_new`, single-flight lock, error cleanup, absolute PowerShell path, and pre-launch SHA-256 re-verification.
- Enforced per-window IPC scoping across Tauri commands, narrowed `toast.json` event capabilities to read-only listen/unlisten, hardened `poe2_fs.rs` (`Client.txt` exact filename + symlink-safe temp files), hardened `ggg.rs` SSRF/redirect bounds and bounded `SHA256SUMS.txt` reads.
- Hardened Cloudflare Worker edge cache key generation (per-route query param allowlist), stripped Discord markdown link characters `[ ] ( ) \`, and regenerated clean `package-lock.json` without legacy `@tauri-apps/plugin-shell`.

### Performance (P2)
- Decoupled static War Map terrain and half-resolution warped territory wash (zero `fbm2D` calls during Timelapse), indexed decor on castle geometry, paused idle `rAF` loop, and updated Atlas cursor coordinates via DOM ref.
- Virtualized Alva Market table (`40px` fixed rows), memoized catalog lookups and `AlvaHistoryChart`, added pagination to Spreads/Arbitrage, and deferred large `.filter` parsing.
- Added pre-normalized passive tree search index, O(1) spatial hit-test grid, and DPI resize handling in `PassiveTreeCanvas`, stabilized `BuildPlannerView` callbacks.
- Eliminated both Vite chunk warnings (`ToolsRegexView`, `WelcomeGuideModal`), trimmed fonts to `latin`/`latin-ext` `.woff2` only (`99 → 41` dist files, `2.35 MB → 1.51 MB`), switched blood pulse to GPU-composited opacity, and added `prefers-reduced-motion`.

### Fixed (P1)
- Loot filters: `# BEGIN`/`# END` Alva override markers with legacy v1.2.1 replacement, `Ritual`/`SoulCores` + PoE2 category matching, `Class && BaseType` AND logic, `AreaLevel == <65`, `Rarity`, catch-all rules, and newline sanitization.
- Price Check: fixed `\benem\b` → `\benem(?:y|ies)\b` pseudo-res exclusion, normalized FR curly apostrophes, guarded `ITEM_CLASS_TO_TRADE2_CATEGORY` with `hasOwnProperty`, skipped Q20 projection for Mirrored items, fixed negative roll perfection, and prevented empty-string Alva matches.
- Waystone Regex: exact decimal generator for any integer ≥ 1, clamped integer `minTier`, excluded `Note:`/flavor lines from hazard radar.
- Build Planner: dropped rejected `link` URLs, blocked Windows reserved filenames, preserved duplicate passive metadata, prevented WS1+WS2 double counting, supported negative flat stats & `to all Attributes`, and keyed `supportDrafts` by stable row IDs flushed on Save.
- Session Engine: fixed `classifyZoneKind` precedence/grouping, excluded campaign zones from map metrics, ignored party deaths when player name is known, and guarded `areaSeed !== '0'` / `sessionIdx`.
- Desktop shell & backends: preserved cross-league War Map jumps, added per-view inline `ErrorBoundary` + separate modal `<Suspense>`, switched bootstrap to `Promise.allSettled`, fixed `PriceCheckPopup` cold-start settings race, fixed `trade2.rs` chunk error handling + stale fallback, fixed Worker `queryCastlesHistory` bucketing (including live D1 integer-division fix), and added `topPairs` (`0002_alva_top_pairs.sql`).

## [1.2.1] — 2026-12-18 — Smart Weapon Auto-Check & 60fps Fluidity Pass

### Added & Improved
- Added archetype-aware weapon auto-check scoring, Q20 DPS split handling, ranked mod selection, fractured priority, and French weapon auto-check parity.
- Improved UI responsiveness and rendering fluidity across desktop views.

## [1.2.0] — 2026-12-18 — Flat 2D War Map, Live Session Tracker & Mini-HUD Chrono, Meta Builds 1.0, PoE2 News & SHA-256 Auto-Updater

### Added
- **Live Map & Session Tracker (`Client.txt` Read-Only) + Mini-HUD Chrono:**
  - Calibrated `session-engine.ts` for real PoE2 1.0 `Client.txt` logs: deduplicates portal re-entries by `(areaId, areaSeed)`, subtracts AFK time (EN/FR), splits sessions on game restart (PID change) or >45m idle gaps, extracts Waystone tiers (`T1–T16`), detects Pinnacle/Uber Boss arenas, tracks deaths per map, and detects character/ascendancy/level.
  - Added metadata-gated Rust polling (`read_client_log_tail_if_changed`) with zero disk reads when `Client.txt` hasn't changed, plus cross-window SQLite session reset/scope synchronization.
  - Added the new **Outils → Session & Maps** view (and unified **Price → Session Client.txt**) featuring a live ticking Hero Chrono banner, 5 KPI cards (Maps Completed + Bosses, Avg + Best, Maps/h, Hideout is Lava %, Deaths & Levels), 20-map pace bar chart, filterable run history, trade whispers with 1-click replies, and events feed.
  - Upgraded the floating **Mini-HUD** (`424×156`, Modern Obsidian) with a live 1-second Map/Hideout chrono, Waystone tier badge, session pace (`Maps / Avg / /h / HO% / Deaths`), quick Reset & Open Session controls, and independent Settings toggles for the timer and faction bar.
- **Verified PoE2 1.0 Meta Builds Directory + 1-Click `.build` Import (`Outils → Build Planner → Méta 1.0 Vérifiés`):**
  - Added 18 live-verified PoE2 1.0 (`Conquerors of Wraeclast`) build guide entries across S-Tier, A-Tier, and Leveling (Maxroll guides updated Dec 16–18, 2026 with official creator attribution), plus 1-click links to Maxroll, Mobalytics, PoE Vault, and the live `poe.ninja` ladder.
  - Added drag-and-drop / file-picker `.build` installer that validates and saves directly into `Documents\My Games\Path of Exile 2\BuildPlanner\`, plus `.build Stub` template pre-filling inside the interactive 5,592-node passive tree editor.
  - Added `maxroll.gg`, `mobalytics.gg`, `poe-vault.com`, `www.poe-vault.com`, and `poe.ninja` to the strict HTTPS external URL allowlist.
- **Automatic Official PoE2 Patch Notes & News Feed:**
  - Pulls official Grinding Gear Games announcements via the Steam Web API (`appid=2694490`, `steam_community_announcements` only) every 30 minutes with SQLite caching and stale offline fallback.
  - Safe pure-React BBCode renderer (zero raw HTML / XSS), category badges (`PATCH / HOTFIX`, `DEV UPDATE`, `1.0 & LEAGUE`, `EVENT / DROPS`), search/filter, TopBar unread indicator dot, and HTTPS allowlisting for `steamcommunity.com` / `store.steampowered.com`.
- **SHA-256 Verified In-App Auto-Updater:**
  - Silent background check on launch (4s) and every 4 hours (toggleable in Settings) with a discreet update toast and green TopBar `vX.Y.Z` pill.
  - In-app `UpdateModal` downloads the official NSIS `-setup.exe` strictly from `github.com/Egoshix13/poe2-nexus/releases/download/` (redirect-pinned to GitHub asset hosts, 45 MB cap), mandates exact **SHA-256 verification** (`asset.digest` or release `SHA256SUMS.txt`), displays live `%` progress, installs silently, and relaunches automatically.

### Improved & Fixed
- **Flat 2D Viking War-Table Map:** Replaced the 3D side-view mountain horizon with a clean 100% flat 2D top-down cartographic obsidian-slate map anchored 1:1 in world space — featuring hairline topographic contour lines, hand-inked Viking mountain ranges & pine tufts avoiding strongholds, seamless edge feathering, flat matte faction washes, and no cross-river lines or distracting particles.
- **Trade2 `HTTP 502` Resilience:** Added up to 2 automatic retries with backoff on transient `500/502/503/504/52x` responses across `/search`, `/fetch`, and `/stats`, cross-host (`www` ↔ `fr`) failover for locale-agnostic queries, 10-minute stale-while-error fallback cache, live retry progress status, and 1-click Retry / Open on Trade2 actions when `/fetch` is overloaded.
- **Unit Test Stability:** Made `db::tests::sqlite_crud_and_castle_diff_events` timestamps relative to `Utc::now()` so tests never rot past 24h windows; added Rust unit tests for `Client.txt` metadata gating, Steam news parsing, and updater SHA-256/URL guards; fixed inline BBCode spacing after `<strong>`/`<a>` tags.

## [1.1.7] — 2026-12-17 — Viking Mountain War Map & Modern Obsidian Tools Overhaul

### Added & Redesigned
- **Viking / Nordic Mountain War Map Backdrop:** Replaced the volcanic ground with a clean, cinematic 4-layer Nordic alpine mountain panorama behind the strongholds — continuous fractal-ridged peaks with moonlit snow-dusted crests, non-overlapping directional cliff shadows, cold fjord mist between ranges, lower conifer silhouettes, gentle pan parallax, wind-swept snow flurries, and airy translucent faction territory washes.
- **Unified Modern Obsidian UI across all 3 Tools Sub-Tabs (`Regex & Cheat Sheets`, `Build Planner`, `Loot Filters`):** Replaced legacy sharp wireframe layouts (`#070708`, `divide-y`, 0px borders) with breathable floating rounded obsidian-slate cards (`#11131a`, `rounded-2xl`, `border-white/[0.06]`), segmented pill toolbars, dark-native checkboxes (`color-scheme: dark`), and clean non-wrapping filter badges matching War Map, Alva, Price Check, and Settings.

## [1.1.6] — 2026-12-17 — Scorched Battlefield War Map & Full-App Bug Hunt (50+ Fixes)

### Added & Reworked
- **Scorched Battlefield War Map ("Champ de Guerre"):** Replaced the ocean/world-map & astrolabe globe backdrop with a dark, visceral volcanic warzone — charred basalt terrain with `ridgedNoise2D` crags and trenches, 42 siege blast craters lit with 3D NW torchlight relief, smoldering crimson-amber fissures inside active battle zones, scorched no-man's-land frontlines, rolling battlefield smoke, 64 rising glowing embers, flickering stronghold brazier halos, and dual expanding Blood Moon/siege shockwave diamonds.

### Fixed (Full-App Deep Bug Hunt — Frontend, Shared Engines, Rust Backend & Cloudflare Worker)
- **P0 Crashes & Window Integrity:**
  - Fixed Rust UTF-8 multi-byte clipboard truncation panic (e.g. French accented items / emojis) via char-boundary slicing + RAII `ClipboardGuard` and `GlobalFree` leak guards.
  - Fixed transparent overlay/HUD/toast/pricecheck windows rendering opaque black due to CSS `background-color` on `html, body, #root`.
  - Fixed `AlvaCharts` out-of-bounds crash when switching items/windows while hovering a candlestick/line chart.
  - Fixed Mini-HUD drag vanishing bug via a dedicated lightweight `save_hud_position` IPC command (no longer toggles HUD visibility or re-registers hotkeys) and synced `Alt+H` / Tray HUD toggles to SQLite + all windows.
- **Price Checker & Trade2:**
  - Added single-flight clipboard capture guard (`CAPTURE_IN_FLIGHT`) and safe synchronous clipboard restore so rapid `Ctrl+E` presses never collide or wipe the previous PoE2 item.
  - Fixed French polarity-flip regex boundaries (`augmenté` / `réduit` / `plus rapide` ↔ `plus lent`), excluded Minion/Monster/Ally resistances from player Pseudo Total Elemental Resistance, stripped `Superior` on Normal items, omitted invalid `query.type` on identified Magic items, deduplicated unnamed hybrid `{ Prefix Modifier }` tiers, and made `stripLeadingPrefix` case- and apostrophe-insensitive.
  - Cancelled stale `Ctrl+E` debounce/requests when switching to Currency/Waystones, fixed StrictMode double Trade2 queries, removed duplicate `Area`/`Unidentified` chips, guarded empty Trade2 stats cache, filtered direct Trade2 leagues to `realm == "poe2"`, and fixed `Trade2QueryCache` expired `VecDeque` eviction.
- **War Map, Alerts & Multi-Window Sync:**
  - Fixed cold-start race gating initial loads on `bootstrapped`, stopped Overlay from firing duplicate alert chimes/toasts, added 15-min background Alva price-alert polling, fixed cross-window sync for watches/alerts/feed, fixed "Inspect on Map" cross-league focus, stopped 30×/sec canvas GPU reallocation on 125%/150% DPI displays, switched zoom wheels to native `{ passive: false }`, and fixed Toast DPI clipping.
  - Fixed SQLite & D1 War Map timelapse queries (`ORDER BY captured_at DESC` + reverse) so 7d/30d windows always return the most recent snapshots, and added monotonic `last_update` guards so stale CDN edges never generate reversed capture events.
- **Alva Economy, Filters, Build Planner, Waystones, Session Log, OAuth & Security:**
  - Enforced strict 24h volume/delta windows across `alva-engine.ts`, Rust `alva.rs`, and Worker `queries.ts`, requiring >= 48h history before emitting `change7dPct` and deterministic `MIN(hour_ts)` 7d anchors; fell back cleanly to Direct GGG if Worker returns empty items.
  - Relaxed local filename validation to support FilterBlade & Unicode filenames (`NeverSink's filter`, accents) while blocking Windows reserved device names (`CON`, `NUL`, `COM1..9`) and path traversal; scanned nested filter sound directories recursively; supported `PlayEffect None`, `Continue` style inheritance, and `StackSize > 1` filtering; made Alva override prepending idempotent.
  - Added full French `Client.txt` parsing (`@De`/`@À`, `acheter votre`, `a été tué`, `a atteint le niveau`, `Repaire`), fixed Waystone Tier 16 & `>= 950`/`1000` regexes and header hazard false positives, fixed Build Planner support typing, OAuth passive hash translation, and `classStart` BFS shortcut prevention.
  - Hardened OAuth loopback callback loop against browser preconnects / `/favicon.ico`, added `expires_at` checks + automatic `refresh_token` renewal, added 7-day TTL to skilltree cache, allowed Unicode `itemId`s (e.g. `Mjölner`) in Rust + Worker, and blocked IPv4-mapped IPv6 SSRF (`[::ffff:169.254.169.254]`).

## [1.1.5] — 2026-12-17 — Wraeclast Atlas Cartography War Map Overhaul

### Added & Improved
- **Procedural Wraeclast Atlas Cartography Backdrop:** Replaced the empty dark void with an offscreen pre-baked obsidian-parchment Atlas world map sculpted organically around live Conquerors of Wraeclast citadels — featuring 3D NW hillshading, razor-sharp gradient-normalized golden coastlines & topographic elevation iso-contours, deep charted ocean bathymetry, and zero wireframe gridlines.
- **Organic Faction Territories & Luminous Contested Borders:** Domain-warped faction territories follow natural coastlines and mountain passes with warm antique-gold contested frontier veins instead of flat geometric polygons.
- **Map Device Astrolabe, Compass Rose & Ambient War Table Lighting:** Added world-anchored engraved brass Astrolabe rings with 5°/15°/30° tick marks, soft radial rhumb navigation lines, drifting atmospheric fog wisps, a beveled N/E/S/W cartographer's Compass Rose, curved supply roads with glowing frontline clash sparks, and ambient faction brazier light halos beneath every citadel.

## [1.1.4] — 2026-12-17 — Deep Price Checker & Trade2 Subtle-Bug Sweep

### Fixed
- **Strict `(Local)` vs Global Stat Selection (Gloves, Quivers, Shields & Weapons):** Replaced blanket weapon/armour local preference with exact GGG-verified rules for all 9 PoE2 `(Local)` stats — *Attack Speed*, *Accuracy Rating*, and *Culling Strike* now select `(Local)` **only** on `weapon.*`, while *Armour*, *Evasion*, *Energy Shield*, and *Block chance* select `(Local)` **only** on `armour.*` excluding `armour.quiver`. Live verification on Gloves Attack Speed `>= 10%`: went from **0** to **10,000+** results!
- **Native French PoE2 Client Routing (`fr.pathofexile.com`):** Automatically detects French game client clipboards (`Classe d'objet:` / `Rareté:`) and routes Trade2 search, fetch, and browser links to `fr.pathofexile.com` so French Uniques & Exact Base searches succeed instead of returning HTTP 400 on `www.pathofexile.com`.
- **129 Multi-Line (`\n`, up to 4 lines) PoE2 Stats:** Preserves wrapped mod continuation lines and backfills trailing `(implicit)` / `(rune)` / `(fractured)` / `(desecrated)` tags so multi-line Crossbow, Tablet, Bonded Rune, and Unique stats match cleanly.
- **Decimal Roll Tolerance (`+4.67% Crit`, `0.8% Leech`):** Shared `computeSmartMinRoll()` keeps small integers (`1..5`) exact while scaling fractional rolls to 2 decimals without ever rounding up above the item's roll; added `step="any"` and `Number.isFinite` guards on `Min`/`Max` inputs.
- **Unidentified & Mirrored Items:** Unidentified Uniques now query by `type` + `identified: false` (never invalid `query.name`), and Mirrored items no longer filter themselves out with `mirrored: false`.
- **French Suffixes, French Pseudo Resistances & `Ajoute de # à #` Midpoints:** Added FR `(implicite)` / `(enchantement)` / `(fracturée)` / `(profanée)` stripping, exact GGG ID matching for `pseudo.pseudo_total_elemental_resistance` / `pseudo_total_life` / `pseudo_total_all_attributes`, FR Pseudo Ele Res synthesis, and decimal/FR damage range averaging.
- **PoE2 1.0 Categories, Chaos Weapon DPS, `Grants Skill:` & `Area Level`:** Added missing Trade2 categories (`flask.life`/`mana`, `armour.towershield`/`targe`/`crestshield`, `map.barya`/`ultimatum`/`logbook`/`breachstone`/`bosskey`, `sanctum.relic`, `currency.omen`/`rune`/`soulcore`/`idol`), included `Chaos Damage:` in weapon DPS, preserved `Grants Skill:` after `Spirit:` metadata (`skill` stat group), normalized `-#` stats, and sent `misc_filters.area_level` for Baryas/Ultimatums/Logbooks.
- **Popup & Rust Edge Cases:** Reset `Exact` roll toggle on new items, respected user's selected listing mode across checks, re-queried automatically when `statIndex` finishes loading on startup, reported HTTP `429` on Trade2 `/fetch` clearly, broadened unknown Unique base types by keeping `query.name`, and supported `DISCORD_WEBHOOK_URL` fallback + Forum `?thread_id=` in GitHub Release Discord announcements.

## [1.1.3] — 2026-12-17 — Fix Polarity-Flipped Trade2 Stats (`reduced` / `less` / `de Réduction`)

### Fixed
- **Inverted-Polarity Trade2 Queries (`reduced` ↔ `increased`, `less` ↔ `more`, `slower` ↔ `faster`, FR `de Réduction` ↔ `d'Augmentation`):** GGG's Trade2 API stores hundreds of PoE2 `reduced`/`less` stats (such as *`14% reduced Movement Speed Penalty from using Skills while moving`* or *`reduced Attribute Requirements`*) as **negative values** on the corresponding `increased`/`more` stat ID. PoE2 Nexus now automatically marks polarity-flipped matches with `negated: true` and converts intuitive positive UI bounds (`Min: 12` = at least 12% reduced) into Trade2 `{ max: -12 }` (and `Max: 16` → `{ min: -16 }`), turning 0-result searches into 1,600–9,400+ live matches.
- **French Apostrophe & Corrupted Implicit Handling:** Normalized curly apostrophes (`’` → `'`), French `(locale)` tags, and `{ Corrupted Modifier }` implicit headers.

## [1.1.2] — 2026-12-17 — TopBar Support Pill & Sponsors

### Added
- Discreet golden **`♥ Support`** (Ko-fi) pill in the TopBar and **`♥ Sponsors`** button in Settings → About.

## [1.1.1] — 2026-12-17 — Modern Obsidian UI Overhaul & Community Support

### Changed
- **Visual Overhaul (Zero Harsh Gridlines):** Replaced rigid 0px wireframe boxes and `divide-x/y` grids with breathable rounded obsidian-slate cards (`#0b0c10` / `#11131a`), soft ambient depth, and smooth pill controls across all views.
- **Simplified Navigation (4 Primary Pills):** Consolidated the TopBar from 7 boxed tabs into 4 clean pills (`War Map`, `Alva`, `Price Check`, `Tools`), grouping Regex & Cheat Sheets, Build Planner, and Loot Filters inside a unified `Tools` hub.
- **Full-Bleed War Map:** Removed the coordinate grid overlay (`X:/Y:`) in favor of an atmospheric obsidian-indigo vignette with subtle starlight dust; right Intel drawer starts closed by default for an immediate unobstructed Atlas view.
- **Decluttered Alva Economy:** Replaced the 16-chip double-row category ribbon with a single Category dropdown inside a floating rounded toolbar, streamlined 24h Movers to a single pill line, fixed single-line volume alignment, and made the Item Inspector genuinely dismissible.
- **License & Funding:** Switched to **GNU GPLv3 (`GPL-3.0-or-later`)** and added discreet **Ko-fi** (`ko-fi.com/egoshix`) & **GitHub Sponsors** (`FUNDING.yml`) support links plus public Roadmap & Conquerors Guild Bot preview.

## [1.1.0] — 2026-12-17 — Public Release Readiness

### Added
- **In-App Release Update Checker:** Silent background check against GitHub Releases with a discreet TopBar update pill and manual **Check Updates** control in *Settings → About, Updates & Community*.
- **1-Click Diagnostics & Bug Reporting:** Non-PII **Copy Diagnostics** button and pre-filled **Report Bug** + **GitHub** links in Settings.
- **First-Run Automatic Language Detection:** Automatically defaults to French on `fr-*` Windows systems and English worldwide (always overridable in 1 click).
- **Automated Public Windows CI Release Pipeline:** GitHub Actions compiles NSIS (`.exe`) and MSI (`.msi`) installers publicly on `windows-latest`, runs full TS/Worker/Rust test suites, generates `SHA256SUMS.txt`, publishes GitHub Releases, and optionally signs with Azure Trusted Signing & announces on Discord.
- **Standalone Landing Page (`apps/web`):** Bilingual EN/FR dark-gold product website ready for Cloudflare Pages / GitHub Pages with live GitHub Release version & download links, interactive feature tabs, and GGG ToS / SmartScreen FAQ.
- **Open-Source Community Kit:** GNU GPLv3 `LICENSE`, English `README.md` + `README.fr.md`, GitHub Issue templates, `CONTRIBUTING.md`, WinGet manifest template, and `docs/LAUNCH_PLAYBOOK.md`.

### Changed
- Updated GGG-compliant HTTP `User-Agent` to include official repository & maintainer contact (`egoshix30@gmail.com`).
- Tightened GitHub external-URL allowlist to `https://github.com/Egoshix13/poe2-nexus` and `https://github.com/grindinggear/`.
- Upgraded Cloudflare Worker edge caching with `s-maxage`, `stale-while-revalidate`, and canonicalized cache keys to absorb high public launch traffic without multiplying D1 reads.

## [1.0.1] — 2026-12-17 — Dual EN+FR Sub-Stat Price Checker Upgrade

### Added
- **Simultaneous EN + FR Trade2 Stat Dictionary (`~18,897` templates):** Preloaded in parallel on startup so sub-stat checkboxes work 100% even when app UI language and PoE2 game client language differ.
- **3-Stage Smart Stat Matcher:** Exact template match → polarity flip (`reduced`/`increased`, `less`/`more`) → stripped filler-word signature fallback.
- **Pro Sub-Stat Matrix:** Click anywhere on a mod row to toggle ON/OFF (`0ms` re-query), editable **`Min` AND `Max`** inputs (right-click to clear), and quick **`Auto` / `All` / `None` / `-15% ↔ Exact`** buttons.

## [1.0.0] — 2026-12-17 — Initial PoE2 1.0 Command Center

### Added
- **Conquerors of Wraeclast War Map:** Interactive Canvas 2D map, 4 leagues, territory halos, frontlines, 4 heatmap modes, Timelapse, stronghold/account watchlists & toast alerts.
- **Alva Economy:** 1,715 bilingual items with official icons, VWAP pricing, 24h movers, Spread Scanner & Triangular Arbitrage.
- **Quick Price Check (`Ctrl+E`):** Cursor-anchored popup, `Ctrl+Alt+C` Advanced Mod capture (Prefix/Suffix Tiers, roll perfection `%`, open affix counter), HTTP/2 + Brotli + LRU 45s cache + progressive streaming, Waystone Hazard Radar.
- **Regex Builder & Endgame Cheat Sheets:** Waystone & Vendor/Stash Regex Builders + bilingual Sekhemas, Chaos, iLvl/Omen & Caps guides.
- **Native Build Planner (`.build`), Loot Filter Advisor (`.filter`), `Client.txt` Session Tracker & OAuth 2.1 PKCE + DPAPI Vault.**
- **First-Launch Quick-Start Guide** and community Discord integration.
