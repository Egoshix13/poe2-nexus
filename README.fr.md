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

<img src="apps/web/demo-fr.gif" width="800" alt="PoE2 Nexus 1.7.0, démo de 14 secondes : Ctrl+E sur une armure rare, radar Waystone selon le build, timelapse de la carte de guerre et prix Alva" />

*Boucle de 14 s enregistrée dans l’app 1.7.0 : `Ctrl+E` sur une armure rare → radar Waystone selon le build → timelapse de la carte de guerre → prix Alva. Les objets sont des exemples et les noms de vendeurs sont masqués.*

</div>

---

## Fonctionnalités clés

1. **Quick Price Check In-Game (`Ctrl+E`) & Sous-Stats Min/Max**
   - Survolez un objet dans PoE2 et appuyez sur **`Ctrl+E`** : le popup s'ouvre au curseur en quelques millisecondes.
   - **Capture avancée (`Ctrl+Alt+C`)** : tiers Préfixe / Suffixe (`P·T1`, `S·T2`), perfection du roll `%` et compteur d'affixes ouverts (`+1 OPEN PREFIX`).
   - **Sélection interactive des sous-stats** : cliquez n'importe où sur une ligne pour inclure/exclure une stat (re-recherche directe), réglez **`Min` ET `Max`** (clic droit pour vider), ou utilisez **`Auto` / `Tout` / `Aucun` / `-15% ↔ Exact`**.
   - **Dictionnaires Trade2 7 langues (~19 085 stats GGG) & PoB2 6 langues** : charge les locales `EN/FR/DE/ES/RU/PT/KO`, traduit les objets `FR/DE/ES/RU/PT → EN` de manière déterministe en `0 ms` pour les deltas DPS/EHP PoB2 à chaud (`~31 ms`) et filtre les price-fixers via une médiane équitable.
   - **Estimation Alva instantanée (`<1 ms`), Craft Advisor & Radar Waystone `<1 ms`** selon votre archétype (`BAL`, `ES·CI`, `AR`, `EVA`, `HC`).
2. **War Map *Conquerors of Wraeclast*** (4 ligues : SC, HC, SSF, HC SSF)
   - Carte tactique Canvas 2D (halos de territoires, lignes de front, 4 heatmaps, inspecteur, classements et **Timelapse**).
   - Suivi de forteresses et comptes avec **alertes toast discrètes en jeu** (Lune de Sang, attaque, capture).
3. **Économie Alva (Currency Exchange officiel)**
   - Catalogue bilingue EN/FR de **1 715 objets PoE2 1.0** avec icônes officielles `web.poecdn.com`.
   - Prix VWAP (Divine / Exalted / Chaos), top hausses/baisses 24h, **Scanner de Spreads** (filtrage anti *fat-finger*) et **Arbitrage Triangulaire**.
4. **Générateur Regex & Antisèches Endgame**
   - Constructeur Regex Waystones (compteur 250 caractères, synchronisé avec le Radar `Ctrl+E`), Regex Marchands/Coffre et antisèches bilingues (Sekhemas, Chaos, iLvl/Omens, Caps).
5. **Build Planner Natif (`.build`), Filtres (`.filter`), Session `Client.txt` & OAuth 2.1**
   - Arbre passif officiel PoE2 1.0 (5 593 nœuds), import 1-clic `pobb.in`, **Upgrade Sniper** noté par PoB2 et sauvegarde directe dans `BuildPlanner/`.
   - Éditeur, linter, **simulateur de drop** et *Alva Advisor* pour vos `.filter` locaux avec sauvegardes automatiques (`.nexus-backups/`).
   - Suivi de session en lecture seule sur `Client.txt` (pause auto hors jeu), coffre OAuth 2.1 PKCE chiffré via **Windows DPAPI** (Dump Tab `Div/h`) et serveur MCP `@poe2-nexus/mcp` (**17 outils**).

## Raccourcis par défaut

| Raccourci | Action |
| :--- | :--- |
| **`Ctrl + E`** | Price Check rapide au curseur sur l'objet survolé en jeu |
| **`Alt + Shift + N`** | Ouvrir / fermer l'Overlay transparent |
| **`Alt + W`** | Ouvrir l'Overlay directement sur la War Map |
| **`Alt + E`** | Ouvrir l'Overlay directement sur l'Économie Alva |
| **`Alt + H`** | Afficher / masquer le Mini-HUD flottant |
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

- **Disponible (`v1.7.0` — Gratuit) :** **Nouvelle interface (tous les écrans dans un menu à gauche, bande du front en direct)**, **Upgrade Sniper réparé sans connexion GGG**, **Daemon PoB2 Headless persistant (~31 ms à chaud, comparaison par lot & emplacements de Joyaux)**, **Détection automatique PoE2 + pause chrono & suivi incrémental `Client.txt`**, **Palette de Commandes Globale (`Ctrl+K`)**, **Simulateur de Drop Loot Filter en direct**, **Regex Waystone & Marchands 6 langues (`EN/FR/DE/ES/RU/PT`)**, **Prix Médian Équitable anti price-fixers**, **Enregistreur de Raccourcis interactif + Upgrade Sniper en arrière-plan + protection mono-instance Tray**, **Traducteur déterministe Multi-Locales → EN pour PoB2 (`FR/DE/ES/RU/PT`, 0 LLM, 0 ms)** + `Équiper` local 1 clic non-EN, **Import 1-clic `pobb.in` / code PoB2**, **Craft Advisor & Calculateur de Slam Alva live** dans `Ctrl+E` (Craft vs Achat), **Auto-Loot Dump Tab `Div/h`** (snapshot GGG OAuth `account:stashes` valorisé via Alva), **Moteur de poids de stats réels PoB2 → Trade2 Weighted Sum**, **Verdict 1 seconde dans `Ctrl+E`**, **Trade Whisper Companion (`Client.txt`)** avec **onglet de réserve + mini-grille visuelle `(x, y)` 12×12/24×24**, **Cartes PNG partageables 2×** (Session & Audit PoB2), **boucle Build PoB2 → Loot Filter**, **Trade2 7 langues** avec double politique `search`/`fetch`, serveur MCP `@poe2-nexus/mcp` (**17 outils déterministes**), Radar Waystone `<1 ms`, War Map 2D + Timelapse, Spreads & Arbitrage Alva, Regex, Méta Builds 1.0, News PoE2 et Auto-Updater SHA-256.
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
