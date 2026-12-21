import React, { useMemo } from 'react';
import type {
  Locale,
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
          <div className="border-b border-[#d85c5c]/35 bg-[#d85c5c]/10 px-3 py-2 text-[11px] text-[#f2b3b3]">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 space-y-0.5">
                {isRateLimitError ? (
                  <>
                    <div className="font-semibold text-[#ecc280]">
                      {isFr
                        ? 'Limite de requêtes GGG Trade2 atteinte'
                        : 'GGG Trade2 rate limit active'}
                    </div>
                    <div className="font-mono-num text-[10px] text-[#b5b0a6]">{error}</div>
                  </>
                ) : isGatewayError ? (
                  <>
                    <div className="font-semibold text-[#ecc280]">
                      {isFr
                        ? 'Serveurs Trade2 de GGG saturés (502/503)'
                        : 'GGG Trade2 servers temporarily overloaded'}
                    </div>
                    <div className="text-[10.5px] text-[#b5b0a6]">
                      {isFr
                        ? 'Surcharge temporaire côté Grinding Gear Games.'
                        : 'Temporary gateway spike on Grinding Gear Games.'}
                    </div>
                  </>
                ) : (
                  <div className="font-mono-num text-[10.5px]">{error}</div>
                )}
              </div>
              <button
                type="button"
                disabled={loading}
                onClick={onRetry}
                className="nx-btn shrink-0 px-2.5 py-1 text-[10.5px]"
              >
                {isFr ? 'Réessayer' : 'Retry'}
              </button>
            </div>
          </div>
        )}

        {/* Progressive Streaming / Auto-Queue Banner */}
        {loading && (
          <div className="border-b border-[rgba(245,240,230,0.08)] bg-[#161614] px-3 py-2">
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="flex items-center gap-1.5 text-[#ece9e2]">
                {progress?.stage === 'queued' ? (
                  <Clock className="h-3.5 w-3.5 text-[#d69a47]" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5 animate-spin text-[#c99c5e]" />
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
                  className={`font-mono-num text-[10px] ${
                    progress.stage === 'queued' || progress.stage === 'retrying'
                      ? 'text-[#ecc280]'
                      : 'text-[#7fd1a8]'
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
                    className="flex h-6 items-center justify-between rounded-md bg-[rgba(245,240,230,0.03)] px-2.5 animate-pulse"
                  >
                    <div className="h-2 w-16 rounded bg-[rgba(245,240,230,0.09)]" />
                    <div className="h-2 w-24 rounded bg-[rgba(245,240,230,0.05)]" />
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Fallback Notice */}
        {tradeResult?.fallbackNote && !loading && (
          <div className="border-b border-[#d69a47]/25 bg-[#d69a47]/10 px-3 py-1.5 text-[10.5px] text-[#ecc280]">
            {formatFallbackNotice(tradeResult, isFr)}
          </div>
        )}

        {/* Fair Price Band + 6-Bar Histogram */}
        {analytics && (
          <div className="flex items-center justify-between gap-3 border-b border-[rgba(245,240,230,0.08)] bg-[#171715] px-3 py-2.5">
            <div>
              <div className="text-[10.5px] text-[#938e85]">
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
                <span className="text-base font-semibold text-[#ece9e2]">
                  {displayMedian} {analytics.displayCurrency === 'divine' ? 'Div' : 'Ex'}
                </span>
                <span className="text-[10.5px] text-[#938e85]">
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
                  className="mt-1 flex items-center gap-1 text-[10px] text-[#f0a5a5]"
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
                    className="w-4 rounded-t-[2px] bg-[#c99c5e]/75"
                  />
                  <span className="font-mono-num text-[8.5px] text-[#747068]">{b.label}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Live Trade2 Listings */}
        {tradeResult && (
          <div className="divide-y divide-[rgba(245,240,230,0.05)] font-mono-num text-[11px]">
            {tradeResult.listings.length === 0 ? (
              tradeResult.fetchError && tradeResult.total > 0 ? (
                <div className="space-y-2 p-3.5 text-center font-sans">
                  <div className="text-[11px] font-medium text-[#ecc280]">
                    {isFr
                      ? `${tradeResult.total} annonces trouvées, mais /fetch GGG est indisponible (${tradeResult.fetchError})`
                      : `${tradeResult.total} matches found, but GGG /fetch failed (${tradeResult.fetchError})`}
                  </div>
                  <div className="flex items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={onRetry}
                      className="nx-btn-primary px-2.5 py-1 text-[10.5px]"
                    >
                      {isFr ? 'Réessayer' : 'Retry'}
                    </button>
                    {tradeResult.tradeUrl && (
                      <button
                        type="button"
                        onClick={() => void openPoeUrl(tradeResult.tradeUrl).catch(() => {})}
                        className="nx-btn px-2.5 py-1 text-[10.5px]"
                      >
                        {isFr ? 'Ouvrir sur Trade2' : 'Open on Trade2'}
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="p-4 text-center font-sans text-[11.5px] text-[#938e85]">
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
                      ? 'bg-[#d85c5c]/[0.08] opacity-70 hover:bg-[#d85c5c]/[0.13]'
                      : 'hover:bg-[rgba(245,240,230,0.035)]'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-1.5">
                    {l.isInstantBuyout ? (
                      <Zap
                        className="h-3 w-3 shrink-0 text-[#4eae80]"
                        aria-label="Instant Buyout"
                      />
                    ) : (
                      <span
                        className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                          l.sellerStatus === 'offline'
                            ? 'bg-[#747068]'
                            : l.sellerStatus === 'afk'
                              ? 'bg-[#d69a47]'
                              : 'bg-[#4eae80]'
                        }`}
                      />
                    )}
                    <span className="font-semibold text-[#ece9e2]">
                      {l.amount} {l.currency}
                    </span>
                    {l.normalizedDivine !== undefined &&
                      l.currency.toLowerCase() !== 'divine' &&
                      l.normalizedDivine >= 0.25 && (
                        <span className="text-[9.5px] text-[#747068]">
                          (≈{l.normalizedDivine.toFixed(2)} Div)
                        </span>
                      )}
                    {l.suspectedFixer && (
                      <span className="rounded bg-[#d85c5c]/20 px-1 py-0.5 text-[8.5px] text-[#f0a5a5]">
                        Fixer?
                      </span>
                    )}
                    {l.sellerStatus === 'afk' && (
                      <span className="rounded bg-[#d69a47]/18 px-1 py-0.5 text-[8.5px] text-[#ecc280]">
                        AFK
                      </span>
                    )}
                    {l.sellerStatus === 'offline' && (
                      <span className="rounded bg-[rgba(245,240,230,0.07)] px-1 py-0.5 text-[8.5px] text-[#938e85]">
                        Offline
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2 text-[10px] text-[#938e85]">
                    {copiedListingId === l.id ? (
                      <span className="flex items-center gap-0.5 font-sans font-semibold text-[#7fd1a8]">
                        <Check className="h-3 w-3" />
                        {isFr ? 'Copié' : 'Copied'}
                      </span>
                    ) : (
                      <>
                        {Boolean(l.itemLevel) && <span>i{l.itemLevel}</span>}
                        {l.corrupted && <span className="text-[#f0a5a5]">C</span>}
                        <span className="max-w-[90px] truncate text-[#747068]">{l.account}</span>
                        <span className="w-11 text-right text-[#747068]">
                          {l.indexedAt
                            ? formatRelativeTime(l.indexedAt, locale)
                                .replace(/^il y a /, '')
                                .replace(/ ago$/, '')
                            : '—'}
                        </span>
                        <Copy className="h-2.5 w-2.5 text-[#747068]" />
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
