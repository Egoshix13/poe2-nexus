# PoE2 Nexus — Intégration OAuth 2.1 GGG & Build Planner

Référence des intégrations officielles GGG dans `poe2-nexus` (état à jour en `v1.7.0`).

## 1. OAuth 2.1 PKCE — Ce qui est déjà livré vs en attente GGG

Référence officielle : `https://www.pathofexile.com/developer/docs/authorization`

### Déjà implémenté dans le client desktop (`apps/desktop/src-tauri/src/oauth.rs`)
- **Flux PKCE S256 (Public Client)** : `code_verifier` & `state` CSPRNG (`getrandom`), callback loopback exclusif `http://127.0.0.1:<port>/callback` (timeout 180 s, comparaison constante du `state`).
- **Stockage chiffré local** : jetons chiffrés au repos via **Windows DPAPI (`CryptProtectData`)** dans le SQLite local, jamais transmis à un serveur tiers.
- **Scopes PoE2 demandés par le client :**
  - `account:profile` (`GET /profile`)
  - `account:characters` (`GET /character/poe2`, `GET /character/poe2/<name>`)
  - `account:leagues` (`GET /account/leagues/poe2`)
  - `account:item_filter` (`GET / POST /item-filter`, `realm=poe2`)
  - `account:stashes` (utilisé depuis `v1.5.0` pour le suivi Dump Tab `Div/h` avec espacement `1.8s` et gestion `429 Retry-After`)

### En attente côté Grinding Gear Games
- **Connexion 1-clic publique (`client_id` intégré)** : en pause tant que GGG ne traite pas de nouvelles demandes d'enregistrement d'applications OAuth. Les utilisateurs disposant déjà d'un `client_id` autorisé peuvent le renseigner manuellement dans *Account* ; tout le reste de l'application fonctionne sans compte.
- **Client confidentiel serveur (`client_credentials` sur le Cloudflare Worker)** : prévu ultérieurement pour `service:leagues` & `service:leagues:ladder` (`GET /league/<league>/ladder?realm=poe2`).

## 2. Build Planner natif PoE2 (`*.build`) — Livré en v1.x

Référence officielle : `https://www.pathofexile.com/developer/docs/game#buildplanner`

- **Dossier local surveillé automatiquement par PoE2 (`apps/desktop/src-tauri/src/poe2_fs.rs`) :**
  `%USERPROFILE%\Documents\My Games\Path of Exile 2\BuildPlanner\*.build`
- **Format JSON officiel v1 (`packages/shared/src/build-planner.ts`) :**
  - `name`, `author`, `link`, `description`, `ascendancy`
  - `passives` : liste de `BuildPassive` (`id`, `level_interval`, `weapon_set`, `additional_text`)
  - `skills` : liste de `BuildSkill` (`id`, `level_interval`, `support_skills`, `additional_text`)
  - `inventory_slots` : équipements recommandés
- **Arbre de passifs officiel (5 593 nœuds) :** `https://github.com/grindinggear/poe2-skilltree-export`
- **Bridge PoB2 headless (`apps/desktop/src-tauri/src/pob2.rs` + `lua/pob2_headless.lua`) :** import 1-clic `pobb.in` / code PoB2, daemon LuaJIT sandboxé chaud (`~31 ms`), comparaison de slots/joyaux et Upgrade Sniper.
