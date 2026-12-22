(() => {
  'use strict';

  const LANG_STORAGE_KEY = 'poe2nexus_web_lang';
  const RELEASE_CACHE_KEY = 'poe2nexus_web_release_v1';
  const PULSE_CACHE_KEY = 'poe2nexus_web_pulse_v1';
  const WORKER_BASE = 'https://poe2-nexus-worker.voltautonome.workers.dev';

  const COPY = {
    en: {
      skipToContent: 'Skip to main content',
      navFeatures: 'Features',
      navCompare: 'Why Nexus',
      navHotkeys: 'Hotkeys',
      navRoadmap: 'Roadmap',
      navFaq: 'ToS & FAQ',
      navDownload: 'Download',
      heroEyebrow: 'PATH OF EXILE 2 (1.0) · CONQUERORS OF WRAECLAST · GPLv3 OPEN SOURCE',
      heroTitle: 'The <span class="gold">~5.2 MB Native Rust</span> Command Center for Path of Exile 2',
      heroLead:
        'Zero Overwolf. Zero ads. Zero telemetry. Instant <strong>Ctrl+E</strong> sub-stat price checking with <strong>Headless PoB2 DPS/EHP deltas</strong>, <strong>Alva Craft Advisor</strong>, <strong>Upgrade Sniper</strong>, <strong>&lt;1ms Waystone Radar</strong>, and <strong>Conquerors War Map + Timelapse</strong> in one featherweight overlay.',
      heroDownload: 'Download for Windows',
      heroGithub: 'Open Source',
      heroDiscord: 'Join Discord',
      trustSize: '~5.2 MB Native Rust (Tauri v2)',
      trustAds: 'No Overwolf · Zero Telemetry',
      trustTos: 'Read-Only, No Memory Reading',
      trustBilingual: '6-Lang PoB2 + Multi-Locale Trade2',
      heroHypeText:
        '<strong>Coming Soon:</strong> 24/7 Discord Alerts & Conquerors Guild Bot · Help fund SmartScreen signing (€15/mo goal)',
      heroHypeRoadmap: 'Roadmap →',
      demoHint: 'INTERACTIVE PREVIEW · CLICK TO TEST',
      demoRareBtn: 'Rare + Craft',
      demoPob2Btn: 'PoB2 DPS',
      demoWaystoneBtn: 'Waystone',
      demoOpenPrefix: '+1 OPEN PREFIX',
      demoMedianLabel: 'LIVE TRADE2 MEDIAN',
      demoNoFixers: '✓ No price-fixers detected',
      demoCraftTag: 'ALVA CRAFT ADVISOR',
      demoCraftNote: 'Open Prefix · Greater Exalt Slam ≈ 0.14 Div',
      demoSubstatsLabel: 'SUB-STATS (CLICK OR SPACE)',
      demoAll: 'All',
      demoNone: 'None',
      demoAge1: '2m ago',
      demoAge2: '6m ago',
      demoAge3: '11m ago',
      demoTagInstant: 'INSTANT',
      demoTagOnline: 'ONLINE',
      demoPob2DpsLbl: 'FULL DPS DELTA',
      demoPob2EhpLbl: 'EHP DELTA',
      demoPob2ScoreLbl: 'SNIPER VALUE',
      demoPob2PickLbl: 'COMPARE CANDIDATE',
      demoCandWeapon: 'Weapon',
      demoCandRing: 'Ring',
      demoCandBoots: 'Boots',
      demoPob2FooterLbl: '1-CLICK POBB.IN IMPORT · EQUIP LOCALLY',
      demoWaystoneSub: 'Waystone (Tier 15) · Corrupted · +142% Waystone Drop',
      demoArchLabel: 'BUILD ARCHETYPE',
      demoRegexLabel: 'SYNCED STASH REGEX (250-CHAR SAFE)',
      demoLocalMs: '<1ms LOCAL',
      pulseLabel: 'LIVE WRAECLAST PULSE · CONQUERORS SC',
      pulseDivineKey: '1 DIVINE',
      pulseWarKey: 'WAR MAP',
      pulseBmKey: 'BLOOD MOON',
      statInstaller: 'Windows NSIS Installer',
      statDict: 'PoB2 + Multi-Locale Trade2',
      statAlva: 'Live Alva Markets Tracked',
      statTree: 'Official PoE2 1.0 Tree Nodes',
      statFree: 'Free · GPLv3 Open Source',
      reelKicker: 'REAL APP · 10-SECOND HD LOOP',
      reelTitle: 'See PoE2 Nexus in action before you download',
      reelSub:
        'Captured straight from the live desktop UI: Ctrl+E Rare T1 tiers & open affixes, <1ms Waystone Hazard Radar, 96-frame War Map Timelapse, and the ticking Mini-HUD Chrono.',
      reelPause: 'Pause',
      reelPill1: '1. Ctrl+E Rare T1 & PoB2',
      reelPill2: '2. <1ms Waystone Radar',
      reelPill3: '3. Live War Map Timelapse',
      reelPill4: '4. Always-On-Top Mini-HUD',
      reelHdLink: 'Open HD MP4 (293 KB) ↗',
      featKicker: 'ONE OVERLAY · EVERY ENDGAME WORKFLOW',
      featTitle: 'Built from scratch for Path of Exile 2 (1.0)',
      featSub:
        'Stop juggling 5 browser tabs, bloated Electron overlays, and spreadsheets. Everything runs locally in Rust with optional 24/7 cloud history.',
      ftabPrice: 'Price Check (Ctrl+E)',
      ftabPob2: 'PoB2 & Upgrade Sniper',
      ftabWar: 'Conquerors War Map',
      ftabAlva: 'Alva Arbitrage',
      ftabRegex: 'Regex & Cheat Sheets',
      ftabBuilds: 'Builds, Filters & MCP',
      cmpKicker: 'WHY SWITCH TO POE2 NEXUS',
      cmpTitle: 'Native Rust speed vs. heavy legacy overlays',
      cmpColFeature: 'Capability',
      cmpColOthers: 'Typical Electron / Overwolf Overlays',
      cmpRow1: 'Installer & Memory Footprint',
      cmpRow1Nexus: '~5.2 MB native Rust (Tauri v2)',
      cmpRow1Other: '90–150 MB Electron / Overwolf',
      cmpRow2: 'Ads, Overwolf, Paid Tiers, Telemetry',
      cmpRow2Nexus: 'Zero — 100% Free & GPLv3 Open Source',
      cmpRow2Other: 'Ads, subscriptions or background trackers',
      cmpRow7: 'Headless PoB2 DPS/EHP & Upgrade Sniper',
      cmpRow7Nexus: 'Built-in LuaJIT deltas + 1-click pobb.in + Craft Advisor',
      cmpRow7Other: 'Manual copy-paste into separate PoB2 window',
      cmpRow3: 'Multi-Language Price Check & PoB2',
      cmpRow3Nexus: '6-Lang PoB2 (FR/DE/ES/RU/PT → EN) + 7-Locale Trade2',
      cmpRow3Other: 'Single-language or broken non-EN client parsing',
      cmpRow4: 'Conquerors of Wraeclast War Map',
      cmpRow4Nexus: 'Full Canvas 2D Map + Timelapse + Blood Moon Alerts',
      cmpRow4Other: 'Not included',
      cmpRow5: 'Alva Arbitrage & Dump Tab Div/h',
      cmpRow5Nexus: 'Spreads + Triangular Arbitrage + Auto-Loot Stash Div/h',
      cmpRow5Other: 'Basic unit lookup only',
      cmpRow8: 'AI / Automation Integration',
      cmpRow8Nexus: 'Included @poe2-nexus/mcp stdio server (17 tools)',
      cmpRow8Other: 'Closed, no local API or MCP server',
      cmpRow6: 'Public Transparent CI Builds',
      cmpRow6Nexus: 'GitHub Actions + SHA256SUMS.txt every release',
      cmpRow6Other: 'Opaque binary installers',
      hkKicker: 'INSTANT IN-GAME FLOW',
      hkTitle: 'Built for Windowed Fullscreen muscle memory',
      hk1Title: 'Quick Price Check & PoB2',
      hk1Desc:
        'Hover any item or Waystone in PoE2 for cursor-anchored Trade2 + Alva valuation, PoB2 DPS/EHP delta, Craft Advisor & Hazard Radar.',
      hk2Title: 'Full Transparent Overlay',
      hk2Desc: 'Summon or dismiss the full Command Center directly over your game without Alt-Tabbing.',
      hk3Title: 'Conquerors War Map',
      hk3Desc: 'Jump straight to live faction territories, frontlines, Blood Moon citadels & Timelapse.',
      hk4Title: 'Alva Economy & Spreads',
      hk4Desc: 'Check live Divine/Exalted/Chaos ratios, 24h movers, spreads and triangular arbitrage.',
      hk5Title: 'Floating Mini-HUD',
      hk5Desc: 'Compact always-on-top faction, Session Div/h & watch counter bar with click-through lock support.',
      hk6Title: 'Instant Dismiss',
      hk6Desc: 'Close any popup or overlay immediately and return focus straight back to combat.',
      rmKicker: "PUBLIC ROADMAP · WHAT'S COMING NEXT",
      rmTitle: 'Built with the community — 24/7 Guild Bot & Cloud Alerts incoming',
      rmSub:
        'The desktop overlay stays 100% free, GPLv3 open-source, and ad-free forever. Here is what we are shipping next.',
      rm1Badge: 'LIVE · v1.7.0',
      rmFreeTag: '100% FREE',
      rm1Title: 'Core Command Center & Overlay',
      rm1Li1: 'Ctrl+E Price Check + PoB2 Headless DPS/EHP Deltas (EN/FR/DE/ES/RU/PT)',
      rm1Li2: '1-Click pobb.in Import, Alva Craft Advisor & PoB2-Scored Upgrade Sniper',
      rm1Li3: 'Dump Tab Auto-Loot Div/h (OAuth Stash) + @poe2-nexus/mcp (17 tools)',
      rm1Li4: 'War Map + Timelapse, Alva Arbitrage, Session HUD, .build & .filter',
      rm2Badge: 'NEXT · FREE',
      rmFreeTag2: '100% FREE',
      rm2Title: 'Global Expansion & 1-Click OAuth',
      rm2Li1: 'GGG OAuth 2.1 1-click sign-in (on hold: GGG is not processing new app registrations)',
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
      faq1Q: 'Is PoE2 Nexus allowed by Grinding Gear Games?',
      faq1A:
        'GGG does not certify third-party tools, and PoE2 Nexus is not affiliated with or endorsed by Grinding Gear Games in any way. The War Map and Currency Exchange use public APIs documented by GGG (web.poecdn.com). Price checks use the trade website’s own endpoints (pathofexile.com/api/trade2), which are not part of GGG’s documented developer API. It performs zero memory reading, zero DLL injection, zero game-file modification, and zero gameplay macros: one Ctrl+E press sends one item copy (Ctrl+Alt+C).',
      faq2Q: 'Why does Windows SmartScreen warn when launching a new open-source .exe?',
      faq2A:
        'Microsoft Defender SmartScreen flags brand-new independent open-source executables until signing reputation builds up. Every PoE2 Nexus installer is compiled transparently on public GitHub Actions directly from the open-source GPLv3 repo, accompanied by SHA256SUMS.txt so anyone can verify or compile from source locally.',
      faq3Q: 'Does PoE2 Nexus work if I play PoE2 in French, German, Spanish, Russian, or Portuguese?',
      faq3A:
        'Yes! PoE2 Nexus loads official GGG multi-locale Trade2 stat dictionaries (EN/FR/DE/ES/RU/PT/KO) and includes a deterministic 6-language → EN item translator for Headless PoB2 DPS/EHP evaluation — so every sub-stat checkbox and PoB2 delta works regardless of game language.',
      faq4Q: 'Does PoE2 Nexus require an account, login, or external server?',
      faq4A:
        'No. Everything works immediately out of the box with zero registration in Direct GGG + local SQLite mode. Connecting your Path of Exile account via official OAuth 2.1 PKCE (tokens encrypted locally with Windows DPAPI) is 100% optional.',
      bannerTitle: 'Ready to upgrade your Path of Exile 2 (1.0) setup?',
      bannerSub: 'Free forever. Open source. Built by Exiles, for Exiles.',
      footerDisclaimer: 'Fan-made open-source project, not affiliated with or endorsed by Grinding Gear Games in any way.',
    },
    fr: {
      skipToContent: 'Aller au contenu principal',
      navFeatures: 'Fonctions',
      navCompare: 'Comparatif',
      navHotkeys: 'Raccourcis',
      navRoadmap: 'Roadmap',
      navFaq: 'ToS & FAQ',
      navDownload: 'Télécharger',
      heroEyebrow: 'PATH OF EXILE 2 (1.0) · CONQUERORS OF WRAECLAST · OPEN SOURCE GPLv3',
      heroTitle: 'Le Command Center <span class="gold">Natif Rust ~5,2 Mo</span> pour Path of Exile 2',
      heroLead:
        'Zéro Overwolf. Zéro pub. Zéro tracking. Price Check <strong>Ctrl+E</strong> avec <strong>deltas DPS/EHP PoB2 Headless</strong>, <strong>Craft Advisor Alva</strong>, <strong>Upgrade Sniper</strong>, <strong>Radar Waystone &lt;1ms</strong> et <strong>War Map Conquerors + Timelapse</strong> dans un seul overlay ultra-léger.',
      heroDownload: 'Télécharger pour Windows',
      heroGithub: 'Code Open Source',
      heroDiscord: 'Rejoindre Discord',
      trustSize: '~5,2 Mo Natif Rust (Tauri v2)',
      trustAds: 'Sans Overwolf · Zéro Tracking',
      trustTos: 'Lecture seule, sans lecture mémoire',
      trustBilingual: 'PoB2 6 Langues + Trade2 Multi-Locales',
      heroHypeText:
        '<strong>Bientôt :</strong> Alertes Discord 24/7 & Bot Guilde Conquerors · Aidez à financer le certif SmartScreen (objectif 15 €/mois)',
      heroHypeRoadmap: 'Voir Roadmap →',
      demoHint: 'APERÇU INTERACTIF · CLIQUEZ POUR TESTER',
      demoRareBtn: 'Rare + Craft',
      demoPob2Btn: 'PoB2 DPS',
      demoWaystoneBtn: 'Waystone',
      demoOpenPrefix: '+1 PRÉFIXE LIBRE',
      demoMedianLabel: 'MÉDIANE TRADE2 LIVE',
      demoNoFixers: '✓ Aucun price-fixer détecté',
      demoCraftTag: 'CRAFT ADVISOR ALVA',
      demoCraftNote: 'Préfixe libre · Slam Exalt Supérieur ≈ 0,14 Div',
      demoSubstatsLabel: 'SOUS-STATS (CLIC OU ESPACE)',
      demoAll: 'Tout',
      demoNone: 'Aucun',
      demoAge1: 'il y a 2m',
      demoAge2: 'il y a 6m',
      demoAge3: 'il y a 11m',
      demoTagInstant: 'INSTANT',
      demoTagOnline: 'EN LIGNE',
      demoPob2DpsLbl: 'DELTA FULL DPS',
      demoPob2EhpLbl: 'DELTA EHP',
      demoPob2ScoreLbl: 'SCORE SNIPER',
      demoPob2PickLbl: 'COMPARER UN OBJET',
      demoCandWeapon: 'Arme',
      demoCandRing: 'Anneau',
      demoCandBoots: 'Bottes',
      demoPob2FooterLbl: 'IMPORT 1-CLIC POBB.IN · ÉQUIPER LOCALEMENT',
      demoWaystoneSub: 'Waystone (Tier 15) · Corrompue · +142 % Butin Waystone',
      demoArchLabel: 'ARCHÉTYPE DE BUILD',
      demoRegexLabel: 'REGEX COFFRE SYNCHRONISÉE (250 CAR.)',
      demoLocalMs: '<1ms LOCAL',
      pulseLabel: 'POULS WRAECLAST EN DIRECT · CONQUERORS SC',
      pulseDivineKey: '1 DIVINE',
      pulseWarKey: 'WAR MAP',
      pulseBmKey: 'LUNE DE SANG',
      statInstaller: 'Installateur Windows NSIS',
      statDict: 'PoB2 + Trade2 Multi-Langues',
      statAlva: 'Marchés Alva suivis en direct',
      statTree: 'Nœuds Arbre PoE2 1.0 officiel',
      statFree: 'Gratuit · Licence GPLv3',
      reelKicker: 'VRAIE APP · BOUCLE HD 10 SECONDES',
      reelTitle: 'Découvrez PoE2 Nexus en action avant de télécharger',
      reelSub:
        'Capturé directement sur l’interface desktop : Ctrl+E Rare T1 & affixes libres, Radar Waystone <1 ms, War Map Timelapse (96 frames live) et Mini-HUD Chrono en direct.',
      reelPause: 'Pause',
      reelPill1: '1. Ctrl+E Rare T1 & PoB2',
      reelPill2: '2. Radar Waystone <1ms',
      reelPill3: '3. War Map Timelapse Live',
      reelPill4: '4. Mini-HUD Toujours Visible',
      reelHdLink: 'Ouvrir MP4 HD (293 Ko) ↗',
      featKicker: 'UN SEUL OVERLAY · TOUT VOTRE ENDGAME',
      featTitle: 'Conçu nativement pour Path of Exile 2 (1.0)',
      featSub:
        'Fini les 5 onglets navigateur, les overlays Electron lourds et les tableurs. Tout tourne localement en Rust avec historique cloud 24/7 optionnel.',
      ftabPrice: 'Price Check (Ctrl+E)',
      ftabPob2: 'PoB2 & Upgrade Sniper',
      ftabWar: 'War Map Conquerors',
      ftabAlva: 'Arbitrage Alva',
      ftabRegex: 'Regex & Antisèches',
      ftabBuilds: 'Builds, Filtres & MCP',
      cmpKicker: 'POURQUOI CHOISIR POE2 NEXUS',
      cmpTitle: 'Vitesse native Rust vs. overlays lourds classiques',
      cmpColFeature: 'Fonctionnalité',
      cmpColOthers: 'Overlays Electron / Overwolf classiques',
      cmpRow1: 'Taille installateur & empreinte RAM',
      cmpRow1Nexus: '~5,2 Mo natif Rust (Tauri v2)',
      cmpRow1Other: '90–150 Mo Electron / Overwolf',
      cmpRow2: 'Pubs, Overwolf, Abonnements, Tracking',
      cmpRow2Nexus: 'Zéro — 100 % Gratuit & Open Source GPLv3',
      cmpRow2Other: 'Pubs, tiers payants ou télémétrie',
      cmpRow7: 'PoB2 Headless DPS/EHP & Upgrade Sniper',
      cmpRow7Nexus: 'Deltas LuaJIT intégrés + import pobb.in + Craft Advisor',
      cmpRow7Other: 'Copier-coller manuel dans une fenêtre PoB2 séparée',
      cmpRow3: 'Price Check & PoB2 Multi-Langues',
      cmpRow3Nexus: 'Traducteur PoB2 6 langues (FR/DE/ES/RU/PT → EN) + 7 locales Trade2',
      cmpRow3Other: 'Une seule langue ou parsing client non-EN cassé',
      cmpRow4: 'War Map Conquerors of Wraeclast',
      cmpRow4Nexus: 'Carte Canvas 2D + Timelapse + Alertes Lune de Sang',
      cmpRow4Other: 'Absent',
      cmpRow5: 'Arbitrage Alva & Dump Tab Div/h',
      cmpRow5Nexus: 'Spreads + Arbitrage Triangulaire + Auto-Loot Coffre Div/h',
      cmpRow5Other: 'Prix unitaire basique uniquement',
      cmpRow8: 'Intégration IA & Automatisation',
      cmpRow8Nexus: 'Serveur MCP stdio @poe2-nexus/mcp inclus (17 outils)',
      cmpRow8Other: 'Fermé, aucune API locale ni serveur MCP',
      cmpRow6: 'Builds publics transparents par CI',
      cmpRow6Nexus: 'GitHub Actions + SHA256SUMS.txt à chaque release',
      cmpRow6Other: 'Installateurs binaires opaques',
      hkKicker: 'FLUIDITÉ EN JEU',
      hkTitle: 'Pensé pour le Plein Écran Fenêtré sans Alt-Tab',
      hk1Title: 'Price Check & PoB2 Rapide',
      hk1Desc:
        'Survolez un objet ou Waystone en jeu : estimation Trade2 + Alva, delta DPS/EHP PoB2, Craft Advisor et Radar au curseur.',
      hk2Title: 'Overlay Transparent Complet',
      hk2Desc: 'Affichez ou masquez tout le Command Center par-dessus le jeu sans jamais quitter PoE2.',
      hk3Title: 'War Map Conquerors',
      hk3Desc: 'Accès direct aux territoires de factions, lignes de front, Lunes de Sang et Timelapse.',
      hk4Title: 'Économie Alva & Spreads',
      hk4Desc: 'Consultez les ratios Divine/Exalted/Chaos, hausses 24h, spreads et arbitrages triangulaires.',
      hk5Title: 'Mini-HUD Flottant',
      hk5Desc: 'Barre compacte toujours visible (factions, Div/h Session, alertes) avec verrouillage click-through.',
      hk6Title: 'Fermeture Instantanée',
      hk6Desc: 'Fermez instantanément le popup ou l’overlay pour reprendre le combat.',
      rmKicker: 'ROADMAP PUBLIQUE · LA SUITE',
      rmTitle: 'Construit avec la commu — Bot Guilde & Alertes Discord 24/7 en approche',
      rmSub:
        'L’overlay desktop reste 100 % gratuit, open-source GPLv3 et sans pub pour toujours. Voici ce qui arrive ensuite.',
      rm1Badge: 'DISPO · v1.7.0',
      rmFreeTag: '100 % GRATUIT',
      rm1Title: 'Command Center & Overlay Natif',
      rm1Li1: 'Price Check Ctrl+E + PoB2 Headless DPS/EHP (FR/DE/ES/RU/PT → EN)',
      rm1Li2: 'Import 1-clic pobb.in, Craft Advisor Alva & Upgrade Sniper scoré PoB2',
      rm1Li3: 'Auto-Loot Dump Tab Div/h (OAuth Stash) + serveur MCP (17 outils)',
      rm1Li4: 'War Map + Timelapse, Arbitrage Alva, Mini-HUD, .build & .filter',
      rm2Badge: 'BIENTÔT · GRATUIT',
      rmFreeTag2: '100 % GRATUIT',
      rm2Title: 'OAuth 1-clic & Multi-langues',
      rm2Li1: 'Connexion GGG OAuth 2.1 en 1 clic (en attente : GGG ne traite pas les nouvelles demandes)',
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
      faq1Q: 'PoE2 Nexus est-il autorisé par Grinding Gear Games ?',
      faq1A:
        'GGG ne certifie pas les outils tiers, et PoE2 Nexus n’est ni affilié à Grinding Gear Games, ni approuvé par Grinding Gear Games. La War Map et le Currency Exchange utilisent des APIs publiques documentées par GGG (web.poecdn.com). Le Price Check utilise les endpoints du site de trade (pathofexile.com/api/trade2), qui ne font pas partie de l’API documentée par GGG. Zéro lecture mémoire, zéro injection DLL, zéro modification des fichiers du jeu, zéro macro gameplay : un appui sur Ctrl+E envoie une seule copie d’objet (Ctrl+Alt+C).',
      faq2Q: 'Pourquoi Windows SmartScreen avertit-il sur un nouvel exécutable open-source ?',
      faq2A:
        'Microsoft Defender SmartScreen affiche un avertissement générique sur tout nouvel exécutable indépendant tant que la réputation de signature n’est pas établie. Chaque installateur PoE2 Nexus est compilé publiquement via GitHub Actions depuis ce dépôt open-source GPLv3 avec fichier SHA256SUMS.txt vérifiable.',
      faq3Q: 'PoE2 Nexus fonctionne-t-il si je joue en français, allemand, espagnol, russe ou portugais ?',
      faq3A:
        'Oui ! PoE2 Nexus charge les dictionnaires officiels GGG Trade2 multi-locales (EN/FR/DE/ES/RU/PT/KO) et embarque un traducteur déterministe 6 langues → EN pour l’évaluation PoB2 Headless DPS/EHP : toutes les cases de sous-stats et deltas PoB2 fonctionnent quelle que soit la langue du client.',
      faq4Q: 'Faut-il un compte ou un serveur externe pour utiliser PoE2 Nexus ?',
      faq4A:
        'Non. Tout fonctionne immédiatement sans compte en mode GGG Direct + SQLite local. La connexion OAuth 2.1 PKCE officielle GGG (jetons chiffrés localement via Windows DPAPI) est 100 % optionnelle.',
      bannerTitle: 'Prêt à passer votre setup Path of Exile 2 (1.0) au niveau supérieur ?',
      bannerSub: 'Gratuit pour toujours. Open source. Fait par des Exilés, pour les Exilés.',
      footerDisclaimer: 'Projet communautaire open-source, ni affilié à Grinding Gear Games, ni approuvé par Grinding Gear Games.',
    },
  };

  const SIM_MODS = [
    { id: 'phys', tier: 'P·T1', kind: 'pre', text: '174% increased Physical Damage', min: '148', weight: 6.2, on: true },
    { id: 'flat', tier: 'P·T1', kind: 'pre', text: 'Adds 28 to 54 Physical Damage', min: '35', weight: 4.1, on: true },
    { id: 'aspd', tier: 'S·T1', kind: 'suf', text: '24% increased Attack Speed', min: '20', weight: 2.9, on: true },
    { id: 'melee', tier: 'S·T2', kind: 'suf', text: '+3 to Level of all Melee Skills', min: '3', weight: 1.8, on: false },
  ];

  const POB2_CANDIDATES = {
    weapon: {
      name: 'Stormrend Greatblade',
      subEn: 'Headless LuaJIT · FR/DE/ES/RU/PT → EN · Local Sandbox',
      subFr: 'LuaJIT Headless · FR/DE/ES/RU/PT → EN · Sandbox Locale',
      verdictEn: 'EQUIP UPGRADE',
      verdictFr: 'AMÉLIORATION',
      verdictClass: 'brass-badge',
      dps: '+18.4%',
      dpsPos: true,
      ehp: '+412',
      ehpPos: true,
      score: '9.4 / 10',
      priceEn: '1.8 Div · Trade2 Sniper',
      priceFr: '1,8 Div · Sniper Trade2',
      rowsEn: [
        { k: 'Full DPS (Cyclone)', v: '+142,800 (+18.4%)', cls: 'pos' },
        { k: 'Effective Hit Pool', v: '+412 EHP (+1.9%)', cls: 'pos' },
        { k: 'Elemental Res Cap', v: '75 / 75 / 75 ✓', cls: 'neutral' },
        { k: 'DPS per Divine', v: '+79,333 / Div', cls: 'pos' },
      ],
      rowsFr: [
        { k: 'Full DPS (Cyclone)', v: '+142 800 (+18,4 %)', cls: 'pos' },
        { k: 'Effective Hit Pool', v: '+412 EHP (+1,9 %)', cls: 'pos' },
        { k: 'Cap Résistances Élém.', v: '75 / 75 / 75 ✓', cls: 'neutral' },
        { k: 'DPS par Divine', v: '+79 333 / Div', cls: 'pos' },
      ],
    },
    ring: {
      name: 'Vortex Coil Breach Ring',
      subEn: 'Slot: Ring 2 · Live Resistance + Flat Phys Check',
      subFr: 'Emplacement : Anneau 2 · Vérif Résistances + Phys Plat',
      verdictEn: 'BEST VALUE',
      verdictFr: 'MEILLEUR RATIO',
      verdictClass: 'safe-badge',
      dps: '+9.7%',
      dpsPos: true,
      ehp: '+1,180',
      ehpPos: true,
      score: '9.1 / 10',
      priceEn: '0.9 Div · Pinned Slot',
      priceFr: '0,9 Div · Slot Épinglé',
      rowsEn: [
        { k: 'Full DPS (Cyclone)', v: '+75,200 (+9.7%)', cls: 'pos' },
        { k: 'Effective Hit Pool', v: '+1,180 EHP (+5.4%)', cls: 'pos' },
        { k: 'Chaos Resistance', v: '+34% → 75% Cap ✓', cls: 'pos' },
        { k: 'Attribute Req.', v: 'All Met ✓', cls: 'neutral' },
      ],
      rowsFr: [
        { k: 'Full DPS (Cyclone)', v: '+75 200 (+9,7 %)', cls: 'pos' },
        { k: 'Effective Hit Pool', v: '+1 180 EHP (+5,4 %)', cls: 'pos' },
        { k: 'Résistance Chaos', v: '+34 % → Cap 75 % ✓', cls: 'pos' },
        { k: 'Prérequis Attributs', v: 'Tous validés ✓', cls: 'neutral' },
      ],
    },
    boots: {
      name: 'Gale Stride Greaves',
      subEn: 'Slot: Boots · +35% Move Speed · Resistance Warning',
      subFr: 'Emplacement : Bottes · +35 % Vit. Dépl. · Alerte Rés.',
      verdictEn: 'RES UNCAP',
      verdictFr: 'RÉS. PERDUE',
      verdictClass: 'danger-badge',
      dps: '+2.1%',
      dpsPos: true,
      ehp: '-2,340',
      ehpPos: false,
      score: '4.2 / 10',
      priceEn: '2.4 Div · Skip / Recraft',
      priceFr: '2,4 Div · À éviter',
      rowsEn: [
        { k: 'Movement Speed', v: '+35% (+10% net)', cls: 'pos' },
        { k: 'Effective Hit Pool', v: '-2,340 EHP (-10.6%)', cls: 'neg' },
        { k: 'Lightning Resistance', v: '75% → 58% (UNCAP!)', cls: 'neg' },
        { k: 'Alva Bench Fix', v: 'Open Suffix · Craft Res', cls: 'neutral' },
      ],
      rowsFr: [
        { k: 'Vitesse de déplacement', v: '+35 % (+10 % net)', cls: 'pos' },
        { k: 'Effective Hit Pool', v: '-2 340 EHP (-10,6 %)', cls: 'neg' },
        { k: 'Résistance Foudre', v: '75 % → 58 % (HORS CAP !)', cls: 'neg' },
        { k: 'Correctif Établi', v: 'Suffixe libre · Craft Rés.', cls: 'neutral' },
      ],
    },
  };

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
        title: 'Surgical Sub-Stat Price Checking & Alva Craft Advisor',
        desc: 'Press Ctrl+E over any item in Path of Exile 2. PoE2 Nexus captures Advanced Mods (Ctrl+Alt+C), highlights Prefix/Suffix tiers & open affixes, estimates slam costs with Alva Craft Advisor, and queries live Trade2 over HTTP/2 + Brotli.',
        bullets: [
          'Click or Space any mod row to toggle ON/OFF with immediate Trade2 re-query & 3 min LRU repeat cache.',
          'Editable Min & Max roll bounds + Auto / All / None / -15% ↔ Exact buttons + anti-price-fixer outlier guard.',
          'Multi-locale official GGG stat dictionaries (EN/FR/DE/ES/RU/PT/KO) — zero greyed-out checkboxes.',
          'Instant Alva Craft Advisor: live Greater Exalt / Omen / Chaos slam costs whenever an affix slot is open.',
        ],
        visual: `<div class="fp-vis-head">TRADE2 LIVE PIPELINE · HTTP/2 + BROTLI</div>
<div class="fp-vis-lines">
  <div>1. Clipboard Capture <span class="t-ok">(Ctrl+Alt+C · 8ms)</span></div>
  <div>2. Multi-Locale 3-Stage Stat Matcher <span class="t-ok">(7 GGG Locales)</span></div>
  <div>3. Instant Alva Check + Craft Advisor <span class="t-ok">(&lt;1ms local)</span></div>
  <div>4. Trade2 Search + Progressive Stream <span class="t-brass">(~110ms)</span></div>
  <div>5. 3 min LRU Cache + 50% Rate-Budget Guard <span class="t-info">(&lt;1ms repeat)</span></div>
</div>`,
      },
      fr: {
        title: 'Price Check chirurgical par sous-stats & Craft Advisor Alva',
        desc: 'Appuyez sur Ctrl+E sur un objet en jeu. PoE2 Nexus capture les mods avancés (Ctrl+Alt+C), affiche les tiers Préfixe/Suffixe et affixes libres, estime vos coûts de slam Alva et interroge Trade2 en direct (HTTP/2 + Brotli).',
        bullets: [
          'Cliquez n’importe quelle ligne de mod pour l’inclure/exclure avec re-recherche live et cache LRU 3 min.',
          'Bornes Min ET Max éditables + boutons Auto / Tout / Aucun / -15 % ↔ Exact + détection anti price-fixers.',
          'Dictionnaires officiels GGG multi-locales (EN/FR/DE/ES/RU/PT/KO) — zéro case bloquée.',
          'Craft Advisor Alva intégré : coût temps réel des slams Exalt / Omen / Chaos sur chaque affixe libre.',
        ],
        visual: `<div class="fp-vis-head">PIPELINE TRADE2 LIVE · HTTP/2 + BROTLI</div>
<div class="fp-vis-lines">
  <div>1. Capture Presse-Papiers <span class="t-ok">(Ctrl+Alt+C · 8ms)</span></div>
  <div>2. Matcher 3 niveaux Multi-Locales <span class="t-ok">(7 Locales GGG)</span></div>
  <div>3. Prix Alva + Craft Advisor <span class="t-ok">(&lt;1ms local)</span></div>
  <div>4. Recherche Trade2 + Streaming <span class="t-brass">(~110ms)</span></div>
  <div>5. Cache LRU 3 min + Budget 50 % <span class="t-info">(&lt;1ms)</span></div>
</div>`,
      },
    },
    pob2: {
      en: {
        title: 'Headless PoB2 DPS/EHP Deltas & Upgrade Sniper',
        desc: 'Evaluate real Path of Building 2 DPS and EHP deltas directly inside your Ctrl+E popup via a sandboxed local LuaJIT bridge — no alt-tabbing, no external cloud, full 6-language deterministic item translation.',
        bullets: [
          '1-Click pobb.in URL or Base64+zlib build import stored safely inside %APPDATA% with instant Equip locally.',
          'Deterministic FR/DE/ES/RU/PT → EN translator with numeric integrity verification for non-English game clients.',
          'PoB2-Scored Upgrade Sniper: pin up to 3 gear slots & budget in Divines to score real Trade2 listings by DPS/Div.',
          'Sandboxed LuaJIT execution confined to isolated temp directories with strict DLL & XML guards.',
        ],
        visual: `<div class="fp-vis-head">POB2 HEADLESS SANDBOX · LUAJIT BRIDGE</div>
<div class="fp-vis-grid">
  <div class="fp-vis-row fp-vis-row-div">
    <span>Import Source</span><span class="t-brass">pobb.in · Base64+zlib · Local XML</span>
  </div>
  <div class="fp-vis-row">
    <span>Item Translator</span><span class="t-ok">FR/DE/ES/RU/PT → EN (100% local)</span>
  </div>
  <div class="fp-vis-row">
    <span>Upgrade Sniper</span><span class="t-ok">3 Pinned Slots · DPS/Div Ranked</span>
  </div>
  <div class="fp-vis-row">
    <span>Security Boundary</span><span class="t-info">Sandboxed Lua · Zero Memory Read</span>
  </div>
</div>`,
      },
      fr: {
        title: 'PoB2 Headless DPS/EHP & Upgrade Sniper Trade2',
        desc: 'Calculez vos vrais deltas DPS et EHP Path of Building 2 directement dans le popup Ctrl+E via un pont LuaJIT local sandboxé — sans Alt-Tab, sans serveur tiers, avec traduction déterministe 6 langues.',
        bullets: [
          'Import 1-clic pobb.in ou Base64+zlib confiné dans %APPDATA% + bouton Équiper localement instantané.',
          'Traducteur déterministe FR/DE/ES/RU/PT → EN avec vérification numérique stricte pour clients non-anglais.',
          'Upgrade Sniper scoré PoB2 : épinglez 3 emplacements et votre budget en Divines pour classer Trade2 en DPS/Div.',
          'Exécution LuaJIT sandboxée dans un dossier temporaire isolé avec protections DLL et XML strictes.',
        ],
        visual: `<div class="fp-vis-head">SANDBOX POB2 HEADLESS · PONT LUAJIT</div>
<div class="fp-vis-grid">
  <div class="fp-vis-row fp-vis-row-div">
    <span>Sources Import</span><span class="t-brass">pobb.in · Base64+zlib · XML Local</span>
  </div>
  <div class="fp-vis-row">
    <span>Traducteur Items</span><span class="t-ok">FR/DE/ES/RU/PT → EN (100 % local)</span>
  </div>
  <div class="fp-vis-row">
    <span>Upgrade Sniper</span><span class="t-ok">3 Slots Épinglés · Tri DPS/Div</span>
  </div>
  <div class="fp-vis-row">
    <span>Sécurité</span><span class="t-info">Lua Sandboxé · Zéro Lecture Mémoire</span>
  </div>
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
        visual: `<svg viewBox="0 0 360 190" class="fp-vis-svg" aria-label="War Map tactical preview">
  <rect width="360" height="190" fill="#0d0d0b"/>
  <circle cx="95" cy="88" r="54" fill="rgba(108,166,212,0.12)" stroke="rgba(108,166,212,0.4)" stroke-dasharray="4 3"/>
  <circle cx="255" cy="78" r="56" fill="rgba(201,156,94,0.12)" stroke="rgba(201,156,94,0.4)" stroke-dasharray="4 3"/>
  <circle cx="182" cy="142" r="46" fill="rgba(216,92,92,0.14)" stroke="rgba(216,92,92,0.48)" stroke-dasharray="4 3"/>
  <line x1="95" y1="88" x2="182" y2="142" stroke="#d85c5c" stroke-width="1.5" stroke-dasharray="3 3"/>
  <line x1="255" y1="78" x2="182" y2="142" stroke="#dfb478" stroke-width="1.5" stroke-dasharray="3 3"/>
  <line x1="95" y1="88" x2="255" y2="78" stroke="rgba(236,233,226,0.22)" stroke-width="1"/>
  <circle cx="95" cy="88" r="7" fill="#6ca6d4"/><text x="58" y="72" fill="#6ca6d4" font-size="10">EZOMYTE · 41%</text>
  <circle cx="255" cy="78" r="7" fill="#c99c5e"/><text x="216" y="60" fill="#dfb478" font-size="10">MARAKETH · 34%</text>
  <circle cx="182" cy="142" r="8" fill="#d85c5c" stroke="#ece9e2" stroke-width="1.5"/><text x="128" y="176" fill="#ea7878" font-size="10">BLOOD MOON #18 · KARUI</text>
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
        visual: `<svg viewBox="0 0 360 190" class="fp-vis-svg" aria-label="Aperçu War Map">
  <rect width="360" height="190" fill="#0d0d0b"/>
  <circle cx="95" cy="88" r="54" fill="rgba(108,166,212,0.12)" stroke="rgba(108,166,212,0.4)" stroke-dasharray="4 3"/>
  <circle cx="255" cy="78" r="56" fill="rgba(201,156,94,0.12)" stroke="rgba(201,156,94,0.4)" stroke-dasharray="4 3"/>
  <circle cx="182" cy="142" r="46" fill="rgba(216,92,92,0.14)" stroke="rgba(216,92,92,0.48)" stroke-dasharray="4 3"/>
  <line x1="95" y1="88" x2="182" y2="142" stroke="#d85c5c" stroke-width="1.5" stroke-dasharray="3 3"/>
  <line x1="255" y1="78" x2="182" y2="142" stroke="#dfb478" stroke-width="1.5" stroke-dasharray="3 3"/>
  <line x1="95" y1="88" x2="255" y2="78" stroke="rgba(236,233,226,0.22)" stroke-width="1"/>
  <circle cx="95" cy="88" r="7" fill="#6ca6d4"/><text x="58" y="72" fill="#6ca6d4" font-size="10">EZOMYTE · 41%</text>
  <circle cx="255" cy="78" r="7" fill="#c99c5e"/><text x="216" y="60" fill="#dfb478" font-size="10">MARAKETH · 34%</text>
  <circle cx="182" cy="142" r="8" fill="#d85c5c" stroke="#ece9e2" stroke-width="1.5"/><text x="124" y="176" fill="#ea7878" font-size="10">LUNE DE SANG #18 · KARUI</text>
</svg>`,
      },
    },
    alva: {
      en: {
        title: 'Alva Currency Exchange — Spreads & Triangular Arbitrage',
        desc: 'Powered directly by GGG’s official hourly Currency Exchange digest across 3,300+ markets and 1,715 bilingual PoE2 1.0 items with official icons.',
        bullets: [
          'Live VWAP prices in Divine / Exalted / Chaos, 24h & 7d Top Gainers/Losers strip, and hourly price + volume charts.',
          'Spread Scanner with automatic fat-finger outlier rejection — spot liquid buy-low / sell-high margins.',
          'Triangular Arbitrage loop detector (e.g. Divine → Soul Core → Exalted → Divine) + custom price alert triggers.',
        ],
        visual: `<div class="fp-vis-head">ALVA LIVE EXCHANGE · CONQUERORS SC</div>
<div class="fp-vis-grid">
  <div class="fp-vis-row fp-vis-row-div">
    <span>1 Divine Orb</span><span class="t-brass">224.5 Ex · 25.2 Chaos</span>
  </div>
  <div class="fp-vis-row">
    <span>Omen of Whittling</span><span class="t-ok">+18.4% (24h) · 3.9 Div</span>
  </div>
  <div class="fp-vis-row">
    <span>Spread · Perfect Jeweller</span><span class="t-ok">+9.2% net · Vol 410 Div</span>
  </div>
  <div class="fp-vis-row">
    <span>Triangular · DIV→EX→CHA</span><span class="t-info">+4.1% edge · Liquid</span>
  </div>
</div>`,
      },
      fr: {
        title: 'Économie Alva — Spreads & Arbitrage Triangulaire',
        desc: 'Alimenté en direct par l’API officielle horaire du Currency Exchange GGG sur 3 300+ marchés et 1 715 objets PoE2 1.0 bilingues avec icônes officielles.',
        bullets: [
          'Prix VWAP en Divine / Exalted / Chaos, ruban Top Hausses/Baisses 24h & 7j et graphiques prix + volume.',
          'Scanner de Spreads avec filtrage automatique anti fat-finger pour repérer les marges liquides.',
          'Détecteur d’Arbitrage Triangulaire (ex. Divine → Soul Core → Exalted → Divine) + alertes de seuil de prix.',
        ],
        visual: `<div class="fp-vis-head">MARCHÉ ALVA LIVE · CONQUERORS SC</div>
<div class="fp-vis-grid">
  <div class="fp-vis-row fp-vis-row-div">
    <span>1 Orbe Divin</span><span class="t-brass">224,5 Ex · 25,2 Chaos</span>
  </div>
  <div class="fp-vis-row">
    <span>Omen of Whittling</span><span class="t-ok">+18,4 % (24h) · 3,9 Div</span>
  </div>
  <div class="fp-vis-row">
    <span>Spread · Perfect Jeweller</span><span class="t-ok">+9,2 % net · Vol 410 Div</span>
  </div>
  <div class="fp-vis-row">
    <span>Boucle Triangulaire</span><span class="t-info">+4,1 % marge · Liquide</span>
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
        visual: `<div class="fp-vis-head">WAYSTONE REGEX · 44 / 250 CHARS</div>
<div class="fp-vis-code">!"recov|temp|ele weak|less arm|penetr" "quant"</div>
<div class="fp-vis-foot">Synced live with Ctrl+E Hazard Radar · Sekhemas · Chaos Trials · iLvl Crafting</div>`,
      },
      fr: {
        title: 'Générateur Regex Waystones & Antisèches Endgame',
        desc: 'Rollez 50 Waystones en 10 secondes sans jamais brick votre build. Vos mods dangereux alimentent à la fois la Regex coffre et votre Radar Ctrl+E.',
        bullets: [
          'Compteur 250 caractères en temps réel (limite du coffre PoE2) avec copie 1-clic.',
          'Constructeur Regex Marchands & Coffre (vitesse de déplacement, +niveaux, châsses, rareté).',
          'Antisèches bilingues intégrées : Épreuve des Sekhemas, Épreuve du Chaos, Craft iLvl/Omens et Caps Endgame.',
        ],
        visual: `<div class="fp-vis-head">REGEX WAYSTONE · 44 / 250 CAR.</div>
<div class="fp-vis-code">!"recov|temp|ele weak|less arm|penetr" "quant"</div>
<div class="fp-vis-foot">Synchronisé avec Radar Ctrl+E · Sekhemas · Chaos · Craft iLvl &amp; Caps</div>`,
      },
    },
    builds: {
      en: {
        title: '.build Planner, .filter Advisor, Dump Tab Div/h & MCP',
        desc: 'Tight, read-safe integration with your Path of Exile 2 Documents folder, optional OAuth Dump Tab stash valuation, and a built-in @poe2-nexus/mcp server for AI workflows.',
        bullets: [
          'Official GGG PoE2 1.0 Passive Tree (5,593 nodes) with BFS auto-pathing and 1-click install to BuildPlanner/.',
          'Loot Filter Linter & Alva Advisor: flags valuable live items hidden by your .filter with automatic .nexus-backups/.',
          'Auto-Loot Dump Tab Div/h (via optional OAuth account:stashes) + read-only Client.txt session tracker.',
          'Built-in @poe2-nexus/mcp TypeScript stdio server (17 deterministic tools for Alva, War Map, Craft Plan, Item Verdict, PoB2 Translate, Regex & Filter Simulator).',
        ],
        visual: `<div class="fp-vis-head">LOCAL POE2 INTEGRATION &amp; MCP SERVER</div>
<div class="fp-vis-lines">
  <div>▸ BuildPlanner/*.build <span class="t-ok">(5,593 GGG nodes · BFS)</span></div>
  <div>▸ *.filter + .nexus-backups/ <span class="t-ok">(Alva Advisor &amp; Drop Simulator)</span></div>
  <div>▸ Dump Tab Auto-Loot Div/h <span class="t-brass">(OAuth Stash · DPAPI)</span></div>
  <div>▸ @poe2-nexus/mcp <span class="t-info">(17 Deterministic AI Tools)</span></div>
</div>`,
      },
      fr: {
        title: 'Build Planner, Conseiller .filter, Dump Tab Div/h & MCP',
        desc: 'Intégration locale sécurisée avec votre dossier Documents PoE2, valorisation automatique de votre onglet Dump (OAuth) et serveur MCP stdio @poe2-nexus/mcp intégré.',
        bullets: [
          'Arbre passif officiel PoE2 1.0 (5 593 nœuds) avec chemin auto BFS et installation 1-clic dans BuildPlanner/.',
          'Linter de Filtres & Conseiller Alva : détecte les items précieux masqués par votre .filter avec backup auto.',
          'Auto-Loot Dump Tab Div/h (via OAuth account:stashes optionnel) + suivi Session Client.txt en lecture seule.',
          'Serveur MCP stdio @poe2-nexus/mcp inclus (17 outils déterministes : Alva, War Map, Craft Plan, Verdict, Traducteur PoB2, Regex & Simulateur Filtre).',
        ],
        visual: `<div class="fp-vis-head">INTÉGRATION LOCALE POE2 &amp; SERVEUR MCP</div>
<div class="fp-vis-lines">
  <div>▸ BuildPlanner/*.build <span class="t-ok">(5 593 nœuds GGG · BFS)</span></div>
  <div>▸ *.filter + .nexus-backups/ <span class="t-ok">(Conseiller Alva &amp; Simulateur)</span></div>
  <div>▸ Auto-Loot Dump Tab Div/h <span class="t-brass">(OAuth Stash · DPAPI)</span></div>
  <div>▸ @poe2-nexus/mcp <span class="t-info">(17 Outils IA Déterministes)</span></div>
</div>`,
      },
    },
  };

  const FEATURE_KEYS = ['price', 'pob2', 'war', 'alva', 'regex', 'builds'];

  function readSavedLang() {
    try {
      const saved = window.localStorage.getItem(LANG_STORAGE_KEY);
      if (saved === 'en' || saved === 'fr') return saved;
    } catch {
      // ignore storage restrictions
    }
    return (navigator.language || 'en').toLowerCase().startsWith('fr') ? 'fr' : 'en';
  }

  function saveLang(nextLang) {
    try {
      window.localStorage.setItem(LANG_STORAGE_KEY, nextLang);
    } catch {
      // ignore storage restrictions
    }
  }

  let lang = readSavedLang();
  let activeArch = 'es';
  let activePob2Cand = 'weapon';
  let activeFeature = 'price';
  let hydratedVersion = '1.7.0';
  let hydratedMb = '5.2';

  function syncVersionAndSizeCopy() {
    const navVer = document.getElementById('nav-version');
    const footVer = document.getElementById('footer-version');
    const cmpVer = document.getElementById('cmp-version');
    const heroMeta = document.getElementById('hero-download-meta');
    const statSize = document.getElementById('stat-size');
    const rm1Badge = document.getElementById('rm1-badge');
    const cmpSizeCell = document.getElementById('cmp-size-cell');
    const mbFr = hydratedMb.replace('.', ',');

    if (navVer) navVer.textContent = `v${hydratedVersion}`;
    if (footVer) footVer.textContent = `v${hydratedVersion}`;
    if (cmpVer) cmpVer.textContent = `v${hydratedVersion}`;
    if (heroMeta) {
      heroMeta.textContent =
        lang === 'fr' ? `v${hydratedVersion} · ~${mbFr} Mo` : `v${hydratedVersion} · ~${hydratedMb} MB`;
    }
    if (statSize) {
      statSize.textContent = lang === 'fr' ? `${mbFr} Mo` : `${hydratedMb} MB`;
    }
    if (rm1Badge) {
      rm1Badge.textContent =
        lang === 'fr' ? `DISPO · v${hydratedVersion}` : `LIVE · v${hydratedVersion}`;
    }
    if (cmpSizeCell) {
      cmpSizeCell.textContent =
        lang === 'fr'
          ? `~${mbFr} Mo natif Rust (Tauri v2)`
          : `~${hydratedMb} MB native Rust (Tauri v2)`;
    }
  }

  function syncReelToggleText() {
    const video = document.getElementById('demo-reel-video');
    const btn = document.getElementById('demo-reel-toggle');
    if (!video || !btn) return;
    const isPaused = video.paused;
    btn.setAttribute('aria-pressed', isPaused ? 'true' : 'false');
    btn.textContent = isPaused ? (lang === 'fr' ? 'Lecture' : 'Play') : 'Pause';
  }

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
    if (langBtn) {
      langBtn.textContent = lang === 'en' ? 'FR' : 'EN';
      langBtn.setAttribute(
        'aria-label',
        lang === 'en' ? 'Switch language to French' : 'Passer la langue en anglais'
      );
    }
    const menuBtn = document.getElementById('mobile-nav-toggle');
    if (menuBtn) {
      menuBtn.setAttribute(
        'aria-label',
        lang === 'fr' ? 'Ouvrir ou fermer le menu de navigation' : 'Toggle navigation menu'
      );
    }
    syncVersionAndSizeCopy();
    syncReelToggleText();
    renderFeaturePanel();
    renderPob2Demo();
    renderWaystoneDemo();
  }

  function renderRareDemo(focusModId = null) {
    const list = document.getElementById('sim-mod-list');
    if (!list) return;
    list.innerHTML = '';
    let score = 0.4;
    let activeCount = 0;
    let focusTarget = null;

    SIM_MODS.forEach((m) => {
      if (m.on) {
        score += m.weight;
        activeCount++;
      }
      const row = document.createElement('button');
      row.type = 'button';
      row.className = `mod-row${m.on ? ' on' : ''}`;
      row.setAttribute('data-mod-id', m.id);
      row.setAttribute('role', 'checkbox');
      row.setAttribute('aria-checked', m.on ? 'true' : 'false');
      row.innerHTML = `
        <span class="mod-check" aria-hidden="true">${m.on ? '✓' : ''}</span>
        <span class="tier-tag ${m.kind === 'suf' ? 'suf' : ''}">${m.tier}</span>
        <span class="mod-text">${m.text}</span>
        <span class="mod-min">≥${m.min}</span>
      `;
      row.addEventListener('click', () => {
        m.on = !m.on;
        renderRareDemo(m.id);
      });
      list.appendChild(row);
      if (focusModId && m.id === focusModId) {
        focusTarget = row;
      }
    });
    if (focusTarget) focusTarget.focus();

    const priceEl = document.getElementById('sim-price');
    const matchesEl = document.getElementById('sim-matches');
    const l1 = document.getElementById('sim-l1');
    const l2 = document.getElementById('sim-l2');
    const l3 = document.getElementById('sim-l3');

    const est = Math.max(0.2, Number(score.toFixed(1)));
    const count =
      activeCount === 0 ? 4820 : activeCount === 1 ? 610 : activeCount === 2 ? 94 : activeCount === 3 ? 18 : 4;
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

  function renderPob2Demo() {
    const c = POB2_CANDIDATES[activePob2Cand] || POB2_CANDIDATES.weapon;
    const nameEl = document.getElementById('pob2-item-name');
    const subEl = document.getElementById('pob2-item-sub');
    const verdictEl = document.getElementById('pob2-verdict');
    const dpsEl = document.getElementById('pob2-dps');
    const ehpEl = document.getElementById('pob2-ehp');
    const scoreEl = document.getElementById('pob2-score');
    const priceTag = document.getElementById('pob2-price-tag');
    const list = document.getElementById('pob2-detail-list');

    if (nameEl) nameEl.textContent = c.name;
    if (subEl) subEl.textContent = lang === 'fr' ? c.subFr : c.subEn;
    if (verdictEl) {
      verdictEl.className = `kbd-badge ${c.verdictClass}`;
      verdictEl.textContent = lang === 'fr' ? c.verdictFr : c.verdictEn;
    }
    if (dpsEl) {
      dpsEl.className = `pob2-delta ${c.dpsPos ? 'ok' : 'warn'}`;
      dpsEl.textContent = c.dps;
    }
    if (ehpEl) {
      ehpEl.className = `pob2-delta ${c.ehpPos ? 'ok' : 'warn'}`;
      ehpEl.textContent = c.ehp;
    }
    if (scoreEl) scoreEl.textContent = c.score;
    if (priceTag) priceTag.textContent = lang === 'fr' ? c.priceFr : c.priceEn;

    if (list) {
      list.innerHTML = '';
      const rows = lang === 'fr' ? c.rowsFr : c.rowsEn;
      rows.forEach((r) => {
        const div = document.createElement('div');
        div.className = `pob2-detail-row ${r.cls === 'pos' ? 'pos' : r.cls === 'neg' ? 'neg' : ''}`;
        const kSpan = document.createElement('span');
        kSpan.textContent = r.k;
        const vSpan = document.createElement('span');
        vSpan.className = `pob2-detail-val ${r.cls}`;
        vSpan.textContent = r.v;
        div.appendChild(kSpan);
        div.appendChild(vSpan);
        list.appendChild(div);
      });
    }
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
            ? lang === 'fr'
              ? 'RISQUE'
              : 'WARN'
            : 'OK';
      const row = document.createElement('div');
      row.className = `hazard-row ${sev}`;
      row.innerHTML = `<span>${m.text}</span><span class="hazard-pill">${label}</span>`;
      list.appendChild(row);
    });

    if (verdict) {
      verdict.className = `kbd-badge ${hasCrit ? 'danger-badge' : hasWarn ? 'warn-badge' : 'safe-badge'}`;
      verdict.textContent = hasCrit
        ? lang === 'fr'
          ? 'DANGER'
          : 'BRICKED'
        : hasWarn
          ? lang === 'fr'
            ? 'PRUDENCE'
            : 'CAUTION'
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
    panel.setAttribute('aria-labelledby', `ftab-${activeFeature}`);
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

  function activateFeatureTab(key, focusTab = false) {
    activeFeature = FEATURE_KEYS.includes(key) ? key : 'price';
    document.querySelectorAll('.ftab').forEach((b) => {
      const isActive = b.getAttribute('data-ftab') === activeFeature;
      b.classList.toggle('active', isActive);
      b.setAttribute('aria-selected', isActive ? 'true' : 'false');
      b.setAttribute('tabindex', isActive ? '0' : '-1');
      if (isActive && focusTab) b.focus();
    });
    renderFeaturePanel();
  }

  function readSessionCache(key, maxAgeMs) {
    try {
      const raw = window.sessionStorage.getItem(key);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed.ts !== 'number' || Date.now() - parsed.ts > maxAgeMs) return null;
      return parsed.data;
    } catch {
      return null;
    }
  }

  function writeSessionCache(key, data) {
    try {
      window.sessionStorage.setItem(key, JSON.stringify({ ts: Date.now(), data }));
    } catch {
      // ignore storage quota or private mode
    }
  }

  function isTrustedReleaseUrl(raw) {
    if (typeof raw !== 'string') return false;
    try {
      const u = new URL(raw);
      return (
        u.protocol === 'https:' &&
        u.hostname === 'github.com' &&
        !u.port &&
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
  }

  function applyHydratedRelease(info) {
    if (!info || typeof info.version !== 'string') return;
    hydratedVersion = info.version;
    if (typeof info.mb === 'string' && info.mb) hydratedMb = info.mb;
    syncVersionAndSizeCopy();
    if (info.downloadUrl && isTrustedReleaseUrl(info.downloadUrl)) {
      ['nav-download', 'hero-download-btn', 'footer-download-btn'].forEach((id) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.setAttribute('href', info.downloadUrl);
        // Direct .exe binary downloads feel smoother without flashing an empty blank tab
        el.removeAttribute('target');
        el.setAttribute('download', '');
      });
    }
  }

  async function hydrateLatestGitHubRelease() {
    const cached = readSessionCache(RELEASE_CACHE_KEY, 15 * 60 * 1000);
    if (cached) {
      applyHydratedRelease(cached);
      return;
    }
    try {
      const res = await fetch('https://api.github.com/repos/Egoshix13/poe2-nexus/releases/latest', {
        headers: { Accept: 'application/vnd.github+json' },
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) return;
      const rel = await res.json();
      const tag = typeof rel.tag_name === 'string' ? rel.tag_name : '';
      const cleanVer = tag.replace(/^v/i, '').trim();
      if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(cleanVer)) return;

      const assets = Array.isArray(rel.assets) ? rel.assets : [];
      const exeAsset = assets.find(
        (a) =>
          typeof a?.name === 'string' &&
          a.name.toLowerCase().endsWith('-setup.exe') &&
          isTrustedReleaseUrl(a.browser_download_url)
      );

      const mb =
        exeAsset && typeof exeAsset.size === 'number' && Number.isFinite(exeAsset.size) && exeAsset.size > 0
          ? (exeAsset.size / 1_000_000).toFixed(1)
          : '5.2';

      const info = {
        version: cleanVer,
        mb,
        downloadUrl: exeAsset ? exeAsset.browser_download_url : null,
      };
      writeSessionCache(RELEASE_CACHE_KEY, info);
      applyHydratedRelease(info);
    } catch {
      // Static fallback links remain active when offline or rate-limited
    }
  }

  function renderWraeclastPulse(pulse) {
    const section = document.getElementById('wraeclast-pulse');
    const divWrap = document.getElementById('pulse-divine');
    const divVal = document.getElementById('pulse-divine-val');
    const warWrap = document.getElementById('pulse-war');
    const warVal = document.getElementById('pulse-war-val');
    const bmWrap = document.getElementById('pulse-bm');
    const bmVal = document.getElementById('pulse-bm-val');
    if (!section || !pulse) return;

    let anyVisible = false;
    if (pulse.exPerDiv > 0 && divWrap && divVal) {
      const exTxt = Math.round(pulse.exPerDiv).toString();
      const chTxt = pulse.chPerDiv > 0 ? ` · ${pulse.chPerDiv.toFixed(1)} Chaos` : '';
      divVal.textContent = `${exTxt} Ex${chTxt}`;
      divWrap.hidden = false;
      anyVisible = true;
    }
    if (pulse.totalCastles > 0 && warWrap && warVal) {
      warVal.textContent = `Ezo ${pulse.ezomyte} · Mar ${pulse.maraketh} · Kar ${pulse.karui}`;
      warWrap.hidden = false;
      anyVisible = true;
    }
    if (pulse.bloodMoons > 0 && bmWrap && bmVal) {
      bmVal.textContent = `${pulse.bloodMoons}`;
      bmWrap.hidden = false;
      anyVisible = true;
    }
    if (anyVisible) {
      section.classList.remove('hidden');
    }
  }

  async function hydrateWraeclastPulse() {
    const cached = readSessionCache(PULSE_CACHE_KEY, 5 * 60 * 1000);
    if (cached) {
      renderWraeclastPulse(cached);
      return;
    }
    try {
      const league = encodeURIComponent('Conquerors of Wraeclast');
      const [alvaRes, castlesRes] = await Promise.allSettled([
        fetch(`${WORKER_BASE}/api/alva/overview?league=${league}&hours=24`, {
          signal: AbortSignal.timeout(5000),
        }),
        fetch(`${WORKER_BASE}/api/castles/latest?league=${league}`, {
          signal: AbortSignal.timeout(5000),
        }),
      ]);

      const pulse = {
        exPerDiv: 0,
        chPerDiv: 0,
        ezomyte: 0,
        maraketh: 0,
        karui: 0,
        totalCastles: 0,
        bloodMoons: 0,
      };

      if (alvaRes.status === 'fulfilled' && alvaRes.value.ok) {
        const alva = await alvaRes.value.json();
        const ex = Number(alva?.coreRates?.exaltedPerDivine);
        const ch = Number(alva?.coreRates?.chaosPerDivine);
        if (Number.isFinite(ex) && ex > 0) pulse.exPerDiv = ex;
        if (Number.isFinite(ch) && ch > 0) pulse.chPerDiv = ch;
      }
      if (castlesRes.status === 'fulfilled' && castlesRes.value.ok) {
        const snap = await castlesRes.value.json();
        const rows = Array.isArray(snap?.data) ? snap.data : [];
        pulse.totalCastles = rows.length;
        for (const c of rows) {
          if (c?.faction === 'Ezomyte') pulse.ezomyte++;
          else if (c?.faction === 'Maraketh') pulse.maraketh++;
          else if (c?.faction === 'Karui') pulse.karui++;
          if (c?.flags?.blood_moon || c?.flags?.bloodMoon || c?.flags?.BloodMoon) {
            pulse.bloodMoons++;
          }
        }
      }

      if (pulse.exPerDiv > 0 || pulse.totalCastles > 0) {
        writeSessionCache(PULSE_CACHE_KEY, pulse);
        renderWraeclastPulse(pulse);
      }
    } catch {
      // Silently stay hidden if worker is unreachable
    }
  }

  function setupDemoReelMotion() {
    const video = document.getElementById('demo-reel-video');
    const btn = document.getElementById('demo-reel-toggle');
    if (!video || !btn) return;

    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      video.autoplay = false;
      video.removeAttribute('autoplay');
      video.pause();
    }
    syncReelToggleText();

    btn.addEventListener('click', () => {
      if (video.paused) {
        void video.play().catch(() => {});
      } else {
        video.pause();
      }
      syncReelToggleText();
    });
    video.addEventListener('play', syncReelToggleText);
    video.addEventListener('pause', syncReelToggleText);
  }

  // Event bindings
  document.getElementById('lang-toggle')?.addEventListener('click', () => {
    lang = lang === 'en' ? 'fr' : 'en';
    saveLang(lang);
    applyTranslations();
    renderRareDemo();
  });

  const mobileNavBtn = document.getElementById('mobile-nav-toggle');
  const primaryNav = document.getElementById('primary-nav');
  const closeMobileNav = (restoreFocus = false) => {
    if (!primaryNav || !primaryNav.classList.contains('open')) return;
    primaryNav.classList.remove('open');
    mobileNavBtn?.setAttribute('aria-expanded', 'false');
    if (restoreFocus) mobileNavBtn?.focus();
  };
  mobileNavBtn?.addEventListener('click', () => {
    if (!primaryNav) return;
    const isOpen = primaryNav.classList.toggle('open');
    mobileNavBtn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
  });
  primaryNav?.querySelectorAll('a').forEach((link) => {
    link.addEventListener('click', () => closeMobileNav(false));
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && primaryNav?.classList.contains('open')) {
      const focusInsideNav = primaryNav.contains(document.activeElement);
      closeMobileNav(focusInsideNav);
    }
  });

  const DEMO_KEYS = ['rare', 'pob2', 'waystone'];
  function activateDemoTab(target, focusTab = false) {
    const chosen = DEMO_KEYS.includes(target) ? target : 'rare';
    document.querySelectorAll('.demo-tab').forEach((b) => {
      const isActive = b.getAttribute('data-demo') === chosen;
      b.classList.toggle('active', isActive);
      b.setAttribute('aria-selected', isActive ? 'true' : 'false');
      b.setAttribute('tabindex', isActive ? '0' : '-1');
      if (isActive && focusTab) b.focus();
    });
    document.getElementById('demo-rare')?.classList.toggle('hidden', chosen !== 'rare');
    document.getElementById('demo-pob2')?.classList.toggle('hidden', chosen !== 'pob2');
    document.getElementById('demo-waystone')?.classList.toggle('hidden', chosen !== 'waystone');
  }

  document.querySelectorAll('.demo-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      activateDemoTab(btn.getAttribute('data-demo') || 'rare');
    });
    btn.addEventListener('keydown', (e) => {
      const idx = DEMO_KEYS.indexOf(btn.getAttribute('data-demo') || 'rare');
      if (idx < 0) return;
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        activateDemoTab(DEMO_KEYS[(idx + 1) % DEMO_KEYS.length], true);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        activateDemoTab(DEMO_KEYS[(idx - 1 + DEMO_KEYS.length) % DEMO_KEYS.length], true);
      } else if (e.key === 'Home') {
        e.preventDefault();
        activateDemoTab(DEMO_KEYS[0], true);
      } else if (e.key === 'End') {
        e.preventDefault();
        activateDemoTab(DEMO_KEYS[DEMO_KEYS.length - 1], true);
      }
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

  document.querySelectorAll('#pob2-cand-btns button').forEach((btn) => {
    btn.addEventListener('click', () => {
      activePob2Cand = btn.getAttribute('data-cand') || 'weapon';
      document.querySelectorAll('#pob2-cand-btns button').forEach((b) => {
        const isActive = b === btn;
        b.classList.toggle('active', isActive);
        b.setAttribute('aria-pressed', isActive ? 'true' : 'false');
      });
      renderPob2Demo();
    });
  });

  document.querySelectorAll('#ws-arch-btns button').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeArch = btn.getAttribute('data-arch') || 'es';
      document.querySelectorAll('#ws-arch-btns button').forEach((b) => {
        const isActive = b === btn;
        b.classList.toggle('active', isActive);
        b.setAttribute('aria-pressed', isActive ? 'true' : 'false');
      });
      renderWaystoneDemo();
    });
  });

  document.querySelectorAll('.ftab').forEach((btn) => {
    btn.addEventListener('click', () => {
      activateFeatureTab(btn.getAttribute('data-ftab') || 'price');
    });
    btn.addEventListener('keydown', (e) => {
      const idx = FEATURE_KEYS.indexOf(btn.getAttribute('data-ftab') || 'price');
      if (idx < 0) return;
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        activateFeatureTab(FEATURE_KEYS[(idx + 1) % FEATURE_KEYS.length], true);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        activateFeatureTab(FEATURE_KEYS[(idx - 1 + FEATURE_KEYS.length) % FEATURE_KEYS.length], true);
      } else if (e.key === 'Home') {
        e.preventDefault();
        activateFeatureTab(FEATURE_KEYS[0], true);
      } else if (e.key === 'End') {
        e.preventDefault();
        activateFeatureTab(FEATURE_KEYS[FEATURE_KEYS.length - 1], true);
      }
    });
  });

  applyTranslations();
  renderRareDemo();
  setupDemoReelMotion();
  void hydrateLatestGitHubRelease();
  void hydrateWraeclastPulse();
})();
