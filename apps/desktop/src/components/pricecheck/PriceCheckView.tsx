import React, { useEffect, useMemo, useState } from 'react';
import {
  ALVA_LEAGUES,
  DEFAULT_SETTINGS,
  getDictionary,
  getLocalizedItemName,
  resolveCatalogItem,
  type AlvaLeague,
  type AlvaOverviewPayload,
  type Locale,
} from '@poe2-nexus/shared';
import {
  Activity,
  Clipboard,
  Coins,
  ExternalLink,
  History,
  RefreshCw,
  Scale,
  Search,
  Settings,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { usePriceCheckEngine } from '../../hooks/usePriceCheckEngine';
import {
  openPoeUrl,
  readClipboardText,
  triggerQuickPriceCheck,
} from '../../lib/bridge';
import { formatNumber, formatPrice } from '../../lib/format';
import { DecisionVerdictCard } from './DecisionVerdictCard';
import { ItemCompareModal } from './ItemCompareModal';
import { ModFilterMatrix } from './ModFilterMatrix';
import { Pob2DeltaStrip } from './Pob2DeltaStrip';
import {
  PriceCheckMiniSpark,
  SAMPLE_DIVINE,
  SAMPLE_RARE_WEAPON,
  SAMPLE_WAYSTONE,
  formatLatency,
  rarityAccent,
} from './priceCheckUtils';
import { Trade2ResultsList } from './Trade2ResultsList';
import { WaystoneRadarCard } from './WaystoneRadarCard';

interface PriceCheckViewProps {
  league: AlvaLeague;
  onLeagueChange: (league: AlvaLeague) => void;
  alvaOverview: AlvaOverviewPayload | null;
  incomingClipboard?: { text: string; nonce: number } | null;
  onConsumedIncomingClipboard?: () => void;
  locale: Locale;
  priceCheckHotkey?: string;
  onOpenSession?: () => void;
  onOpenSettings?: () => void;
}

export const PriceCheckView: React.FC<PriceCheckViewProps> = ({
  league,
  onLeagueChange,
  alvaOverview,
  incomingClipboard,
  onConsumedIncomingClipboard,
  locale,
  priceCheckHotkey = DEFAULT_SETTINGS.hotkeys.priceCheck,
  onOpenSession,
  onOpenSettings,
}) => {
  const t = getDictionary(locale);
  const isFr = locale === 'fr';

  const engine = usePriceCheckEngine({
    mode: 'main',
    league,
    alvaOverview,
    locale,
  });

  const [historyQuery, setHistoryQuery] = useState('');
  const [historyRarity, setHistoryRarity] = useState<'all' | 'Rare' | 'Unique' | 'Currency'>('all');
  const [confirmClearHistory, setConfirmClearHistory] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);
  const [compareInitA, setCompareInitA] = useState('');
  const [compareInitB, setCompareInitB] = useState('');

  const filteredHistory = useMemo(() => {
    const q = historyQuery.trim().toLowerCase();
    return engine.history.filter((h) => {
      if (historyRarity !== 'all' && h.rarity !== historyRarity) return false;
      if (!q) return true;
      return (
        h.name.toLowerCase().includes(q) ||
        h.baseType.toLowerCase().includes(q) ||
        h.category.toLowerCase().includes(q) ||
        (h.estimateLabel?.toLowerCase().includes(q) ?? false) ||
        (h.pob2DeltaLabel?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [engine.history, historyQuery, historyRarity]);

  const openCompareWith = (itemA: string, itemB: string) => {
    setCompareInitA(itemA);
    setCompareInitB(itemB);
    setCompareOpen(true);
  };

  // Consume explicit clipboard pushes (demo item, Command Palette jump, or live Ctrl+E on active tab) and clear immediately
  useEffect(() => {
    if (!incomingClipboard?.text) return;
    engine.loadItemText(incomingClipboard.text, { recordHistory: true, triggerAutoQuery: false });
    onConsumedIncomingClipboard?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incomingClipboard?.nonce]);

  const handleReadClipboard = async () => {
    try {
      const txt = await readClipboardText();
      if (txt.trim()) {
        engine.loadItemText(txt, { recordHistory: true, triggerAutoQuery: false });
      }
    } catch (err) {
      engine.setTradeError(String(err));
    }
  };

  const { parsed: parsedItem } = engine;
  const accent = rarityAccent(parsedItem?.rarity || 'Unknown');

  return (
    <div className="flex h-full w-full flex-col gap-3.5 overflow-hidden bg-ground p-4 text-body text-ink">
      {/* Header Bar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 rounded-lg border border-line bg-surface px-4 py-2.5">
        <div className="flex items-center gap-3">
          <h1 className="font-display text-title font-semibold text-ink">
            {t.priceCheck.title}
          </h1>
          <span className="hidden rounded-md border border-line bg-inset px-2 py-0.5 font-mono-num text-small text-ink-3 md:inline">
            {engine.statsCount > 0
              ? `${engine.statsCount} stats Trade2`
              : isFr
                ? 'Chargement stats…'
                : 'Loading stats…'}
          </span>
          {onOpenSession && (
            <button
              type="button"
              onClick={onOpenSession}
              className="nx-btn flex h-7 items-center gap-1.5 px-2.5 text-body"
            >
              <Activity className="h-3 w-3 text-gain" />
              <span>{t.priceCheck.tabSession}</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={league}
            onChange={(e) => onLeagueChange(e.target.value as AlvaLeague)}
            className="nx-select h-8 px-2.5 text-lead"
          >
            {ALVA_LEAGUES.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => {
              const cur = engine.rawText.trim();
              const other =
                engine.history.find((h) => h.rawText.trim() !== cur)?.rawText ?? '';
              openCompareWith(cur || engine.history[0]?.rawText || '', other);
            }}
            className="nx-btn flex h-8 items-center gap-1.5 px-2.5 text-body"
          >
            <Scale className="h-3.5 w-3.5 text-accent" />
            {isFr ? 'Comparer 2 items' : 'Compare 2 items'}
          </button>

          <button
            type="button"
            onClick={() =>
              void triggerQuickPriceCheck(engine.rawText.trim() || SAMPLE_RARE_WEAPON).catch(() => {})
            }
            className="nx-btn flex h-8 items-center gap-1.5 px-2.5 text-body"
          >
            <Zap className="h-3.5 w-3.5 text-accent" />
            Popup ({priceCheckHotkey})
          </button>

          <button
            type="button"
            onClick={() => void handleReadClipboard()}
            className="nx-btn-primary flex h-8 items-center gap-1.5 px-3 text-body"
          >
            <Clipboard className="h-3.5 w-3.5" />
            {t.priceCheck.readClipboard}
          </button>

          {onOpenSettings && (
            <button
              type="button"
              onClick={onOpenSettings}
              title={isFr ? 'Paramètres Price Check & Raccourcis' : 'Price Check & Hotkey Settings'}
              aria-label="Settings"
              className="nx-btn flex h-8 w-8 items-center justify-center p-0"
            >
              <Settings className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Main Split Workspace */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3.5 overflow-y-auto lg:grid-cols-12">
        {/* Left Column (5/12): Clipboard Input, Parsed Item, Verdict, PoB2 Delta & Mod Matrix */}
        <div className="flex flex-col space-y-3 rounded-lg border border-line bg-surface p-4 lg:col-span-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-lead font-medium text-ink-2">
              {isFr
                ? `Presse-papiers (Ctrl+C ou ${priceCheckHotkey} en jeu)`
                : `Clipboard input (Ctrl+C or ${priceCheckHotkey} in PoE2)`}
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() =>
                  engine.loadItemText(SAMPLE_DIVINE, { recordHistory: true, triggerAutoQuery: false })
                }
                className="rounded-md border border-line px-2 py-0.5 text-small text-ink-3 transition-colors hover:border-accent/45 hover:text-ink"
              >
                {t.priceCheck.loadSampleCurrency}
              </button>
              <button
                type="button"
                onClick={() =>
                  engine.loadItemText(SAMPLE_RARE_WEAPON, {
                    recordHistory: true,
                    triggerAutoQuery: false,
                  })
                }
                className="rounded-md border border-line px-2 py-0.5 text-small text-ink-3 transition-colors hover:border-accent/45 hover:text-ink"
              >
                {t.priceCheck.loadSampleRare}
              </button>
              <button
                type="button"
                onClick={() =>
                  engine.loadItemText(SAMPLE_WAYSTONE, {
                    recordHistory: true,
                    triggerAutoQuery: false,
                  })
                }
                className="rounded-md border border-line px-2 py-0.5 text-small text-ink-3 transition-colors hover:border-loss/45 hover:text-loss-hi"
              >
                T15 Waystone
              </button>
            </div>
          </div>

          <textarea
            value={engine.rawText}
            onChange={(e) =>
              engine.loadItemText(e.target.value, { recordHistory: true, triggerAutoQuery: false })
            }
            rows={4}
            placeholder={t.priceCheck.pastePlaceholder}
            className="nx-input w-full p-2.5 font-mono-num text-body leading-relaxed text-ink placeholder:text-ink-3"
          />

          {/* Filterable Persistent Cross-Window History */}
          {engine.history.length > 0 && (
            <div className="space-y-1.5 rounded-md border border-line bg-inset p-2">
              <div className="flex flex-wrap items-center justify-between gap-1.5 text-small">
                <div className="flex items-center gap-1.5 text-ink-3">
                  <History className="h-3 w-3 text-accent" />
                  <span className="font-medium text-ink-2">
                    {isFr ? 'Historique' : 'History'}
                  </span>
                  <span className="font-mono-num text-micro">
                    ({filteredHistory.length}/{engine.history.length})
                  </span>
                </div>
                <div className="flex items-center gap-1">
                  {(['all', 'Rare', 'Unique', 'Currency'] as const).map((r) => (
                    <button
                      key={r}
                      type="button"
                      aria-pressed={historyRarity === r}
                      onClick={() => setHistoryRarity(r)}
                      className={`rounded border px-1.5 py-0.5 text-micro transition-colors ${
                        historyRarity === r
                          ? 'border-accent/50 bg-accent/16 text-accent-hi'
                          : 'border-line text-ink-3 hover:text-ink'
                      }`}
                    >
                      {r === 'all' ? (isFr ? 'Tous' : 'All') : r}
                    </button>
                  ))}
                  {confirmClearHistory ? (
                    <button
                      type="button"
                      onClick={() => {
                        engine.clearHistory();
                        setConfirmClearHistory(false);
                      }}
                      onBlur={() => setConfirmClearHistory(false)}
                      className="rounded border border-loss/55 bg-loss/18 px-1.5 py-0.5 text-micro font-semibold text-loss-hi"
                    >
                      {isFr ? 'Confirmer ?' : 'Confirm?'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      title={isFr ? 'Vider l’historique' : 'Clear history'}
                      aria-label={isFr ? 'Vider l’historique' : 'Clear history'}
                      onClick={() => setConfirmClearHistory(true)}
                      className="rounded border border-line p-0.5 text-ink-3 hover:border-loss/50 hover:text-loss-hi"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>

              {engine.history.length > 3 && (
                <input
                  type="text"
                  value={historyQuery}
                  onChange={(e) => setHistoryQuery(e.target.value)}
                  placeholder={
                    isFr ? 'Filtrer par nom, base, estimation…' : 'Filter by name, base, estimate…'
                  }
                  className="nx-input h-6.5 w-full px-2 text-small text-ink placeholder:text-ink-3"
                />
              )}

              <div className="flex max-h-[112px] flex-wrap gap-1 overflow-y-auto pr-0.5 text-small">
                {filteredHistory.length === 0 ? (
                  <span className="px-1 py-0.5 text-micro text-ink-3">
                    {isFr ? 'Aucun objet correspondant.' : 'No matching history items.'}
                  </span>
                ) : (
                  filteredHistory.map((h) => {
                    const isCurrent = h.rawText.trim() === engine.rawText.trim();
                    return (
                      <div
                        key={h.id}
                        className={`flex max-w-[235px] items-center gap-1 rounded-md border px-1.5 py-0.5 transition-colors ${
                          isCurrent
                            ? 'border-accent/50 bg-accent/16 text-accent-hi'
                            : 'border-line bg-surface text-ink-3 hover:border-line-strong hover:text-ink'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            engine.loadItemText(h.rawText, {
                              recordHistory: false,
                              triggerAutoQuery: false,
                            })
                          }
                          title={[h.name, h.baseType, h.estimateLabel, h.pob2DeltaLabel]
                            .filter(Boolean)
                            .join(' · ')}
                          className="flex min-w-0 flex-1 items-center gap-1 truncate text-left"
                        >
                          <span className="truncate">{h.name}</span>
                          {h.estimateLabel && (
                            <span className="shrink-0 font-mono-num text-micro text-accent">
                              {h.estimateLabel}
                            </span>
                          )}
                          {h.pob2DeltaLabel && (
                            <span
                              className={`shrink-0 font-mono-num text-micro ${
                                h.pob2DeltaLabel.startsWith('+') ? 'text-gain-hi' : 'text-loss-hi'
                              }`}
                            >
                              {h.pob2DeltaLabel}
                            </span>
                          )}
                        </button>
                        {!isCurrent && engine.rawText.trim() && (
                          <button
                            type="button"
                            onClick={() => openCompareWith(engine.rawText, h.rawText)}
                            title={
                              isFr
                                ? 'Comparer côte à côte avec l’objet actuel'
                                : 'Compare side by side with current item'
                            }
                            aria-label={isFr ? `Comparer ${h.name}` : `Compare ${h.name}`}
                            className="shrink-0 rounded p-0.5 text-ink-3 hover:text-accent-hi"
                          >
                            <Scale className="h-2.5 w-2.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => engine.removeHistoryEntry(h.id)}
                          title={isFr ? 'Retirer de l’historique' : 'Remove from history'}
                          aria-label={isFr ? `Retirer ${h.name}` : `Remove ${h.name}`}
                          className="shrink-0 rounded p-0.5 text-ink-3 hover:text-loss-hi"
                        >
                          <X className="h-2.5 w-2.5" />
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* Parsed Item Card */}
          {parsedItem && (
            <div className={`rounded-lg border bg-inset p-3.5 ${accent.border}`}>
              <div className="border-b border-line pb-2.5 text-center">
                <div className="text-small text-ink-3">
                  {parsedItem.itemClass} · {parsedItem.rarity}
                </div>
                <div className={`mt-0.5 font-display text-heading font-semibold ${accent.text}`}>
                  {parsedItem.name}
                </div>
                {parsedItem.baseType && parsedItem.baseType !== parsedItem.name && (
                  <div className="text-lead text-ink-2">{parsedItem.baseType}</div>
                )}
                {engine.researchLinks && (
                  <div className="mt-2 flex items-center justify-center gap-1.5 text-small">
                    <button
                      type="button"
                      onClick={() =>
                        void openPoeUrl(engine.researchLinks!.poe2dbUrl).catch(() => {})
                      }
                      className="rounded-md border border-line px-2 py-0.5 text-ink-2 transition-colors hover:border-accent/50 hover:text-ink"
                    >
                      PoE2DB ↗
                    </button>
                    <button
                      type="button"
                      onClick={() => void openPoeUrl(engine.researchLinks!.wikiUrl).catch(() => {})}
                      className="rounded-md border border-line px-2 py-0.5 text-ink-2 transition-colors hover:border-accent/50 hover:text-ink"
                    >
                      PoE2Wiki ↗
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void openPoeUrl(engine.researchLinks!.craftOfExileUrl).catch(() => {})
                      }
                      className="rounded-md border border-line px-2 py-0.5 text-ink-2 transition-colors hover:border-accent/50 hover:text-ink"
                    >
                      Craft of Exile ↗
                    </button>
                  </div>
                )}
              </div>

              {/* Affix & Crafting Potential Strip (Full Parity with Popup incl. T2 pill) */}
              {parsedItem.affixSummary?.hasAdvancedData && (
                <div className="mt-2.5 flex flex-wrap items-center gap-1.5 font-mono-num text-small">
                  <span className="rounded-md border border-line bg-surface px-2 py-0.5 text-ink-2">
                    {parsedItem.affixSummary.prefixes}/{parsedItem.affixSummary.maxPrefixes}P ·{' '}
                    {parsedItem.affixSummary.suffixes}/{parsedItem.affixSummary.maxSuffixes}S
                  </span>
                  {parsedItem.affixSummary.openPrefixes > 0 && (
                    <span className="rounded-md border border-gain/40 bg-gain/12 px-2 py-0.5 font-medium text-gain-hi">
                      +{parsedItem.affixSummary.openPrefixes} Open Prefix
                    </span>
                  )}
                  {parsedItem.affixSummary.openSuffixes > 0 && (
                    <span className="rounded-md border border-info/40 bg-info/12 px-2 py-0.5 font-medium text-info-hi">
                      +{parsedItem.affixSummary.openSuffixes} Open Suffix
                    </span>
                  )}
                  {parsedItem.affixSummary.t1Count > 0 && (
                    <span className="rounded-md border border-accent/50 bg-accent/16 px-2 py-0.5 font-semibold text-accent-hi">
                      {parsedItem.affixSummary.t1Count}× T1
                    </span>
                  )}
                  {parsedItem.affixSummary.t2Count > 0 && (
                    <span className="rounded-md border border-info/35 bg-info/12 px-2 py-0.5 text-info-hi">
                      {parsedItem.affixSummary.t2Count}× T2
                    </span>
                  )}
                </div>
              )}

              {/* Decision Verdict & Craft Advisor */}
              <DecisionVerdictCard
                decisionVerdict={engine.decisionVerdict}
                craftPlan={engine.craftPlan}
                slotWeightedUpgrade={engine.slotWeightedUpgrade}
                craftDrawerOpen={engine.craftDrawerOpen}
                onToggleCraftDrawer={() => engine.setCraftDrawerOpen((v) => !v)}
                isFr={isFr}
              />

              {/* PoB2 Headless Build Delta + Local Equip */}
              {parsedItem.rarity !== 'Currency' &&
                parsedItem.rarity !== 'Gem' &&
                !engine.waystoneEval?.isWaystone && (
                  <Pob2DeltaStrip
                    parsed={parsedItem}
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

              {/* Interactive Query Filter Chips */}
              <div className="mt-2.5 flex flex-wrap gap-1.5 font-mono-num text-small">
                {parsedItem.stackSize && (
                  <span className="rounded-md border border-accent/35 bg-accent/12 px-2 py-0.5 text-accent-hi">
                    Stack: {parsedItem.stackSize.current}/{parsedItem.stackSize.max}
                  </span>
                )}
                {parsedItem.areaLevel !== undefined && (
                  <span className="rounded-md border border-accent/35 bg-accent/12 px-2 py-0.5 text-accent-hi">
                    Area {parsedItem.areaLevel}
                  </span>
                )}
                {parsedItem.unidentified && (
                  <span className="rounded-md border border-loss/40 bg-loss/14 px-2 py-0.5 text-loss-hi">
                    {isFr ? 'Non identifié' : 'Unidentified'}
                  </span>
                )}
                {parsedItem.rarity !== 'Currency' && (
                  <button
                    type="button"
                    aria-pressed={engine.useBaseType}
                    onClick={() => engine.updateFilter('base', !engine.useBaseType)}
                    className={`rounded-md border px-2 py-0.5 transition-colors ${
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
                {parsedItem.itemLevel !== undefined && (
                  <button
                    type="button"
                    aria-pressed={engine.includeIlvl}
                    onClick={() => engine.updateFilter('ilvl', !engine.includeIlvl)}
                    className={`rounded-md border px-2 py-0.5 transition-colors ${
                      engine.includeIlvl
                        ? 'border-accent/50 bg-accent/16 text-accent-hi'
                        : 'border-line text-ink-3 hover:text-ink'
                    }`}
                  >
                    iLvl {parsedItem.itemLevel}
                  </button>
                )}
                {engine.weaponArchetype !== 'none' && (
                  <span
                    className={`rounded-md border px-2 py-0.5 capitalize ${
                      engine.weaponArchetype === 'caster'
                        ? 'border-boss/40 bg-boss/12 text-boss-hi'
                        : 'border-warn/40 bg-warn/12 text-warn-hi'
                    }`}
                  >
                    {engine.weaponArchetype}
                  </span>
                )}
                {parsedItem.offense.totalDps !== undefined && (
                  <button
                    type="button"
                    aria-pressed={engine.includeDps}
                    onClick={() => engine.updateFilter('dps', !engine.includeDps)}
                    className={`rounded-md border px-2 py-0.5 transition-colors ${
                      engine.includeDps
                        ? 'border-warn/50 bg-warn/16 text-warn-hi'
                        : 'border-line text-ink-3 hover:text-ink'
                    }`}
                  >
                    DPS {parsedItem.offense.q20TotalDps ?? parsedItem.offense.totalDps}
                    {parsedItem.offense.q20TotalDps ? ' Q20' : ''}
                  </button>
                )}
                {(parsedItem.offense.q20PhysicalDps ?? parsedItem.offense.physicalDps ?? 0) > 50 && (
                  <button
                    type="button"
                    aria-pressed={engine.includePdps}
                    onClick={() => engine.updateFilter('pdps', !engine.includePdps)}
                    title={`pDPS (${Math.round((engine.dpsPlan?.physicalShare ?? 0) * 100)}%)`}
                    className={`rounded-md border px-2 py-0.5 transition-colors ${
                      engine.includePdps
                        ? 'border-warn/50 bg-warn/16 text-warn-hi'
                        : 'border-line text-ink-3 hover:text-ink'
                    }`}
                  >
                    pDPS {parsedItem.offense.q20PhysicalDps ?? parsedItem.offense.physicalDps}
                    {parsedItem.offense.q20PhysicalDps ? ' Q20' : ''}
                  </button>
                )}
                {parsedItem.offense.elementalDps !== undefined &&
                  parsedItem.offense.elementalDps > 50 && (
                    <button
                      type="button"
                      aria-pressed={engine.includeEdps}
                      onClick={() => engine.updateFilter('edps', !engine.includeEdps)}
                      className={`rounded-md border px-2 py-0.5 transition-colors ${
                        engine.includeEdps
                          ? 'border-info/50 bg-info/16 text-info-hi'
                          : 'border-line text-ink-3 hover:text-ink'
                      }`}
                    >
                      eDPS {parsedItem.offense.elementalDps}
                    </button>
                  )}
                {(parsedItem.defenses.energyShield ||
                  parsedItem.defenses.evasion ||
                  parsedItem.defenses.armour) && (
                  <button
                    type="button"
                    aria-pressed={engine.includeDef}
                    onClick={() => engine.updateFilter('def', !engine.includeDef)}
                    className={`rounded-md border px-2 py-0.5 transition-colors ${
                      engine.includeDef
                        ? 'border-info/50 bg-info/16 text-info-hi'
                        : 'border-line text-ink-3 hover:text-ink'
                    }`}
                  >
                    {parsedItem.defenses.energyShield
                      ? `ES ${parsedItem.defenses.q20EnergyShield ?? parsedItem.defenses.energyShield}`
                      : parsedItem.defenses.evasion
                        ? `EV ${parsedItem.defenses.q20Evasion ?? parsedItem.defenses.evasion}`
                        : `AR ${parsedItem.defenses.q20Armour ?? parsedItem.defenses.armour}`}
                    {(parsedItem.defenses.q20EnergyShield ||
                      parsedItem.defenses.q20Evasion ||
                      parsedItem.defenses.q20Armour) &&
                      ' Q20'}
                  </button>
                )}
                {parsedItem.spirit !== undefined && (
                  <button
                    type="button"
                    aria-pressed={engine.includeSpirit}
                    onClick={() => engine.updateFilter('spirit', !engine.includeSpirit)}
                    className={`rounded-md border px-2 py-0.5 transition-colors ${
                      engine.includeSpirit
                        ? 'border-warn/45 bg-warn/15 text-warn-hi'
                        : 'border-line text-ink-3 hover:text-ink'
                    }`}
                  >
                    Spirit {parsedItem.spirit}
                  </button>
                )}
                {parsedItem.sockets !== undefined && parsedItem.sockets > 0 && (
                  <button
                    type="button"
                    aria-pressed={engine.includeSockets}
                    onClick={() => engine.updateFilter('socks', !engine.includeSockets)}
                    className={`rounded-md border px-2 py-0.5 transition-colors ${
                      engine.includeSockets
                        ? 'border-accent/50 bg-accent/16 text-accent-hi'
                        : 'border-line text-ink-3 hover:text-ink'
                    }`}
                  >
                    {parsedItem.sockets}S
                  </button>
                )}
                {parsedItem.rarity !== 'Currency' && (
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
                    className={`rounded-md border px-2 py-0.5 transition-colors ${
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

              {/* Mod Filter Matrix */}
              <ModFilterMatrix
                modFilters={engine.modFilters}
                exactRollMode={engine.exactRollMode}
                statsCount={engine.statsCount}
                hasPob2Weights={engine.hasPob2Weights}
                isFr={isFr}
                compact={false}
                maxHeightClass="max-h-[300px]"
                onUpdateMods={engine.handleUpdateMods}
                onAutoSelect={engine.handleAutoSelectMods}
                onToggleExactMode={engine.handleToggleExactMode}
              />
            </div>
          )}
        </div>

        {/* Right Column (7/12): Waystone Radar, Instant Alva, Trade2 Query & Live Results */}
        <div className="flex flex-col space-y-3.5 lg:col-span-7">
          {engine.waystoneEval?.isWaystone && (
            <WaystoneRadarCard
              waystoneEval={engine.waystoneEval}
              waystoneProfile={engine.waystoneProfile}
              onChangeProfile={engine.setWaystoneProfile}
              sourceTag="main"
              isFr={isFr}
              rounded
            />
          )}

          {engine.alvaMatch && (
            <div className="rounded-lg border border-accent/30 bg-surface p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-lead font-semibold text-accent-hi">
                  <Coins className="h-4 w-4 text-accent" />
                  Alva Live ·{' '}
                  {getLocalizedItemName(resolveCatalogItem(engine.alvaMatch.item.itemId), locale)}
                </span>
                <PriceCheckMiniSpark pts={engine.alvaMatch.item.sparkline} />
              </div>
              <div className="mt-3 grid grid-cols-3 gap-2.5 font-mono-num">
                <div className="rounded-md border border-line bg-inset px-3 py-2">
                  <div className="font-sans text-small text-ink-3">
                    {isFr ? 'Prix unitaire' : 'Unit price'}
                  </div>
                  <div className="text-title font-semibold text-ink">
                    {formatPrice(engine.alvaMatch.item.priceInDivine)} Div
                  </div>
                  <div className="text-small text-ink-3">
                    {formatPrice(engine.alvaMatch.item.priceInExalted)} Ex
                  </div>
                </div>
                <div className="rounded-md border border-accent/35 bg-inset px-3 py-2">
                  <div className="font-sans text-small text-accent">
                    Stack ×{engine.alvaMatch.stackCount}
                  </div>
                  <div className="text-title font-semibold text-accent-hi">
                    {formatPrice(engine.alvaMatch.stackValueDivine)} Div
                  </div>
                  <div className="text-small text-ink-3">
                    {formatPrice(engine.alvaMatch.stackValueExalted)} Ex
                  </div>
                </div>
                <div className="rounded-md border border-line bg-inset px-3 py-2">
                  <div className="font-sans text-small text-ink-3">Vol 24h</div>
                  <div className="text-title font-semibold text-ink">
                    {formatNumber(engine.alvaMatch.item.volume24hDivine)} Div
                  </div>
                  <div
                    className={`text-small ${
                      (engine.alvaMatch.item.change24hPct ?? 0) >= 0 ? 'text-gain-hi' : 'text-loss-hi'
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

          {/* Trade2 Search Panel */}
          <div className="flex min-h-[320px] flex-1 flex-col overflow-hidden rounded-lg border border-line bg-surface">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-bar px-3.5 py-2.5">
              <div className="flex items-center gap-2">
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
                      className={`rounded-[5px] px-2.5 py-1 text-body font-medium transition-colors ${
                        engine.listingMode === mode
                          ? 'bg-raised text-ink'
                          : 'text-ink-3 hover:text-ink'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {engine.tradeResult && engine.tradeResult.elapsedMs !== undefined && !engine.tradeLoading && (
                  <span className="rounded border border-line bg-inset px-2 py-0.5 font-mono-num text-small text-ink-3">
                    {engine.tradeResult.cached ? 'Cache <1ms' : formatLatency(engine.tradeResult.elapsedMs)}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                {(engine.tradeResult?.tradeUrl || engine.tradeProgress?.tradeUrl) && (
                  <button
                    type="button"
                    onClick={() =>
                      void openPoeUrl(
                        (engine.tradeResult?.tradeUrl || engine.tradeProgress?.tradeUrl)!
                      ).catch(() => {})
                    }
                    className="nx-btn flex h-7.5 items-center gap-1.5 px-2.5 text-body"
                  >
                    <ExternalLink className="h-3 w-3" />
                    Trade2
                  </button>
                )}
                <button
                  type="button"
                  disabled={!parsedItem || engine.tradeLoading}
                  onClick={() => void engine.handleTrade2Search(true)}
                  className="nx-btn-primary flex h-7.5 items-center gap-1.5 px-3 text-body disabled:opacity-45"
                >
                  {engine.tradeLoading ? (
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Search className="h-3.5 w-3.5" />
                  )}
                  {isFr ? 'Rechercher Trade2' : 'Search Trade2'}
                </button>
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto bg-inset">
              {!parsedItem ? (
                <div className="flex h-full min-h-[260px] flex-col items-center justify-center gap-2 p-6 text-center text-ink-3">
                  <Search className="h-6 w-6 text-accent/70" />
                  <p className="text-lead font-medium text-ink-2">
                    {isFr
                      ? `Copie un objet dans PoE2 (Ctrl+C ou ${priceCheckHotkey}) ou charge un exemple.`
                      : `Copy an item in PoE2 (Ctrl+C or ${priceCheckHotkey}) or load a sample item.`}
                  </p>
                  <p className="text-body">
                    {isFr
                      ? 'Inclut le verdict 1s, le delta PoB2 headless, le Craft Advisor Alva et la recherche Trade2.'
                      : 'Includes 1s Decision Verdict, live PoB2 delta, Alva Craft Advisor, and live Trade2 search.'}
                  </p>
                </div>
              ) : !engine.tradeLoading && !engine.tradeResult && !engine.tradeError ? (
                <div className="flex h-full min-h-[220px] flex-col items-center justify-center gap-3 p-6 text-center">
                  <p className="text-lead text-ink-3">
                    {isFr
                      ? 'Ajuste les filtres de mods à gauche puis clique sur « Rechercher Trade2 ».'
                      : 'Tune mod filters on the left, then click "Search Trade2" for live listings.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => void engine.handleTrade2Search(false)}
                    className="nx-btn-primary flex h-8 items-center gap-1.5 px-4 text-lead"
                  >
                    <Search className="h-3.5 w-3.5" />
                    {isFr ? 'Lancer la recherche Trade2' : 'Run Trade2 Price Check'}
                  </button>
                </div>
              ) : (
                <Trade2ResultsList
                  tradeResult={engine.tradeResult}
                  analytics={engine.tradeAnalytics}
                  pob2Slot={engine.activePob2Slot}
                  loading={engine.tradeLoading}
                  progress={engine.tradeProgress}
                  error={engine.tradeError}
                  copiedListingId={engine.copiedListingId}
                  locale={locale}
                  onRetry={() => void engine.handleTrade2Search(true)}
                  onCopyWhisper={engine.handleCopyWhisper}
                />
              )}
            </div>
          </div>
        </div>
      </div>

      <ItemCompareModal
        open={compareOpen}
        onClose={() => setCompareOpen(false)}
        initialItemA={compareInitA}
        initialItemB={compareInitB}
        history={engine.history}
        statIndex={engine.statIndex}
        pob2ActiveBuild={engine.pob2ActiveBuild}
        pob2Weights={engine.effectivePob2Weights}
        isFr={isFr}
        onLoadIntoPriceCheck={(raw) =>
          engine.loadItemText(raw, { recordHistory: false, triggerAutoQuery: false })
        }
      />
    </div>
  );
};
