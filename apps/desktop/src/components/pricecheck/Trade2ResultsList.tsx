import React, { useMemo } from 'react';
import type {
  Locale,
  Pob2SlotComparison,
  Trade2PriceAnalysis,
  Trade2PriceCheckResult,
  Trade2SearchProgressEvent,
} from '@poe2-nexus/shared';
import { AlertTriangle, Check, Clock, Copy, RefreshCw, Zap } from 'lucide-react';
import { openPoeUrl } from '../../lib/bridge';
import { formatRelativeTime } from '../../lib/format';
import { formatFallbackNotice, formatLatency } from './priceCheckUtils';

interface Trade2ResultsListProps {
  tradeResult: Trade2PriceCheckResult | null;
  analytics: Trade2PriceAnalysis | null;
  pob2Slot?: Pob2SlotComparison | null;
  loading: boolean;
  progress: Trade2SearchProgressEvent | null;
  error: string | null;
  copiedListingId: string | null;
  locale: Locale;
  onRetry: () => void;
  onCopyWhisper: (listingId: string, text: string) => void;
}

export const Trade2ResultsList: React.FC<Trade2ResultsListProps> = React.memo(
  ({
    tradeResult,
    analytics,
    pob2Slot,
    loading,
    progress,
    error,
    copiedListingId,
    locale,
    onRetry,
    onCopyWhisper,
  }) => {
    const isFr = locale === 'fr';
    const isRateLimitError = Boolean(error && /429|rate.?limit|cooldown|limite/i.test(error));
    const isGatewayError = Boolean(
      error && /HTTP 50[0234]|HTTP 52[0-6]|overloaded|Bad Gateway/i.test(error)
    );

    const maxHistCount = useMemo(
      () => Math.max(1, ...(analytics?.histogram.map((b) => b.count) || [1])),
      [analytics]
    );

    const displayMedian = analytics?.fairMedianVal ?? analytics?.medianVal;
    const displayQ25 = analytics?.fairQ25Val ?? analytics?.q25Val;
    const displayQ75 = analytics?.fairQ75Val ?? analytics?.q75Val;
    const excludedCount = analytics?.fixerExcludedCount ?? 0;

    return (
      <>
        {/* Error Banner */}
        {error && (
          <div className="border-b border-loss/35 bg-loss/10 px-3 py-2 text-body text-loss-hi">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 space-y-0.5">
                {isRateLimitError ? (
                  <>
                    <div className="font-semibold text-warn-hi">
                      {isFr
                        ? 'Limite de requêtes GGG Trade2 atteinte'
                        : 'GGG Trade2 rate limit active'}
                    </div>
                    <div className="font-mono-num text-small text-ink-2">{error}</div>
                  </>
                ) : isGatewayError ? (
                  <>
                    <div className="font-semibold text-warn-hi">
                      {isFr
                        ? 'Serveurs Trade2 de GGG saturés (502/503)'
                        : 'GGG Trade2 servers temporarily overloaded'}
                    </div>
                    <div className="text-small text-ink-2">
                      {isFr
                        ? 'Surcharge temporaire côté Grinding Gear Games.'
                        : 'Temporary gateway spike on Grinding Gear Games.'}
                    </div>
                  </>
                ) : (
                  <div className="font-mono-num text-small">{error}</div>
                )}
              </div>
              <button
                type="button"
                disabled={loading}
                onClick={onRetry}
                className="nx-btn shrink-0 px-2.5 py-1 text-small"
              >
                {isFr ? 'Réessayer' : 'Retry'}
              </button>
            </div>
          </div>
        )}

        {/* Progressive Streaming / Auto-Queue Banner */}
        {loading && (
          <div className="border-b border-line bg-bar px-3 py-2">
            <div className="flex items-center justify-between gap-2 text-body">
              <span className="flex items-center gap-1.5 text-ink">
                {progress?.stage === 'queued' ? (
                  <Clock className="h-3.5 w-3.5 text-warn" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5 animate-spin text-accent" />
                )}
                {progress?.stage === 'queued'
                  ? isFr
                    ? `File Trade2 (${progress.queuePolicy === 'fetch' ? 'détails' : 'recherche'}) · envoi dans ${progress.waitSecs ?? 1}s…`
                    : `Trade2 queue (${progress.queuePolicy ?? 'search'}) · sending in ${progress.waitSecs ?? 1}s…`
                  : progress?.stage === 'retrying'
                    ? isFr
                      ? `Serveur GGG chargé (HTTP ${progress.retryingStatus ?? 502}) · tentative ${progress.retryingAttempt ?? 1}/${progress.retryingMax ?? 2}…`
                      : `GGG Trade2 busy (HTTP ${progress.retryingStatus ?? 502}) · retry ${progress.retryingAttempt ?? 1}/${progress.retryingMax ?? 2}…`
                    : progress && progress.total !== undefined
                      ? isFr
                        ? `${progress.total} annonces (${formatLatency(progress.searchMs)}) · chargement du top 10…`
                        : `${progress.total} matches (${formatLatency(progress.searchMs)}) · fetching top 10…`
                      : isFr
                        ? 'Recherche sur GGG Trade2…'
                        : 'Querying GGG Trade2…'}
              </span>
              {progress && (
                <span
                  className={`font-mono-num text-small ${
                    progress.stage === 'queued' || progress.stage === 'retrying'
                      ? 'text-warn-hi'
                      : 'text-gain-hi'
                  }`}
                >
                  {progress.stage === 'queued'
                    ? 'Queue'
                    : progress.stage === 'retrying'
                      ? 'Retry'
                      : 'Live'}
                </span>
              )}
            </div>
            {!tradeResult && (
              <div className="mt-2 space-y-1.5">
                {[0, 1, 2, 3].map((row) => (
                  <div
                    key={row}
                    className="flex h-6 items-center justify-between rounded-md bg-veil px-2.5 animate-pulse"
                  >
                    <div className="h-2 w-16 rounded bg-veil-strong" />
                    <div className="h-2 w-24 rounded bg-veil" />
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Fallback Notice */}
        {tradeResult?.fallbackNote && !loading && (
          <div className="border-b border-warn/25 bg-warn/10 px-3 py-1.5 text-small text-warn-hi">
            {formatFallbackNotice(tradeResult, isFr)}
          </div>
        )}

        {/* Fair Price Band + 6-Bar Histogram */}
        {analytics && (
          <div className="flex items-center justify-between gap-3 border-b border-line bg-surface px-3 py-2.5">
            <div>
              <div className="text-small text-ink-3">
                {excludedCount > 0
                  ? isFr
                    ? `Prix juste (hors ${excludedCount} fixer${excludedCount > 1 ? 's' : ''})`
                    : `Fair price (${excludedCount} fixer${excludedCount > 1 ? 's' : ''} excluded)`
                  : isFr
                    ? 'Prix juste (médiane Alva)'
                    : 'Fair price (Alva median)'}{' '}
                · <span className="font-mono-num">{tradeResult?.total ?? 0}</span>
              </div>
              <div className="mt-0.5 flex items-baseline gap-2 font-mono-num">
                <span className="text-heading font-semibold text-ink">
                  {displayMedian} {analytics.displayCurrency === 'divine' ? 'Div' : 'Ex'}
                </span>
                <span className="text-small text-ink-3">
                  [{displayQ25} – {displayQ75}]
                </span>
              </div>
              {analytics.fixerCount > 0 && (
                <div
                  title={
                    isFr
                      ? 'Des annonces anormalement basses ont été détectées — fiez-vous à la médiane ajustée plutôt qu’au 1er prix.'
                      : 'Unusually low outlier prices detected — trust the fair median rather than the cheapest listing.'
                  }
                  className="mt-1 flex items-center gap-1 text-small text-loss-hi"
                >
                  <AlertTriangle className="h-3 w-3 shrink-0" />
                  {isFr
                    ? `${analytics.fixerCount} price-fixer suspect(s)`
                    : `${analytics.fixerCount} suspected price-fixer(s)`}
                </div>
              )}
            </div>

            <div className="flex h-10 items-end gap-1.5">
              {analytics.histogram.map((b, i) => (
                <div key={i} className="flex flex-col items-center gap-0.5">
                  <div
                    style={{
                      height: `${Math.max(4, Math.round((b.count / maxHistCount) * 26))}px`,
                    }}
                    title={`${b.count} listings (~${b.label} ${analytics.displayCurrency === 'divine' ? 'Div' : 'Ex'})`}
                    className="w-4 rounded-t-[2px] bg-accent/75"
                  />
                  <span className="font-mono-num text-micro text-ink-3">{b.label}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Live Trade2 Listings */}
        {tradeResult && (
          <div className="divide-y divide-line font-mono-num text-body">
            {tradeResult.listings.length === 0 ? (
              tradeResult.fetchError && tradeResult.total > 0 ? (
                <div className="space-y-2 p-3.5 text-center font-sans">
                  <div className="text-body font-medium text-warn-hi">
                    {isFr
                      ? `${tradeResult.total} annonces trouvées, mais /fetch GGG est indisponible (${tradeResult.fetchError})`
                      : `${tradeResult.total} matches found, but GGG /fetch failed (${tradeResult.fetchError})`}
                  </div>
                  <div className="flex items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={onRetry}
                      className="nx-btn-primary px-2.5 py-1 text-small"
                    >
                      {isFr ? 'Réessayer' : 'Retry'}
                    </button>
                    {tradeResult.tradeUrl && (
                      <button
                        type="button"
                        onClick={() => void openPoeUrl(tradeResult.tradeUrl).catch(() => {})}
                        className="nx-btn px-2.5 py-1 text-small"
                      >
                        {isFr ? 'Ouvrir sur Trade2' : 'Open on Trade2'}
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="p-4 text-center font-sans text-body text-ink-3">
                  {isFr
                    ? 'Aucune annonce trouvée — essayez de décocher un mod ou de passer sur « Toute base ».'
                    : 'No listings found — uncheck a mod or switch to "Any Base".'}
                </div>
              )
            ) : (
              (analytics?.enrichedListings || tradeResult.listings).map((l) => (
                <button
                  key={l.id}
                  type="button"
                  onClick={() => onCopyWhisper(l.id, l.whisper || `@${l.account} `)}
                  title={
                    l.whisper
                      ? isFr
                        ? 'Cliquer pour copier le message de trade officiel'
                        : 'Click to copy official Trade2 whisper'
                      : `Click to copy @${l.account}`
                  }
                  className={`flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left transition-colors ${
                    l.suspectedFixer
                      ? 'bg-loss/[0.08] opacity-70 hover:bg-loss/[0.13]'
                      : 'hover:bg-veil'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-1.5">
                    {l.isInstantBuyout ? (
                      <Zap
                        className="h-3 w-3 shrink-0 text-gain"
                        aria-label="Instant Buyout"
                      />
                    ) : (
                      <span
                        className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                          l.sellerStatus === 'offline'
                            ? 'bg-ink-3'
                            : l.sellerStatus === 'afk'
                              ? 'bg-warn'
                              : 'bg-gain'
                        }`}
                      />
                    )}
                    <span className="font-semibold text-ink">
                      {l.amount} {l.currency}
                    </span>
                    {l.normalizedDivine !== undefined &&
                      l.currency.toLowerCase() !== 'divine' &&
                      l.normalizedDivine >= 0.25 && (
                        <span className="text-micro text-ink-3">
                          (≈{l.normalizedDivine.toFixed(2)} Div)
                        </span>
                      )}
                    {(() => {
                      if (!pob2Slot || l.normalizedDivine === undefined || l.normalizedDivine <= 0) {
                        return null;
                      }
                      const dpsGain = pob2Slot.dpsDeltaPct;
                      const ehpGain = pob2Slot.ehpDeltaPct;
                      if (dpsGain < 0.5 && ehpGain < 0.5) return null;
                      const effDiv = Math.max(0.05, l.normalizedDivine);
                      const isDps = dpsGain >= 0.5;
                      const gainPerDiv = (isDps ? dpsGain : ehpGain) / effDiv;
                      const fmtGain =
                        gainPerDiv >= 100
                          ? '99+'
                          : gainPerDiv >= 10
                            ? gainPerDiv.toFixed(0)
                            : gainPerDiv.toFixed(1);
                      const badgeCls = isDps
                        ? gainPerDiv >= 2
                          ? 'border-gain/35 bg-gain/12 text-gain-hi'
                          : 'border-accent/35 bg-accent/12 text-accent-hi'
                        : 'border-info/35 bg-info/12 text-info-hi';
                      return (
                        <span
                          title={
                            isFr
                              ? `Coût/gain PoB2 (${pob2Slot.slot}) : DPS ${dpsGain >= 0 ? '+' : ''}${dpsGain.toFixed(1)}% · eHP ${ehpGain >= 0 ? '+' : ''}${ehpGain.toFixed(1)}% pour ${l.normalizedDivine.toFixed(2)} Div`
                              : `PoB2 gain per Divine (${pob2Slot.slot}): DPS ${dpsGain >= 0 ? '+' : ''}${dpsGain.toFixed(1)}% · eHP ${ehpGain >= 0 ? '+' : ''}${ehpGain.toFixed(1)}% at ${l.normalizedDivine.toFixed(2)} Div`
                          }
                          className={`rounded border px-1 py-0.5 font-mono-num text-micro ${badgeCls}`}
                        >
                          +{fmtGain}% {isDps ? 'DPS' : 'eHP'}/Div
                        </span>
                      );
                    })()}
                    {l.suspectedFixer && (
                      <span className="rounded bg-loss/20 px-1 py-0.5 text-micro text-loss-hi">
                        Fixer?
                      </span>
                    )}
                    {l.sellerStatus === 'afk' && (
                      <span className="rounded bg-warn/18 px-1 py-0.5 text-micro text-warn-hi">
                        AFK
                      </span>
                    )}
                    {l.sellerStatus === 'offline' && (
                      <span className="rounded bg-veil-strong px-1 py-0.5 text-micro text-ink-3">
                        Offline
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2 text-small text-ink-3">
                    {copiedListingId === l.id ? (
                      <span className="flex items-center gap-0.5 font-sans font-semibold text-gain-hi">
                        <Check className="h-3 w-3" />
                        {isFr ? 'Copié' : 'Copied'}
                      </span>
                    ) : (
                      <>
                        {Boolean(l.itemLevel) && <span>i{l.itemLevel}</span>}
                        {l.corrupted && <span className="text-loss-hi">C</span>}
                        <span className="max-w-[90px] truncate text-ink-3">{l.account}</span>
                        <span className="w-11 text-right text-ink-3">
                          {l.indexedAt
                            ? formatRelativeTime(l.indexedAt, locale)
                                .replace(/^il y a /, '')
                                .replace(/ ago$/, '')
                            : '—'}
                        </span>
                        <Copy className="h-2.5 w-2.5 text-ink-3" />
                      </>
                    )}
                  </div>
                </button>
              ))
            )}
          </div>
        )}
      </>
    );
  }
);
