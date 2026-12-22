<div align="center">

# PoE2 Nexus

**The ~5.5 MB Native Rust Command Center & In-Game Overlay for Path of Exile 2 (1.0)**

*No Overwolf · No Ads · No Telemetry · 100% Open Source · No Memory Reading*

[![Website](https://img.shields.io/badge/Website-PoE2%20Nexus-e6d8b8?style=for-the-badge&labelColor=0f1a1b)](https://poe2-nexus.voltautonome.workers.dev)
[![Latest Release](https://img.shields.io/github/v/release/Egoshix13/poe2-nexus?style=for-the-badge&color=e6d8b8&labelColor=0f1a1b)](https://github.com/Egoshix13/poe2-nexus/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/Egoshix13/poe2-nexus/total?style=for-the-badge&color=8bca6a&labelColor=0f1a1b)](https://github.com/Egoshix13/poe2-nexus/releases)
[![Discord](https://img.shields.io/badge/Discord-Join%20Community-5865F2?style=for-the-badge&logo=discord&logoColor=white&labelColor=0f1a1b)](https://discord.gg/SF8yBt2559)
[![Ko-fi](https://img.shields.io/badge/Ko--fi-Support%20Project-e6d8b8?style=for-the-badge&logo=ko-fi&logoColor=0f1a1b&labelColor=0f1a1b)](https://ko-fi.com/egoshix)
[![GitHub Sponsors](https://img.shields.io/badge/GitHub-Sponsor-ea4aaa?style=for-the-badge&logo=githubsponsors&logoColor=white&labelColor=0f1a1b)](https://github.com/sponsors/Egoshix13)
[![License: GPL v3](https://img.shields.io/badge/License-GPLv3-e6d8b8?style=for-the-badge&labelColor=0f1a1b)](LICENSE)

[**Official Website**](https://poe2-nexus.voltautonome.workers.dev) · [**Download Windows Installer (`.exe` / `.msi`)**](https://github.com/Egoshix13/poe2-nexus/releases/latest) · [**Join Discord**](https://discord.gg/SF8yBt2559) · [**Support on Ko-fi**](https://ko-fi.com/egoshix) · [**Version Française (`README.fr.md`)**](README.fr.md) · [**Security & GGG ToS**](SECURITY.md)

<br />

<img src="apps/web/demo.gif" width="800" alt="PoE2 Nexus 1.7.1, 14-second demo: Ctrl+E on a rare armour, Waystone hazard radar by build, war map timelapse and Alva prices" />

*14-second loop recorded in the 1.7.1 app: `Ctrl+E` on a rare armour → Waystone hazard radar by build → war map timelapse → Alva prices. The items are samples and seller names are hidden.*

</div>

---

## Why PoE2 Nexus?

Most ARPG overlays ship a 120 MB Electron browser or require Overwolf + ads just to price check an item. **PoE2 Nexus** is built from scratch in **Rust + Tauri v2 (~5.5 MB installer)** specifically for **Path of Exile 2 (1.0 — *Conquerors of Wraeclast*)**, combining every endgame tool into one fast native window and overlay:

| Feature | PoE2 Nexus (`v1.7.1`) | Typical Overlays |
| :--- | :---: | :---: |
| **Installer Size** | **~5.5 MB (Native Rust / Tauri v2)** | 90–150 MB (Electron / Overwolf) |
| **Ads / Overwolf / Tracking** | **Zero** | Often bundled |
| **Live `Ctrl+E` Price Check + Sub-Stat Min/Max** | **Yes** (7 Trade2 locales, ~19,085 stats, fair-median filter) | Partial / EN-only |
| **Headless PoB2 DPS/EHP + Upgrade Sniper** | **Yes** (~31 ms warm LuaJIT daemon, 6-lang → EN, `pobb.in`) | Manual copy-paste |
| **Instant `<1ms` Waystone Hazard Radar** | **Yes** (Build archetypes + 6-locale synced Regex Builder) | Basic or absent |
| **Conquerors of Wraeclast War Map + Timelapse** | **Yes** (4 leagues, Blood Moon alerts, frontlines) | No |
| **Alva Currency Exchange Spreads & Arbitrage** | **Yes** (3,300+ markets, VWAP, triangular loops) | No |
| **Native `.build` Planner + `.filter` Simulator** | **Yes** (Official 5,593-node tree + drop simulator & Alva advisor) | No |
| **Local AI / Automation (`@poe2-nexus/mcp`)** | **Yes** (17 deterministic stdio MCP tools) | Closed |
| **100% Open Source & Public CI Builds** | **Yes** (GitHub Actions + SHA-256 checksums) | Varies |

---

## Core Modules

### 1. Instant In-Game Price Check (`Ctrl+E`) & Sub-Stat Picker
- Hover any item in Path of Exile 2 and press **`Ctrl+E`** — pops up right at your cursor in milliseconds.
- **Advanced Mod Capture (`Ctrl+Alt+C`)**: displays **Prefix / Suffix Tier (`P·T1` / `S·T2`)**, roll perfection `%`, and **open Prefix / Suffix slots** (`+1 OPEN PREFIX`).
- **Interactive Sub-Stat Filtering**: click any mod row to toggle it ON/OFF with immediate live Trade2 re-query, adjust **both `Min` and `Max`** bounds (right-click to clear), or hit **`Auto` / `All` / `None` / `-15% ↔ Exact`**.
- **Multi-Locale Trade2 Dictionaries (7 Locales) & 6-Language PoB2 Translator**: preloads ~19,085 official GGG Trade2 stat templates (`EN/FR/DE/ES/RU/PT/KO`) and deterministically translates `FR/DE/ES/RU/PT` clipboard items to English in `0ms` for warm headless PoB2 DPS/EHP evaluation (`~31 ms` warm LuaJIT compares).
- **Alva Instant Valuation (`<1ms`) & Craft Advisor**: currencies, runes, soul cores, catalysts, omens & fragments price instantly from the live Alva Exchange, with Craft vs Buy slam cost guidance.
- **Built-in `<1ms` Waystone Hazard Radar**: flags dangerous modifiers against your build archetype (`Balanced`, `ES / CI`, `Armour`, `Evasion`, `Hardcore`) and syncs with the Regex Builder.
- 1-click **PoE2DB / Wiki / Craft of Exile** links, 1-click Trade2 whisper copy, price-fixer detection, and recent check history.

### 2. Conquerors of Wraeclast — Tactical War Map
- Interactive **Canvas 2D** Atlas War Map across all 4 leagues (`SC`, `HC`, `SSF`, `HC SSF`).
- Territory halos, enemy frontline vectors, 4 heatmap modes (Factions, Commanders, Strength, Frontline Risk), stronghold inspector, leaderboards, and **historical Timelapse**.
- Pin any Citadel or Account for **non-intrusive in-game toast alerts** (Blood Moon, Under Attack, Captured).

### 3. Alva Economy (Official Currency Exchange)
- Bilingual EN/FR catalog of **1,715 PoE2 1.0 items** with official `web.poecdn.com` icons.
- Live **VWAP** pricing in Divine / Exalted / Chaos, 24h Top Movers strip, hourly price & volume charts.
- **Spread Scanner** (with automatic fat-finger outlier rejection) and **Triangular Arbitrage** finder.

### 4. Regex Builder & Endgame Cheat Sheets
- **Waystone Regex Builder** with live 250-character stash search meter (synced directly with your `Ctrl+E` Hazard Radar).
- **Vendor / Stash Regex Builder** (links, sockets, movement speed, +skills, quality, rarity).
- Bilingual EN/FR quick references: **Trial of the Sekhemas**, **Trial of Chaos**, **iLvl & Omen Crafting**, and **Endgame Caps**.

### 5. Native `.build` Planner, `.filter` Advisor & `Client.txt` Session
- **Official GGG PoE2 1.0 Skill Tree** (5,593 nodes) with 1-click save directly into `Documents\My Games\Path of Exile 2\BuildPlanner\`.
- **Loot Filter Inspector, Linter & Alva Advisor** with automatic `.nexus-backups/` snapshots before every write.
- **Read-only `Client.txt` Session Tracker**: maps/hour, zone timings, deaths, and trade whispers with 1-click copy reply templates.
- Optional **OAuth 2.1 PKCE** PoE2 account sync with **Windows DPAPI (`CryptProtectData`)** local token encryption.

---

## Default In-Game Hotkeys

| Hotkey | Action |
| :--- | :--- |
| **`Ctrl + E`** | Instant Price Check popup at cursor (hover item in PoE2) |
| **`Alt + Shift + N`** | Toggle full transparent in-game Overlay |
| **`Alt + W`** | Jump straight to War Map overlay |
| **`Alt + E`** | Jump straight to Alva Economy overlay |
| **`Alt + H`** | Toggle floating Mini-HUD (supports click-through lock) |
| **`Esc`** | Close active popup or overlay |

*Tip: Run Path of Exile 2 in **Windowed Fullscreen** mode for overlays to render seamlessly over the game. All hotkeys are customizable in Settings.*

---

## Safety, Windows SmartScreen & GGG Third-Party Policy

### Is PoE2 Nexus allowed by Grinding Gear Games (ToS)?
GGG does not approve or certify third-party tools, and PoE2 Nexus is **not affiliated with or endorsed by Grinding Gear Games in any way**. Here is exactly what it does, so you can judge for yourself:
- **Documented public GGG APIs** for the War Map and Currency Exchange: `web.poecdn.com/api/endgame-castles` and `web.poecdn.com/api/currency-exchange/poe2` ([GGG developer docs](https://www.pathofexile.com/developer/docs)).
- **Trade site endpoints** (`pathofexile.com/api/trade2/*`) for price checks and the Upgrade Sniper. These power the official trade website but are **not part of GGG's documented developer API**, so GGG could restrict them at any time. PoE2 Nexus only reads public listings and respects the rate limits.
- **Zero memory reading**, **zero game-file modification**, **zero gameplay macros**.
- When you press `Ctrl+E` while PoE2 is focused, PoE2 Nexus sends a single `Ctrl+Alt+C` item copy and reads the result from the clipboard. One key press = one copy, never a gameplay action.

### Why does Windows SmartScreen warn on a new open-source `.exe`?
New independent open-source executables that do not yet carry an EV code-signing certificate trigger a generic Microsoft Defender SmartScreen warning until enough users install them or signing is attached.
- Every official release installer is **built publicly by GitHub Actions** directly from this repository's source code (inspect the build logs in the **Actions** tab).
- Every release ships with **`SHA256SUMS.txt`** so you can verify your download independently, or build from source in 2 minutes below.
- **Historical VirusTotal baseline (unsigned `v1.2.2` NSIS `.exe`):** [View report](https://www.virustotal.com/gui/file/b84710930ffcd5247549d3f2d4bebdf4f22897e257ce78798249d22e0a2de756) — `0` detections across Microsoft Defender, Kaspersky, BitDefender, CrowdStrike, SentinelOne, ESET, Malwarebytes, Avast, AVG & TrendMicro; `0` sandbox/network detections (`3/67` generic ML heuristics typical of unsigned NSIS installers). Verify any newer release directly via its `SHA256SUMS.txt` and public GitHub Actions run.
- Read the full security architecture in [**`SECURITY.md`**](SECURITY.md).

---

## Building From Source

### Prerequisites
- **Node.js 20+** and **Rust (stable)** with MSVC Build Tools on Windows 10/11.

```bash
git clone https://github.com/Egoshix13/poe2-nexus.git
cd poe2-nexus
npm ci

# Run all TypeScript, MCP, Worker, desktop build & web integrity checks
npm run check

# Verify Worker bundle (workerd compatibility) & prod dependency audit
cd apps/worker && npx wrangler deploy --dry-run && cd ../..
npm audit --omit=dev

# Run Rust tests & clippy (matches CI --locked)
cd apps/desktop/src-tauri && cargo test --locked && cargo clippy --locked --all-targets -- -D warnings && cd ../../..

# Launch desktop app in dev mode
npm run tauri:dev

# Build production Windows installers (NSIS .exe + MSI)
npm --workspace=@poe2-nexus/desktop run tauri:build
```

---

## Optional: 24/7 Cloudflare Worker + D1 Deployment

PoE2 Nexus works out of the box in **Direct GGG + Local SQLite** mode, and automatically benefits from 24/7 historical snapshots when connected to a Cloudflare Worker collector:

```bash
npx wrangler d1 create poe2-nexus-db
# Put database_id in apps/worker/wrangler.jsonc
npm --workspace=@poe2-nexus/worker run db:migrate:remote
# Optional: War Map Discord alerts (secret only — never commit webhook URLs)
npx wrangler secret put DISCORD_WEBHOOK_URL --cwd apps/worker
npm --workspace=@poe2-nexus/worker run deploy
```

---

## Public Roadmap & Upcoming Cloud Bot

The **desktop overlay is 100% free, GPLv3 open-source, and ad-free forever** — no paywalls on Price Check, War Map, Alva, or Waystone Radar. Here is what is coming next:

- **Now Live (`v1.7.1` — Free):** **New interface (every screen in one labelled rail, live war front strip)**, **Upgrade Sniper working again without a GGG login**, **Persistent Warm PoB2 Headless Daemon (~31 ms warm compares, batch compare & Jewel Socket evaluation)**, **Automatic PoE2 Game Presence Auto-Pause & Event-Driven `Client.txt` Delta Tailer**, **Global Command Palette (`Ctrl+K`)**, **Live Loot Filter Drop Simulator (`simulateFilterForItem`)**, **6-Locale Waystone & Vendor Regex (`EN/FR/DE/ES/RU/PT`)**, **Fair-Median Anti-Price-Fixer Pricing**, **Interactive Hotkey Recorder + Always-On Background Upgrade Sniper + Single-Instance Tray Guard**, **Deterministic Multi-Locale → EN PoB2 Translator (`FR/DE/ES/RU/PT`, 0 LLM, 0ms)** + 1-click non-EN local `Equip`, **1-Click `pobb.in` / PoB2 Export Code Importer**, **Live Alva Craft Advisor & Slam Cost Calculator** in `Ctrl+E` (Craft vs Buy), **Auto-Loot Dump Tab `Div/h` Snapshot** (GGG OAuth `account:stashes` + live Alva valuation), **PoB2 Marginal Stat-Weight Engine → 1-Click Trade2 Weighted Sum** (`Balanced / DPS / Tank` focus, 25 verified GGG stat IDs) + **1-Second `Ctrl+E` Decision Verdict**, **Trade Whisper Companion (`Client.txt`)** with **Stash Tab & `(x, y)` 12×12/24×24 visual locator**, **Shareable 2× PNG Cards** for Discord/Reddit, **PoB2 Build → Loot Filter BaseType loop**, smart **Trade2 dual-policy rate-limit & 12s auto-queue** (`EN/FR/DE/ES/RU/PT/KO`), `@poe2-nexus/mcp` TypeScript MCP server (**17 deterministic tools**), `<1ms` Waystone Hazard Radar, Flat 2D War Map + Timelapse, Alva Spreads & Arbitrage, Regex Builder, Meta Builds 1.0, PoE2 News Feed, and SHA-256 Auto-Updater.
- **Coming Next (Free):** Built-in 1-click **GGG OAuth 2.1 Sign-In** *(on hold: GGG is not processing new app registrations)*, additional game client languages (`DE / ES / RU / PT / KO`), and official **WinGet** (`winget install Egoshix13.PoE2Nexus`).
- **Upcoming — PoE2 Nexus Cloud & Guild Discord Bot *(Preview / Hype)*:**
  - **24/7 Discord DM Alerts (even when your PC is off):** Instant pings when an Alva currency hits your target price, a Blood Moon ignites, or a watched citadel is attacked.
  - **Conquerors Guild Discord Bot:** Dedicated live War Map defense feed for guilds — citadel attack alerts, frontline threat tracking, and guild capture logs directly inside your guild Discord.
  - **90-Day Full-League History & Cloud Sync:** Exportable Alva CSV/JSON datasets and multi-PC preset sync.

### Support Development (100% Optional & Transparent)

PoE2 Nexus has **zero ads and zero Overwolf**. Community support directly funds infrastructure:
- **Goal #1 (`€15/mo`):** Official **Azure Trusted Signing** code-signing certificate (eliminates Windows SmartScreen warnings) + custom `poe2nexus.gg` domain.
- **Goal #2:** Hosting the **24/7 Discord Alerts & Conquerors Guild Bot** infrastructure on Cloudflare Workers + D1.
- **Supporter Perks:** VIP `#supporters` Discord channel (roadmap voting priority), 48h early Beta builds, and optional Supporter credit on the website.

👉 **[Support on Ko-fi (`ko-fi.com/egoshix`)](https://ko-fi.com/egoshix)** · **[GitHub Sponsors (`Egoshix13`)](https://github.com/sponsors/Egoshix13)**

---

## Community & Support

- **Discord Server:** <https://discord.gg/SF8yBt2559> — bug reports, feature votes, `.build` sharing & release alerts
- **Issues & Feature Requests:** [GitHub Issues](https://github.com/Egoshix13/poe2-nexus/issues)
- **Contact:** `egoshix30@gmail.com`
- **License & Copyright:** Copyright © 2026 **Egoshix13** & PoE2 Nexus Contributors — licensed under the [**GNU General Public License v3.0 (GPLv3)**](LICENSE).
- **Disclaimer:** PoE2 Nexus is an independent fan-made open-source project and is not affiliated with or endorsed by Grinding Gear Games. *Path of Exile* is a registered trademark of Grinding Gear Games.
