import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  DEFAULT_SETTINGS,
  getLocalizedItemName,
  resolveCatalogItem,
  type AlvaOverviewPayload,
  type AppSettings,
} from '@poe2-nexus/shared';
import {
  AlertTriangle,
  Coins,
  ExternalLink,
  History,
  Pin,
  PinOff,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { NexusCrest } from '../components/chrome/Sigils';
import { DecisionVerdictCard } from '../components/pricecheck/DecisionVerdictCard';
import { ModFilterMatrix } from '../components/pricecheck/ModFilterMatrix';
import { Pob2DeltaStrip } from '../components/pricecheck/Pob2DeltaStrip';
import {
  POPUP_DEMO_RARE,
  POPUP_DEMO_WAYSTONE,
  PriceCheckMiniSpark,
  formatLatency,
  rarityAccent,
} from '../components/pricecheck/priceCheckUtils';
import { Trade2ResultsList } from '../components/pricecheck/Trade2ResultsList';
import { WaystoneRadarCard } from '../components/pricecheck/WaystoneRadarCard';
import { usePriceCheckEngine } from '../hooks/usePriceCheckEngine';
import {
  fetchAlvaOverview,
  hidePriceCheckWindow,
  loadSettings,
  mergeSettings,
  openPoeUrl,
  startDraggingCurrentWindow,
  subscribeSharedAlvaRates,
  subscribeTauriEvent,
  type DesktopAppSettings,
} from '../lib/bridge';
import { formatNumber, formatPrice } from '../lib/format';

export const PriceCheckPopup: React.FC = () => {
  const [settings, setSettings] = useState<DesktopAppSettings>(() =>
    mergeSettings(DEFAULT_SETTINGS)
  );
  const [alvaOverview, setAlvaOverview] = useState<AlvaOverviewPayload | null>(null);
  const [pinned, setPinned] = useState(false);

  const mountedRef = useRef(true);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const alvaRef = useRef(alvaOverview);
  alvaRef.current = alvaOverview;
  const pinnedRef = useRef(pinned);
  pinnedRef.current = pinned;
  const alvaLoadPromiseRef = useRef<Promise<AlvaOverviewPayload | null> | null>(null);
  const settingsReadyRef = useRef<Promise<DesktopAppSettings> | null>(null);
  const settingsLoadedRef = useRef(false);
  const incomingQuickSeqRef = useRef(0);

  const engine = usePriceCheckEngine({
    mode: 'popup',
    league: settings.defaultAlvaLeague,
    alvaOverview,
    locale: settings.locale,
    externalSettings: settings,
    alvaLoadPromiseRef,
  });

  const loadItemTextRef = useRef(engine.loadItemText);
  loadItemTextRef.current = engine.loadItemText;

  const ensureAlvaWarmup = useCallback((s: DesktopAppSettings) => {
    if (alvaRef.current || alvaLoadPromiseRef.current) return;
    const freshAlva = fetchAlvaOverview(s.defaultAlvaLeague, 12, s.workerUrl)
      .then((ov) => {
        if (mountedRef.current) {
          alvaRef.current = ov;
          setAlvaOverview(ov);
        }
        return ov;
      })
      .catch(() => null)
      .finally(() => {
        if (alvaLoadPromiseRef.current === freshAlva) {
          alvaLoadPromiseRef.current = null;
        }
      });
    alvaLoadPromiseRef.current = freshAlva;
  }, []);

  // Warm up settings & Alva Exchange rates in background
  useEffect(() => {
    mountedRef.current = true;
    let active = true;
    const settingsPromise = loadSettings().catch(() => mergeSettings(DEFAULT_SETTINGS));
    settingsReadyRef.current = settingsPromise;

    let resolveAlvaGate!: (ov: AlvaOverviewPayload | null) => void;
    const bootAlvaGate = new Promise<AlvaOverviewPayload | null>((resolve) => {
      resolveAlvaGate = resolve;
    });
    alvaLoadPromiseRef.current = bootAlvaGate;
    const finishBootAlvaGate = (ov: AlvaOverviewPayload | null) => {
      resolveAlvaGate(ov);
      if (alvaLoadPromiseRef.current === bootAlvaGate) {
        alvaLoadPromiseRef.current = null;
      }
    };

    void (async () => {
      try {
        const s = await settingsPromise;
        if (!active) {
          finishBootAlvaGate(null);
          return;
        }
        if (!settingsLoadedRef.current) {
          settingsLoadedRef.current = true;
          settingsRef.current = s;
          setSettings(s);
        }
        const effectiveSettings = settingsRef.current;
        try {
          const ov = await fetchAlvaOverview(
            effectiveSettings.defaultAlvaLeague,
            12,
            effectiveSettings.workerUrl
          );
          if (active) {
            alvaRef.current = ov;
            setAlvaOverview(ov);
          }
          finishBootAlvaGate(ov);
        } catch {
          finishBootAlvaGate(alvaRef.current);
        }
      } catch {
        finishBootAlvaGate(alvaRef.current);
      }
    })();

    const unsubRates = subscribeSharedAlvaRates((snap) => {
      if (!active || snap.league !== settingsRef.current.defaultAlvaLeague) return;
      setAlvaOverview((prev) => (prev ? { ...prev, coreRates: snap.coreRates } : prev));
    });

    return () => {
      mountedRef.current = false;
      active = false;
      unsubRates();
      finishBootAlvaGate(null);
    };
  }, []);

  // ESC blurs focused input first, then closes popup; blur auto-closes when unpinned
  useEffect(() => {
    let blurTimer: number | null = null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        const activeEl = document.activeElement as HTMLElement | null;
        if (
          activeEl &&
          (activeEl.tagName === 'INPUT' ||
            activeEl.tagName === 'TEXTAREA' ||
            activeEl.tagName === 'SELECT')
        ) {
          activeEl.blur();
          return;
        }
        void hidePriceCheckWindow().catch(() => {});
      }
    };
    const onBlur = () => {
      if (!pinnedRef.current) {
        if (blurTimer) window.clearTimeout(blurTimer);
        blurTimer = window.setTimeout(() => {
          if (!document.hasFocus() && !pinnedRef.current) {
            void hidePriceCheckWindow().catch(() => {});
          }
        }, 140);
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('blur', onBlur);
    return () => {
      if (blurTimer) window.clearTimeout(blurTimer);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  // Listen for instant Ctrl+E item capture & settings updates from Rust
  useEffect(() => {
    let disposed = false;
    const unsubs: (() => void)[] = [];
    const register = <T,>(ev: string, fn: (payload: T) => void) => {
      void subscribeTauriEvent<T>(ev, fn)
        .then((unsub) => {
          if (disposed) unsub();
          else unsubs.push(unsub);
        })
        .catch(() => {});
    };

    register<{ text: string; nonce: number }>('nexus://quick-price-check', (ev) => {
      if (!ev?.text) return;
      const seq = ++incomingQuickSeqRef.current;
      const ready = settingsReadyRef.current;
      if (ready && !settingsLoadedRef.current) {
        void ready.then((loaded) => {
          if (disposed || seq !== incomingQuickSeqRef.current) return;
          if (!settingsLoadedRef.current) {
            settingsLoadedRef.current = true;
            settingsRef.current = loaded;
            setSettings(loaded);
          }
          ensureAlvaWarmup(settingsRef.current);
          loadItemTextRef.current(ev.text, { recordHistory: true, triggerAutoQuery: true });
        });
        return;
      }
      ensureAlvaWarmup(settingsRef.current);
      loadItemTextRef.current(ev.text, { recordHistory: true, triggerAutoQuery: true });
    });

    register<Partial<AppSettings>>('nexus://settings-updated', (raw) => {
      if (!raw) return;
      const prev = settingsRef.current;
      const s = mergeSettings(raw, prev);
      settingsLoadedRef.current = true;
      settingsRef.current = s;
      setSettings(s);
      if (s.defaultAlvaLeague !== prev.defaultAlvaLeague || s.workerUrl !== prev.workerUrl) {
        void fetchAlvaOverview(s.defaultAlvaLeague, 12, s.workerUrl)
          .then((ov) => {
            if (!disposed) {
              alvaRef.current = ov;
              setAlvaOverview(ov);
            }
          })
          .catch(() => {});
      }
    });

    return () => {
      disposed = true;
      unsubs.forEach((u) => u());
    };
  }, [ensureAlvaWarmup]);

  const { parsed } = engine;
  const accent = rarityAccent(parsed?.rarity || 'Unknown');
  const isFr = settings.locale === 'fr';

  return (
    <div className="nx-shadow-popup flex h-screen w-screen flex-col overflow-hidden rounded-[10px] border border-line-strong bg-inset/98 text-body text-ink select-none">
      {/* 2px subtle rarity hairline */}
      <div className={`h-[2px] w-full shrink-0 ${accent.topBar}`} />

      {/* 36px Draggable Header */}
      <header
        onMouseDown={(e) => {
          if ((e.target as HTMLElement).closest('button')) return;
          if (e.buttons === 1) void startDraggingCurrentWindow();
        }}
        className="flex h-9 shrink-0 cursor-move items-center justify-between border-b border-line bg-surface px-3"
      >
        <div className="flex min-w-0 items-center gap-2">
          <NexusCrest className="h-3.5 w-3.5 shrink-0" />
          <span className="font-display text-lead font-semibold text-ink">
            Price Check
          </span>
          <span className="truncate font-mono-num text-small text-ink-3">
            {settings.defaultAlvaLeague}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {engine.tradeResult && engine.tradeResult.elapsedMs !== undefined && !engine.tradeLoading && (
            <span
              title={
                engine.tradeResult.cached
                  ? isFr
                    ? 'Servi depuis le cache mémoire 3 min (0 requête GGG)'
                    : 'Served from 3 min in-memory LRU cache (0 GGG calls)'
                  : `POST /search ${formatLatency(engine.tradeResult.searchMs)} + GET /fetch ${formatLatency(engine.tradeResult.fetchMs)}`
              }
              className={`rounded-md border px-1.5 py-0.5 font-mono-num text-small ${
                engine.tradeResult.cached
                  ? 'border-gain/35 bg-gain/12 text-gain-hi'
                  : 'border-line bg-veil text-ink-3'
              }`}
            >
              {engine.tradeResult.cached ? 'Cache <1ms' : formatLatency(engine.tradeResult.elapsedMs)}
            </span>
          )}
          {(engine.tradeResult?.rateLimit || engine.tradeProgress?.rateLimit) &&
            (() => {
              const rl = (engine.tradeResult?.rateLimit || engine.tradeProgress?.rateLimit)!;
              return (
                <span
                  title={`GGG Trade2 Rate Limit (${rl.rule})`}
                  className={`rounded-md border px-1.5 py-0.5 font-mono-num text-small ${
                    (rl.remaining ?? 5) <= 1
                      ? 'border-warn/40 bg-warn/14 text-warn-hi'
                      : 'border-line bg-veil text-ink-3'
                  }`}
                >
                  {rl.remaining}/{rl.max}
                </span>
              );
            })()}
          <button
            type="button"
            aria-pressed={pinned}
            onClick={() => setPinned((p) => !p)}
            title={
              pinned
                ? isFr
                  ? 'Détacher (fermeture auto hors focus)'
                  : 'Unpin (auto-hide on click outside)'
                : isFr
                  ? 'Épingler le popup'
                  : 'Pin popup open'
            }
            aria-label={pinned ? 'Unpin popup' : 'Pin popup'}
            className={`flex h-6 w-6 items-center justify-center rounded-md border transition-colors ${
              pinned
                ? 'border-accent/50 bg-accent/18 text-accent-hi'
                : 'border-line text-ink-3 hover:bg-raised hover:text-ink'
            }`}
          >
            {pinned ? <Pin className="h-3 w-3" /> : <PinOff className="h-3 w-3" />}
          </button>
          <button
            type="button"
            onClick={() => void hidePriceCheckWindow().catch(() => {})}
            title="Close (ESC)"
            aria-label="Close popup"
            className="flex h-6 w-6 items-center justify-center rounded-md border border-line text-ink-3 transition-colors hover:border-loss/45 hover:bg-loss/14 hover:text-loss-hi"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      </header>

      {!parsed ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3.5 p-6 text-center">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-line bg-surface text-accent">
            {engine.nonPoeClipboardHint ? (
              <AlertTriangle className="h-4.5 w-4.5 text-warn" />
            ) : (
              <Search className="h-4.5 w-4.5" />
            )}
          </div>
          {engine.nonPoeClipboardHint && (
            <div className="max-w-[340px] rounded-md border border-warn/40 bg-warn/10 px-3 py-2 text-body text-warn-hi">
              {isFr
                ? `Le presse-papiers ne contient pas un objet PoE2 valide. Place le curseur sur un objet dans PoE2 avant d'appuyer sur ${settings.hotkeys.priceCheck}.`
                : `Clipboard text is not a valid PoE2 item. Focus Path of Exile 2 and hover an item before pressing ${settings.hotkeys.priceCheck}.`}
            </div>
          )}
          <div className="space-y-1">
            <p className="font-display text-title font-semibold text-ink">
              {isFr
                ? `Survole un objet dans PoE2 et appuie sur ${settings.hotkeys.priceCheck}`
                : `Hover any item in PoE2 and press ${settings.hotkeys.priceCheck}`}
            </p>
            <p className="text-body text-ink-3">
              {isFr
                ? 'Prix Alva + Trade2, Tiers T1/T2, affixes libres et Radar Waystone.'
                : 'Live Alva + Trade2 prices, T1/T2 tiers, open affixes & Waystone Radar.'}
            </p>
          </div>
          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() =>
                engine.loadItemText(POPUP_DEMO_RARE, { recordHistory: true, triggerAutoQuery: true })
              }
              className="nx-btn-primary px-3 py-1.5 text-body"
            >
              {isFr ? 'Tester Rare T1' : 'Demo Rare T1'}
            </button>
            <button
              type="button"
              onClick={() =>
                engine.loadItemText(POPUP_DEMO_WAYSTONE, {
                  recordHistory: true,
                  triggerAutoQuery: true,
                })
              }
              className="nx-btn px-3 py-1.5 text-body"
            >
              {isFr ? 'Tester Waystone T15' : 'Demo Waystone T15'}
            </button>
          </div>
          <p className="font-mono-num text-small text-ink-3">
            {engine.statsCount > 0
              ? isFr
                ? `${engine.statsCount} stats GGG Trade2 prêtes`
                : `${engine.statsCount} GGG Trade2 stats ready`
              : isFr
                ? 'Chargement des stats GGG Trade2…'
                : 'Loading GGG Trade2 stats…'}
          </p>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {/* Item Title & Metadata Banner */}
          <div className={`shrink-0 border-b px-3 py-2.5 ${accent.border} ${accent.bg}`}>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className={`truncate font-display text-title font-semibold ${accent.text}`}>
                  {parsed.name}
                </div>
                {parsed.baseType && parsed.baseType !== parsed.name && (
                  <div className="truncate text-body text-ink-2">{parsed.baseType}</div>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1 text-small">
                {engine.researchLinks && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        void openPoeUrl(engine.researchLinks!.poe2dbUrl).catch(() => {})
                      }
                      title="Open on PoE2DB"
                      className="rounded-md border border-line bg-veil px-2 py-0.5 text-ink-2 transition-colors hover:border-accent/50 hover:text-ink"
                    >
                      DB
                    </button>
                    <button
                      type="button"
                      onClick={() => void openPoeUrl(engine.researchLinks!.wikiUrl).catch(() => {})}
                      title="Open on PoE2Wiki"
                      className="rounded-md border border-line bg-veil px-2 py-0.5 text-ink-2 transition-colors hover:border-accent/50 hover:text-ink"
                    >
                      Wiki
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void openPoeUrl(engine.researchLinks!.craftOfExileUrl).catch(() => {})
                      }
                      title="Open Craft of Exile 2"
                      className="rounded-md border border-line bg-veil px-2 py-0.5 text-ink-2 transition-colors hover:border-accent/50 hover:text-ink"
                    >
                      CoE
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Affix & Tier Crafting Strip (Ctrl+Alt+C) */}
            {parsed.affixSummary?.hasAdvancedData && (
              <div className="mt-1.5 flex flex-wrap items-center gap-1 font-mono-num text-small">
                <span className="rounded-md border border-line bg-ground/70 px-1.5 py-0.5 text-ink-2">
                  {parsed.affixSummary.prefixes}/{parsed.affixSummary.maxPrefixes}P ·{' '}
                  {parsed.affixSummary.suffixes}/{parsed.affixSummary.maxSuffixes}S
                </span>
                {parsed.affixSummary.openPrefixes > 0 && (
                  <span className="rounded-md border border-gain/35 bg-gain/12 px-1.5 py-0.5 font-medium text-gain-hi">
                    +{parsed.affixSummary.openPrefixes} Open P
                  </span>
                )}
                {parsed.affixSummary.openSuffixes > 0 && (
                  <span className="rounded-md border border-info/35 bg-info/12 px-1.5 py-0.5 font-medium text-info-hi">
                    +{parsed.affixSummary.openSuffixes} Open S
                  </span>
                )}
                {parsed.affixSummary.t1Count > 0 && (
                  <span className="rounded-md border border-accent/45 bg-accent/16 px-1.5 py-0.5 font-semibold text-accent-hi">
                    {parsed.affixSummary.t1Count}× T1
                  </span>
                )}
                {parsed.affixSummary.t2Count > 0 && (
                  <span className="rounded-md border border-info/30 bg-info/10 px-1.5 py-0.5 text-info-hi">
                    {parsed.affixSummary.t2Count}× T2
                  </span>
                )}
              </div>
            )}

            {/* 1-Second Decision Verdict & Craft Advisor */}
            <DecisionVerdictCard
              decisionVerdict={engine.decisionVerdict}
              craftPlan={engine.craftPlan}
              slotWeightedUpgrade={engine.slotWeightedUpgrade}
              craftDrawerOpen={engine.craftDrawerOpen}
              onToggleCraftDrawer={() => engine.setCraftDrawerOpen((v) => !v)}
              isFr={isFr}
            />

            {/* PoB2 Headless Build Delta Strip */}
            {parsed.rarity !== 'Currency' &&
              parsed.rarity !== 'Gem' &&
              !engine.waystoneEval?.isWaystone && (
                <Pob2DeltaStrip
                  parsed={parsed}
                  pob2Loading={engine.pob2Loading}
                  pob2Result={engine.pob2Result}
                  activePob2Slot={engine.activePob2Slot}
                  pob2ActiveBuild={engine.pob2ActiveBuild}
                  pob2Translation={engine.pob2Translation}
                  statIndexLoaded={engine.statIndex !== null}
                  pob2Equipping={engine.pob2Equipping}
                  pob2EquippedFlash={engine.pob2EquippedFlash}
                  pob2EquipError={engine.pob2EquipError}
                  isFr={isFr}
                  onSelectSlot={engine.setPob2SelectedSlot}
                  onEquipSlot={engine.handleEquipSlot}
                />
              )}

            {/* Interactive Stat Chips */}
            <div className="mt-2 flex flex-wrap gap-1 font-mono-num text-small">
              {parsed.areaLevel !== undefined && (
                <span className="rounded-md border border-accent/35 bg-accent/12 px-1.5 py-0.5 text-accent-hi">
                  Area {parsed.areaLevel}
                </span>
              )}
              {parsed.unidentified && (
                <span className="rounded-md border border-loss/40 bg-loss/14 px-1.5 py-0.5 text-loss-hi">
                  {isFr ? 'Non identifié' : 'Unidentified'}
                </span>
              )}
              {parsed.rarity !== 'Currency' && (
                <button
                  type="button"
                  aria-pressed={engine.useBaseType}
                  onClick={() => engine.updateFilter('base', !engine.useBaseType)}
                  className={`rounded-md border px-1.5 py-0.5 transition-colors ${
                    engine.useBaseType
                      ? 'border-accent/50 bg-accent/16 text-accent-hi'
                      : 'border-line text-ink-3 hover:text-ink'
                  }`}
                >
                  {engine.useBaseType
                    ? isFr
                      ? 'Base exacte'
                      : 'Exact Base'
                    : isFr
                      ? 'Toute base'
                      : 'Any Base'}
                </button>
              )}
              {parsed.itemLevel !== undefined && (
                <button
                  type="button"
                  aria-pressed={engine.includeIlvl}
                  onClick={() => engine.updateFilter('ilvl', !engine.includeIlvl)}
                  className={`rounded-md border px-1.5 py-0.5 transition-colors ${
                    engine.includeIlvl
                      ? 'border-accent/50 bg-accent/16 text-accent-hi'
                      : 'border-line text-ink-3 hover:text-ink'
                  }`}
                >
                  iLvl {parsed.itemLevel}
                </button>
              )}
              {engine.weaponArchetype !== 'none' && (
                <span
                  title={
                    engine.weaponArchetype === 'caster'
                      ? isFr
                        ? 'Profil arme caster (+Sort, Vitesse d’incantation, Esprit, Crit — DPS attaque désactivé)'
                        : 'Caster weapon profile (+Skills, Cast Speed, Spirit, Crit — attack DPS disabled)'
                      : isFr
                        ? 'Profil arme d’attaque (split Q20 pDPS/eDPS/DPS + priorité Crit/AS/+Skills/+Proj)'
                        : 'Attack weapon profile (Q20 pDPS/eDPS/DPS split + Crit/AS/+Skills/+Proj priority)'
                  }
                  className={`rounded-md border px-1.5 py-0.5 capitalize ${
                    engine.weaponArchetype === 'caster'
                      ? 'border-boss/35 bg-boss/12 text-boss-hi'
                      : 'border-warn/35 bg-warn/12 text-warn-hi'
                  }`}
                >
                  {engine.weaponArchetype}
                </span>
              )}
              {parsed.offense.totalDps !== undefined && (
                <button
                  type="button"
                  aria-pressed={engine.includeDps}
                  onClick={() => engine.updateFilter('dps', !engine.includeDps)}
                  title={isFr ? 'Filtre Total DPS (Q20, -15%)' : 'Total DPS filter (Q20, -15%)'}
                  className={`rounded-md border px-1.5 py-0.5 transition-colors ${
                    engine.includeDps
                      ? 'border-warn/50 bg-warn/16 text-warn-hi'
                      : 'border-line text-ink-3 hover:text-ink'
                  }`}
                >
                  DPS {parsed.offense.q20TotalDps ?? parsed.offense.totalDps}
                  {parsed.offense.q20TotalDps ? ' Q20' : ''}
                </button>
              )}
              {(parsed.offense.q20PhysicalDps ?? parsed.offense.physicalDps ?? 0) > 50 && (
                <button
                  type="button"
                  aria-pressed={engine.includePdps}
                  onClick={() => engine.updateFilter('pdps', !engine.includePdps)}
                  title={
                    isFr
                      ? `pDPS (${Math.round((engine.dpsPlan?.physicalShare ?? 0) * 100)}% du total — auto ≥ 67%)`
                      : `pDPS (${Math.round((engine.dpsPlan?.physicalShare ?? 0) * 100)}% of total — auto ≥ 67%)`
                  }
                  className={`rounded-md border px-1.5 py-0.5 transition-colors ${
                    engine.includePdps
                      ? 'border-warn/50 bg-warn/16 text-warn-hi'
                      : 'border-line text-ink-3 hover:text-ink'
                  }`}
                >
                  pDPS {parsed.offense.q20PhysicalDps ?? parsed.offense.physicalDps}
                  {parsed.offense.q20PhysicalDps ? ' Q20' : ''}
                </button>
              )}
              {parsed.offense.elementalDps !== undefined && parsed.offense.elementalDps > 50 && (
                <button
                  type="button"
                  aria-pressed={engine.includeEdps}
                  onClick={() => engine.updateFilter('edps', !engine.includeEdps)}
                  title={
                    isFr
                      ? `eDPS (${Math.round((engine.dpsPlan?.elementalShare ?? 0) * 100)}% du total — auto ≥ 67%)`
                      : `eDPS (${Math.round((engine.dpsPlan?.elementalShare ?? 0) * 100)}% of total — auto ≥ 67%)`
                  }
                  className={`rounded-md border px-1.5 py-0.5 transition-colors ${
                    engine.includeEdps
                      ? 'border-info/50 bg-info/16 text-info-hi'
                      : 'border-line text-ink-3 hover:text-ink'
                  }`}
                >
                  eDPS {parsed.offense.elementalDps}
                </button>
              )}
              {(parsed.defenses.energyShield ||
                parsed.defenses.evasion ||
                parsed.defenses.armour) && (
                <button
                  type="button"
                  aria-pressed={engine.includeDef}
                  onClick={() => engine.updateFilter('def', !engine.includeDef)}
                  className={`rounded-md border px-1.5 py-0.5 transition-colors ${
                    engine.includeDef
                      ? 'border-info/50 bg-info/16 text-info-hi'
                      : 'border-line text-ink-3 hover:text-ink'
                  }`}
                >
                  {parsed.defenses.energyShield
                    ? `ES ${parsed.defenses.q20EnergyShield ?? parsed.defenses.energyShield}`
                    : parsed.defenses.evasion
                      ? `EV ${parsed.defenses.q20Evasion ?? parsed.defenses.evasion}`
                      : `AR ${parsed.defenses.q20Armour ?? parsed.defenses.armour}`}
                  {(parsed.defenses.q20EnergyShield ||
                    parsed.defenses.q20Evasion ||
                    parsed.defenses.q20Armour) &&
                    ' Q20'}
                </button>
              )}
              {parsed.spirit !== undefined && (
                <button
                  type="button"
                  aria-pressed={engine.includeSpirit}
                  onClick={() => engine.updateFilter('spirit', !engine.includeSpirit)}
                  className={`rounded-md border px-1.5 py-0.5 transition-colors ${
                    engine.includeSpirit
                      ? 'border-warn/45 bg-warn/15 text-warn-hi'
                      : 'border-line text-ink-3 hover:text-ink'
                  }`}
                >
                  Spirit {parsed.spirit}
                </button>
              )}
              {parsed.sockets !== undefined && parsed.sockets > 0 && (
                <button
                  type="button"
                  aria-pressed={engine.includeSockets}
                  onClick={() => engine.updateFilter('socks', !engine.includeSockets)}
                  className={`rounded-md border px-1.5 py-0.5 transition-colors ${
                    engine.includeSockets
                      ? 'border-accent/50 bg-accent/16 text-accent-hi'
                      : 'border-line text-ink-3 hover:text-ink'
                  }`}
                >
                  {parsed.sockets}S
                </button>
              )}
              {parsed.rarity !== 'Currency' && (
                <button
                  type="button"
                  onClick={() =>
                    engine.updateFilter(
                      'corr',
                      engine.corruptedFilter === 'any'
                        ? 'no'
                        : engine.corruptedFilter === 'no'
                          ? 'yes'
                          : 'any'
                    )
                  }
                  className={`rounded-md border px-1.5 py-0.5 transition-colors ${
                    engine.corruptedFilter === 'yes'
                      ? 'border-loss/45 bg-loss/15 text-loss-hi'
                      : engine.corruptedFilter === 'no'
                        ? 'border-gain/40 bg-gain/14 text-gain-hi'
                        : 'border-line text-ink-3 hover:text-ink'
                  }`}
                >
                  {engine.corruptedFilter === 'any'
                    ? isFr
                      ? 'Corr : Tous'
                      : 'Corr: Any'
                    : engine.corruptedFilter === 'yes'
                      ? isFr
                        ? 'Corrompu'
                        : 'Corrupted'
                      : isFr
                        ? 'Non corrompu'
                        : 'Uncorrupted'}
                </button>
              )}
            </div>
          </div>

          {/* Instant Waystone Hazard Radar */}
          {engine.waystoneEval?.isWaystone && (
            <WaystoneRadarCard
              waystoneEval={engine.waystoneEval}
              waystoneProfile={engine.waystoneProfile}
              onChangeProfile={engine.setWaystoneProfile}
              sourceTag="popup"
              isFr={isFr}
            />
          )}

          {/* Instant Alva Exchange Hero Card */}
          {engine.alvaMatch && (
            <div className="shrink-0 border-b border-line bg-surface px-3 py-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-body font-medium text-accent-hi">
                  <Coins className="h-3.5 w-3.5 text-accent" />
                  Alva Live ·{' '}
                  {getLocalizedItemName(
                    resolveCatalogItem(engine.alvaMatch.item.itemId),
                    settings.locale
                  )}
                </span>
                <PriceCheckMiniSpark pts={engine.alvaMatch.item.sparkline} />
              </div>
              <div className="mt-2 grid grid-cols-3 gap-2 font-mono-num">
                <div className="rounded-md border border-line bg-inset px-2.5 py-1.5">
                  <div className="font-sans text-small text-ink-3">
                    {isFr ? 'Unitaire' : 'Unit'}
                  </div>
                  <div className="text-lead font-semibold text-ink">
                    {formatPrice(engine.alvaMatch.item.priceInDivine)} Div
                  </div>
                  <div className="text-small text-ink-3">
                    {formatPrice(engine.alvaMatch.item.priceInExalted)} Ex
                  </div>
                </div>
                <div className="rounded-md border border-accent/35 bg-inset px-2.5 py-1.5">
                  <div className="font-sans text-small text-accent">
                    Stack ×{engine.alvaMatch.stackCount}
                  </div>
                  <div className="text-lead font-semibold text-accent-hi">
                    {formatPrice(engine.alvaMatch.stackValueDivine)} Div
                  </div>
                  <div className="text-small text-ink-3">
                    {formatPrice(engine.alvaMatch.stackValueExalted)} Ex
                  </div>
                </div>
                <div className="rounded-md border border-line bg-inset px-2.5 py-1.5">
                  <div className="font-sans text-small text-ink-3">Vol 24h</div>
                  <div className="text-lead font-semibold text-ink">
                    {formatNumber(engine.alvaMatch.item.volume24hDivine)} Div
                  </div>
                  <div
                    className={`text-small ${
                      (engine.alvaMatch.item.change24hPct ?? 0) >= 0
                        ? 'text-gain-hi'
                        : 'text-loss-hi'
                    }`}
                  >
                    {engine.alvaMatch.item.change24hPct !== null
                      ? `${engine.alvaMatch.item.change24hPct >= 0 ? '+' : ''}${engine.alvaMatch.item.change24hPct.toFixed(1)}%`
                      : '—'}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Listing Mode + Trade2 Action Bar */}
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-line bg-bar px-3 py-1.5">
            <div className="nx-segment">
              {(
                [
                  ['securable', isFr ? 'Direct' : 'Instant'],
                  ['available', 'Online+'],
                  ['any', isFr ? 'Tous' : 'Any'],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => engine.updateFilter('mode', mode)}
                  className={`rounded-[5px] px-2 py-0.5 text-small font-medium transition-colors ${
                    engine.listingMode === mode
                      ? 'bg-raised text-ink'
                      : 'text-ink-3 hover:text-ink'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5">
              {(engine.tradeResult?.tradeUrl || engine.tradeProgress?.tradeUrl) && (
                <button
                  type="button"
                  onClick={() =>
                    void openPoeUrl(
                      (engine.tradeResult?.tradeUrl || engine.tradeProgress?.tradeUrl)!
                    ).catch(() => {})
                  }
                  className="nx-btn flex h-6.5 items-center gap-1 px-2 text-small"
                >
                  <ExternalLink className="h-3 w-3" />
                  Trade2
                </button>
              )}
              <button
                type="button"
                disabled={engine.tradeLoading}
                onClick={() => void engine.handleTrade2Search(true)}
                title={
                  isFr
                    ? 'Lancer une recherche live immédiate (ignore le cache 3 min)'
                    : 'Run immediate live query (bypass 3 min cache)'
                }
                className="nx-btn-primary flex h-6.5 items-center gap-1.5 px-2.5 text-small"
              >
                {engine.tradeLoading ? (
                  <RefreshCw className="h-3 w-3 animate-spin" />
                ) : (
                  <Search className="h-3 w-3" />
                )}
                {engine.tradeLoading
                  ? isFr
                    ? 'En cours'
                    : 'Loading'
                  : engine.pendingRequery
                    ? isFr
                      ? 'Mettre à jour…'
                      : 'Updating…'
                    : isFr
                      ? 'Chercher'
                      : 'Search'}
              </button>
            </div>
          </div>

          {/* Scrollable Body: Mod Filters + Fair Price Band + Listings */}
          <div className="min-h-0 flex-1 overflow-y-auto bg-ground">
            <ModFilterMatrix
              modFilters={engine.modFilters}
              exactRollMode={engine.exactRollMode}
              hasPob2Weights={engine.hasPob2Weights}
              maxHeightClass="max-h-[240px]"
              isFr={isFr}
              onUpdateMods={engine.handleUpdateMods}
              onAutoSelect={engine.handleAutoSelectMods}
              onToggleExactMode={engine.handleToggleExactMode}
            />

            <Trade2ResultsList
              tradeResult={engine.tradeResult}
              analytics={engine.tradeAnalytics}
              pob2Slot={engine.activePob2Slot}
              loading={engine.tradeLoading}
              progress={engine.tradeProgress}
              error={engine.tradeError}
              copiedListingId={engine.copiedListingId}
              locale={settings.locale}
              onRetry={() => void engine.handleTrade2Search(true)}
              onCopyWhisper={engine.handleCopyWhisper}
            />
          </div>

          {/* Shared Recent Check History Strip */}
          {engine.history.length > 1 && (
            <div className="flex shrink-0 items-center gap-1 overflow-x-auto border-t border-line bg-bar px-2.5 py-1.5 text-small">
              <History className="h-3 w-3 shrink-0 text-ink-3" />
              {engine.history.slice(0, 8).map((h) => (
                <button
                  key={h.id}
                  type="button"
                  onClick={() =>
                    engine.loadItemText(h.rawText, { recordHistory: false, triggerAutoQuery: true })
                  }
                  title={[h.name, h.baseType, h.estimateLabel].filter(Boolean).join(' · ')}
                  className={`flex max-w-[136px] shrink-0 items-center gap-1 truncate rounded-md border px-2 py-0.5 transition-colors ${
                    h.rawText.trim() === engine.rawText.trim()
                      ? 'border-accent/50 bg-accent/16 text-accent-hi'
                      : 'border-line text-ink-3 hover:border-line-strong hover:text-ink'
                  }`}
                >
                  <span className="truncate">{h.name}</span>
                  {h.estimateLabel && (
                    <span className="shrink-0 font-mono-num text-micro text-accent">
                      {h.estimateLabel}
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}

          {/* Compact Footer Hint */}
          <footer className="flex h-6 shrink-0 items-center justify-between border-t border-line bg-surface px-3 font-mono-num text-micro text-ink-3">
            <span>
              ESC {isFr ? 'fermer' : 'close'} · {settings.hotkeys.priceCheck} ·{' '}
              {isFr ? 'Clic ligne = whisper' : 'Click row = whisper'}
            </span>
            <span>{engine.statsCount > 0 ? `${engine.statsCount} stats` : 'Alva + Trade2'}</span>
          </footer>
        </div>
      )}
    </div>
  );
};
