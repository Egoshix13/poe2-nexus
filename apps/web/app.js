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
      heroNote: 'Free and open source, for Path of Exile 2 (1.0) and Conquerors of Wraeclast',
      heroTitle: 'The ~5.5 MB native command center for Path of Exile 2',
      heroLead:
        'Press <strong>Ctrl+E</strong> on an item for PoB2 smart filters, <strong>+X% DPS/Div</strong> pricing, 2-item compare and live craft costs at your cursor. Upgrade Sniper, Alva Craft Lab, Waystone radar, war map and session archive live in one window. No Overwolf, no ads, no telemetry.',
      heroDownload: 'Download for Windows',
      heroGithub: 'Source code',
      heroDiscord: 'Join Discord',
      trustAds: 'No Overwolf, no telemetry',
      trustTos: 'Never reads game memory',
      trustBilingual: 'PoB2 in 6 languages',
      heroHypeText: '<strong>Coming next:</strong> 24/7 Discord alerts and a guild bot.',
      heroHypeRoadmap: 'See the roadmap',
      demoHint: 'Try it: sample items',
      demoRareBtn: 'Rare item',
      demoPob2Btn: 'PoB2',
      demoWaystoneBtn: 'Waystone',
      demoOpenPrefix: '+1 Open P',
      demoOpenSuffix: '+1 Open S',
      demoCraftTag: 'CRAFT POTENTIAL',
      demoCraftHead: '3× T1 base with open affix',
      demoCraftNote: '+1 Open Prefix (Max Life ≈ +3.6% EHP)',
      demoCraftBtn: 'Craft Alva · 1E',
      demoAnyBase: 'Any Base',
      demoCorr: 'Corr: Any',
      demoInstant: 'Instant',
      demoAny: 'Any',
      demoSearch: 'Search',
      demoSubstatsLabel: 'Active filters',
      demoAll: 'All',
      demoNone: 'None',
      demoMedianLabel: 'Fair price (Alva median)',
      demoWsMods: 'Mods on this Waystone',
      demoWsTip: 'Pick your build above: the verdict changes with it.',
      demoFoot: 'ESC close · Ctrl+E · Click row = whisper',
      demoStatsCount: '19,085 stats',
      pulseLabel: 'Live in Conquerors, softcore',
      pulseDivineKey: '1 Divine',
      pulseWarKey: 'Citadels',
      pulseBmKey: 'Blood Moons',
      featTitle: 'One window for the whole endgame',
      featSub:
        'Every screen sits in the left rail, under a strip that shows who holds the citadels right now. Pick one to look at it.',
      appSearch: 'Search an item, a citadel, an action',
      railMap: 'Map',
      railAlva: 'Alva',
      railPrice: 'Price',
      railSession: 'Session',
      railRegex: 'Regex',
      railBuilds: 'Builds',
      railFilters: 'Filters',
      railNews: 'News',
      railAlerts: 'Alerts',
      railAccount: 'Account',
      railSettings: 'Settings',
      shotsNote: 'Captured in version 1.8.0. The checked item and the session log are samples; seller names are hidden.',
      reelTitle: 'Watch it run before you download',
      reelSub: 'Recorded in the 1.8.0 desktop app with live Trade2, citadel and Alva data.',
      reelPill1: 'Ctrl+E on a rare armour',
      reelPill2: 'Waystone radar by build',
      reelPill3: 'War map timelapse',
      reelPill4: 'Alva prices',
      reelHdLink: 'Open the video (0.6 MB)',
      statInstaller: 'Windows installer',
      statDictVal: '6 languages',
      statDict: 'PoB2 and Trade2 stats',
      statAlvaVal: '3,300+',
      statAlva: 'Alva markets tracked',
      statTreeVal: '5,593',
      statTree: 'Official PoE2 1.0 tree nodes',
      statFree: 'Free, GPLv3',
      cmpTitle: 'Native Rust next to heavier overlays',
      cmpColFeature: 'Feature',
      cmpColOthers: 'Typical Electron or Overwolf overlay',
      cmpRow1: 'Installer size',
      cmpRow1Nexus: '~5.5 MB native Rust (Tauri v2)',
      cmpRow1Other: '90–150 MB',
      cmpRow2: 'Ads, paid tiers, telemetry',
      cmpRow2Nexus: 'None, free and GPLv3',
      cmpRow2Other: 'Ads, subscriptions or background trackers',
      cmpRow7: 'Price Check v2, PoB2 & Upgrade Sniper',
      cmpRow7Nexus:
        'Smart mod auto-select, +X% DPS/Div, 2-item compare, Sniper thresholds, progression curve & .build export',
      cmpRow7Other: 'Manual copy-paste into a separate PoB2 window',
      cmpRow3: 'Game language',
      cmpRow3Nexus: 'PoB2 from FR/DE/ES/RU/PT to EN, 7 Trade2 locales',
      cmpRow3Other: 'One language, or broken parsing outside English',
      cmpRow4: 'Conquerors of Wraeclast war map',
      cmpRow4Nexus: 'Full map, timelapse and Blood Moon alerts',
      cmpRow4Other: 'Not included',
      cmpRow5: 'Alva Craft Lab & Session Archive',
      cmpRow5Nexus:
        'Craft Watchlist, Craft vs Buy calculator, spreads/arbitrage, Multi-Session Archive & Card v2',
      cmpRow5Other: 'Unit prices only, no session history',
      cmpRow8: 'AI and automation',
      cmpRow8Nexus: '@poe2-nexus/mcp stdio server included (17 tools)',
      cmpRow8Other: 'Closed, no local API or MCP server',
      cmpRow6: 'Public builds',
      cmpRow6Nexus: 'GitHub Actions, SHA256SUMS.txt with every release',
      cmpRow6Other: 'Opaque binary installers',
      hkTitle: 'Six shortcuts, no Alt-Tab',
      hkSub: 'Play in windowed fullscreen. Every shortcut can be changed in Settings.',
      hk1Title: 'Price Check v2 and PoB2',
      hk1Desc:
        'Hover any item or Waystone in PoE2: PoB2 smart mod filters, +X% DPS/Div Trade2 prices, 2-item compare, craft costs and hazard radar open at your cursor.',
      hk2Title: 'Full overlay',
      hk2Desc: 'Show or hide the whole command center over the game, without Alt-Tab.',
      hk3Title: 'War map',
      hk3Desc: 'Go straight to faction territories, frontlines, Blood Moon citadels and the timelapse.',
      hk4Title: 'Alva economy and Craft Lab',
      hk4Desc:
        'Check Divine, Exalted and Chaos rates, Craft Watchlist alerts, Craft Lab (Craft vs Buy), spreads and triangular arbitrage.',
      hk5Title: 'Mini-HUD v2',
      hk5Desc:
        'Compact always-on-top bar with factions, session Div/h, 5-map pace trend, 1-click +1D drop and Sniper/Alva alerts. Lockable click-through.',
      hk6Title: 'Close',
      hk6Desc: 'Close the popup or the overlay and go back to the fight.',
      rmTitle: 'What comes next',
      rmSub: 'The desktop overlay stays free, GPLv3 and ad-free. Here is what we are working on.',
      rm1Badge: 'LIVE · v1.8.0',
      rmFreeTag: 'Free',
      rm1Title: 'Command center and overlay',
      rm1Li1:
        'Price Check v2 (Ctrl+E): PoB2 smart mod auto-select, +X% DPS/Div, 2-item compare, Waystone filtering & 6-lang PoB2',
      rm1Li2:
        'Upgrade Sniper thresholds & PoB2 progression curve, 1-click pobb.in import and PoB2 → in-game .build export',
      rm1Li3:
        'Alva Craft Watchlist + Craft Lab ("Craft vs Buy"), ±5%/±10% alerts, spreads, arbitrage & 1,717-item 1.0.1 catalog',
      rm1Li4:
        'Session Card v2 (PNG + Discord Markdown), Multi-Session Archive, Mini-HUD v2, War Map, .filter & 17 MCP tools',
      rm2Badge: 'Next',
      rmFreeTag2: 'Free',
      rm2Title: 'More languages and 1-click OAuth',
      rm2Li1: 'GGG OAuth 2.1 1-click sign-in (on hold: GGG is not processing new app registrations)',
      rm2Li2: 'Expanded regional stat aliases and PoE2 1.x patch presets',
      rm2Li3: 'Official WinGet package (winget install Egoshix13.PoE2Nexus)',
      rm2Li4: 'Signed Windows installers (no SmartScreen warning)',
      rm3Badge: 'Later, cloud bot',
      rm3Tag: 'Early access',
      rm3Title: '24/7 Discord alerts and guild bot',
      rm3Li1: '24/7 Discord DM alerts for Alva price targets and Blood Moons, even with your PC off',
      rm3Li2: 'Private guild war map bot (live citadel defense and frontline pings)',
      rm3Li3: '90-day full-league Alva history with CSV/JSON exports',
      rm3Li4: 'Multi-PC cloud sync for watchlists, regex presets and alerts',
      supTitle: 'Help fund installer signing and the guild bot',
      supBody:
        'First goal, €15 per month: an official Azure Trusted Signing certificate, which removes the Windows SmartScreen warning, and the poe2nexus.gg domain.',
      supKofiBtn: 'Support on Ko-fi',
      perk1: 'Roadmap votes in #supporters',
      perk2: 'Beta builds 48h early',
      perk3: 'Guild bot preview',
      faqTitle: 'GGG policy and questions',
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
      bannerTitle: 'Try it on your next map',
      bannerSub: 'Free forever, open source, made by Exiles for Exiles.',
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
      heroNote: 'Gratuit et open source, pour Path of Exile 2 (1.0) et Conquerors of Wraeclast',
      heroTitle: 'Le command center natif de ~5,5 Mo pour Path of Exile 2',
      heroLead:
        'Appuyez sur <strong>Ctrl+E</strong> sur un objet : filtres PoB2 auto, prix <strong>+X% DPS/Div</strong>, comparateur 2 objets et coûts de craft au curseur. Upgrade Sniper, Labo Craft Alva, radar Waystone, carte de guerre et archive de sessions dans une seule fenêtre. Sans Overwolf, sans pub, sans télémétrie.',
      heroDownload: 'Télécharger pour Windows',
      heroGithub: 'Code source',
      heroDiscord: 'Rejoindre Discord',
      trustAds: 'Sans Overwolf ni télémétrie',
      trustTos: 'Ne lit jamais la mémoire du jeu',
      trustBilingual: 'PoB2 en 6 langues',
      heroHypeText: '<strong>À venir :</strong> alertes Discord 24/7 et bot de guilde.',
      heroHypeRoadmap: 'Voir la roadmap',
      demoHint: 'À essayer : objets d’exemple',
      demoRareBtn: 'Objet rare',
      demoPob2Btn: 'PoB2',
      demoWaystoneBtn: 'Waystone',
      demoOpenPrefix: '+1 Open P',
      demoOpenSuffix: '+1 Open S',
      demoCraftTag: 'POTENTIEL CRAFT',
      demoCraftHead: 'Base 3× T1 avec affixe libre',
      demoCraftNote: '+1 Préfixe libre (Vie max ≈ +3.6% EHP)',
      demoCraftBtn: 'Coûts Alva · 1E',
      demoAnyBase: 'Toute base',
      demoCorr: 'Corr : Tous',
      demoInstant: 'Direct',
      demoAny: 'Tous',
      demoSearch: 'Chercher',
      demoSubstatsLabel: 'Mods comparés',
      demoAll: 'Tout',
      demoNone: 'Aucun',
      demoMedianLabel: 'Prix juste (médiane Alva)',
      demoWsMods: 'Mods de cette Waystone',
      demoWsTip: 'Choisissez votre build au-dessus : le verdict change avec lui.',
      demoFoot: 'ESC fermer · Ctrl+E · Clic ligne = whisper',
      demoStatsCount: '19 085 stats',
      pulseLabel: 'En direct dans Conquerors, softcore',
      pulseDivineKey: '1 Divine',
      pulseWarKey: 'Citadelles',
      pulseBmKey: 'Lunes de sang',
      featTitle: 'Une seule fenêtre pour tout l’endgame',
      featSub:
        'Chaque écran est dans le menu de gauche, sous une bande qui montre qui tient les citadelles en ce moment. Choisissez-en un pour le voir.',
      appSearch: 'Chercher un objet, une citadelle, une action',
      railMap: 'Carte',
      railAlva: 'Alva',
      railPrice: 'Prix',
      railSession: 'Session',
      railRegex: 'Regex',
      railBuilds: 'Builds',
      railFilters: 'Filtres',
      railNews: 'Actus',
      railAlerts: 'Alertes',
      railAccount: 'Compte',
      railSettings: 'Réglages',
      shotsNote: 'Captures de la version 1.8.0. L’objet vérifié et le journal de session sont des exemples ; les noms des vendeurs sont masqués.',
      reelTitle: 'Voyez-le tourner avant de télécharger',
      reelSub: 'Enregistré dans l’app 1.8.0, avec les données Trade2, citadelles et Alva en direct.',
      reelPill1: 'Ctrl+E sur une armure rare',
      reelPill2: 'Radar Waystone selon le build',
      reelPill3: 'Timelapse de la carte de guerre',
      reelPill4: 'Prix Alva',
      reelHdLink: 'Ouvrir la vidéo (0,6 Mo)',
      statInstaller: 'Installateur Windows',
      statDictVal: '6 langues',
      statDict: 'PoB2 et stats Trade2',
      statAlvaVal: '3 300+',
      statAlva: 'Marchés Alva suivis',
      statTreeVal: '5 593',
      statTree: 'Nœuds de l’arbre officiel PoE2 1.0',
      statFree: 'Gratuit, GPLv3',
      cmpTitle: 'Rust natif face aux overlays plus lourds',
      cmpColFeature: 'Fonction',
      cmpColOthers: 'Overlay Electron ou Overwolf classique',
      cmpRow1: 'Taille de l’installateur',
      cmpRow1Nexus: '~5,5 Mo natif Rust (Tauri v2)',
      cmpRow1Other: '90–150 Mo',
      cmpRow2: 'Pubs, abonnements, télémétrie',
      cmpRow2Nexus: 'Aucun, gratuit et GPLv3',
      cmpRow2Other: 'Pubs, abonnements ou traqueurs en arrière-plan',
      cmpRow7: 'Price Check v2, PoB2 et Upgrade Sniper',
      cmpRow7Nexus:
        'Auto-sélection mods, +X% DPS/Div, comparateur 2 objets, seuils Sniper, courbe PoB2 et export .build',
      cmpRow7Other: 'Copier-coller manuel dans une fenêtre PoB2 séparée',
      cmpRow3: 'Langue du jeu',
      cmpRow3Nexus: 'PoB2 depuis FR/DE/ES/RU/PT vers EN, 7 locales Trade2',
      cmpRow3Other: 'Une seule langue, ou lecture cassée hors anglais',
      cmpRow4: 'Carte de guerre Conquerors of Wraeclast',
      cmpRow4Nexus: 'Carte complète, timelapse et alertes Lune de sang',
      cmpRow4Other: 'Absente',
      cmpRow5: 'Labo Craft Alva et Archive de sessions',
      cmpRow5Nexus:
        'Watchlist Craft, calculateur Craft vs Achat, spreads/arbitrage, Archive multi-sessions et Carte v2',
      cmpRow5Other: 'Prix unitaires seulement, pas d’historique',
      cmpRow8: 'IA et automatisation',
      cmpRow8Nexus: 'Serveur stdio @poe2-nexus/mcp inclus (17 outils)',
      cmpRow8Other: 'Fermé, ni API locale ni serveur MCP',
      cmpRow6: 'Builds publics',
      cmpRow6Nexus: 'GitHub Actions, SHA256SUMS.txt à chaque release',
      cmpRow6Other: 'Installateurs binaires opaques',
      hkTitle: 'Six raccourcis, sans Alt-Tab',
      hkSub: 'Jouez en plein écran fenêtré. Tous les raccourcis se changent dans les Réglages.',
      hk1Title: 'Price Check v2 et PoB2',
      hk1Desc:
        'Survolez un objet ou une Waystone dans PoE2 : filtres PoB2 auto, prix Trade2 +X% DPS/Div, comparateur 2 objets, coûts de craft et radar s’ouvrent au curseur.',
      hk2Title: 'Overlay complet',
      hk2Desc: 'Affichez ou masquez tout le command center par-dessus le jeu, sans Alt-Tab.',
      hk3Title: 'Carte de guerre',
      hk3Desc: 'Allez droit aux territoires, aux lignes de front, aux Lunes de sang et à la timelapse.',
      hk4Title: 'Économie Alva et Labo Craft',
      hk4Desc:
        'Consultez les taux Divine, Exalted et Chaos, la Watchlist Craft, le Labo Craft (Craft vs Achat), les spreads et l’arbitrage triangulaire.',
      hk5Title: 'Mini-HUD v2',
      hk5Desc:
        'Barre compacte toujours visible : factions, Div/h de session, tendance 5 maps, bouton +1D en un clic et alertes Sniper/Alva. Verrouillable.',
      hk6Title: 'Fermer',
      hk6Desc: 'Fermez le popup ou l’overlay et reprenez le combat.',
      rmTitle: 'La suite',
      rmSub: 'L’overlay reste gratuit, GPLv3 et sans pub. Voici ce sur quoi on travaille.',
      rm1Badge: 'DISPO · v1.8.0',
      rmFreeTag: 'Gratuit',
      rm1Title: 'Command center et overlay',
      rm1Li1:
        'Price Check v2 (Ctrl+E) : auto-sélection PoB2, +X% DPS/Div, comparateur 2 objets, filtrage Waystone et PoB2 6 langues',
      rm1Li2:
        'Upgrade Sniper à seuils et courbe de progression PoB2, import pobb.in et export PoB2 → .build en jeu en 1 clic',
      rm1Li3:
        'Watchlist Craft Alva + Labo Craft (« Craft vs Achat »), alertes ±5 %/±10 %, spreads, arbitrage et catalogue 1.0.1 (1 717 objets)',
      rm1Li4:
        'Carte Session v2 (PNG + Markdown Discord), Archive multi-sessions, Mini-HUD v2, War Map, .filter et 17 outils MCP',
      rm2Badge: 'Ensuite',
      rmFreeTag2: 'Gratuit',
      rm2Title: 'Plus de langues et OAuth en 1 clic',
      rm2Li1: 'Connexion GGG OAuth 2.1 en 1 clic (en attente : GGG ne traite pas les nouvelles demandes)',
      rm2Li2: 'Alias régionaux étendus et presets pour les patchs PoE2 1.x',
      rm2Li3: 'Paquet WinGet officiel (winget install Egoshix13.PoE2Nexus)',
      rm2Li4: 'Installateurs Windows signés (sans alerte SmartScreen)',
      rm3Badge: 'Plus tard, bot cloud',
      rm3Tag: 'Accès anticipé',
      rm3Title: 'Alertes Discord 24/7 et bot de guilde',
      rm3Li1: 'Alertes Discord en MP 24/7 pour les prix Alva et les Lunes de sang, même PC éteint',
      rm3Li2: 'Bot privé de carte de guerre pour les guildes (défense des citadelles, alertes de front)',
      rm3Li3: 'Historique Alva de la ligue sur 90 jours avec exports CSV/JSON',
      rm3Li4: 'Synchro cloud multi-PC des suivis, presets regex et alertes',
      supTitle: 'Aidez à financer la signature de l’installateur et le bot de guilde',
      supBody:
        'Premier objectif, 15 € par mois : un certificat officiel Azure Trusted Signing, qui supprime l’avertissement Windows SmartScreen, et le domaine poe2nexus.gg.',
      supKofiBtn: 'Soutenir sur Ko-fi',
      perk1: 'Votes sur la roadmap dans #supporters',
      perk2: 'Bêtas 48h en avance',
      perk3: 'Aperçu du bot de guilde',
      faqTitle: 'Politique de GGG et questions',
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
      bannerTitle: 'Essayez-le sur votre prochaine map',
      bannerSub: 'Gratuit pour toujours, open source, fait par des Exilés pour les Exilés.',
      footerDisclaimer: 'Projet communautaire open-source, ni affilié à Grinding Gear Games, ni approuvé par Grinding Gear Games.',
    },
  };

  // Ctrl+E popup, first tab. Sample armour shipped with the app; prices are the real Trade2 results
  // shown by PoE2 Nexus 1.8.0 for each combination of its automatic filters on 2026-12-22
  // (key = one digit per filter).
  const SIM_MODS = [
    { id: 'ele', tier: 'pseu', kind: 'pseudo', text: '+82% Total Elemental Resistance (Pseudo)', min: '69', on: true },
    { id: 'life', tier: 'P·T1', kind: 'pre', text: '+106 to maximum Life', roll: '67%', min: '90', on: true },
    { id: 'es', tier: 'P·T1', kind: 'pre', text: '+64 to maximum Energy Shield', roll: '90%', min: '54', on: true },
  ];

  // [listings, median, range, bars [height, label], cheapest listings [price, item level, age]]
  const SIM_PRICES = {
    "000": ['10000','1 Ex','[1 – 1]',[[7,'0.9'],[4,'0.9'],[4,'0.9'],[4,'1'],[4,'1'],[26,'1']],[['1 regal','i82','13m'],['1 regal','i80','15m'],['1 exalted','i81','40m']]],
    "001": ['5698','1 Ex','[1 – 1.8]',[[26,'1'],[4,'1.2'],[4,'1.3'],[4,'1.5'],[4,'1.7'],[11,'1.8']],[['1 exalted','i81','2h'],['1 exalted','i81','1d'],['1 exalted','i80','13h']]],
    "010": ['10000','1 Ex','[1 – 1]',[[26,'1']],[['1 exalted','i80','1d'],['1 exalted','i81','11h'],['1 exalted','i80','3h']]],
    "011": ['887','2 Ex','[1.3 – 2.8]',[[20,'1'],[26,'1.7'],[4,'2.3'],[7,'3'],[7,'3.6'],[7,'4.3']],[['1 exalted','i81','1d'],['1 exalted','i80','3h'],['1 exalted','i81','2d']]],
    "100": ['10000','5 Ex','[4.1 – 5]',[[9,'3'],[4,'3.3'],[4,'3.7'],[4,'4'],[4,'4.3'],[26,'4.7']],[['3 exalted','i80','14h'],['3 exalted','i81','4h'],['4 exalted','i80','3h']]],
    "101": ['1299','11.3 Ex','[11.3 – 18.8]',[[26,'11.3'],[4,'13.6'],[4,'15.9'],[4,'18.1'],[4,'20.4'],[4,'22.7']],[['1 chaos','i80','2d'],['1 chaos','i82','24m'],['1 chaos','i80','9h']]],
    "110": ['4048','11.3 Ex','[10.3 – 11.3]',[[4,'3'],[4,'4.4'],[4,'5.8'],[4,'7.1'],[4,'8.5'],[26,'9.9']],[['3 exalted','i80','14h'],['5 exalted','i80','1h'],['10 exalted','i81','1h']]],
    "111": ['188','44.4 Ex','[16.9 – 56.4]',[[26,'1'],[4,'14'],[17,'27'],[4,'40'],[26,'53'],[17,'66']],[['2 chance','i81','1d'],['1 chaos','i80','2d'],['1 chaos','i82','8h']]],
  };

  // Second tab: example deltas, laid out like the app's PoB2 strip.
  const POB2_CANDIDATES = {
    weapon: {
      name: 'Rapture Cleaver',
      base: 'Flamberge',
      slot: 'Weapon 1',
      box: 'equip',
      up: true,
      en: { badge: 'MAJOR UPGRADE', head: '+18.4% DPS · +1.9% EHP on Weapon 1.' },
      fr: { badge: 'UPGRADE MAJEUR', head: '+18.4% DPS · +1.9% EHP sur Weapon 1.' },
      deltas: ['+18.4% DPS', '+412 (+1.9%) EHP'],
      mods: [
        { tier: 'P·T1', kind: 'pre', text: '174% increased Physical Damage', roll: '44%', min: '147', on: true },
        { tier: 'P·T1', kind: 'pre', text: 'Adds 28 to 54 Physical Damage', roll: '47%', min: '34', on: true },
        { tier: 'S·T1', kind: 'suf', text: '24% increased Attack Speed', roll: '50%', min: '20', on: true },
        { tier: 'S·T2', kind: 'suf2', text: '+3 to Level of all Melee Skills', min: '3', on: true },
      ],
    },
    ring: {
      name: 'Vortex Coil',
      base: 'Breach Ring',
      slot: 'Ring 2',
      box: 'equip',
      up: true,
      en: { badge: 'EQUIP', head: '+9.7% DPS · +5.4% EHP on Ring 2.' },
      fr: { badge: 'ÉQUIPER', head: '+9.7% DPS · +5.4% EHP sur Ring 2.' },
      deltas: ['+9.7% DPS', '+1180 (+5.4%) EHP', '+34% Ch'],
      mods: [
        { tier: 'P·T1', kind: 'pre', text: 'Adds 14 to 23 Physical Damage to Attacks', min: '15', on: true },
        { tier: 'P·T2', kind: 'pre', text: '+94 to maximum Life', min: '79', on: true },
        { tier: 'S·T2', kind: 'suf2', text: '+34% to Chaos Resistance', min: '28', on: true },
      ],
    },
    boots: {
      name: 'Gale Stride',
      base: 'Reefsteel Greaves',
      slot: 'Boots',
      box: 'skip',
      up: false,
      en: { badge: 'SKIP / VENDOR', head: 'Downgrade (+2.1% DPS · -10.6% EHP).' },
      fr: { badge: 'JETER / RECYCLER', head: 'Moins bon (+2.1% DPS · -10.6% EHP).' },
      deltas: ['+2.1% DPS', '-2340 (-10.6%) EHP', '-17% L'],
      mods: [
        { tier: 'P·T1', kind: 'pre', text: '35% increased Movement Speed', min: '30', on: true },
        { tier: 'P·T3', kind: 'pre', text: '+61 to maximum Life', min: '51', on: false },
        { tier: 'S·T2', kind: 'suf2', text: '+38% to Cold Resistance', min: '32', on: true },
      ],
    },
  };

  // Third tab: verdicts computed with the app's own engine (packages/shared, waystone hazards).
  const WAYSTONE_MODS = [
    'Players have 40% less Recovery Rate of Life and Energy Shield',
    'Players have 30% less Armour',
    'Area has patches of Burning Ground',
  ];
  const WAYSTONE_LABELS = {
    recovery: { en: 'Less Recovery Rate of Life & Energy Shield', fr: 'Taux de récupération de Vie / ES réduit' },
    armour: { en: 'Players have less Armour', fr: 'Armure des joueurs réduite' },
    burning: { en: 'Patches of Burning Ground', fr: 'Zones de Sol enflammé' },
  };
  const WAYSTONE_VERDICTS = {
    bal: { fatal: ['recovery'], warn: ['armour', 'burning'] },
    es: { fatal: ['recovery', 'burning'], warn: [] },
    ar: { fatal: ['recovery', 'armour'], warn: ['burning'] },
    eva: { fatal: [], warn: ['recovery', 'burning'], score: 72 },
    hc: { fatal: ['recovery', 'burning'], warn: ['armour'] },
  };

  const SCREENS = {
    map: {
      en: {
        title: 'Conquerors of Wraeclast war map',
        desc: 'Follow the faction war across softcore, hardcore, SSF and HC SSF, with territories, frontlines and a timelapse of past days.',
        alt: 'War map screen: territories of the three factions, frontlines and the timelapse bar',
        points: [
          'Four views: factions and frontlines, commander density, relative strength, frontline risk.',
          'Watch a citadel or an account and get a quiet in-game alert on Blood Moon, attack or capture.',
          'The timelapse replays snapshots kept on your PC or by the 24/7 collector.',
        ],
      },
      fr: {
        title: 'Carte de guerre Conquerors of Wraeclast',
        desc: 'Suivez la guerre des factions en softcore, hardcore, SSF et HC SSF, avec territoires, lignes de front et timelapse des derniers jours.',
        alt: 'Écran Carte : territoires des trois factions, lignes de front et barre de timelapse',
        points: [
          'Quatre vues : factions et frontières, densité de commandants, force relative, risque sur le front.',
          'Suivez une citadelle ou un compte et recevez une alerte discrète en jeu : Lune de sang, attaque, capture.',
          'La timelapse rejoue les relevés gardés sur votre PC ou par le collecteur 24/7.',
        ],
      },
    },
    alva: {
      en: {
        title: 'Alva economy, Craft Watchlist & Craft Lab',
        desc: 'Official GGG hourly Currency Exchange data across 3,300+ markets and 1,717 PoE2 1.0.1 items, with Craft Watchlist and Craft Lab.',
        alt: 'Alva screen: market price table, 24h movers and the price chart of an omen',
        points: [
          'Craft Watchlist: pin crafting staples (Omens, Annul, Fracture) and set 1-click ±5% / ±10% alerts in a league-wide drawer.',
          'Craft Lab ("Craft vs Buy"): stack multi-step recipes with expected tries and compare live Alva cost against Trade2 buy prices.',
          'Anti-outlier spread scanner, triangular arbitrage and hourly price/volume charts in Divine, Exalted or Chaos.',
        ],
      },
      fr: {
        title: 'Économie Alva, Watchlist et Labo Craft',
        desc: 'Données horaires officielles du Currency Exchange de GGG sur 3 300+ marchés et 1 717 objets PoE2 1.0.1, avec Watchlist et Labo Craft.',
        alt: 'Écran Alva : table des prix du marché, variations 24h et courbe de prix d’un présage',
        points: [
          'Watchlist Craft : épinglez vos essentiels (Présages, Annul, Fracture) et posez des alertes ±5 % / ±10 % en un clic.',
          'Labo Craft (« Craft vs Achat ») : empilez vos étapes et essais moyens, puis comparez le coût Alva au prix Trade2.',
          'Scanner de spreads anti-aberrations, arbitrage triangulaire et courbes horaires en Divine, Exalted ou Chaos.',
        ],
      },
    },
    price: {
      en: {
        title: 'Price Check v2 & 2-item comparator',
        desc: 'The same Ctrl+E engine with full room: PoB2 smart mod auto-select, +X% DPS/Div badges on Trade2 listings, and side-by-side compare.',
        alt: 'Price screen: sample rare armour, its open affixes and live Trade2 listings with the fair price',
        points: [
          'PoB2 smart auto-select pre-ticks your build’s top 3–4 affixes, shows +X% DPS/Div on listings, and filters Waystone headers cleanly.',
          'Searchable 40-item history and 2-item comparator with PoB2 delta highlights, prefix/suffix tiers and open affixes.',
          '7-locale Trade2 stat dictionaries, anti-price-fixer fair median, and live Alva Craft Advisor slam costs.',
        ],
      },
      fr: {
        title: 'Price Check v2 et comparateur 2 objets',
        desc: 'Le même moteur que Ctrl+E avec plus d’espace : auto-sélection PoB2 des mods, badges +X% DPS/Div sur Trade2 et comparateur.',
        alt: 'Écran Prix : armure rare d’exemple, ses affixes libres et les annonces Trade2 en direct avec le prix juste',
        points: [
          'Auto-sélection PoB2 des 3–4 affixes clés du build, badges +X% DPS/Div sur les annonces et filtrage propre des Waystones.',
          'Historique filtrable sur 40 objets et comparateur 2 objets côte à côte avec deltas PoB2, tiers et affixes libres.',
          'Dictionnaires Trade2 en 7 locales, médiane anti price-fixers et coûts de slam Alva en direct.',
        ],
      },
    },
    session: {
      en: {
        title: 'Session tracker, Archive & Mini-HUD v2',
        desc: 'Read-only Client.txt tracker with Multi-Session Archive, Discord Share Card v2 and Mini-HUD v2.',
        alt: 'Session screen: map timer, average map time, maps per hour, clear time chart and trade whispers',
        points: [
          'Multi-Session Archive: tag runs by strategy (Breach, Delirium, Boss Rush, Citadel), compare Div/h per strategy and auto-archive on reset.',
          'Session Card v2: 1200×630 PNG with Combat vs Hideout bar, 5-map trend, Sales/Drops/Dump chips, live preview and Discord Markdown.',
          'Mini-HUD v2: rolling 5-map pace trend, 1-click +1D quick drop, Sniper/Alva alert banner, live Alva rates and auto-pause when PoE2 closes.',
        ],
      },
      fr: {
        title: 'Suivi de session, Archive et Mini-HUD v2',
        desc: 'Suivi Client.txt en lecture seule avec Archive multi-sessions, Carte Discord v2 et Mini-HUD v2.',
        alt: 'Écran Session : chrono de map, durée moyenne, maps par heure, graphique des temps et whispers de trade',
        points: [
          'Archive multi-sessions : taguez par stratégie (Breach, Delirium, Boss Rush, Citadelle), comparez vos Div/h et archivez au reset.',
          'Carte Session v2 : PNG 1200×630 avec barre Combat/Hideout, tendance 5 maps, détail Ventes/Drops/Dump, aperçu et Markdown Discord.',
          'Mini-HUD v2 : tendance d’allure 5 maps, bouton +1D en un clic, bandeau d’alertes Sniper/Alva, taux Alva live et pause auto hors jeu.',
        ],
      },
    },
    regex: {
      en: {
        title: 'Regex studio and cheat sheets',
        desc: 'Tick the mods your build cannot run. They make the stash search regex and also drive the hazard radar of the Ctrl+E popup.',
        alt: 'Regex screen: generated stash search, build danger profile and the list of mods to avoid',
        points: [
          'Live counter for the 250-character limit of the PoE2 search box, and one-click copy.',
          'Vendor and stash regex: movement speed, +skills, sockets, rarity, quality.',
          'EN/FR cheat sheets for Sekhemas, Trial of Chaos, item level crafting and endgame caps.',
        ],
      },
      fr: {
        title: 'Studio regex et antisèches',
        desc: 'Cochez les mods que votre build ne supporte pas. Ils forment la regex du coffre et pilotent aussi le radar du popup Ctrl+E.',
        alt: 'Écran Regex : recherche de coffre générée, profil de danger du build et liste des mods à éviter',
        points: [
          'Compteur en direct pour la limite de 250 caractères de la recherche PoE2, et copie en un clic.',
          'Regex pour marchands et coffre : vitesse de déplacement, +niveaux, châsses, rareté, qualité.',
          'Antisèches EN/FR : Sekhemas, Épreuve du Chaos, craft par niveau d’objet et caps endgame.',
        ],
      },
    },
    builds: {
      en: {
        title: 'Build planner, Upgrade Sniper & PoB2',
        desc: 'Official PoE2 1.0 tree, warm LuaJIT PoB2 daemon, threshold Upgrade Sniper, progression curve and 1-click PoB2 → .build export.',
        alt: 'Builds screen: official passive tree in the planner, with the build name and ascendancy',
        points: [
          '1-click PoB2 → in-game .build export: convert any pobb.in or local PoB2 build directly into PoE2’s BuildPlanner folder.',
          'Upgrade Sniper: set DPS/EHP % and max Divine thresholds, get chime/HUD alerts, and click Test PoB2 to try listings locally.',
          'PoB2 Progression Tracker: dual DPS & EHP sparkline over 30 snapshots per build, plus the official 5,593-node tree.',
        ],
      },
      fr: {
        title: 'Planificateur, Upgrade Sniper et PoB2',
        desc: 'Arbre officiel PoE2 1.0, daemon PoB2 LuaJIT à chaud, Upgrade Sniper à seuils, courbe de progression et export PoB2 → .build en 1 clic.',
        alt: 'Écran Builds : arbre passif officiel dans le planificateur, avec le nom du build et l’ascendance',
        points: [
          'Export PoB2 → .build en 1 clic : convertissez un build pobb.in ou PoB2 local directement vers le dossier BuildPlanner du jeu.',
          'Upgrade Sniper : seuils DPS/EHP % et budget max en Divines, carillon/alertes HUD et bouton Test PoB2 pour essayer en local.',
          'Courbe de progression PoB2 : graphique DPS & EHP sur 30 snapshots par build, plus l’arbre officiel de 5 593 nœuds.',
        ],
      },
    },
    filters: {
      en: {
        title: 'Loot filter inspector',
        desc: 'Opens your .filter files, shows each rule as it looks in game, and points out valuable drops they hide.',
        alt: 'Filters screen: rule preview with the in-game look of Mirror of Kalandra and Exalted Orb',
        points: [
          'Alva advisor: items that are worth something now but hidden by your filter.',
          'Drop simulator: paste an item and see which rule catches it.',
          'A backup is made in .nexus-backups/ before every write.',
        ],
      },
      fr: {
        title: 'Inspecteur de filtres de loot',
        desc: 'Ouvre vos fichiers .filter, montre chaque règle telle qu’elle apparaît en jeu, et signale les objets de valeur qu’ils cachent.',
        alt: 'Écran Filtres : aperçu des règles avec l’apparence en jeu du Mirror of Kalandra et de l’Exalted Orb',
        points: [
          'Conseiller Alva : les objets qui valent quelque chose en ce moment mais que votre filtre cache.',
          'Simulateur de drop : collez un objet et voyez quelle règle l’attrape.',
          'Une sauvegarde est faite dans .nexus-backups/ avant chaque écriture.',
        ],
      },
    },
  };

  // Labels read by screen readers only; the visible copy is in COPY above.
  const ARIA = {
    'primary-nav': { en: 'Primary', fr: 'Navigation principale' },
    'mobile-nav-toggle': { en: 'Toggle navigation menu', fr: 'Ouvrir ou fermer le menu de navigation' },
    'lang-toggle': { en: 'Switch language to French', fr: 'Passer la langue en anglais' },
    'demo-tabs': { en: 'Popup examples', fr: 'Exemples du popup' },
    'ws-arch-btns': { en: 'Build archetype', fr: 'Archétype de build' },
    'pob2-cand-btns': { en: 'Recent items', fr: 'Objets récents' },
    'rail-tabs': { en: 'App screens', fr: 'Écrans de l’app' },
    'wraeclast-pulse': { en: 'Live figures', fr: 'Chiffres en direct' },
    'demo-reel-video': {
      en: 'PoE2 Nexus desktop app, 14-second loop without sound',
      fr: 'App PoE2 Nexus, boucle de 14 secondes sans son',
    },
  };

  const SCREEN_KEYS = Object.keys(SCREENS);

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
  let activeScreen = 'map';
  let warCounts = null;
  let hydratedVersion = '1.8.0';
  let hydratedMb = '5.5';

  const byId = (id) => document.getElementById(id);
  const make = (tag, className, text) => {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
  };
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const icon = (name) => {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'ico');
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS(SVG_NS, 'use');
    use.setAttribute('href', `#i-${name}`);
    svg.append(use);
    return svg;
  };

  const prefersReducedMotion = () =>
    Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  function setFormattedText(el, text) {
    el.textContent = '';
    const parts = text.split(/(<strong>.*?<\/strong>)/g);
    parts.forEach((part) => {
      if (!part) return;
      if (part.startsWith('<strong>') && part.endsWith('</strong>')) {
        el.append(make('strong', '', part.slice(8, -9)));
      } else {
        el.append(document.createTextNode(part));
      }
    });
  }

  function syncVersionAndSizeCopy() {
    const fr = lang === 'fr';
    const size = fr ? `${hydratedMb.replace('.', ',')} Mo` : `${hydratedMb} MB`;
    const set = (id, text) => {
      const el = byId(id);
      if (el) el.textContent = text;
    };
    set('nav-version', `v${hydratedVersion}`);
    set('footer-version', `v${hydratedVersion}`);
    set('cmp-version', `v${hydratedVersion}`);
    set(
      'hero-title',
      fr
        ? `Le command center natif de ~${size} pour Path of Exile 2`
        : `The ~${size} native command center for Path of Exile 2`
    );
    set('hero-download-meta', `v${hydratedVersion} · ~${size}`);
    set('stat-size', size);
    set('rm1-badge', `${fr ? 'DISPO' : 'LIVE'} · v${hydratedVersion}`);
    set('cmp-size-cell', fr ? `~${size} natif Rust (Tauri v2)` : `~${size} native Rust (Tauri v2)`);
  }

  function syncReelToggleText() {
    const video = byId('demo-reel-video');
    const btn = byId('demo-reel-toggle');
    if (!video || !btn) return;
    btn.textContent = video.paused ? (lang === 'fr' ? 'Lecture' : 'Play') : 'Pause';
  }

  // The app itself was recorded once per language
  function syncReelSource() {
    const video = byId('demo-reel-video');
    const source = video?.querySelector('source');
    if (!video || !source) return;
    const file = lang === 'fr' ? './demo-fr.mp4' : './demo.mp4';
    if (source.getAttribute('src') === file) return;
    const reduced = prefersReducedMotion();
    const wasPaused = reduced || (video.paused && !video.autoplay);
    source.setAttribute('src', file);
    video.poster = `shots/demo-poster-${lang}.webp`;
    byId('demo-reel-link')?.setAttribute('href', file);
    video.load();
    if (!wasPaused) void video.play().catch(() => {});
  }

  function applyTranslations() {
    const dict = COPY[lang] || COPY.en;
    document.documentElement.lang = lang;
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      const key = el.getAttribute('data-i18n');
      if (!key || !(key in dict)) return;
      if (key === 'heroLead' || key === 'heroHypeText') {
        setFormattedText(el, dict[key]);
      } else {
        el.textContent = dict[key];
      }
    });
    Object.entries(ARIA).forEach(([id, text]) => byId(id)?.setAttribute('aria-label', text[lang]));
    const langBtn = byId('lang-toggle');
    if (langBtn) langBtn.textContent = lang === 'en' ? 'FR' : 'EN';
    syncVersionAndSizeCopy();
    syncReelSource();
    syncReelToggleText();
    renderWarFront();
    renderScreen();
    renderRareDemo();
    renderPob2Demo();
    renderWaystoneDemo();
  }

  const TIER_CLASS = { pre: 'accent', suf: 'accent', suf2: 'info', pseudo: 'gain' };

  function fillModRow(row, m, on) {
    const check = make('span', 'mod-check');
    check.setAttribute('aria-hidden', 'true');
    check.append(icon('check'));
    row.append(check);
    if (m.tier) row.append(make('span', `chip sm ${TIER_CLASS[m.kind] || ''}`, m.tier));
    row.append(make('span', 'mod-text', m.text));
    if (m.roll) row.append(make('span', 'mod-roll', m.roll));
    if (m.min) row.append(make('span', 'mod-min', m.min));
    row.classList.toggle('on', on);
  }

  function renderRareDemo(focusModId = null) {
    const list = byId('sim-mod-list');
    if (!list) return;
    list.textContent = '';
    SIM_MODS.forEach((m) => {
      const row = make('button', 'mod-row');
      row.type = 'button';
      row.setAttribute('role', 'checkbox');
      row.setAttribute('aria-checked', m.on ? 'true' : 'false');
      fillModRow(row, m, m.on);
      row.addEventListener('click', () => {
        m.on = !m.on;
        renderRareDemo(m.id);
      });
      list.append(row);
      if (m.id === focusModId) row.focus();
    });

    const [count, median, range, bars, listings] = SIM_PRICES[SIM_MODS.map((m) => (m.on ? 1 : 0)).join('')];
    byId('sim-count').textContent = String(SIM_MODS.filter((m) => m.on).length);
    byId('sim-matches').textContent = count;
    byId('sim-price').textContent = median;
    byId('sim-range').textContent = range;

    const hist = byId('sim-hist');
    hist.textContent = '';
    bars.forEach(([h, label], i) => {
      const rect = document.createElementNS(SVG_NS, 'rect');
      const text = document.createElementNS(SVG_NS, 'text');
      Object.entries({ x: i * 21 + 2, y: 27 - h, width: 16, height: h, rx: 2 }).forEach(([k, v]) => rect.setAttribute(k, v));
      Object.entries({ x: i * 21 + 10, y: 39, 'text-anchor': 'middle' }).forEach(([k, v]) => text.setAttribute(k, v));
      text.textContent = label;
      hist.append(rect, text);
    });

    const box = byId('sim-listings');
    box.textContent = '';
    listings.forEach(([price, ilvl, age]) => {
      const row = make('div', 'pc-listing');
      row.append(icon('zap'), make('b', '', price), make('span', 'pc-seller', ilvl), make('span', 'pc-age', lang === 'fr' ? age.replace(/d$/, 'j') : age));
      box.append(row);
    });
  }

  function renderPob2Demo() {
    const c = POB2_CANDIDATES[activePob2Cand] || POB2_CANDIDATES.weapon;
    const list = byId('pob2-mod-list');
    if (!list) return;
    byId('pob2-item-name').textContent = c.name;
    byId('pob2-item-base').textContent = c.base;
    byId('pob2-verdict-box').className = `pc-verdict ${c.box}`;
    byId('pob2-verdict').textContent = c[lang].badge;
    byId('pob2-headline').textContent = c[lang].head;
    byId('pob2-src').className = `chip sm ${c.up ? 'gain' : 'loss'}`;
    byId('pob2-slot').textContent = c.slot;
    byId('pob2-equip').textContent = `${lang === 'fr' ? 'Équiper' : 'Equip'} (${c.slot})`;
    const deltas = byId('pob2-deltas');
    deltas.textContent = '';
    c.deltas.forEach((d) => deltas.append(make('span', d.startsWith('-') ? 't-loss' : 't-gain', d)));
    list.textContent = '';
    c.mods.forEach((m) => {
      const row = make('div', 'mod-row');
      fillModRow(row, m, m.on);
      list.append(row);
    });
  }

  function renderWaystoneDemo() {
    const box = byId('ws-radar');
    const chips = byId('ws-hazard-list');
    const list = byId('ws-mod-list');
    if (!box || !chips || !list) return;
    const v = WAYSTONE_VERDICTS[activeArch] || WAYSTONE_VERDICTS.bal;
    const fatal = v.fatal.length;
    box.className = `pc-radar ${fatal ? 'rippy' : 'caution'}`;
    byId('ws-verdict').textContent = fatal
      ? lang === 'fr'
        ? `Dangereux — ${fatal} mod(s) mortel(s)`
        : `Rippy — ${fatal} fatal mod(s)`
      : lang === 'fr'
        ? `Prudence (${v.score}/100)`
        : `Caution (${v.score}/100)`;
    chips.textContent = '';
    v.fatal.forEach((k) => chips.append(make('span', 'chip loss', WAYSTONE_LABELS[k][lang])));
    v.warn.forEach((k) => chips.append(make('span', 'chip warn', WAYSTONE_LABELS[k][lang])));
    if (!list.childElementCount) {
      WAYSTONE_MODS.forEach((text) => {
        const row = make('div', 'mod-row');
        row.append(make('span', 'chip sm off', 'expl'), make('span', 'mod-text', text));
        list.append(row);
      });
    }
  }

  function renderScreen() {
    const img = byId('screen-img');
    const points = byId('screen-points');
    if (!img || !points) return;
    const data = SCREENS[activeScreen][lang];
    const src = `shots/${activeScreen}-${lang}.webp`;
    if (img.getAttribute('src') !== src) img.src = src;
    img.alt = data.alt;
    byId('screen-panel').setAttribute('aria-labelledby', `rail-${activeScreen}`);
    byId('screen-title').textContent = data.title;
    byId('screen-desc').textContent = data.desc;
    points.textContent = '';
    data.points.forEach((p) => points.append(make('li', '', p)));
  }

  function renderWarFront() {
    const names = ['maraketh', 'ezomyte', 'karui'];
    if (warCounts) {
      document.querySelectorAll('[data-front]').forEach((el) => {
        el.style.flexGrow = String(warCounts[el.getAttribute('data-front')] || 0);
      });
    }
    const label = lang === 'fr' ? 'Citadelles tenues par chaque faction' : 'Citadels held by each faction';
    const counts = warCounts
      ? names.map((n) => `${n[0].toUpperCase()}${n.slice(1)} ${warCounts[n]}`).join(', ')
      : '';
    byId('war-front')?.setAttribute('aria-label', counts ? `${label}${lang === 'fr' ? ' ' : ''}: ${counts}` : label);
  }

  // One roving-tabindex helper for both tab lists
  function setupTabs(buttons, attr, keys, onSelect) {
    const select = (key, focusTab) => {
      buttons.forEach((b) => {
        const isActive = b.getAttribute(attr) === key;
        b.classList.toggle('active', isActive);
        b.setAttribute('aria-selected', isActive ? 'true' : 'false');
        b.setAttribute('tabindex', isActive ? '0' : '-1');
        if (isActive && focusTab) b.focus();
      });
      onSelect(key);
    };
    buttons.forEach((btn) => {
      const key = btn.getAttribute(attr);
      const idx = keys.indexOf(key);
      btn.addEventListener('click', () => select(key, false));
      btn.addEventListener('keydown', (e) => {
        let next = -1;
        if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (idx + 1) % keys.length;
        else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = (idx - 1 + keys.length) % keys.length;
        else if (e.key === 'Home') next = 0;
        else if (e.key === 'End') next = keys.length - 1;
        if (next < 0) return;
        e.preventDefault();
        select(keys[next], true);
      });
    });
    return select;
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
          : '5.5';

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
      const chTxt = pulse.chPerDiv > 0 ? `, ${pulse.chPerDiv.toFixed(1)} Chaos` : '';
      divVal.textContent = `${exTxt} Exalted${chTxt}`;
      divWrap.hidden = false;
      anyVisible = true;
    }
    if (pulse.totalCastles > 0 && warWrap && warVal) {
      warVal.textContent = '';
      ['maraketh', 'ezomyte', 'karui'].forEach((n) => {
        const item = make('span', `pulse-faction c-${n}`);
        const name = make('b', '', `${n[0].toUpperCase()}${n.slice(1)} ${pulse[n]}`);
        item.append(name);
        warVal.append(item);
      });
      warCounts = { maraketh: pulse.maraketh, ezomyte: pulse.ezomyte, karui: pulse.karui };
      renderWarFront();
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
    const video = byId('demo-reel-video');
    const btn = byId('demo-reel-toggle');
    if (!video || !btn) return;

    if (prefersReducedMotion()) {
      video.autoplay = false;
      video.removeAttribute('autoplay');
      video.pause();
    }
    syncReelToggleText();

    btn.addEventListener('click', () => {
      if (video.paused) {
        void video.play().catch(() => {});
      } else {
        video.autoplay = false;
        video.pause();
      }
      syncReelToggleText();
    });
    video.addEventListener('play', syncReelToggleText);
    video.addEventListener('pause', syncReelToggleText);
  }

  // Event bindings
  byId('lang-toggle')?.addEventListener('click', () => {
    lang = lang === 'en' ? 'fr' : 'en';
    saveLang(lang);
    applyTranslations();
  });

  const mobileNavBtn = byId('mobile-nav-toggle');
  const primaryNav = byId('primary-nav');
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
      closeMobileNav(primaryNav.contains(document.activeElement));
    }
  });

  const DEMO_KEYS = ['rare', 'pob2', 'waystone'];
  setupTabs(document.querySelectorAll('.demo-tab'), 'data-demo', DEMO_KEYS, (key) => {
    DEMO_KEYS.forEach((k) => byId(`demo-${k}`)?.classList.toggle('hidden', k !== key));
    // The strip of recent items is what switches between the PoB2 examples
    byId('pob2-cand-btns')?.classList.toggle('hidden', key !== 'pob2');
  });
  byId('pob2-cand-btns')?.classList.add('hidden');

  const railButtons = document.querySelectorAll('[data-screen]');
  setupTabs(railButtons, 'data-screen', SCREEN_KEYS, (key) => {
    activeScreen = key;
    renderScreen();
  });
  const preloadedShots = new Set();
  railButtons.forEach((btn) => {
    // Load the capture as soon as the pointer or keyboard focus reaches the button
    const screen = btn.getAttribute('data-screen');
    const preload = () => {
      const src = `shots/${screen}-${lang}.webp`;
      if (preloadedShots.has(src)) return;
      preloadedShots.add(src);
      new Image().src = src;
    };
    btn.addEventListener('pointerenter', preload);
    btn.addEventListener('focus', preload);
  });

  const setMods = (pick) => {
    SIM_MODS.forEach((m) => (m.on = pick(m)));
    renderRareDemo();
  };
  byId('sim-all')?.addEventListener('click', () => setMods(() => true));
  byId('sim-none')?.addEventListener('click', () => setMods(() => false));

  function setupChoice(groupId, attr, onPick) {
    const buttons = document.querySelectorAll(`#${groupId} button`);
    buttons.forEach((btn) => {
      btn.addEventListener('click', () => {
        buttons.forEach((b) => {
          b.classList.toggle('accent', b === btn);
          b.setAttribute('aria-pressed', b === btn ? 'true' : 'false');
        });
        onPick(btn.getAttribute(attr));
      });
    });
  }
  setupChoice('pob2-cand-btns', 'data-cand', (key) => {
    activePob2Cand = key;
    renderPob2Demo();
  });
  setupChoice('ws-arch-btns', 'data-arch', (key) => {
    activeArch = key;
    renderWaystoneDemo();
  });

  setupDemoReelMotion();
  applyTranslations();
  void hydrateLatestGitHubRelease();
  void hydrateWraeclastPulse();
})();
