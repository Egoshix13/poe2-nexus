(() => {
  'use strict';

  const COPY = {
    en: {
      navFeatures: 'Features',
      navCompare: 'Why Nexus',
      navHotkeys: 'Hotkeys',
      navRoadmap: 'Roadmap',
      navFaq: 'ToS & FAQ',
      navDownload: 'Download',
      heroEyebrow: 'PATH OF EXILE 2 (1.0) · CONQUERORS OF WRAECLAST · GPLv3 OPEN SOURCE',
      heroTitle: 'The <span class="gold">~5 MB Native Rust</span> Command Center for Path of Exile 2',
      heroLead:
        'Zero Overwolf. Zero ads. Zero telemetry. Instant <strong>Ctrl+E</strong> sub-stat price checking, <strong>&lt;1ms Waystone Hazard Radar</strong>, live <strong>Conquerors War Map + Timelapse</strong>, and <strong>Alva Currency Exchange Arbitrage</strong> in one featherweight overlay.',
      heroDownload: 'Download for Windows',
      heroGithub: 'Open Source',
      heroDiscord: 'Join Discord',
      trustSize: '~5 MB Native Rust (Tauri v2)',
      trustAds: 'No Overwolf · No Ads',
      trustTos: 'GGG ToS Read-Only',
      trustBilingual: 'Dual EN + FR (18,897 stats)',
      heroHypeText:
        '<strong>Coming Soon:</strong> 24/7 Discord Alerts & Conquerors Guild Bot · Help fund SmartScreen signing (€15/mo goal)',
      heroHypeRoadmap: 'Roadmap →',
      demoHint: 'INTERACTIVE PREVIEW · CLICK MODS',
      demoRareBtn: 'Rare Weapon',
      demoWaystoneBtn: 'Waystone Radar',
      demoMedianLabel: 'LIVE TRADE2 MEDIAN',
      demoSubstatsLabel: 'SUB-STATS (CLICK TO TOGGLE)',
      demoAll: 'All',
      demoNone: 'None',
      demoArchLabel: 'BUILD ARCHETYPE',
      demoRegexLabel: 'SYNCED STASH REGEX (250-CHAR SAFE)',
      statInstaller: 'Windows NSIS Installer',
      statDict: 'Dual EN + FR GGG Stats',
      statAlva: 'Live Alva Markets Tracked',
      statTree: 'Official PoE2 1.0 Tree Nodes',
      statFree: 'Free · GPLv3 Open Source',
      reelKicker: 'REAL APP · 10-SECOND LOOP',
      reelTitle: 'See PoE2 Nexus in action before you download',
      reelSub:
        'Captured straight from the live desktop UI: Ctrl+E Rare T1 tiers & open affixes, <1ms Waystone Hazard Radar, 96-frame War Map Timelapse, and the ticking Mini-HUD Chrono.',
      featKicker: 'ONE OVERLAY · EVERY ENDGAME WORKFLOW',
      featTitle: 'Built from scratch for Path of Exile 2 (1.0)',
      featSub:
        'Stop juggling 5 browser tabs, bloated Electron overlays, and spreadsheets. Everything runs locally in Rust with optional 24/7 cloud history.',
      ftabPrice: 'Price Check (Ctrl+E)',
      ftabWar: 'Conquerors War Map',
      ftabAlva: 'Alva Arbitrage',
      ftabRegex: 'Regex & Cheat Sheets',
      ftabBuilds: '.build & .filter',
      cmpKicker: 'WHY SWITCH TO POE2 NEXUS',
      cmpTitle: 'Native Rust speed vs. heavy legacy overlays',
      cmpColFeature: 'Capability',
      cmpColOthers: 'Typical Electron / Overwolf Overlays',
      cmpRow1: 'Installer & Memory Footprint',
      cmpRow1Nexus: '~5.1 MB native Rust (Tauri v2)',
      cmpRow1Other: '90–150 MB Electron / Overwolf',
      cmpRow2: 'Ads, Overwolf, Paid Tiers, Telemetry',
      cmpRow2Nexus: 'Zero — 100% Free & GPLv3 Open Source',
      cmpRow2Other: 'Ads, subscriptions or background trackers',
      cmpRow3: 'Cross-Language Sub-Stat Price Check',
      cmpRow3Nexus: 'Dual EN+FR (18,897 stats) · Min & Max · Roll %',
      cmpRow3Other: 'Single-language or broken FR client parsing',
      cmpRow4: 'Conquerors of Wraeclast War Map',
      cmpRow4Nexus: 'Full Canvas 2D Map + Timelapse + Blood Moon Alerts',
      cmpRow4Other: 'Not included',
      cmpRow5: 'Alva Currency Exchange Arbitrage',
      cmpRow5Nexus: 'Spread Scanner + Triangular Arbitrage + 24h Movers',
      cmpRow5Other: 'Basic unit lookup only',
      cmpRow6: 'Public Transparent CI Builds',
      cmpRow6Nexus: 'GitHub Actions + SHA256SUMS.txt every release',
      cmpRow6Other: 'Opaque binary installers',
      hkKicker: 'INSTANT IN-GAME FLOW',
      hkTitle: 'Built for Windowed Fullscreen muscle memory',
      hk1Title: 'Quick Price Check',
      hk1Desc: 'Hover any item or Waystone in PoE2 for cursor-anchored Trade2 + Alva valuation & Hazard Radar.',
      hk2Title: 'Full Transparent Overlay',
      hk2Desc: 'Summon or dismiss the full Command Center directly over your game without Alt-Tabbing.',
      hk3Title: 'Conquerors War Map',
      hk3Desc: 'Jump straight to live faction territories, frontlines, Blood Moon citadels & Timelapse.',
      hk4Title: 'Alva Economy & Spreads',
      hk4Desc: 'Check live Divine/Exalted/Chaos ratios, 24h movers, spreads and triangular arbitrage.',
      hk5Title: 'Floating Mini-HUD',
      hk5Desc: 'Compact always-on-top faction & watch counter bar with click-through lock support.',
      hk6Title: 'Instant Dismiss',
      hk6Desc: 'Close any popup or overlay immediately and return focus straight back to combat.',
      rmKicker: "PUBLIC ROADMAP · WHAT'S COMING NEXT",
      rmTitle: 'Built with the community — 24/7 Guild Bot & Cloud Alerts incoming',
      rmSub:
        'The desktop overlay stays 100% free, GPLv3 open-source, and ad-free forever. Here is what we are shipping next.',
      rm1Badge: 'LIVE · v1.5.0',
      rmFreeTag: '100% FREE',
      rm1Title: 'Core Command Center & Overlay',
      rm1Li1: 'Ctrl+E Price Check + PoB2 Headless DPS/EHP Deltas (EN/FR/DE/ES/RU/PT)',
      rm1Li2: '1-Click pobb.in Import, Alva Craft Advisor & PoB2-Scored Upgrade Sniper',
      rm1Li3: 'Dump Tab Auto-Loot Div/h (OAuth Stash) + @poe2-nexus/mcp (11 tools)',
      rm1Li4: 'War Map + Timelapse, Alva Arbitrage, Session HUD, .build & .filter',
      rm2Badge: 'NEXT · FREE',
      rmFreeTag2: '100% FREE',
      rm2Title: 'Global Expansion & 1-Click OAuth',
      rm2Li1: 'Official GGG OAuth 2.1 1-click sign-in (registration submitted)',
      rm2Li2: 'Expanded regional stat aliases & PoE2 1.x patch presets',
      rm2Li3: 'Official WinGet package (winget install Egoshix13.PoE2Nexus)',
      rm2Li4: 'Signed Windows installers (zero SmartScreen warning)',
      rm3Badge: 'COMING SOON · CLOUD BOT',
      rm3Tag: 'EARLY ACCESS',
      rm3Title: '24/7 Discord Alerts & Conquerors Guild Bot',
      rm3Li1: '24/7 Discord DM alerts (Alva price targets & Blood Moon — even PC off)',
      rm3Li2: 'Private Guild War Map Bot (live citadel defense & frontline pings)',
      rm3Li3: '90-day full-league Alva history + CSV/JSON trader exports',
      rm3Li4: 'Multi-PC Cloud sync for watchlists, Regex presets & alerts',
      supKicker: 'TRANSPARENT COMMUNITY GOAL · ZERO ADS · ZERO OVERWOLF',
      supTitle: 'Help fund Windows SmartScreen signing & the 24/7 Guild Bot',
      supBody:
        'Goal #1 (€15/mo): Official Azure Trusted Signing certificate (removes Windows SmartScreen warnings) + poe2nexus.gg domain. Supporters get VIP #supporters roadmap votes on Discord, 48h early Beta builds & Guild Bot early preview.',
      supKofiBtn: 'Support on Ko-fi',
      supGhBtn: 'GitHub Sponsors',
      perk1: '★ Goal #1: €15/mo SmartScreen Cert',
      perk2: '★ VIP #supporters Roadmap Votes',
      perk3: '★ 48h Early Beta + Guild Bot Preview',
      faqKicker: 'TRANSPARENCY & SAFETY',
      faqTitle: 'GGG Third-Party Policy & FAQ',
      faq1Q: "Is PoE2 Nexus safe and compliant with Grinding Gear Games' ToS?",
      faq1A:
        'Yes. PoE2 Nexus only queries official public read-only GGG APIs (web.poecdn.com & pathofexile.com/api/trade2). It performs zero memory reading, zero DLL injection, zero game-file modification, and zero gameplay macros. Pressing Ctrl+E reads the hovered item via standard clipboard copy (Ctrl+Alt+C / Ctrl+C), the exact same approach used by Awakened PoE Trade and Exiled Exchange 2.',
      faq2Q: 'Why does Windows SmartScreen warn when launching a new open-source .exe?',
      faq2A:
        'Microsoft Defender SmartScreen flags brand-new independent open-source executables until signing reputation builds up. Every PoE2 Nexus installer is compiled transparently on public GitHub Actions directly from the open-source GPLv3 repo, accompanied by SHA256SUMS.txt so anyone can verify or compile from source locally.',
      faq3Q: 'Can I play PoE2 in English while using PoE2 Nexus in French (or vice versa)?',
      faq3A:
        'Yes! PoE2 Nexus preloads both the English and French official GGG Trade2 stat dictionaries (~18,897 templates) simultaneously on startup, so every sub-stat checkbox and Min/Max filter matches 100% regardless of language combination.',
      faq4Q: 'Does PoE2 Nexus require an account, login, or external server?',
      faq4A:
        'No. Everything works immediately out of the box with zero registration in Direct GGG + local SQLite mode. Connecting your Path of Exile account via official OAuth 2.1 PKCE (tokens encrypted locally with Windows DPAPI) is 100% optional.',
      bannerTitle: 'Ready to upgrade your Path of Exile 2 (1.0) setup?',
      bannerSub: 'Free forever. Open source. Built by Exiles, for Exiles.',
      footerDisclaimer: 'Fan-made open-source project, not affiliated with Grinding Gear Games.',
    },
    fr: {
      navFeatures: 'Fonctions',
      navCompare: 'Comparatif',
      navHotkeys: 'Raccourcis',
      navRoadmap: 'Roadmap',
      navFaq: 'ToS & FAQ',
      navDownload: 'Télécharger',
      heroEyebrow: 'PATH OF EXILE 2 (1.0) · CONQUERORS OF WRAECLAST · OPEN SOURCE GPLv3',
      heroTitle: 'Le Command Center <span class="gold">Natif Rust ~5 Mo</span> pour Path of Exile 2',
      heroLead:
        'Zéro Overwolf. Zéro pub. Zéro tracking. Price Check <strong>Ctrl+E</strong> avec sous-stats Min/Max, <strong>Radar Waystone &lt;1ms</strong>, <strong>War Map Conquerors + Timelapse</strong> et <strong>Arbitrage Alva</strong> dans un seul overlay ultra-léger.',
      heroDownload: 'Télécharger pour Windows',
      heroGithub: 'Code Open Source',
      heroDiscord: 'Rejoindre Discord',
      trustSize: '~5 Mo Natif Rust (Tauri v2)',
      trustAds: 'Sans Overwolf · Sans Pub',
      trustTos: 'Conforme ToS GGG (Lecture seule)',
      trustBilingual: 'Double Dico EN + FR (18 897 stats)',
      heroHypeText:
        '<strong>Bientôt :</strong> Alertes Discord 24/7 & Bot Guilde Conquerors · Aidez à financer le certif SmartScreen (objectif 15 €/mois)',
      heroHypeRoadmap: 'Voir Roadmap →',
      demoHint: 'APERÇU INTERACTIF · CLIQUEZ LES MODS',
      demoRareBtn: 'Arme Rare',
      demoWaystoneBtn: 'Radar Waystone',
      demoMedianLabel: 'MÉDIANE TRADE2 LIVE',
      demoSubstatsLabel: 'SOUS-STATS (CLIC POUR ACTIVER)',
      demoAll: 'Tout',
      demoNone: 'Aucun',
      demoArchLabel: 'ARCHÉTYPE DE BUILD',
      demoRegexLabel: 'REGEX COFFRE SYNCHRONISÉE (250 CAR.)',
      statInstaller: 'Installateur Windows NSIS',
      statDict: 'Stats GGG EN + FR chargées',
      statAlva: 'Marchés Alva suivis en direct',
      statTree: 'Nœuds Arbre PoE2 1.0 officiel',
      statFree: 'Gratuit · Licence GPLv3',
      reelKicker: 'VRAIE APP · BOUCLE DE 10 SECONDES',
      reelTitle: 'Découvrez PoE2 Nexus en action avant de télécharger',
      reelSub:
        'Capturé directement sur l’interface desktop : Ctrl+E Rare T1 & affixes libres, Radar Waystone <1 ms, War Map Timelapse (96 frames live) et Mini-HUD Chrono en direct.',
      featKicker: 'UN SEUL OVERLAY · TOUT VOTRE ENDGAME',
      featTitle: 'Conçu nativement pour Path of Exile 2 (1.0)',
      featSub:
        'Fini les 5 onglets navigateur, les overlays Electron lourds et les tableurs. Tout tourne localement en Rust avec historique cloud 24/7 optionnel.',
      ftabPrice: 'Price Check (Ctrl+E)',
      ftabWar: 'War Map Conquerors',
      ftabAlva: 'Arbitrage Alva',
      ftabRegex: 'Regex & Antisèches',
      ftabBuilds: '.build & .filter',
      cmpKicker: 'POURQUOI CHOISIR POE2 NEXUS',
      cmpTitle: 'Vitesse native Rust vs. overlays lourds classiques',
      cmpColFeature: 'Fonctionnalité',
      cmpColOthers: 'Overlays Electron / Overwolf classiques',
      cmpRow1: 'Taille installateur & empreinte RAM',
      cmpRow1Nexus: '~5,1 Mo natif Rust (Tauri v2)',
      cmpRow1Other: '90–150 Mo Electron / Overwolf',
      cmpRow2: 'Pubs, Overwolf, Abonnements, Tracking',
      cmpRow2Nexus: 'Zéro — 100 % Gratuit & Open Source GPLv3',
      cmpRow2Other: 'Pubs, tiers payants ou télémétrie',
      cmpRow3: 'Price Check sous-stats multi-langues',
      cmpRow3Nexus: 'Double EN+FR (18 897 stats) · Min/Max · Roll %',
      cmpRow3Other: 'Une seule langue ou parsing FR cassé',
      cmpRow4: 'War Map Conquerors of Wraeclast',
      cmpRow4Nexus: 'Carte Canvas 2D + Timelapse + Alertes Lune de Sang',
      cmpRow4Other: 'Absent',
      cmpRow5: 'Arbitrage Currency Exchange (Alva)',
      cmpRow5Nexus: 'Scanner de Spreads + Arbitrage Triangulaire + Top 24h',
      cmpRow5Other: 'Prix unitaire basique uniquement',
      cmpRow6: 'Builds publics transparents par CI',
      cmpRow6Nexus: 'GitHub Actions + SHA256SUMS.txt à chaque release',
      cmpRow6Other: 'Installateurs binaires opaques',
      hkKicker: 'FLUIDITÉ EN JEU',
      hkTitle: 'Pensé pour le Plein Écran Fenêtré sans Alt-Tab',
      hk1Title: 'Price Check Rapide',
      hk1Desc: 'Survolez un objet ou Waystone en jeu pour l’estimation Trade2 + Alva et le Radar au curseur.',
      hk2Title: 'Overlay Transparent Complet',
      hk2Desc: 'Affichez ou masquez tout le Command Center par-dessus le jeu sans jamais quitter PoE2.',
      hk3Title: 'War Map Conquerors',
      hk3Desc: 'Accès direct aux territoires de factions, lignes de front, Lunes de Sang et Timelapse.',
      hk4Title: 'Économie Alva & Spreads',
      hk4Desc: 'Consultez les ratios Divine/Exalted/Chaos, hausses 24h, spreads et arbitrages triangulaires.',
      hk5Title: 'Mini-HUD Flottant',
      hk5Desc: 'Barre compacte toujours visible avec verrouillage click-through pour vos alertes.',
      hk6Title: 'Fermeture Instantanée',
      hk6Desc: 'Fermez instantanément le popup ou l’overlay pour reprendre le combat.',
      rmKicker: 'ROADMAP PUBLIQUE · LA SUITE',
      rmTitle: 'Construit avec la commu — Bot Guilde & Alertes Discord 24/7 en approche',
      rmSub:
        'L’overlay desktop reste 100 % gratuit, open-source GPLv3 et sans pub pour toujours. Voici ce qui arrive ensuite.',
      rm1Badge: 'DISPO · v1.5.0',
      rmFreeTag: '100 % GRATUIT',
      rm1Title: 'Command Center & Overlay Natif',
      rm1Li1: 'Price Check Ctrl+E + PoB2 Headless DPS/EHP (FR/DE/ES/RU/PT → EN)',
      rm1Li2: 'Import 1-clic pobb.in, Craft Advisor Alva & Upgrade Sniper scoré PoB2',
      rm1Li3: 'Auto-Loot Dump Tab Div/h (OAuth Stash) + serveur MCP (11 outils)',
      rm1Li4: 'War Map + Timelapse, Arbitrage Alva, Mini-HUD, .build & .filter',
      rm2Badge: 'BIENTÔT · GRATUIT',
      rmFreeTag2: '100 % GRATUIT',
      rm2Title: 'OAuth 1-clic & Multi-langues',
      rm2Li1: 'Connexion officielle GGG OAuth 2.1 en 1 clic (demande envoyée)',
      rm2Li2: 'Alias régionaux étendus & presets patchs PoE2 1.x',
      rm2Li3: 'Installation WinGet officielle (winget install Egoshix13.PoE2Nexus)',
      rm2Li4: 'Installateurs Windows signés (zéro alerte SmartScreen)',
      rm3Badge: 'À VENIR · BOT CLOUD',
      rm3Tag: 'ACCÈS ANTICIPÉ',
      rm3Title: 'Alertes Discord 24/7 & Bot Guilde Conquerors',
      rm3Li1: 'Alertes Discord DM 24/7 (prix Alva & Lune de Sang — même PC éteint)',
      rm3Li2: 'Bot Discord privé pour guildes (défense citadelles & alertes front)',
      rm3Li3: 'Historique ligue complète 90 jours + exports CSV/JSON',
      rm3Li4: 'Synchro Cloud multi-PC (watchlists, presets Regex & alertes)',
      supKicker: 'OBJECTIF COMMUNAUTAIRE TRANSPARENT · ZÉRO PUB · ZÉRO OVERWOLF',
      supTitle: 'Aidez à financer le certificat SmartScreen & le Bot Guilde 24/7',
      supBody:
        'Objectif n°1 (15 €/mois) : Certificat officiel Azure Trusted Signing (supprime l’avertissement Windows SmartScreen) + domaine poe2nexus.gg. Les Supporters débloquent le salon VIP #supporters (vote prioritaire roadmap), les Bêtas 48h en avance et l’aperçu du Bot Guilde.',
      supKofiBtn: 'Soutenir sur Ko-fi',
      supGhBtn: 'GitHub Sponsors',
      perk1: '★ Objectif n°1 : 15 €/mois Certif SmartScreen',
      perk2: '★ Votes VIP #supporters Roadmap',
      perk3: '★ Bêta 48h avant + Aperçu Bot Guilde',
      faqKicker: 'TRANSPARENCE & SÉCURITÉ',
      faqTitle: 'Politique Tiers GGG & FAQ',
      faq1Q: 'PoE2 Nexus est-il autorisé par Grinding Gear Games (ToS) ?',
      faq1A:
        'Oui. PoE2 Nexus interroge exclusivement les APIs publiques officielles GGG en lecture seule (web.poecdn.com & pathofexile.com/api/trade2). Zéro lecture mémoire, zéro injection DLL, zéro modification des fichiers du jeu, zéro macro gameplay. Ctrl+E utilise la copie presse-papiers standard (Ctrl+Alt+C / Ctrl+C), exactement comme Awakened PoE Trade et Exiled Exchange 2.',
      faq2Q: 'Pourquoi Windows SmartScreen avertit-il sur un nouvel exécutable open-source ?',
      faq2A:
        'Microsoft Defender SmartScreen affiche un avertissement générique sur tout nouvel exécutable indépendant tant que la réputation de signature n’est pas établie. Chaque installateur PoE2 Nexus est compilé publiquement via GitHub Actions depuis ce dépôt open-source GPLv3 avec fichier SHA256SUMS.txt vérifiable.',
      faq3Q: 'Puis-je jouer à PoE2 en anglais avec l’application en français (ou inversement) ?',
      faq3A:
        'Oui ! PoE2 Nexus précharge simultanément les dictionnaires officiels GGG anglais et français (~18 897 stats) au démarrage : toutes les cases de sous-stats et bornes Min/Max fonctionnent à 100 % quelle que soit la combinaison.',
      faq4Q: 'Faut-il un compte ou un serveur externe pour utiliser PoE2 Nexus ?',
      faq4A:
        'Non. Tout fonctionne immédiatement sans compte en mode GGG Direct + SQLite local. La connexion OAuth 2.1 PKCE officielle GGG (jetons chiffrés localement via Windows DPAPI) est 100 % optionnelle.',
      bannerTitle: 'Prêt à passer votre setup Path of Exile 2 (1.0) au niveau supérieur ?',
      bannerSub: 'Gratuit pour toujours. Open source. Fait par des Exilés, pour les Exilés.',
      footerDisclaimer: 'Projet communautaire open-source, non affilié à Grinding Gear Games.',
    },
  };

  const SIM_MODS = [
    { id: 'phys', tier: 'P·T1', kind: 'pre', text: '174% increased Physical Damage', min: '148', weight: 6.2, on: true },
    { id: 'flat', tier: 'P·T1', kind: 'pre', text: 'Adds 28 to 54 Physical Damage', min: '35', weight: 4.1, on: true },
    { id: 'aspd', tier: 'S·T1', kind: 'suf', text: '24% increased Attack Speed', min: '20', weight: 2.9, on: true },
    { id: 'melee', tier: 'S·T2', kind: 'suf', text: '+3 to Level of all Melee Skills', min: '3', weight: 1.8, on: false },
  ];

  const WAYSTONE_MODS = [
    {
      text: 'Players have 60% less Recovery Rate of Life and Energy Shield',
      byArch: { bal: 'warn', es: 'critical', ar: 'warn', eva: 'warn', hc: 'critical' },
      regex: 'recov',
    },
    {
      text: 'Monsters have 45% increased Critical Hit Chance & +40% Crit Multiplier',
      byArch: { bal: 'warn', es: 'warn', ar: 'safe', eva: 'warn', hc: 'critical' },
      regex: 'crit',
    },
    {
      text: 'Players are Cursed with Temporal Chains',
      byArch: { bal: 'warn', es: 'warn', ar: 'warn', eva: 'warn', hc: 'warn' },
      regex: 'temp',
    },
    {
      text: 'Players have 40% less Armour / 30% reduced Block Chance',
      byArch: { bal: 'safe', es: 'safe', ar: 'critical', eva: 'safe', hc: 'warn' },
      regex: 'less arm',
    },
    {
      text: 'Monsters have +40% to Accuracy Rating (Bypass Evasion)',
      byArch: { bal: 'safe', es: 'safe', ar: 'safe', eva: 'critical', hc: 'warn' },
      regex: 'accur',
    },
  ];

  const FEATURE_PANELS = {
    price: {
      en: {
        title: 'Surgical Sub-Stat Price Checking at Cursor Speed',
        desc: 'Press Ctrl+E over any item in Path of Exile 2. PoE2 Nexus captures Advanced Mods (Ctrl+Alt+C), highlights Prefix/Suffix tiers & open affixes, and queries live Trade2 over HTTP/2 + Brotli with a 3 min repeat cache.',
        bullets: [
          'Click anywhere on a mod row to toggle ON/OFF with immediate Trade2 re-query.',
          'Editable Min & Max roll bounds (right-click to clear) + Auto / All / None / -15% ↔ Exact buttons.',
          'Simultaneous EN + FR dual dictionary (~18,897 stats) — zero greyed-out checkboxes across client languages.',
          '<1ms Alva instant valuation for currencies, runes, soul cores, omens & catalysts + price-fixer warning.',
        ],
        visual: `<div style="color:#e4c580;margin-bottom:8px;">TRADE2 LIVE PIPELINE · HTTP/2 + BROTLI</div>
<div style="color:#9a9488;line-height:1.8;">
<div>1. Clipboard Capture <span style="color:#3db885;">(Ctrl+Alt+C · 8ms)</span></div>
<div>2. Dual EN+FR 3-Stage Stat Matcher <span style="color:#3db885;">(18,897 stats)</span></div>
<div>3. Instant Alva Check <span style="color:#3db885;">(&lt;1ms local)</span></div>
<div>4. Trade2 Search + Progressive Stream <span style="color:#e4c580;">(~110ms)</span></div>
<div>5. 3 min LRU Cache on Filter Toggle <span style="color:#5bb8e8;">(&lt;1ms repeat)</span></div>
</div>`,
      },
      fr: {
        title: 'Price Check chirurgical par sous-stats au curseur',
        desc: 'Appuyez sur Ctrl+E sur un objet en jeu. PoE2 Nexus capture les mods avancés (Ctrl+Alt+C), affiche les tiers Préfixe/Suffixe et affixes ouverts, puis interroge Trade2 en direct (HTTP/2 + Brotli + cache 3 min).',
        bullets: [
          'Cliquez n’importe où sur une ligne de mod pour l’inclure/exclure avec re-recherche live.',
          'Bornes Min ET Max éditables (clic droit pour vider) + boutons Auto / Tout / Aucun / -15% ↔ Exact.',
          'Double dictionnaire EN + FR simultané (~18 897 stats) — aucune case bloquée même en jeu anglais + app française.',
          'Estimation Alva <1ms sur monnaies, runes, omens & fragments + détection anti price-fixers.',
        ],
        visual: `<div style="color:#e4c580;margin-bottom:8px;">PIPELINE TRADE2 LIVE · HTTP/2 + BROTLI</div>
<div style="color:#9a9488;line-height:1.8;">
<div>1. Capture Presse-Papiers <span style="color:#3db885;">(Ctrl+Alt+C · 8ms)</span></div>
<div>2. Matcher 3 niveaux EN+FR <span style="color:#3db885;">(18 897 stats)</span></div>
<div>3. Prix Alva Instantané <span style="color:#3db885;">(&lt;1ms local)</span></div>
<div>4. Recherche Trade2 + Streaming <span style="color:#e4c580;">(~110ms)</span></div>
<div>5. Cache LRU 3 min sur bascule <span style="color:#5bb8e8;">(&lt;1ms)</span></div>
</div>`,
      },
    },
    war: {
      en: {
        title: 'Conquerors of Wraeclast — Tactical Atlas War Map',
        desc: 'Track the global faction war across Standard, Hardcore, SSF, and HC SSF on a butter-smooth Canvas 2D map with territory halos, enemy frontline vectors, and historical Timelapse.',
        bullets: [
          '4 tactical heatmaps: Factions & Frontlines, Commander Density, Relative Strength, Frontline Risk.',
          'Watch any Citadel or Commander account and receive discreet in-game toast alerts (Blood Moon, Under Attack, Captured).',
          'Historical Timelapse scrubbing powered by local SQLite snapshots or 24/7 Cloudflare D1 collector.',
        ],
        visual: `<svg viewBox="0 0 360 190" style="width:100%;height:auto;display:block;" aria-label="War Map tactical preview">
  <rect width="360" height="190" fill="#070709"/>
  <circle cx="95" cy="88" r="54" fill="rgba(91,184,232,0.12)" stroke="rgba(91,184,232,0.35)" stroke-dasharray="4 3"/>
  <circle cx="255" cy="78" r="56" fill="rgba(217,155,56,0.12)" stroke="rgba(217,155,56,0.35)" stroke-dasharray="4 3"/>
  <circle cx="182" cy="142" r="46" fill="rgba(217,72,72,0.12)" stroke="rgba(217,72,72,0.45)" stroke-dasharray="4 3"/>
  <line x1="95" y1="88" x2="182" y2="142" stroke="#d94848" stroke-width="1.5" stroke-dasharray="3 3"/>
  <line x1="255" y1="78" x2="182" y2="142" stroke="#e4c580" stroke-width="1.5" stroke-dasharray="3 3"/>
  <line x1="95" y1="88" x2="255" y2="78" stroke="rgba(255,255,255,0.2)" stroke-width="1"/>
  <circle cx="95" cy="88" r="7" fill="#5bb8e8"/><text x="64" y="72" fill="#5bb8e8" font-size="10">EZOMYTE · 41%</text>
  <circle cx="255" cy="78" r="7" fill="#d99b38"/><text x="218" y="60" fill="#e4c580" font-size="10">MARAKETH · 34%</text>
  <circle cx="182" cy="142" r="8" fill="#d94848" stroke="#fff" stroke-width="1.5"/><text x="132" y="176" fill="#ff9e9e" font-size="10">BLOOD MOON #18 · KARUI</text>
</svg>`,
      },
      fr: {
        title: 'Conquerors of Wraeclast — War Map Tactique',
        desc: 'Suivez la guerre mondiale des factions sur les 4 ligues (SC, HC, SSF, HC SSF) via une carte Canvas 2D fluide avec halos de territoires, lignes de front ennemies et Timelapse historique.',
        bullets: [
          '4 cartes thermiques : Factions & Frontières, Densité de Commandants, Force Relative, Vulnérabilité.',
          'Épinglez n’importe quelle Citadelle ou Compte pour recevoir des toasts discrets en jeu (Lune de Sang, Attaque, Capture).',
          'Timelapse historique alimenté par SQLite local ou le collecteur 24/7 Cloudflare D1.',
        ],
        visual: `<svg viewBox="0 0 360 190" style="width:100%;height:auto;display:block;" aria-label="Aperçu War Map">
  <rect width="360" height="190" fill="#070709"/>
  <circle cx="95" cy="88" r="54" fill="rgba(91,184,232,0.12)" stroke="rgba(91,184,232,0.35)" stroke-dasharray="4 3"/>
  <circle cx="255" cy="78" r="56" fill="rgba(217,155,56,0.12)" stroke="rgba(217,155,56,0.35)" stroke-dasharray="4 3"/>
  <circle cx="182" cy="142" r="46" fill="rgba(217,72,72,0.12)" stroke="rgba(217,72,72,0.45)" stroke-dasharray="4 3"/>
  <line x1="95" y1="88" x2="182" y2="142" stroke="#d94848" stroke-width="1.5" stroke-dasharray="3 3"/>
  <line x1="255" y1="78" x2="182" y2="142" stroke="#e4c580" stroke-width="1.5" stroke-dasharray="3 3"/>
  <line x1="95" y1="88" x2="255" y2="78" stroke="rgba(255,255,255,0.2)" stroke-width="1"/>
  <circle cx="95" cy="88" r="7" fill="#5bb8e8"/><text x="64" y="72" fill="#5bb8e8" font-size="10">EZOMYTE · 41%</text>
  <circle cx="255" cy="78" r="7" fill="#d99b38"/><text x="218" y="60" fill="#e4c580" font-size="10">MARAKETH · 34%</text>
  <circle cx="182" cy="142" r="8" fill="#d94848" stroke="#fff" stroke-width="1.5"/><text x="128" y="176" fill="#ff9e9e" font-size="10">LUNE DE SANG #18 · KARUI</text>
</svg>`,
      },
    },
    alva: {
      en: {
        title: 'Alva Currency Exchange — Spreads & Triangular Arbitrage',
        desc: 'Powered directly by GGG’s official hourly Currency Exchange digest across 3,300+ markets and 1,715 bilingual PoE2 1.0 items with official icons.',
        bullets: [
          'Live VWAP prices in Divine / Exalted / Chaos, 24h Top Gainers & Losers strip, and hourly price + volume charts.',
          'Spread Scanner with automatic fat-finger outlier rejection — spot liquid buy-low / sell-high margins.',
          'Triangular Arbitrage loop detector (e.g. Divine → Soul Core → Exalted → Divine) + custom price alert triggers.',
        ],
        visual: `<div style="color:#e4c580;margin-bottom:10px;">ALVA LIVE EXCHANGE · CONQUERORS SC</div>
<div style="display:grid;gap:7px;color:#ece7dc;">
  <div style="display:flex;justify-content:space-between;border-bottom:1px solid rgba(255,255,255,0.08);padding-bottom:6px;">
    <span>1 Divine Orb</span><span style="color:#e4c580;">224.5 Ex · 25.2 Chaos</span>
  </div>
  <div style="display:flex;justify-content:space-between;">
    <span>Omen of Whittling</span><span style="color:#3db885;">+18.4% (24h) · 3.9 Div</span>
  </div>
  <div style="display:flex;justify-content:space-between;">
    <span>Spread · Perfect Jeweller</span><span style="color:#3db885;">+9.2% net · Vol 410 Div</span>
  </div>
  <div style="display:flex;justify-content:space-between;">
    <span>Triangular Loop · DIV→EX→CHA</span><span style="color:#5bb8e8;">+4.1% edge · Liquid</span>
  </div>
</div>`,
      },
      fr: {
        title: 'Économie Alva — Spreads & Arbitrage Triangulaire',
        desc: 'Alimenté en direct par l’API officielle horaire du Currency Exchange GGG sur 3 300+ marchés et 1 715 objets PoE2 1.0 bilingues avec icônes officielles.',
        bullets: [
          'Prix VWAP en Divine / Exalted / Chaos, ruban Top Hausses/Baisses 24h et graphiques prix + volume.',
          'Scanner de Spreads avec filtrage automatique anti fat-finger pour repérer les marges liquides.',
          'Détecteur d’Arbitrage Triangulaire (ex. Divine → Soul Core → Exalted → Divine) + alertes de seuil de prix.',
        ],
        visual: `<div style="color:#e4c580;margin-bottom:10px;">MARCHÉ ALVA LIVE · CONQUERORS SC</div>
<div style="display:grid;gap:7px;color:#ece7dc;">
  <div style="display:flex;justify-content:space-between;border-bottom:1px solid rgba(255,255,255,0.08);padding-bottom:6px;">
    <span>1 Orbe Divin</span><span style="color:#e4c580;">224.5 Ex · 25.2 Chaos</span>
  </div>
  <div style="display:flex;justify-content:space-between;">
    <span>Omen of Whittling</span><span style="color:#3db885;">+18.4% (24h) · 3.9 Div</span>
  </div>
  <div style="display:flex;justify-content:space-between;">
    <span>Spread · Perfect Jeweller</span><span style="color:#3db885;">+9.2% net · Vol 410 Div</span>
  </div>
  <div style="display:flex;justify-content:space-between;">
    <span>Boucle Triangulaire</span><span style="color:#5bb8e8;">+4.1% marge · Liquide</span>
  </div>
</div>`,
      },
    },
    regex: {
      en: {
        title: 'Waystone Regex Builder & Bilingual Endgame Cheat Sheets',
        desc: 'Roll 50 Waystones in 10 seconds without bricking your build. Pick your danger mods once — they power both your Stash Regex and your Ctrl+E Hazard Radar.',
        bullets: [
          'Live 250-character PoE2 stash search limit meter with 1-click clipboard copy.',
          'Vendor & Stash Regex Builder (movement speed, +skills, sockets, rarity, quality).',
          'Built-in EN/FR cheat sheets: Trial of the Sekhemas, Trial of Chaos, iLvl & Omen Crafting, Endgame Caps.',
        ],
        visual: `<div style="color:#e4c580;margin-bottom:8px;">WAYSTONE REGEX · 44 / 250 CHARS</div>
<div style="background:#050506;border:1px solid rgba(200,162,88,0.3);padding:8px;color:#f2dfb3;margin-bottom:10px;">
  !"recov|temp|ele weak|less arm|penetr" "quant"
</div>
<div style="color:#9a9488;font-size:11px;">Synced live with Ctrl+E Hazard Radar · Sekhemas · Chaos Trials · iLvl Crafting</div>`,
      },
      fr: {
        title: 'Générateur Regex Waystones & Antisèches Endgame',
        desc: 'Rollez 50 Waystones en 10 secondes sans jamais brick votre build. Vos mods dangereux alimentent à la fois la Regex coffre et votre Radar Ctrl+E.',
        bullets: [
          'Compteur 250 caractères en temps réel (limite du coffre PoE2) avec copie 1-clic.',
          'Constructeur Regex Marchands & Coffre (vitesse de déplacement, +niveaux, châsses, rareté).',
          'Antisèches bilingues intégrées : Épreuve des Sekhemas, Épreuve du Chaos, Craft iLvl/Omens et Caps Endgame.',
        ],
        visual: `<div style="color:#e4c580;margin-bottom:8px;">REGEX WAYSTONE · 44 / 250 CAR.</div>
<div style="background:#050506;border:1px solid rgba(200,162,88,0.3);padding:8px;color:#f2dfb3;margin-bottom:10px;">
  !"recov|temp|ele weak|less arm|penetr" "quant"
</div>
<div style="color:#9a9488;font-size:11px;">Synchronisé avec Radar Ctrl+E · Sekhemas · Chaos · Craft iLvl &amp; Caps</div>`,
      },
    },
    builds: {
      en: {
        title: 'Native .build Planner, .filter Advisor & Client.txt Session',
        desc: 'Tight, read-safe local integration with your Path of Exile 2 Documents folder — zero game-file tampering, automatic backups before every save.',
        bullets: [
          'Official GGG PoE2 1.0 Passive Tree (5,593 nodes) with BFS auto-pathing and 1-click install to BuildPlanner/.',
          'Loot Filter Linter & Alva Advisor: flags valuable live items hidden by your .filter with automatic .nexus-backups/.',
          'Read-only Client.txt tracker: maps/hour, deaths, parsed trade whispers + 1-click ToS-safe copy replies.',
          'Optional OAuth 2.1 PKCE account sync with Windows DPAPI encrypted local vault.',
        ],
        visual: `<div style="color:#e4c580;margin-bottom:8px;">LOCAL POE2 DOCUMENTS INTEGRATION</div>
<div style="color:#9a9488;line-height:1.8;">
<div>▸ BuildPlanner/*.build <span style="color:#3db885;">(5,593 GGG nodes · BFS)</span></div>
<div>▸ *.filter + .nexus-backups/ <span style="color:#3db885;">(Alva Advisor)</span></div>
<div>▸ Client.txt tail <span style="color:#5bb8e8;">(Read-only · Maps/hr · Whispers)</span></div>
<div>▸ OAuth 2.1 PKCE <span style="color:#e4c580;">(Windows DPAPI Vault)</span></div>
</div>`,
      },
      fr: {
        title: 'Build Planner (.build), Conseiller .filter & Session Client.txt',
        desc: 'Intégration locale sécurisée avec votre dossier Documents Path of Exile 2 — sauvegardes automatiques avant chaque écriture.',
        bullets: [
          'Arbre passif officiel PoE2 1.0 (5 593 nœuds) avec chemin auto BFS et installation 1-clic dans BuildPlanner/.',
          'Linter de Filtres & Conseiller Alva : détecte les items précieux masqués par votre .filter avec backup auto.',
          'Suivi Client.txt en lecture seule : maps/heure, morts, whispers trade + réponses copiables 1-clic.',
          'Synchro compte OAuth 2.1 PKCE optionnelle chiffrée par Windows DPAPI.',
        ],
        visual: `<div style="color:#e4c580;margin-bottom:8px;">INTÉGRATION LOCALE PATH OF EXILE 2</div>
<div style="color:#9a9488;line-height:1.8;">
<div>▸ BuildPlanner/*.build <span style="color:#3db885;">(5 593 nœuds GGG · BFS)</span></div>
<div>▸ *.filter + .nexus-backups/ <span style="color:#3db885;">(Conseiller Alva)</span></div>
<div>▸ Suivi Client.txt <span style="color:#5bb8e8;">(Lecture seule · Maps/h)</span></div>
<div>▸ OAuth 2.1 PKCE <span style="color:#e4c580;">(Coffre Windows DPAPI)</span></div>
</div>`,
      },
    },
  };

  let lang = (navigator.language || 'en').toLowerCase().startsWith('fr') ? 'fr' : 'en';
  let activeArch = 'es';
  let activeFeature = 'price';

  function applyTranslations() {
    const dict = COPY[lang] || COPY.en;
    document.documentElement.lang = lang;
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      const key = el.getAttribute('data-i18n');
      if (!key || !(key in dict)) return;
      if (key === 'heroTitle' || key === 'heroLead' || key === 'heroHypeText') {
        el.innerHTML = dict[key];
      } else {
        el.textContent = dict[key];
      }
    });
    const langBtn = document.getElementById('lang-toggle');
    if (langBtn) langBtn.textContent = lang === 'en' ? 'FR' : 'EN';
    renderFeaturePanel();
    renderWaystoneDemo();
  }

  function renderRareDemo() {
    const list = document.getElementById('sim-mod-list');
    if (!list) return;
    list.innerHTML = '';
    let score = 0.4;
    let activeCount = 0;

    SIM_MODS.forEach((m) => {
      if (m.on) {
        score += m.weight;
        activeCount++;
      }
      const row = document.createElement('div');
      row.className = `mod-row${m.on ? ' on' : ''}`;
      row.innerHTML = `
        <span class="mod-check">${m.on ? '✓' : ''}</span>
        <span class="tier-tag ${m.kind === 'suf' ? 'suf' : ''}">${m.tier}</span>
        <span class="mod-text">${m.text}</span>
        <span class="mod-min">≥${m.min}</span>
      `;
      row.addEventListener('click', () => {
        m.on = !m.on;
        renderRareDemo();
      });
      list.appendChild(row);
    });

    const priceEl = document.getElementById('sim-price');
    const matchesEl = document.getElementById('sim-matches');
    const l1 = document.getElementById('sim-l1');
    const l2 = document.getElementById('sim-l2');
    const l3 = document.getElementById('sim-l3');

    const est = Math.max(0.2, Number(score.toFixed(1)));
    const count = activeCount === 0 ? 4820 : activeCount === 1 ? 610 : activeCount === 2 ? 94 : activeCount === 3 ? 18 : 4;
    const ms = activeCount === 0 ? 78 : activeCount === 3 ? 112 : 96;

    if (priceEl) priceEl.innerHTML = `${est.toFixed(1)} <span class="unit">Div</span>`;
    if (matchesEl) {
      matchesEl.textContent =
        lang === 'fr' ? `${count} annonces · ${ms}ms` : `${count} listings · ${ms}ms`;
    }
    if (l1) l1.textContent = `${(est * 0.9).toFixed(1)} Div`;
    if (l2) l2.textContent = `${est.toFixed(1)} Div`;
    if (l3) l3.textContent = `${(est * 1.12).toFixed(1)} Div`;
  }

  function renderWaystoneDemo() {
    const list = document.getElementById('ws-hazard-list');
    const verdict = document.getElementById('ws-verdict');
    const regexCode = document.getElementById('ws-regex-code');
    if (!list) return;

    list.innerHTML = '';
    let hasCrit = false;
    let hasWarn = false;
    const blocked = [];

    WAYSTONE_MODS.forEach((m) => {
      const sev = m.byArch[activeArch] || 'safe';
      if (sev === 'critical') {
        hasCrit = true;
        blocked.push(m.regex);
      } else if (sev === 'warn') {
        hasWarn = true;
        blocked.push(m.regex);
      }
      const label =
        sev === 'critical'
          ? 'BRICK'
          : sev === 'warn'
            ? lang === 'fr' ? 'RISQUE' : 'WARN'
            : 'OK';
      const row = document.createElement('div');
      row.className = `hazard-row ${sev}`;
      row.innerHTML = `<span>${m.text}</span><span class="hazard-pill">${label}</span>`;
      list.appendChild(row);
    });

    if (verdict) {
      verdict.className = `kbd-badge ${hasCrit ? 'danger-badge' : hasWarn ? 'warn-badge' : 'safe-badge'}`;
      verdict.textContent = hasCrit
        ? lang === 'fr' ? 'DANGER' : 'BRICKED'
        : hasWarn
          ? lang === 'fr' ? 'PRUDENCE' : 'CAUTION'
          : 'SAFE';
    }
    if (regexCode) {
      regexCode.textContent = blocked.length ? `!"${blocked.join('|')}"` : '"quant"';
    }
  }

  function renderFeaturePanel() {
    const panel = document.getElementById('feature-panel');
    if (!panel) return;
    const data = (FEATURE_PANELS[activeFeature] || FEATURE_PANELS.price)[lang];
    const bulletsHtml = data.bullets.map((b) => `<li><span>${b}</span></li>`).join('');
    panel.innerHTML = `
      <div>
        <h3 class="fp-title">${data.title}</h3>
        <p class="fp-desc">${data.desc}</p>
        <ul class="fp-bullets">${bulletsHtml}</ul>
      </div>
      <div class="fp-visual">${data.visual}</div>
    `;
  }

  async function hydrateLatestGitHubRelease() {
    try {
      const res = await fetch('https://api.github.com/repos/Egoshix13/poe2-nexus/releases/latest', {
        headers: { Accept: 'application/vnd.github+json' },
      });
      if (!res.ok) return;
      const rel = await res.json();
      const tag = typeof rel.tag_name === 'string' ? rel.tag_name : '';
      const cleanVer = tag.replace(/^v/i, '').trim();
      if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(cleanVer)) return;

      const assets = Array.isArray(rel.assets) ? rel.assets : [];
      const isTrustedReleaseUrl = (raw) => {
        if (typeof raw !== 'string') return false;
        try {
          const u = new URL(raw);
          return (
            u.protocol === 'https:' &&
            u.hostname === 'github.com' &&
            !u.username &&
            !u.password &&
            !u.search &&
            !u.hash &&
            u.pathname.startsWith('/Egoshix13/poe2-nexus/releases/download/') &&
            !u.pathname.includes('..')
          );
        } catch {
          return false;
        }
      };
      const exeAsset = assets.find(
        (a) =>
          typeof a?.name === 'string' &&
          a.name.toLowerCase().endsWith('-setup.exe') &&
          isTrustedReleaseUrl(a.browser_download_url)
      );

      const navVer = document.getElementById('nav-version');
      const footVer = document.getElementById('footer-version');
      const heroMeta = document.getElementById('hero-download-meta');
      if (navVer) navVer.textContent = `v${cleanVer}`;
      if (footVer) footVer.textContent = `v${cleanVer}`;

      if (exeAsset) {
        const mb =
          typeof exeAsset.size === 'number' && Number.isFinite(exeAsset.size) && exeAsset.size > 0
            ? (exeAsset.size / (1024 * 1024)).toFixed(1)
            : '5.1';
        if (heroMeta) heroMeta.textContent = `v${cleanVer} · ${mb} MB`;
        ['nav-download', 'hero-download-btn', 'footer-download-btn'].forEach((id) => {
          const el = document.getElementById(id);
          if (el) el.setAttribute('href', exeAsset.browser_download_url);
        });
      }
    } catch {
      // Static fallback links remain active when offline or pre-publish
    }
  }

  // Event bindings
  document.getElementById('lang-toggle')?.addEventListener('click', () => {
    lang = lang === 'en' ? 'fr' : 'en';
    applyTranslations();
    renderRareDemo();
  });

  document.querySelectorAll('.demo-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-demo');
      document.querySelectorAll('.demo-tab').forEach((b) => b.classList.toggle('active', b === btn));
      document.getElementById('demo-rare')?.classList.toggle('hidden', target !== 'rare');
      document.getElementById('demo-waystone')?.classList.toggle('hidden', target !== 'waystone');
    });
  });

  document.getElementById('sim-auto')?.addEventListener('click', () => {
    SIM_MODS[0].on = true;
    SIM_MODS[1].on = true;
    SIM_MODS[2].on = true;
    SIM_MODS[3].on = false;
    renderRareDemo();
  });

  document.getElementById('sim-all')?.addEventListener('click', () => {
    SIM_MODS.forEach((m) => (m.on = true));
    renderRareDemo();
  });

  document.getElementById('sim-none')?.addEventListener('click', () => {
    SIM_MODS.forEach((m) => (m.on = false));
    renderRareDemo();
  });

  document.querySelectorAll('#ws-arch-btns button').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeArch = btn.getAttribute('data-arch') || 'es';
      document.querySelectorAll('#ws-arch-btns button').forEach((b) => b.classList.toggle('active', b === btn));
      renderWaystoneDemo();
    });
  });

  document.querySelectorAll('.ftab').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeFeature = btn.getAttribute('data-ftab') || 'price';
      document.querySelectorAll('.ftab').forEach((b) => {
        const isActive = b === btn;
        b.classList.toggle('active', isActive);
        b.setAttribute('aria-selected', isActive ? 'true' : 'false');
      });
      renderFeaturePanel();
    });
  });

  applyTranslations();
  renderRareDemo();
  void hydrateLatestGitHubRelease();
})();
