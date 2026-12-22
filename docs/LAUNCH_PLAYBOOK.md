# PoE2 Nexus — Release & Community Playbook (`Egoshix13/poe2-nexus`)

Checklist opérationnelle et kit de communication à jour pour **PoE2 Nexus v1.7.1**.

---

## 1. Publier une nouvelle release (`vX.Y.Z`)

1. Bump atomique des manifests, du site et des docs :
   ```powershell
   node scripts/bump-version.mjs --dry-run 1.7.1
   node scripts/bump-version.mjs <X.Y.Z>
   ```
2. Mettre à jour `CHANGELOG.md` et synchroniser les lockfiles :
   ```powershell
   npm install --package-lock-only
   cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml
   ```
3. Vérification complète locale (parité exacte `.github/workflows/ci.yml`) :
   ```powershell
   npm run check
   Push-Location apps/worker; npx wrangler deploy --dry-run; Pop-Location
   cargo test --locked --manifest-path apps/desktop/src-tauri/Cargo.toml
   cargo clippy --locked --all-targets --manifest-path apps/desktop/src-tauri/Cargo.toml -- -D warnings
   npm audit --omit=dev
   ```
4. Pousser `main` et le tag annoté `vX.Y.Z` :
   ```powershell
   git push origin main
   git tag -a vX.Y.Z -m "Release vX.Y.Z"
   git push origin vX.Y.Z
   ```

**Ce qui s'exécute automatiquement dans GitHub Actions (`.github/workflows/release.yml`) :**
- Valide la correspondance du tag sur les 8 manifests + lance `test:shared`, `test:mcp`, `test:worker`, `typecheck`, `scripts/verify-web.mjs`, `wrangler deploy --dry-run`, `npm audit --omit=dev`, `cargo test --locked`.
- Compile les installateurs Windows **NSIS `.exe`** et **MSI `.msi`** sur `windows-latest` (et les signe automatiquement si les 6 secrets `AZURE_*` sont présents).
- Génère `SHA256SUMS.txt`, publie la **GitHub Release** et poste l'annonce Discord (si `DISCORD_RELEASES_WEBHOOK` est configuré).

---

## 2. Déploiement Cloudflare (Site statique + Worker API)

Deux Workers distincts coexistent :
1. **`poe2-nexus` (Site vitrine `apps/web`) :**
   - URL : `https://poe2-nexus.voltautonome.workers.dev`
   - **Auto-déployé automatiquement sur `git push origin main`** avec `_headers` (CSP stricte `style-src 'self'` sans `'unsafe-inline'` + règles `Cache-Control` pour polices/médias).
2. **`poe2-nexus-worker` (API + Crons + D1 `apps/worker`) :**
   - URL : `https://poe2-nexus-worker.voltautonome.workers.dev`
   - Appliquer toute nouvelle migration D1 puis déployer `apps/worker` (`npm --workspace=@poe2-nexus/worker run db:migrate:remote` & `npm --workspace=@poe2-nexus/worker run deploy`), en préservant les crons (`*/5 * * * *`, `5 * * * *`) et les secrets.

---

## 3. Distribution Windows & Signature

1. **WinGet (`microsoft/winget-pkgs`) :**
   - Mettre à jour `packaging/winget/` et soumettre la nouvelle version (`winget install Egoshix13.PoE2Nexus`) dès que la PR précédente est mergée.
2. **Signature Windows (0 alerte SmartScreen) :**
   - **Azure Trusted Signing** (~15 €/mois) : configurer les 6 secrets `AZURE_*` dans GitHub Actions (`release.yml` contient déjà les steps `azure/trusted-signing-action` avec `files-folder-recurse: true`).
   - Ou **SignPath Foundation** pour projets open-source éligibles.

---

## 4. Enregistrement OAuth 2.1 Public Client auprès de GGG *(en pause côté GGG)*

> **Statut :** GGG ne traite pas actuellement les nouvelles demandes d'enregistrement OAuth. Conserver ce modèle prêt dès réouverture des inscriptions (`oauth@grindinggear.com` depuis `egoshix30@gmail.com`) :

```text
Subject: OAuth 2.1 Public Client Registration — PoE2 Nexus (Open-Source PoE2 1.0 Tool)

Hello Grinding Gear Games Developer Team,

I am registering an open-source, read-only desktop companion app for Path of Exile 2 (1.0):

- Application Name: PoE2 Nexus
- Repository: https://github.com/Egoshix13/poe2-nexus
- Contact Email: egoshix30@gmail.com
- Client Type: Public Client (Native Windows Desktop — PKCE S256, no client secret)
- Redirect URI: http://127.0.0.1:48291/callback
- User-Agent: poe2-nexus/1.7.1 (contact: egoshix30@gmail.com; https://github.com/Egoshix13/poe2-nexus)
- Requested PoE2 Scopes:
  - account:profile
  - account:characters
  - account:leagues
  - account:stashes
  - account:item_filter

Compliance summary:
- Strictly read-only public API consumption + user-initiated .build / .filter export.
- OAuth tokens are encrypted locally via Windows DPAPI (CryptProtectData) and never transmitted to any third-party server.
- Zero memory reading, zero game-file tampering, zero gameplay automation.

Thank you!
Best regards,
Egoshix13
```

---

## 5. Kit Communication Release (EN & FR)

### Post Reddit `r/PathOfExile2` (Meilleur horaire : Mar–Jeu 15h–18h CET)

**Titre :**
> `PoE2 Nexus v1.7.1 — Free ~5.5 MB native Rust overlay for PoE2 1.0 (No Overwolf, No Ads, GPLv3): Ctrl+E Sub-Stat Price Check + Warm Headless PoB2 Deltas (6 languages), Upgrade Sniper, Waystone Radar, War Map & Alva Arbitrage`

**1er commentaire :**
```markdown
Hey Exiles! **PoE2 Nexus v1.7.1** is live — a free, GPLv3 native Rust + Tauri v2 (~5.5 MB installer) command center & overlay built specifically for **Path of Exile 2 (1.0 — Conquerors of Wraeclast)** with zero Overwolf, zero ads, and zero telemetry.

### Download & Source (100% Open Source — GPLv3)
- **Official Website & Interactive Preview:** https://poe2-nexus.voltautonome.workers.dev
- **Direct Windows Installer (`.exe` / `.msi`):** https://github.com/Egoshix13/poe2-nexus/releases/latest
- **Source Code & Public CI Builds:** https://github.com/Egoshix13/poe2-nexus
- **Discord Community (feedback, bugs, `.build` sharing):** https://discord.gg/SF8yBt2559
- **Optional Support (funds Azure Windows code signing + upcoming 24/7 Guild Bot):** https://ko-fi.com/egoshix · https://github.com/sponsors/Egoshix13

### Highlights in v1.7.1
- **Instant Price Check (`Ctrl+E`) + Warm PoB2 Daemon (~31 ms):** Single `Ctrl+Alt+C` copy, Prefix/Suffix Tiers, clickable sub-stat Min/Max across **7 Trade2 locales (~19,085 stats)**, fair-median price-fixer filtering, Alva Craft Advisor, and **6-language → EN** headless PoB2 DPS/EHP deltas (`EN/FR/DE/ES/RU/PT`).
- **Upgrade Sniper & 1-Click `pobb.in` Import:** Background Trade2 scans ranked by PoB2 DPS/Divine (works signed out too) + 5,593-node official `.build` planner.
- **`<1ms` Waystone Hazard Radar & 6-Locale Regex Studio:** Archetype danger verdicts synced with your 250-char stash/vendor regex + EN/FR endgame cheat sheets.
- **Conquerors of Wraeclast War Map + Alva Economy:** All 4 leagues, live war-front strip, heatmaps, timelapse, Blood Moon toasts, 3,300+ Alva markets, Spread Scanner & Triangular Arbitrage.
- **Session Tracker, Loot Filter Drop Simulator & `@poe2-nexus/mcp` (17 tools):** Read-only `Client.txt` tracker with PoE2 auto-pause, dump-tab `Div/h`, `.filter` drop simulator, and local MCP server.

### Policy & Security
- GGG does not certify third-party tools, and PoE2 Nexus is **not affiliated with or endorsed by Grinding Gear Games**. War Map and Currency Exchange use GGG's documented public APIs (`web.poecdn.com`); price checks use the trade site's endpoints (`pathofexile.com/api/trade2/*`, not part of the documented developer API). Zero memory reading, zero game-file tampering, zero gameplay macros (`Ctrl+E` = one `Ctrl+Alt+C` copy).
- Every installer is built publicly in **GitHub Actions** with `SHA256SUMS.txt` (`SECURITY.md` has the full architecture).
```

### DM Créateurs de Contenu PoE2 (EN / FR)

**EN :**
> Hey [Name], huge fan of your PoE2 1.0 guides! I just shipped **PoE2 Nexus v1.7.1**, a free ~5.5 MB open-source Rust overlay (no Overwolf, no ads, GPLv3) for PoE2 1.0: `Ctrl+E` sub-stat price check + warm headless PoB2 DPS/EHP deltas (6 languages), Upgrade Sniper, `<1ms` Waystone Radar, Conquerors War Map timelapse, and Alva Arbitrage.
> Live site & repo: https://poe2-nexus.voltautonome.workers.dev · https://github.com/Egoshix13/poe2-nexus
> If you ever cover PoE2 1.0 tools or Alva economy, I'd love your honest feedback!

**FR :**
> Salut [Nom], super taf sur tes vidéos PoE2 1.0 ! Je viens de sortir **PoE2 Nexus v1.7.1** (~5,5 Mo natif en Rust, open-source GPLv3, zéro Overwolf, zéro pub, bilingue FR/EN) : Price Check `Ctrl+E` + deltas DPS/EHP PoB2 headless à chaud (6 langues), Upgrade Sniper, Radar Waystone `<1ms` + Regex, War Map *Conquerors of Wraeclast* avec Timelapse, et Arbitrage Alva.
> Site + téléchargement : https://poe2-nexus.voltautonome.workers.dev · Repo : https://github.com/Egoshix13/poe2-nexus
> Si ça t'intéresse de le tester ou de faire un retour, je suis preneur !
