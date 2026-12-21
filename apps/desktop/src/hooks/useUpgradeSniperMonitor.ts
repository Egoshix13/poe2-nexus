import { useEffect, useRef } from 'react';
import {
  buildWeightedSlotUpgradeQuery,
  compareClipboardItemDeterministic,
  computeSniperGainPerDivine,
  enrichPob2Comparison,
  mergeEffectiveBuildWeights,
  parsePoe2ClipboardItem,
  synthesizePob2ItemTextFromTrade2Listing,
  type AlvaOverviewPayload,
  type Locale,
  type Pob2BuildDetail,
  type Pob2BuildStatWeights,
  type Pob2StatSnapshot,
  type Pob2WeightFocus,
} from '@poe2-nexus/shared';
import {
  compareItemWithPob2,
  compareItemsBatchWithPob2,
  detectPob2Info,
  getActivePob2Build,
  getPoe2GameStatus,
  isTauriRuntime,
  pushAlertNotification,
  queryTrade2PriceCheck,
  subscribeTauriEvent,
  type Poe2GameStatusPayload,
} from '../lib/bridge';
import {
  incrementSniperUnreadCount,
  loadSniperPins,
  saveSniperPins,
  subscribeSniperPins,
  type SniperScoredCandidate,
  type UpgradeSniperPin,
} from '../lib/sniperStore';

// Module-level scan lock shared between background auto-monitor and Pob2AuditPanel manual Scan button
let activeSniperScanPromise: Promise<void> | null = null;
let activeScanningPinId: string | null = null;
const SCAN_STATE_EVENT = 'nexus:sniper-scan-state-changed';

export function getActiveScanningPinId(): string | null {
  return activeScanningPinId;
}

export function subscribeSniperScanState(handler: (pinId: string | null) => void): () => void {
  const onEv = (e: Event) => {
    handler((e as CustomEvent<string | null>).detail ?? null);
  };
  window.addEventListener(SCAN_STATE_EVENT, onEv);
  return () => window.removeEventListener(SCAN_STATE_EVENT, onEv);
}

function setScanningPinState(pinId: string | null) {
  activeScanningPinId = pinId;
  try {
    window.dispatchEvent(new CustomEvent(SCAN_STATE_EVENT, { detail: pinId }));
  } catch {
    // ignore
  }
}

export interface RunSniperScanOptions {
  pin: UpgradeSniperPin;
  isManual: boolean;
  activeBuild: Pob2BuildDetail;
  effectiveStats: Pob2StatSnapshot;
  effectiveWeights: Pob2BuildStatWeights;
  canRunPob2: boolean;
  alvaOverview: AlvaOverviewPayload | null;
  leagueOverride?: string;
  budgetOverride?: number;
  focusOverride?: Pob2WeightFocus;
  locale: Locale;
  toastsEnabled: boolean;
}

export interface RunSniperScanResult {
  ok: boolean;
  error?: string;
  freshUpgradeCount: number;
}

/**
 * Scores the top 3 GGG Trade2 weighted-sum listings for a pinned slot using
 * `compare_items_batch_with_pob2` (1 warm PoB2 daemon call) with automatic fallback
 * to sequential `compareItemWithPob2` and deterministic comparison.
 */
export async function runSniperScanForPin(
  opts: RunSniperScanOptions
): Promise<RunSniperScanResult> {
  if (activeSniperScanPromise) {
    return { ok: false, freshUpgradeCount: 0 };
  }

  let result: RunSniperScanResult = { ok: true, freshUpgradeCount: 0 };

  const task = (async () => {
    const {
      pin,
      isManual,
      activeBuild,
      effectiveStats,
      effectiveWeights,
      canRunPob2,
      alvaOverview,
      locale,
      toastsEnabled,
    } = opts;
    const isFr = locale === 'fr';
    const scanLeague = isManual && opts.leagueOverride ? opts.leagueOverride : pin.league;
    const scanBudget = isManual && opts.budgetOverride ? opts.budgetOverride : pin.budgetDivine;
    const scanFocus = isManual && opts.focusOverride ? opts.focusOverride : pin.focus;
    const effectiveItems = activeBuild.items ?? [];

    setScanningPinState(pin.id);
    try {
      const weighted = buildWeightedSlotUpgradeQuery(
        {
          slot: pin.slot,
          trade2Category: pin.trade2Category,
          baseType: pin.baseType,
        },
        effectiveStats,
        activeBuild.level,
        scanLeague,
        scanBudget,
        effectiveWeights,
        scanFocus,
        'en',
        effectiveItems
      );

      const res = await queryTrade2PriceCheck(scanLeague, weighted.tradeQuery, {
        reqId: `sniper-${pin.id}-${Date.now()}`,
        forceRefresh: isManual,
        searchLocale: 'en',
      });

      if (res.superseded) return;
      if (res.fetchError) {
        result = { ok: false, error: res.fetchError, freshUpgradeCount: 0 };
        return;
      }

      const rates = alvaOverview?.coreRates ?? {
        exaltedPerDivine: 220,
        chaosPerDivine: 24,
        exaltedPerChaos: 9.2,
      };
      const exPerDiv =
        rates.exaltedPerDivine > 0 && Number.isFinite(rates.exaltedPerDivine)
          ? rates.exaltedPerDivine
          : 220;
      const chPerDiv =
        rates.chaosPerDivine > 0 && Number.isFinite(rates.chaosPerDivine)
          ? rates.chaosPerDivine
          : 24;
      const listingToDivine = (amount: number, currency: string): number => {
        const cur = currency.trim().toLowerCase();
        if (cur === 'divine' || cur === 'div') return amount;
        if (cur === 'chaos' || cur === 'c') return amount / chPerDiv;
        if (cur === 'mirror' || cur === 'mir') return amount * 1000;
        return amount / exPerDiv;
      };

      const candidatesToEval = res.listings.filter((l) => Boolean(l.baseType)).slice(0, 3);
      const synthByListing = new Map<string, string>();
      for (const listing of candidatesToEval) {
        const synth = synthesizePob2ItemTextFromTrade2Listing(listing, pin.trade2Category);
        if (synth) synthByListing.set(listing.id, synth);
      }

      // Prefer 1 single batch IPC call to warm PoB2 daemon; fall back to sequential ONLY if batch IPC itself fails
      const batchMap = new Map<string, Record<string, unknown> | null>();
      let batchCallSucceeded = false;
      if (canRunPob2 && synthByListing.size > 0) {
        const batchReq = Array.from(synthByListing.entries()).map(([id, itemText]) => ({
          id,
          itemText,
          slotHint: pin.slot,
        }));
        try {
          const batchRes = await compareItemsBatchWithPob2(batchReq);
          batchCallSucceeded = true;
          for (const item of batchRes) {
            batchMap.set(item.id, item.ok && item.result ? item.result : null);
          }
        } catch {
          // Graceful fallback to sequential compareItemWithPob2 below
        }
      }

      const scored: SniperScoredCandidate[] = [];
      for (const listing of candidatesToEval) {
        const synth = synthByListing.get(listing.id);
        if (!synth) continue;

        let cmp = null;
        if (canRunPob2) {
          const rawCmp = batchCallSucceeded
            ? (batchMap.get(listing.id) ?? null)
            : await compareItemWithPob2(synth).catch(() => null);
          if (rawCmp) {
            const enr = enrichPob2Comparison(rawCmp);
            if (enr.ok && enr.slots.length > 0) cmp = enr;
          }
        }
        if (!cmp) {
          const parsedSynth = parsePoe2ClipboardItem(synth);
          if (parsedSynth) {
            const withCategory = parsedSynth.tradeCategory
              ? parsedSynth
              : { ...parsedSynth, tradeCategory: pin.trade2Category };
            cmp = compareClipboardItemDeterministic(withCategory, effectiveItems);
          }
        }
        if (!cmp || cmp.slots.length === 0) continue;

        const slotMatch = cmp.slots.find((s) => s.slot === pin.slot) ?? cmp.slots[0];
        const priceDiv = listingToDivine(listing.amount, listing.currency);
        scored.push({
          id: listing.id,
          itemName: listing.itemName,
          baseType: listing.baseType || '',
          priceAmount: listing.amount,
          priceCurrency: listing.currency,
          priceDivine: Number(priceDiv.toFixed(2)),
          account: listing.account,
          sellerStatus: listing.sellerStatus,
          isInstantBuyout: listing.isInstantBuyout,
          whisper: listing.whisper,
          indexedAt: listing.indexedAt,
          dpsDeltaPct: slotMatch.dpsDeltaPct,
          ehpDeltaPct: slotMatch.ehpDeltaPct,
          lifeDelta: slotMatch.lifeDelta,
          esDelta: slotMatch.esDelta,
          score: slotMatch.score,
          gainPerDiv: computeSniperGainPerDivine(slotMatch.score, priceDiv),
          verdict: slotMatch.verdict,
          source: cmp.source,
        });
      }

      const latestPins = loadSniperPins();
      const livePin = latestPins.find((p) => p.id === pin.id);
      if (!livePin) return;

      scored.sort((a, b) => b.score - a.score);
      const prevSeen = new Set(livePin.seenListingIds);
      const freshUpgrades = scored.filter(
        (c) => !prevSeen.has(c.id) && c.verdict === 'upgrade' && c.score >= 4.0
      );
      const nextSeen = Array.from(
        new Set([...livePin.seenListingIds, ...scored.map((c) => c.id)])
      ).slice(-60);

      saveSniperPins(
        latestPins.map((p) =>
          p.id === pin.id
            ? {
                ...p,
                league: scanLeague,
                budgetDivine: scanBudget,
                focus: scanFocus,
                lastScannedAt: new Date().toISOString(),
                lastTotalMatches: res.total,
                tradeUrl: res.tradeUrl || weighted.tradeSearchUrl,
                seenListingIds: nextSeen,
                candidates: scored,
              }
            : p
        )
      );

      if (freshUpgrades.length > 0) {
        incrementSniperUnreadCount(freshUpgrades.length);
        const top = freshUpgrades[0];
        const deltaTxt = [
          Math.abs(top.dpsDeltaPct) >= 0.1
            ? `${top.dpsDeltaPct > 0 ? '+' : ''}${top.dpsDeltaPct}% DPS`
            : '',
          Math.abs(top.ehpDeltaPct) >= 0.1
            ? `${top.ehpDeltaPct > 0 ? '+' : ''}${top.ehpDeltaPct}% EHP`
            : '',
        ]
          .filter(Boolean)
          .join(' · ');

        void pushAlertNotification(
          {
            id: `sniper:${pin.slot}:${top.id}`,
            kind: 'price_alert',
            severity: 'profit',
            title: isFr ? `SNIPER UPGRADE — ${pin.slot}` : `UPGRADE SNIPER — ${pin.slot}`,
            message: `${top.itemName} (${top.priceAmount} ${top.priceCurrency}) · ${
              deltaTxt || `+${top.score} pts`
            }`,
            league: scanLeague,
            timestamp: new Date().toISOString(),
          },
          toastsEnabled
        ).catch(() => {});
      }

      result = { ok: true, freshUpgradeCount: freshUpgrades.length };
    } catch (err) {
      result = { ok: false, error: String(err), freshUpgradeCount: 0 };
    } finally {
      activeSniperScanPromise = null;
      setScanningPinState(null);
    }
  })();

  activeSniperScanPromise = task;
  await task;
  return result;
}

interface UseUpgradeSniperMonitorArgs {
  enabled: boolean;
  alvaOverview: AlvaOverviewPayload | null;
  locale: Locale;
  toastsEnabled: boolean;
}

/**
 * Always-on conservative 5-minute Upgrade Sniper monitor mounted in main App.tsx
 * so Auto-5m sniper pins keep watching even when the user switches away from PoB2 Audit.
 * Pauses automatically when hidden or when PoE2 is closed.
 */
export function useUpgradeSniperMonitor({
  enabled,
  alvaOverview,
  locale,
  toastsEnabled,
}: UseUpgradeSniperMonitorArgs): void {
  const alvaRef = useRef(alvaOverview);
  alvaRef.current = alvaOverview;
  const localeRef = useRef(locale);
  localeRef.current = locale;
  const toastsRef = useRef(toastsEnabled);
  toastsRef.current = toastsEnabled;
  const gameRunningRef = useRef(false);
  const lastGameSeqRef = useRef(-1);
  const hasAutoPinsRef = useRef(loadSniperPins().some((p) => p.autoScanEnabled));

  useEffect(() => {
    if (!enabled || !isTauriRuntime()) return;
    let disposed = false;
    const unsubs: (() => void)[] = [];

    const unsubPins = subscribeSniperPins((pins) => {
      hasAutoPinsRef.current = pins.some((p) => p.autoScanEnabled);
    });
    unsubs.push(unsubPins);

    const applyGameStatus = (running: boolean, seq: number, fromEvent: boolean) => {
      if (seq > 0) {
        if (seq < lastGameSeqRef.current) return;
        if (seq === lastGameSeqRef.current && !fromEvent) return;
        lastGameSeqRef.current = seq;
      }
      gameRunningRef.current = running;
    };

    void (async () => {
      try {
        const fn = await subscribeTauriEvent<Poe2GameStatusPayload>(
          'nexus://poe2-game-status',
          (payload) => {
            if (!disposed && payload && typeof payload.running === 'boolean') {
              const seq = typeof payload.seq === 'number' && Number.isFinite(payload.seq) ? payload.seq : 0;
              applyGameStatus(payload.running, seq, true);
            }
          }
        );
        if (disposed) {
          fn();
          return;
        }
        unsubs.push(fn);
      } catch {
        // ignore
      }

      try {
        const st = await getPoe2GameStatus();
        if (!disposed) {
          const seq = typeof st.seq === 'number' && Number.isFinite(st.seq) ? st.seq : 0;
          applyGameStatus(st.running, seq, false);
        }
      } catch {
        // keep conservative false
      }
    })();

    const parseTs = (iso?: string) => {
      const n = iso ? Date.parse(iso) : 0;
      return Number.isFinite(n) ? n : 0;
    };

    const id = window.setInterval(() => {
      if (disposed || document.hidden || !gameRunningRef.current || !hasAutoPinsRef.current) {
        return;
      }
      if (activeSniperScanPromise) return;

      void (async () => {
        try {
          const [activeRes, infoRes] = await Promise.all([
            getActivePob2Build().catch(() => null),
            detectPob2Info().catch(() => null),
          ]);
          if (disposed || !activeRes?.build) return;
          const curBuild = activeRes.build;
          const due = loadSniperPins()
            .filter((p) => p.autoScanEnabled && (!p.buildPath || p.buildPath === curBuild.path))
            .sort((a, b) => parseTs(a.lastScannedAt) - parseTs(b.lastScannedAt))[0];
          if (!due) return;

          const effectiveStats = curBuild.stats ?? {};
          const effectiveWeights = mergeEffectiveBuildWeights(
            activeRes.statWeights ?? null,
            effectiveStats,
            curBuild.items ?? []
          );
          await runSniperScanForPin({
            pin: due,
            isManual: false,
            activeBuild: curBuild,
            effectiveStats,
            effectiveWeights,
            canRunPob2: Boolean(infoRes?.installed && infoRes?.hasLua51),
            alvaOverview: alvaRef.current,
            locale: localeRef.current,
            toastsEnabled: toastsRef.current,
          });
        } catch {
          // Non-fatal background sniper error
        }
      })();
    }, 5 * 60 * 1000);

    return () => {
      disposed = true;
      window.clearInterval(id);
      for (const fn of unsubs) fn();
    };
  }, [enabled]);
}
