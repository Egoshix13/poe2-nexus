<div align="center">

# PoE2 Nexus (Français)

**Le Centre de Commandement & Overlay In-Game natif Rust (~5,5 Mo) pour Path of Exile 2 (1.0)**

*Sans Overwolf · Sans Pub · Sans Télémétrie · 100 % Open Source · Sans Lecture Mémoire*

[![Site Officiel](https://img.shields.io/badge/Site%20Officiel-PoE2%20Nexus-e6d8b8?style=for-the-badge&labelColor=0f1a1b)](https://poe2-nexus.voltautonome.workers.dev)
[![Dernière Release](https://img.shields.io/github/v/release/Egoshix13/poe2-nexus?style=for-the-badge&color=e6d8b8&labelColor=0f1a1b)](https://github.com/Egoshix13/poe2-nexus/releases/latest)
[![Téléchargements](https://img.shields.io/github/downloads/Egoshix13/poe2-nexus/total?style=for-the-badge&color=8bca6a&labelColor=0f1a1b)](https://github.com/Egoshix13/poe2-nexus/releases)
[![Discord](https://img.shields.io/badge/Discord-Rejoindre-5865F2?style=for-the-badge&logo=discord&logoColor=white&labelColor=0f1a1b)](https://discord.gg/SF8yBt2559)
[![Ko-fi](https://img.shields.io/badge/Ko--fi-Soutenir-e6d8b8?style=for-the-badge&logo=ko-fi&logoColor=0f1a1b&labelColor=0f1a1b)](https://ko-fi.com/egoshix)
[![GitHub Sponsors](https://img.shields.io/badge/GitHub-Sponsor-ea4aaa?style=for-the-badge&logo=githubsponsors&logoColor=white&labelColor=0f1a1b)](https://github.com/sponsors/Egoshix13)
[![Licence: GPL v3](https://img.shields.io/badge/Licence-GPLv3-e6d8b8?style=for-the-badge&labelColor=0f1a1b)](LICENSE)

[**Site Officiel**](https://poe2-nexus.voltautonome.workers.dev) · [**Télécharger l'Installateur Windows (`.exe` / `.msi`)**](https://github.com/Egoshix13/poe2-nexus/releases/latest) · [**Rejoindre le Discord**](https://discord.gg/SF8yBt2559) · [**Soutenir sur Ko-fi**](https://ko-fi.com/egoshix) · [**English Version (`README.md`)**](README.md) · [**Sécurité & ToS GGG**](SECURITY.md)

<br />

<img src="apps/web/demo-fr.gif" width="800" alt="PoE2 Nexus 1.8.0, démo de 14 secondes : Ctrl+E sur une armure rare, radar Waystone selon le build, timelapse de la carte de guerre et prix Alva" />

*Boucle de 14 s enregistrée dans l’app 1.8.0 : `Ctrl+E` sur une armure rare → radar Waystone selon le build → timelapse de la carte de guerre → prix Alva. Les objets sont des exemples et les noms de vendeurs sont masqués.*

</div>

---

## Fonctionnalités clés

1. **Price Check v2 In-Game (`Ctrl+E`), Filtres PoB2 Auto & Comparateur 2 Objets**
   - Survolez un objet dans PoE2 et appuyez sur **`Ctrl+E`** : popup `480×780` au curseur en quelques millisecondes.
   - **Auto-sélection PoB2 & `+X% DPS/Div`** : pré-coche automatiquement les 3–4 affixes les plus impactants de votre build PoB2, affiche le gain **`+X% DPS/Div`** sur les annonces Trade2 et laisse ajuster `Min`/`Max` avec re-recherche immédiate.
   - **Capture avancée (`Ctrl+Alt+C`) & Comparateur 2 objets** : tiers Préfixe / Suffixe (`P·T1`, `S·T2`), perfection `%`, affixes ouverts (`+1 OPEN PREFIX`), historique filtrable sur **40 objets** et comparaison côte à côte avec deltas PoB2.
   - **Trade2 7 langues (~19 085 stats GGG) & PoB2 6 langues** : charge `EN/FR/DE/ES/RU/PT/KO`, traduit `FR/DE/ES/RU/PT → EN` de manière déterministe en `0 ms` pour le daemon PoB2 LuaJIT à chaud (`~31 ms`) et écarte les price-fixers via une médiane équitable.
   - **Filtrage propre des Waystones & Radar `<1 ms`** : retire les en-têtes Waystone des mods, replie les lignes non filtrables par défaut et signale les mods fatals selon votre archétype (`BAL`, `ES·CI`, `AR`, `EVA`, `HC`).
   - **Estimation Alva (`<1 ms`) & Craft Advisor** : coûts de slam en direct, liens 1 clic **PoE2DB / Wiki / Craft of Exile** et copie de whisper.
2. **War Map *Conquerors of Wraeclast*** (4 ligues : SC, HC, SSF, HC SSF)
   - Carte tactique Canvas 2D (halos de territoires, lignes de front, 4 heatmaps, inspecteur, classements et **Timelapse**).
   - Suivi de forteresses et comptes avec **alertes toast discrètes en jeu** (Lune de Sang, attaque, capture).
3. **Économie Alva, Watchlist Craft & Labo Craft (« Craft vs Achat »)**
   - Catalogue bilingue EN/FR PoE2 `1.0.1` de **1 717 objets** sur **3 300+ marchés** avec icônes officielles `web.poecdn.com`.
   - **Watchlist Craft & Alertes intelligentes** : pré-remplie avec les essentiels de craft (Divine, Exalted, Chaos, Annul, Fracture, Perfect Jeweller's, Présages), épinglage `★` en 1 clic, presets d'alertes `±5 %` / `±10 %` et tiroir d'alertes actives de ligue.
   - **Labo Craft (« Craft vs Achat »)** : presets PoE2 1.0.1 et recettes personnalisées avec nombre d'essais moyens (`× N`), part de coût Alva par étape et verdict immédiat **Craft vs Achat sur Trade2**.
   - Prix VWAP (Divine / Exalted / Chaos), top hausses/baisses 24h, **Scanner de Spreads** (anti *fat-finger*) et **Arbitrage Triangulaire**.
4. **Générateur Regex & Antisèches Endgame**
   - Constructeur Regex Waystones (compteur 250 caractères, synchronisé avec le Radar `Ctrl+E`), Regex Marchands/Coffre en 6 langues et antisèches bilingues (Sekhemas, Chaos, iLvl/Présages, Caps).
5. **Upgrade Sniper, Courbe PoB2, Export `.build`, `.filter` & Session v2**
   - **Upgrade Sniper & Courbe de progression PoB2** : seuils personnalisés `DPS %` / `EHP %` / budget max en Divines, carillon optionnel, alertes HUD, bouton **`Test PoB2`** en local et graphique **DPS & EHP** persistant sur 30 snapshots par build.
   - **Export `PoB2 → .build` en 1 clic & Arbre officiel** : convertissez tout build `pobb.in` ou PoB2 local en fichier `.build` officiel dans `BuildPlanner/`, en plus de l'arbre passif officiel PoE2 1.0 (**5 593 nœuds**).
   - **Session v2, Archive multi-sessions & Mini-HUD v2** : suivi `Client.txt` en lecture seule avec pause auto hors jeu, **Archive multi-sessions** taguée par stratégie (`Breach`, `Delirium`, `Ritual`, `Expedition`, `Boss Rush`, `Citadelle`) avec `Div/h` par stratégie, **Carte Discord v2** (`1200×630` PNG barre Combat/Hideout, tendance 5 maps, Ventes/Drops/Dump, aperçu & Markdown Discord), **Mini-HUD v2** (tendance d'allure 5 maps, bouton `+1D` en 1 clic, bandeau d'alertes Sniper/Alva), taux Alva live sur toutes devises et coffre OAuth 2.1 DPAPI (Dump Tab `Div/h`).
   - Inspecteur, linter, **simulateur de drop** et *Alva Advisor* `.filter` (`.nexus-backups/`), plus serveur MCP `@poe2-nexus/mcp` (**17 outils**).

## Raccourcis par défaut

| Raccourci | Action |
| :--- | :--- |
| **`Ctrl + E`** | Price Check v2 au curseur (filtres PoB2 auto, `+X% DPS/Div`, comparateur, radar Waystone) |
| **`Alt + Shift + N`** | Ouvrir / fermer l'Overlay transparent |
| **`Alt + W`** | Ouvrir l'Overlay directement sur la War Map |
| **`Alt + E`** | Ouvrir l'Overlay sur l'Économie Alva, Watchlist & Labo Craft |
| **`Alt + H`** | Afficher / masquer le Mini-HUD v2 (tendance 5 maps, `+1D`, alertes, verrouillable) |
| **`Échap`** | Fermer le popup ou l'Overlay |

*Conseil : utilisez Path of Exile 2 en mode **Plein écran fenêtré (Windowed Fullscreen)** pour que l'overlay s'affiche au-dessus du jeu.*

## Sécurité & Règles GGG

GGG n'approuve ni ne certifie les outils tiers. PoE2 Nexus n'est **ni affilié à Grinding Gear Games, ni approuvé par Grinding Gear Games**. Voici exactement ce qu'il fait :

- **APIs publiques documentées par GGG** pour la War Map et le Currency Exchange (`web.poecdn.com`, voir la [documentation GGG](https://www.pathofexile.com/developer/docs)).
- **Endpoints du site de trade** (`pathofexile.com/api/trade2/*`) pour le Price Check et l'Upgrade Sniper. Ils alimentent le site officiel mais **ne font pas partie de l'API documentée par GGG**, qui peut donc les restreindre à tout moment. PoE2 Nexus lit seulement les annonces publiques et respecte les limites de requêtes.
- **`Ctrl+E`** : un appui = une seule copie `Ctrl+Alt+C` de l'objet survolé, jamais d'action de jeu.
- **Zéro lecture mémoire**, **zéro modification des fichiers du jeu**, **zéro macro de gameplay**.
- Tous les installateurs officiels sont **compilés publiquement par GitHub Actions** avec empreintes **SHA-256** vérifiables.
- **Référence historique VirusTotal (installateur NSIS non signé `v1.2.2`) :** [Voir le rapport](https://www.virustotal.com/gui/file/b84710930ffcd5247549d3f2d4bebdf4f22897e257ce78798249d22e0a2de756) — **0 détection** sur Microsoft Defender, Kaspersky, BitDefender, CrowdStrike, SentinelOne, ESET, Malwarebytes, Avast, AVG & TrendMicro ; **0 alerte sandbox/réseau** (`3/67` heuristiques ML génériques classiques sur NSIS non signé). Vérifiez chaque release récente via `SHA256SUMS.txt` et les logs publics GitHub Actions.
- Détails complets dans [`SECURITY.md`](SECURITY.md).

## Roadmap Publique & Bot Discord à venir

L'application desktop reste **100 % gratuite, open-source GPLv3 et sans pub pour toujours** — aucun paywall sur le Price Check, la War Map, Alva ou le Radar Waystone. Voici la suite :

- **Disponible (`v1.8.0` — Gratuit) :**
  - **Price Check v2 (`Ctrl+E`) :** auto-sélection PoB2 des mods, badges `+X% DPS/Div`, historique filtrable 40 objets, comparateur 2 objets côte à côte, filtrage propre des Waystones, daemon PoB2 LuaJIT à chaud (`~31 ms`), traducteur PoB2 6 langues (`FR/DE/ES/RU/PT → EN`), Trade2 7 langues et médiane équitable anti price-fixers.
  - **Upgrade Sniper & Builds PoB2 :** seuils personnalisés `DPS %` / `EHP %` / budget max en Divines + carillon + `Test PoB2`, **Courbe de progression PoB2** (graphique DPS/EHP sur 30 snapshots), import `pobb.in` en 1 clic, **export `PoB2 → .build` en jeu en 1 clic** et arbre passif officiel PoE2 1.0 (5 593 nœuds).
  - **Watchlist Craft & Labo Craft Alva :** catalogue PoE2 `1.0.1` (`1 717` objets), Watchlist Craft `★` + tiroir d'alertes `±5 %`/`±10 %`, **Labo Craft (« Craft vs Achat »)** multi-étapes, spreads et arbitrage triangulaire.
  - **Session v2, Archive & Mini-HUD v2 :** **Archive multi-sessions** par stratégie, **Carte Discord v2** (`1200×630` PNG barre Combat/Hideout + aperçu + Markdown), **Mini-HUD v2** (tendance 5 maps, bouton `+1D`, bandeau alertes Sniper/Alva), taux Alva live, pause auto hors jeu, Trade Whisper `(x, y)` et Dump Tab `Div/h` OAuth optionnel.
  - **Command Center & Écosystème :** War Map + Timelapse, Regex Waystone/Marchands 6 langues + Radar `<1 ms`, simulateur `.filter` & Alva Advisor, Palette `Ctrl+K`, serveur MCP `@poe2-nexus/mcp` (**17 outils**) et Auto-Updater SHA-256.
- **Prochaine MÀJ (Gratuit) :** Connexion **OAuth 2.1 GGG en 1 clic** *(en attente : GGG ne traite pas les nouvelles demandes)*, support de clients de jeu supplémentaires (`DE / ES / RU / PT / KO`), et package **WinGet**.
- **Bientôt — PoE2 Nexus Cloud & Bot Discord de Guilde :**
  - **Alertes Discord DM 24/7 (même PC éteint) :** notification instantanée sur seuil de prix Alva, Lune de Sang ou attaque de forteresse suivie.
  - **Bot Discord de Guilde *Conquerors of Wraeclast* :** flux défensif en direct dans le Discord de votre guilde (citadelles attaquées, alertes frontières, journal des captures).
  - **Historique ligue complète (90 jours) & Synchro Cloud :** exports CSV/JSON Alva et synchronisation multi-PC.

### Soutenir le projet (100 % optionnel & transparent)

- **Objectif n°1 (`15 €/mois`) :** Certificat de signature **Azure Trusted Signing** (supprime définitivement l'alerte Windows SmartScreen) + domaine `poe2nexus.gg`.
- **Objectif n°2 :** Hébergement du **Bot Discord 24/7 & Alertes de Guilde**.
- **Bonus Supporters :** salon `#supporters` sur Discord (vote prioritaire roadmap), accès Bêta 48h en avance et crédit optionnel sur le site.

👉 **[Soutenir sur Ko-fi (`ko-fi.com/egoshix`)](https://ko-fi.com/egoshix)** · **[GitHub Sponsors (`Egoshix13`)](https://github.com/sponsors/Egoshix13)**

## Communauté & Contact

- **Discord :** <https://discord.gg/SF8yBt2559>
- **Bugs & Suggestions :** [GitHub Issues](https://github.com/Egoshix13/poe2-nexus/issues)
- **Contact :** `egoshix30@gmail.com`
- **Licence & Droits d'auteur :** Copyright © 2026 **Egoshix13** & PoE2 Nexus Contributors — sous licence [**GNU GPLv3**](LICENSE) (copyleft open-source : toute redistribution modifiée doit rester libre et open-source sous GPLv3 avec attribution).
