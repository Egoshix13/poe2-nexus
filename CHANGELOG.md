# Changelog

All notable changes to **PoE2 Nexus** are documented in this file.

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
