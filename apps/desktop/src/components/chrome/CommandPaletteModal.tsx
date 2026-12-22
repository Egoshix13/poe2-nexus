import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  getLocalizedItemName,
  isBloodMoonActive,
  isUnderAttack,
  resolveCatalogItem,
  type AlvaOverviewPayload,
  type CastlesSnapshot,
  type CoWLeague,
  type Locale,
} from '@poe2-nexus/shared';
import {
  Bell,
  Check,
  Coins,
  Compass,
  Copy,
  Crosshair,
  Eye,
  Filter,
  Flame,
  Languages,
  LayoutGrid,
  Newspaper,
  Search,
  SearchCheck,
  Settings,
  Sparkles,
  Swords,
  Timer,
  User,
  Wrench,
  X,
} from 'lucide-react';
import { copyClipboardText } from '../../lib/bridge';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import {
  loadPriceCheckHistory,
  subscribePriceCheckHistory,
  type PriceCheckHistoryEntry,
} from '../../lib/priceCheckHistory';
import {
  loadRegexPresets,
  subscribeRegexPresets,
  type SavedRegexPreset,
} from '../../lib/regexPresets';
import {
  loadSniperPins,
  subscribeSniperPins,
  type UpgradeSniperPin,
} from '../../lib/sniperStore';
import type { PrimaryTab } from './TopBar';

interface CommandPaletteModalProps {
  open: boolean;
  onClose: () => void;
  locale: Locale;
  isOverlay: boolean;
  hudEnabled: boolean;
  alvaOverview: AlvaOverviewPayload | null;
  castlesSnap: CastlesSnapshot | null;
  warLeague: CoWLeague;
  onSelectTab: (tab: PrimaryTab) => void;
  onSelectAlvaItem: (itemId: string) => void;
  onJumpToCastle: (league: CoWLeague, castleIndex: number) => void;
  onOpenPob2Audit: () => void;
  onOpenPriceCheckItem?: (rawText: string) => void;
  onToggleHud: () => void;
  onOpenOverlay: () => void;
  onToggleLocale: () => void;
  onTryDemoPriceCheck: () => void;
}

type CommandCategory = 'action' | 'nav' | 'regex' | 'sniper' | 'price-check' | 'alva' | 'castle';

interface PaletteEntry {
  id: string;
  category: CommandCategory;
  title: string;
  subtitle?: string;
  badge?: string;
  badgeTone?: 'accent' | 'gain' | 'loss' | 'neutral';
  icon?: React.ReactNode;
  imageUrl?: string;
  keywords: string;
  keepOpenBriefly?: boolean;
  run: () => void;
}

function fuzzyScore(query: string, text: string): number {
  const q = query.trim().toLowerCase();
  if (!q) return 1;
  const t = text.toLowerCase();
  if (t === q) return 1000;
  if (t.startsWith(q)) return 600 - (t.length - q.length) * 0.2;
  const subIdx = t.indexOf(q);
  if (subIdx >= 0) return 400 - subIdx * 0.5;

  // Multi-word token match
  const tokens = q.split(/\s+/).filter(Boolean);
  if (tokens.length > 1 && tokens.every((tok) => t.includes(tok))) {
    return 300 - tokens.length * 4;
  }

  // Ordered subsequence match
  let qi = 0;
  let gapPenalty = 0;
  let lastIdx = -1;
  for (let i = 0; i < t.length && qi < q.length; i++) {
    if (t[i] === q[qi]) {
      if (lastIdx >= 0) gapPenalty += Math.min(8, i - lastIdx - 1);
      lastIdx = i;
      qi++;
    }
  }
  if (qi === q.length) {
    return Math.max(20, 160 - gapPenalty * 2);
  }
  return 0;
}

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({
  open,
  onClose,
  locale,
  isOverlay,
  hudEnabled,
  alvaOverview,
  castlesSnap,
  warLeague,
  onSelectTab,
  onSelectAlvaItem,
  onJumpToCastle,
  onOpenPob2Audit,
  onOpenPriceCheckItem,
  onToggleHud,
  onOpenOverlay,
  onToggleLocale,
  onTryDemoPriceCheck,
}) => {
  const isFr = locale === 'fr';
  const [query, setQuery] = useState('');
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [regexPresets, setRegexPresets] = useState<SavedRegexPreset[]>(() => loadRegexPresets());
  const [sniperPins, setSniperPins] = useState<UpgradeSniperPin[]>(() => loadSniperPins());
  const [recentChecks, setRecentChecks] = useState<PriceCheckHistoryEntry[]>(() =>
    loadPriceCheckHistory()
  );
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const closeTimerRef = useRef<number | null>(null);

  useDialogFocus(open, dialogRef, inputRef);

  useEffect(() => {
    const u1 = subscribeRegexPresets(setRegexPresets);
    const u2 = subscribeSniperPins(setSniperPins);
    const u3 = subscribePriceCheckHistory(setRecentChecks);
    return () => {
      u1();
      u2();
      u3();
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setSelectedIdx(0);
    setCopiedId(null);
    setRegexPresets(loadRegexPresets());
    setSniperPins(loadSniperPins());
    setRecentChecks(loadPriceCheckHistory());
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
    };
  }, [open]);

  const handleCopyRegex = useCallback(
    (preset: SavedRegexPreset) => {
      void copyClipboardText(preset.regex).catch(() => {});
      setCopiedId(preset.id);
      if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = window.setTimeout(() => {
        closeTimerRef.current = null;
        onClose();
      }, 420);
    },
    [onClose]
  );

  const staticEntries = useMemo(() => {
    const navs: PaletteEntry[] = [
      {
        id: 'nav:war-map',
        category: 'nav',
        title: isFr ? 'Carte de Guerre (Citadelles)' : 'War Map (Citadels)',
        subtitle: isFr ? 'Conquerors of Wraeclast · Factions & Lune de Sang' : 'Conquerors of Wraeclast · Factions & Blood Moon',
        icon: <Compass className="h-3.5 w-3.5 text-accent" />,
        keywords: 'war map carte guerre citadels citadelles factions blood moon',
        run: () => onSelectTab('war-map'),
      },
      {
        id: 'nav:alva',
        category: 'nav',
        title: isFr ? 'Marché Alva (Currency Exchange)' : 'Alva Market (Currency Exchange)',
        subtitle: isFr ? 'Prix, spreads & arbitrage triangulaire' : 'Live rates, spreads & triangular arbitrage',
        icon: <Coins className="h-3.5 w-3.5 text-accent" />,
        keywords: 'alva market exchange divine exalted chaos arbitrage spread',
        run: () => onSelectTab('alva'),
      },
      {
        id: 'nav:price-check',
        category: 'nav',
        title: isFr ? 'Price Check & Trade2' : 'Price Check & Trade2',
        subtitle: isFr ? 'Analyse item, PoB2 delta & Craft Advisor' : 'Item analyzer, PoB2 delta & Craft Advisor',
        icon: <SearchCheck className="h-3.5 w-3.5 text-accent" />,
        keywords: 'price check trade2 item clip clipboard craft advisor waystone',
        run: () => onSelectTab('price-check'),
      },
      {
        id: 'nav:session',
        category: 'nav',
        title: isFr ? 'Session & Maps (Div/h)' : 'Session & Maps (Div/h)',
        subtitle: isFr ? 'Chrono Client.txt, runs, Dump Tab & whispers' : 'Client.txt chrono, runs, Dump Tab & whispers',
        icon: <Timer className="h-3.5 w-3.5 text-gain-hi" />,
        keywords: 'session maps tracker client.txt div/h dump tab loot pace',
        run: () => onSelectTab('session'),
      },
      {
        id: 'nav:pob2-audit',
        category: 'nav',
        title: isFr ? 'PoB2 Live Audit & Upgrade Sniper' : 'PoB2 Live Audit & Upgrade Sniper',
        subtitle: isFr ? 'Analyse DPS/EHP & slots épinglés' : 'DPS/EHP analysis & pinned Trade2 upgrade slots',
        badge: 'PoB2',
        badgeTone: 'gain',
        icon: <Crosshair className="h-3.5 w-3.5 text-gain-hi" />,
        keywords: 'pob2 audit sniper upgrade dps ehp build planner import pobb.in',
        run: () => onOpenPob2Audit(),
      },
      {
        id: 'nav:build-planner',
        category: 'nav',
        title: 'Build Planner',
        subtitle: isFr ? 'Arbre passif, fichiers .build & Meta' : 'Passive tree, .build files & Meta builds',
        icon: <Wrench className="h-3.5 w-3.5 text-ink-2" />,
        keywords: 'build planner passive tree meta poe.ninja',
        run: () => onSelectTab('build-planner'),
      },
      {
        id: 'nav:tools',
        category: 'nav',
        title: isFr ? 'Regex Waystone & Antisèches' : 'Waystone Regex & Cheat Sheets',
        subtitle: isFr ? 'Générateur regex coffre, vendor & Waystones' : 'Stash, vendor & Waystone regex generator',
        icon: <Sparkles className="h-3.5 w-3.5 text-accent" />,
        keywords: 'regex waystone vendor stash cheat sheet antiseche',
        run: () => onSelectTab('tools'),
      },
      {
        id: 'nav:loot-filters',
        category: 'nav',
        title: isFr ? 'Filtres de Loot (.filter)' : 'Loot Filters (.filter)',
        subtitle: isFr ? 'Éditeur, lint, synchronisation Alva & Cloud GGG' : 'Editor, lint, Alva sync & GGG Cloud push',
        icon: <Filter className="h-3.5 w-3.5 text-ink-2" />,
        keywords: 'loot filter neversink filterblade cloud ggg simulate',
        run: () => onSelectTab('loot-filters'),
      },
      {
        id: 'nav:alerts',
        category: 'nav',
        title: isFr ? 'Alertes & Surveillance' : 'Alerts & Watches',
        subtitle: isFr ? 'Citadelles suivies, seuils Alva & historique' : 'Watched citadels, Alva thresholds & feed',
        icon: <Bell className="h-3.5 w-3.5 text-ink-2" />,
        keywords: 'alerts watches blood moon notifications',
        run: () => onSelectTab('alerts'),
      },
      {
        id: 'nav:news',
        category: 'nav',
        title: isFr ? 'Patch Notes & Annonces PoE2' : 'PoE2 Patch Notes & News',
        icon: <Newspaper className="h-3.5 w-3.5 text-ink-2" />,
        keywords: 'news patch notes ggg announcements',
        run: () => onSelectTab('news'),
      },
      {
        id: 'nav:account',
        category: 'nav',
        title: isFr ? 'Compte GGG (OAuth)' : 'GGG Account (OAuth)',
        icon: <User className="h-3.5 w-3.5 text-ink-2" />,
        keywords: 'account compte oauth ggg profile stash characters',
        run: () => onSelectTab('oauth-profile'),
      },
      {
        id: 'nav:settings',
        category: 'nav',
        title: isFr ? 'Paramètres & Raccourcis' : 'Settings & Hotkeys',
        icon: <Settings className="h-3.5 w-3.5 text-ink-2" />,
        keywords: 'settings parametres hotkeys raccourcis pob2 tray',
        run: () => onSelectTab('settings'),
      },
    ];

    const actions: PaletteEntry[] = [
      {
        id: 'act:toggle-hud',
        category: 'action',
        title: hudEnabled
          ? isFr
            ? 'Masquer le Mini-HUD'
            : 'Hide Mini-HUD'
          : isFr
            ? 'Afficher le Mini-HUD'
            : 'Show Mini-HUD',
        subtitle: isFr ? 'Overlay compact Chrono + Factions + Div/h' : 'Compact Chrono + Factions + Div/h overlay',
        badge: hudEnabled ? 'ON' : 'OFF',
        badgeTone: hudEnabled ? 'gain' : 'neutral',
        icon: <LayoutGrid className="h-3.5 w-3.5 text-accent" />,
        keywords: 'toggle hud mini-hud overlay chrono',
        run: onToggleHud,
      },
      ...(!isOverlay
        ? [
            {
              id: 'act:open-overlay',
              category: 'action' as const,
              title: isFr ? "Ouvrir l'Overlay en jeu" : 'Open In-Game Overlay',
              subtitle: isFr ? 'Fenêtre translucide au-dessus de PoE2' : 'Translucent command window over PoE2',
              icon: <Eye className="h-3.5 w-3.5 text-accent" />,
              keywords: 'open overlay fenetre jeu',
              run: onOpenOverlay,
            },
          ]
        : []),
      {
        id: 'act:demo-pc',
        category: 'action',
        title: isFr ? 'Tester un Price Check démo' : 'Run Demo Price Check',
        subtitle: isFr ? 'Analyse une épée rare T1 dans Price Check' : 'Inspect a sample T1 rare sword in Price Check',
        icon: <SearchCheck className="h-3.5 w-3.5 text-gain-hi" />,
        keywords: 'demo test price check sample sword',
        run: onTryDemoPriceCheck,
      },
      {
        id: 'act:locale',
        category: 'action',
        title: isFr ? 'Passer en Anglais (EN)' : 'Switch to French (FR)',
        icon: <Languages className="h-3.5 w-3.5 text-ink-2" />,
        keywords: 'language locale langue english francais fr en',
        run: onToggleLocale,
      },
    ];

    const presets: PaletteEntry[] = regexPresets.map((p) => ({
      id: `regex:${p.id}`,
      category: 'regex',
      title: p.name,
      subtitle: p.regex,
      badge: p.kind === 'waystone' ? 'Waystone' : isFr ? 'Vendeur' : 'Vendor',
      badgeTone: 'accent',
      icon:
        copiedId === p.id ? (
          <Check className="h-3.5 w-3.5 text-gain-hi" />
        ) : (
          <Copy className="h-3.5 w-3.5 text-accent" />
        ),
      keywords: `regex preset ${p.kind} ${p.name} ${p.regex}`,
      keepOpenBriefly: true,
      run: () => handleCopyRegex(p),
    }));

    const sniperEntries: PaletteEntry[] = sniperPins.map((pin) => {
      const top = pin.candidates.find((c) => c.verdict === 'upgrade') ?? pin.candidates[0];
      const deltaBits = top
        ? [
            Math.abs(top.dpsDeltaPct) >= 0.1
              ? `${top.dpsDeltaPct > 0 ? '+' : ''}${top.dpsDeltaPct}% DPS`
              : '',
            Math.abs(top.ehpDeltaPct) >= 0.1
              ? `${top.ehpDeltaPct > 0 ? '+' : ''}${top.ehpDeltaPct}% EHP`
              : '',
          ]
            .filter(Boolean)
            .join(' · ')
        : '';
      return {
        id: `sniper:${pin.id}`,
        category: 'sniper',
        title: `Sniper · ${pin.slot}${pin.baseType ? ` (${pin.baseType})` : ''}`,
        subtitle: top
          ? `${top.itemName} · ${top.priceAmount} ${top.priceCurrency}${deltaBits ? ` · ${deltaBits}` : ''}`
          : `${pin.league} · ${pin.budgetDivine} Div · ${pin.focus.toUpperCase()}`,
        badge: top?.verdict === 'upgrade' ? `+${top.score.toFixed(1)}` : `${pin.budgetDivine}D`,
        badgeTone: top?.verdict === 'upgrade' ? 'gain' : 'accent',
        icon: <Crosshair className="h-3.5 w-3.5 text-gain-hi" />,
        keywords: `sniper upgrade pob2 ${pin.slot} ${pin.baseType} ${pin.league} ${top?.itemName ?? ''}`,
        run: () => onOpenPob2Audit(),
      };
    });

    const recentPcEntries: PaletteEntry[] = recentChecks.map((entry) => ({
      id: `pc:${entry.id}`,
      category: 'price-check',
      title: entry.name,
      subtitle: [entry.baseType && entry.baseType !== entry.name ? entry.baseType : '', entry.rarity, entry.category]
        .filter(Boolean)
        .join(' · '),
      badge: entry.estimateLabel || entry.rarity,
      badgeTone: entry.estimateLabel ? 'accent' : 'neutral',
      icon: <SearchCheck className="h-3.5 w-3.5 text-accent" />,
      keywords: `price check recent history ${entry.name} ${entry.baseType} ${entry.rarity} ${entry.category}`,
      run: () => {
        if (onOpenPriceCheckItem) {
          onOpenPriceCheckItem(entry.rawText);
        } else {
          void copyClipboardText(entry.rawText).catch(() => {});
          onSelectTab('price-check');
        }
      },
    }));

    return { actions, navs, presets, sniperEntries, recentPcEntries };
  }, [
    isFr,
    hudEnabled,
    isOverlay,
    regexPresets,
    sniperPins,
    recentChecks,
    copiedId,
    onSelectTab,
    onOpenPob2Audit,
    onOpenPriceCheckItem,
    onToggleHud,
    onOpenOverlay,
    onTryDemoPriceCheck,
    onToggleLocale,
    handleCopyRegex,
  ]);

  const results = useMemo<PaletteEntry[]>(() => {
    const { actions, navs, presets, sniperEntries, recentPcEntries } = staticEntries;
    const allStatic = [...actions, ...presets, ...sniperEntries, ...recentPcEntries, ...navs];
    const q = query.trim();
    if (!q) {
      // Curated landing list: quick actions + saved regex presets + pinned sniper slots + recent price checks + key tabs
      return [
        ...actions,
        ...presets.slice(0, 4),
        ...sniperEntries.slice(0, 3),
        ...recentPcEntries.slice(0, 3),
        ...navs.slice(0, 6),
      ];
    }

    const scored: { entry: PaletteEntry; score: number }[] = [];

    for (const e of allStatic) {
      const s = Math.max(
        fuzzyScore(q, e.title) * 1.15,
        fuzzyScore(q, e.keywords)
      );
      if (s > 0) scored.push({ entry: e, score: s });
    }

    // Search live Alva items (score full catalog before sorting so short queries never drop exact matches)
    if (alvaOverview?.items?.length) {
      const alvaScored: { entry: PaletteEntry; score: number }[] = [];
      for (const item of alvaOverview.items) {
        const meta = resolveCatalogItem(item.itemId);
        const locName = getLocalizedItemName(meta, locale);
        const searchText = `${locName} ${meta.name} ${item.itemId} ${meta.category}`;
        const s = fuzzyScore(q, searchText);
        if (s > 0) {
          const priceLabel =
            item.priceInDivine !== null && item.priceInDivine >= 0.5
              ? `${item.priceInDivine.toFixed(2)} Div`
              : item.priceInExalted !== null
                ? `${item.priceInExalted.toFixed(1)} Ex`
                : '—';
          const vol24h = Number.isFinite(item.volume24hDivine) ? item.volume24hDivine : 0;
          alvaScored.push({
            score: s + Math.min(20, Math.log10(Math.max(1, vol24h)) * 4),
            entry: {
              id: `alva:${item.itemId}`,
              category: 'alva',
              title: locName,
              subtitle: `${meta.category} · 24h Vol ${Math.round(vol24h).toLocaleString(isFr ? 'fr-FR' : 'en-US')} Div`,
              badge: priceLabel,
              badgeTone: 'accent',
              imageUrl: meta.icon,
              keywords: searchText,
              run: () => onSelectAlvaItem(item.itemId),
            },
          });
        }
      }
      alvaScored.sort((a, b) => b.score - a.score);
      scored.push(...alvaScored.slice(0, 8));
    }

    // Search live War Map citadels & owning accounts
    if (castlesSnap?.data?.length) {
      const castleScored: { entry: PaletteEntry; score: number }[] = [];
      const leagueForJump = castlesSnap.league || warLeague;
      for (const c of castlesSnap.data) {
        const bm = isBloodMoonActive(c);
        const ua = isUnderAttack(c);
        const searchText = `#${c.index} citadel ${c.index} ${c.faction} ${c.account || ''} ${bm ? 'blood moon lune sang' : ''} ${ua ? 'attack attaque' : ''}`;
        const s = fuzzyScore(q, searchText);
        if (s > 0) {
          castleScored.push({
            score: s + (bm ? 25 : 0) + (ua ? 15 : 0),
            entry: {
              id: `castle:${c.index}`,
              category: 'castle',
              title: `${isFr ? 'Citadelle' : 'Citadel'} #${c.index} · ${c.faction}`,
              subtitle: c.account || (isFr ? 'Non revendiquée' : 'Unclaimed'),
              badge: bm ? (isFr ? 'Lune de Sang' : 'Blood Moon') : ua ? (isFr ? 'Attaque' : 'Attack') : leagueForJump,
              badgeTone: bm ? 'loss' : ua ? 'accent' : 'neutral',
              icon: bm ? (
                <Flame className="h-3.5 w-3.5 text-loss" />
              ) : ua ? (
                <Swords className="h-3.5 w-3.5 text-warn" />
              ) : (
                <Compass className="h-3.5 w-3.5 text-ink-3" />
              ),
              keywords: searchText,
              run: () => onJumpToCastle(leagueForJump, c.index),
            },
          });
        }
      }
      castleScored.sort((a, b) => b.score - a.score);
      scored.push(...castleScored.slice(0, 6));
    }

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, 20).map((x) => x.entry);
  }, [query, staticEntries, alvaOverview, castlesSnap, warLeague, locale, isFr, onSelectAlvaItem, onJumpToCastle]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [query, results.length]);

  const executeEntry = useCallback(
    (entry: PaletteEntry) => {
      entry.run();
      if (!entry.keepOpenBriefly) {
        onClose();
      }
    },
    [onClose]
  );

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIdx((i) => (results.length > 0 ? (i + 1) % results.length : 0));
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIdx((i) => (results.length > 0 ? (i - 1 + results.length) % results.length : 0));
        return;
      }
      if (e.key === 'Enter' && results.length > 0) {
        e.preventDefault();
        const chosen = results[Math.min(selectedIdx, results.length - 1)];
        if (chosen) executeEntry(chosen);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, results, selectedIdx, executeEntry, onClose]);

  useEffect(() => {
    const container = listRef.current;
    if (!container) return;
    const activeRow = container.querySelector<HTMLElement>(`[data-palette-idx="${selectedIdx}"]`);
    activeRow?.scrollIntoView({ block: 'nearest' });
  }, [selectedIdx]);

  if (!open) return null;

  const categoryLabel = (cat: CommandCategory) => {
    switch (cat) {
      case 'action':
        return isFr ? 'Action' : 'Action';
      case 'nav':
        return isFr ? 'Onglet' : 'Tab';
      case 'regex':
        return isFr ? 'Copier Regex' : 'Copy Regex';
      case 'sniper':
        return 'Sniper';
      case 'price-check':
        return isFr ? 'Récent' : 'Recent';
      case 'alva':
        return 'Alva';
      case 'castle':
        return isFr ? 'Citadelle' : 'Citadel';
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isFr ? 'Palette de commandes PoE2 Nexus' : 'PoE2 Nexus Command Palette'}
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/70 px-4 pt-[11vh] backdrop-blur-xs"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="flex w-full max-w-[600px] flex-col overflow-hidden rounded-xl border border-accent/35 bg-bar shadow-2xl outline-none"
      >
        {/* Search Input Header */}
        <div className="flex items-center gap-2.5 border-b border-line bg-inset px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-accent" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              isFr
                ? 'Rechercher un onglet, un item Alva, une citadelle #18, un preset Regex, Sniper...'
                : 'Search tabs, live Alva items, citadel #18, saved Regex presets, Sniper...'
            }
            className="w-full bg-transparent text-title text-ink placeholder:text-ink-3 focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="rounded p-1 text-ink-3 hover:bg-white/5 hover:text-ink"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
          <kbd className="hidden rounded border border-line bg-surface px-1.5 py-0.5 font-mono-num text-small text-ink-3 sm:inline">
            ESC
          </kbd>
        </div>

        {/* Results List */}
        <div ref={listRef} className="max-h-[390px] overflow-y-auto p-2">
          {results.length === 0 ? (
            <div className="px-4 py-8 text-center text-lead text-ink-3">
              {isFr ? 'Aucun résultat pour cette recherche.' : 'No matching commands, items, or citadels.'}
            </div>
          ) : (
            <div className="space-y-0.5">
              {results.map((entry, idx) => {
                const isSelected = idx === selectedIdx;
                const badgeClass =
                  entry.badgeTone === 'gain'
                    ? 'border-gain/40 bg-gain/14 text-gain-hi'
                    : entry.badgeTone === 'loss'
                      ? 'border-loss/40 bg-loss/14 text-loss-hi'
                      : entry.badgeTone === 'accent'
                        ? 'border-accent/35 bg-accent/12 text-accent-hi'
                        : 'border-line bg-inset text-ink-3';
                return (
                  <button
                    key={entry.id}
                    type="button"
                    data-palette-idx={idx}
                    onMouseEnter={() => setSelectedIdx(idx)}
                    onClick={() => executeEntry(entry)}
                    className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left transition-colors ${
                      isSelected
                        ? 'bg-accent/16 text-ink ring-1 ring-accent/40'
                        : 'text-ink-2 hover:bg-white/[0.04]'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-line bg-inset">
                        {entry.imageUrl ? (
                          <img src={entry.imageUrl} alt="" className="h-4 w-4 object-contain" />
                        ) : (
                          entry.icon
                        )}
                      </span>
                      <div className="min-w-0">
                        <div className="truncate text-lead font-medium text-ink">
                          {entry.title}
                        </div>
                        {entry.subtitle && (
                          <div className="truncate font-mono-num text-small text-ink-3">
                            {entry.subtitle}
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {entry.badge && (
                        <span
                          className={`rounded border px-1.5 py-0.5 font-mono-num text-small font-semibold ${badgeClass}`}
                        >
                          {copiedId && entry.id === `regex:${copiedId}`
                            ? isFr
                              ? 'Copié !'
                              : 'Copied!'
                            : entry.badge}
                        </span>
                      )}
                      <span className="hidden text-small text-ink-3 sm:inline">
                        {categoryLabel(entry.category)}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer Hint */}
        <div className="flex items-center justify-between border-t border-line bg-inset px-4 py-2 text-small text-ink-3">
          <div className="flex items-center gap-3">
            <span>
              <kbd className="rounded border border-line bg-surface px-1 py-0.5 font-mono-num text-micro text-ink-2">
                ↑↓
              </kbd>{' '}
              {isFr ? 'Naviguer' : 'Navigate'}
            </span>
            <span>
              <kbd className="rounded border border-line bg-surface px-1 py-0.5 font-mono-num text-micro text-ink-2">
                ↵
              </kbd>{' '}
              {isFr ? 'Ouvrir / Copier' : 'Open / Copy'}
            </span>
          </div>
          <span className="font-mono-num text-ink-3">Ctrl+K</span>
        </div>
      </div>
    </div>
  );
};
