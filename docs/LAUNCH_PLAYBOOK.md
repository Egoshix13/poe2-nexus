# PoE2 Nexus — Public Launch Playbook (`Egoshix13/poe2-nexus`)

Tout est déjà codé, sécurisé et prêt dans ce dépôt. Suis ces 5 étapes dans l'ordre pour lancer **PoE2 Nexus v1.6.0** publiquement et maximiser tes installations dès le premier jour.

---

## Étape 1 — Créer le dépôt GitHub & publier automatiquement `v1.6.0` (3 minutes)

1. Va sur **<https://github.com/new>** (connecté en tant que **Egoshix13**).
   - **Repository name :** `poe2-nexus`
   - **Visibility :** `Public`
   - **Ne coche PAS** *Add a README / .gitignore / license* (tout est déjà commité en local !).
2. *(Optionnel — annonces auto sur ton Discord)* : dans **Settings → Secrets and variables → Actions**, ajoute le secret `DISCORD_RELEASES_WEBHOOK` (URL webhook de ton salon `#releases`).
3. Ouvre PowerShell dans `c:\Users\tonyh\Documents\POE2APPS` et pousse le code + le tag `v1.6.0` :

```powershell
git push -u origin main
git tag v1.6.0
git push origin v1.6.0
```

**Ce qui se passe automatiquement dans GitHub Actions (`.github/workflows/release.yml`) :**
- Lance tous les tests (`shared`, `worker`, `typecheck`, `npm audit`, `cargo test`).
- Compile les installateurs Windows **NSIS `.exe`** et **MSI `.msi`** publiquement sur `windows-latest`.
- Génère `SHA256SUMS.txt`.
- Crée la **GitHub Release `v1.6.0`** avec les téléchargements directs + annonce Discord !

---

## Étape 2 — Déployer le site vitrine (`apps/web`) gratuitement (2 minutes)

### Option A — Cloudflare Pages (Recommandé, SSL gratuit + ultra-rapide)
1. Va sur **Cloudflare Dashboard → Workers & Pages → Create → Pages → Connect to Git**.
2. Sélectionne `Egoshix13/poe2-nexus`.
3. Paramètres de build :
   - **Build command :** *(vide — site statique pur !)*
   - **Build output directory :** `apps/web`
4. Déploie ! Ton site est en ligne en 30 secondes (ex. `poe2-nexus.pages.dev`, ou branche ton nom de domaine type `poe2nexus.gg` / `poe2nexus.com`).

### Option B — GitHub Pages (Gratuit directement depuis ton repo)
- Dans **GitHub → Settings → Pages**, choisis *GitHub Actions* ou publie le dossier `apps/web`.

*(Pense aussi à déployer la dernière version du Cloudflare Worker avec cache `s-maxage` + `stale-while-revalidate` : `npm --workspace=@poe2-nexus/worker run deploy`.)*

---

## Étape 3 — Supprimer Windows SmartScreen (Fort impact conversion)

1. **Immédiat (gratuit) :**
   - Upload le `.exe` de la GitHub Release sur **VirusTotal** et ajoute le lien du rapport dans la description de la Release + ton post Reddit.
   - Soumets le manifeste **`packaging/winget/Egoshix13.PoE2Nexus.yaml`** sur `microsoft/winget-pkgs` (les joueurs adorent `winget install Egoshix13.PoE2Nexus`).
2. **Dès que tu veux 0 avertissement SmartScreen :**
   - **Azure Trusted Signing** (~10 €/mois) : configure les 6 secrets `AZURE_*` dans GitHub Actions — le workflow `.github/workflows/release.yml` a **déjà le step `azure/trusted-signing-action` prêt** et signera automatiquement chaque `.exe` et `.msi` !
   - Ou **SignPath Foundation** (gratuit pour projets open-source éligibles).

---

## Étape 4 — Enregistrer le Client Public OAuth 2.1 officiel auprès de GGG

Envoie cet email depuis **`egoshix30@gmail.com`** à **`oauth@grindinggear.com`** :

```text
Subject: OAuth 2.1 Public Client Registration — PoE2 Nexus (Open-Source PoE2 1.0 Tool)

Hello Grinding Gear Games Developer Team,

I am registering an open-source, read-only desktop companion app for Path of Exile 2 (1.0):

- Application Name: PoE2 Nexus
- Repository: https://github.com/Egoshix13/poe2-nexus
- Contact Email: egoshix30@gmail.com
- Client Type: Public Client (Native Windows Desktop — PKCE S256, no client secret)
- Redirect URI: http://127.0.0.1:48291/callback
- User-Agent: poe2-nexus/1.6.0 (contact: egoshix30@gmail.com; https://github.com/Egoshix13/poe2-nexus)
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

## Étape 5 — Kit Marketing Jour J (Prêt à copier-coller)

### 1. Prépare 1 vidéo de 35–45 secondes (60 fps, sans blabla)
Séquence recommandée :
- `0–12s` : In-game PoE2 → `Ctrl+E` sur un rare → clique sur 2 sous-stats → ajuste Min/Max → résultat live Trade2 instantané.
- `12–22s` : `Ctrl+E` sur un Waystone → **Hazard Radar `<1ms`** rouge/ambre + clic vers le Regex Builder.
- `22–34s` : `Alt+W` → **Conquerors of Wraeclast War Map** (zoom, lignes de front, Timelapse).
- `34–42s` : `Alt+E` → **Alva Spread Scanner & Arbitrage Triangulaire**.

### 2. Post Reddit `r/PathOfExile2` (Meilleur horaire : Mar–Jeu 15h–18h heure FR)

**Titre :**
> `I built a free, 5 MB native Rust overlay for PoE2 1.0 (No Overwolf, No Ads, Open Source): Live Sub-Stat Price Check (Ctrl+E), Waystone Hazard Radar, Conquerors War Map + Timelapse & Alva Arbitrage`

**1er commentaire (à poster dans la seconde qui suit la publication vidéo) :**
```markdown
Hey Exiles! I wanted a single, ultra-lightweight tool built natively for **Path of Exile 2 (1.0 — Conquerors of Wraeclast)** without Electron RAM bloat, Overwolf, or ads — so I built **PoE2 Nexus** in Rust + Tauri v2 (~5.3 MB installer).

### Download & Source (100% Open Source — GPLv3)
- **Official Website & Interactive Preview:** https://poe2-nexus.voltautonome.workers.dev
- **Direct Windows Installer (`.exe` / `.msi`):** https://github.com/Egoshix13/poe2-nexus/releases/latest
- **Source Code & Public CI Builds:** https://github.com/Egoshix13/poe2-nexus
- **Discord Community (feedback, bugs, `.build` sharing):** https://discord.gg/SF8yBt2559
- **Optional Support (funds Azure Windows code signing to remove SmartScreen + upcoming 24/7 Guild Bot):** https://ko-fi.com/egoshix · https://github.com/sponsors/Egoshix13

### Coming Next (Public Roadmap)
- **v1.2.0 (Free):** 1-click GGG OAuth 2.1 sign-in (on hold: GGG is not processing new app registrations), DE/ES/RU/PT/KO stat parsers, WinGet package.
- **Upcoming PoE2 Nexus Cloud & Guild Bot:** 24/7 Discord DM price/Blood Moon alerts (even while PC is off) + a **Conquerors Guild Discord Bot** for live citadel defense feeds! *(Core desktop app stays 100% free, GPLv3, zero ads forever.)*

### What's inside
- **Instant Price Check (`Ctrl+E`)**: Captures Advanced Mods (`Ctrl+Alt+C`), shows Prefix/Suffix Tiers (`P·T1`/`S·T2`), roll perfection `%`, open affix count, clickable **sub-stat checkboxes with Min & Max bounds** (works across EN + FR game clients simultaneously), HTTP/2 + Brotli + 45s cache, and `<1ms` Alva instant pricing.
- **`<1ms` Waystone Hazard Radar + Synced Regex Builder**: Flags bricked mods for your build archetype (`Balanced`, `ES/CI`, `Armour`, `Evasion`, `HC`) + 250-char Stash/Vendor Regex Builder + Endgame Cheat Sheets (Sekhemas, Chaos, iLvl/Omens).
- **Conquerors of Wraeclast War Map**: All 4 leagues, territory halos, frontlines, 4 heatmaps, historical Timelapse & non-intrusive Blood Moon / capture alerts.
- **Alva Currency Exchange**: Live VWAP in Div/Ex/Chaos, 24h movers, fat-finger-filtered **Spread Scanner** & **Triangular Arbitrage**.
- **Native `.build` Planner + `.filter` Advisor + read-only `Client.txt` Session Tracker**.

### FAQ — Is it allowed by GGG?
- GGG does not certify third-party tools, and this one is **not affiliated with or endorsed by Grinding Gear Games**. It reads GGG's documented public APIs (`web.poecdn.com`) plus the trade website's own endpoints (`pathofexile.com/api/trade2`), which are not part of the documented developer API. Zero memory reading, zero game-file tampering, zero gameplay macros: one `Ctrl+E` press = one item copy.
- **SmartScreen note:** Because it's a brand-new independent open-source `.exe`, Windows SmartScreen may warn until signing/reputation builds up. Every installer is compiled transparently in public **GitHub Actions** with `SHA256SUMS.txt`, and you can audit or compile from source anytime (`SECURITY.md` has the full breakdown).

Happy to answer any questions and take feature requests in the comments!
```

### 3. DM Créateurs de Contenu PoE2 (YouTube / Twitch — EN & FR)

**Version EN :**
> Hey [Name], huge fan of your PoE2 1.0 guides! I just released **PoE2 Nexus**, a free 5 MB open-source Rust overlay (no Overwolf, no ads) built specifically for PoE2 1.0: live `Ctrl+E` sub-stat price check + `<1ms` Waystone Hazard Radar + Conquerors War Map timelapse + Alva Spread/Arbitrage scanner.
> Here's the live website & GitHub repo: https://poe2-nexus.voltautonome.workers.dev · https://github.com/Egoshix13/poe2-nexus
> If you ever do a "Best PoE2 1.0 Tools" or Alva currency video, I'd love your honest feedback!

**Version FR :**
> Salut [Nom], super taf sur tes vidéos PoE2 1.0 ! Je viens de sortir en open-source **PoE2 Nexus** (5 Mo natif en Rust, zéro Overwolf, zéro pub, bilingue FR/EN) : Price Check `Ctrl+E` avec sélection de sous-stats Min/Max, Radar Waystone `<1ms` + générateur Regex, War Map *Conquerors of Wraeclast* avec Timelapse, et Scanner de Spreads / Arbitrage Alva.
> Site + téléchargement : https://poe2-nexus.voltautonome.workers.dev · Repo : https://github.com/Egoshix13/poe2-nexus
> Si ça t'intéresse de le tester ou de faire un retour, je suis preneur !
