# PoE2 Nexus — Guide d'évolution v2 (OAuth 2.1 GGG & Build Planner)

L'architecture de `poe2-nexus` est conçue autour d'un registre de modules (`APP_MODULES` dans `packages/shared/src/types.ts`) afin de brancher les fonctionnalités v2 sans refactorer le socle v1.

## 1. Enregistrement OAuth 2.1 auprès de GGG

Référence officielle : `https://www.pathofexile.com/developer/docs/authorization`

- **Type de client recommandé** :
  - **Public Client (PKCE)** pour l'application desktop Windows Tauri (`redirect_uri` loopback `http://127.0.0.1:<port>/callback`).
  - **Confidential Client (`client_credentials`)** sur le Cloudflare Worker pour le scope serveur `service:leagues:ladder` (Top 1 000 PoE2 par ligue).
- **Scopes PoE2 actifs** :
  - `account:profile` (`GET /profile`)
  - `account:characters` (`GET /character/poe2`, `GET /character/poe2/<name>`)
  - `account:leagues` (`GET /account/leagues/poe2`)
  - `account:item_filter` (`GET / POST /item-filter`, `realm=poe2`)
  - `service:leagues` & `service:leagues:ladder` (`GET /league?realm=poe2`, `GET /league/<league>/ladder?realm=poe2`)

> Note : `account:stashes`, `account:league_accounts` et `service:psapi` sont encore *PoE1 only* côté GGG.

## 2. Build Planner natif PoE2 (`*.build`)

Référence officielle : `https://www.pathofexile.com/developer/docs/game#buildplanner`

- **Dossier local surveillé automatiquement par PoE2** :
  `%USERPROFILE%\Documents\My Games\Path of Exile 2\BuildPlanner\*.build`
- **Format JSON officiel v1** :
  - `name`, `author`, `link`, `description`, `ascendancy`
  - `passives`: liste de `BuildPassive` (`id`, `level_interval`, `weapon_set`, `additional_text`)
  - `skills`: liste de `BuildSkill` (`id`, `level_interval`, `support_skills`, `additional_text`)
  - `inventory_slots`: équipements recommandés
- **Arbre de passifs officiel** : `https://github.com/grindinggear/poe2-skilltree-export`
