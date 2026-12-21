import React, { useEffect, useState } from 'react';
import {
  getDictionary,
  getLocalizedItemName,
  resolveCatalogItem,
  type AlertNotification,
  type CoWLeague,
  type Locale,
  type PriceAlert,
  type WatchedCastle,
} from '@poe2-nexus/shared';
import { Bell, BellOff, BellRing, Crosshair, Flame, Trash2 } from 'lucide-react';
import { currencyLabel, formatRelativeTime } from '../../lib/format';

interface AlertsViewProps {
  watches: WatchedCastle[];
  priceAlerts: PriceAlert[];
  feed: AlertNotification[];
  onUpdateWatch: (watch: WatchedCastle) => void;
  onRemoveWatch: (id: string) => void;
  onJumpToCastle: (league: CoWLeague, castleIndex: number) => void;
  onTogglePriceAlert: (alert: PriceAlert) => void;
  onRemovePriceAlert: (id: string) => void;
  onClearFeed: () => void;
  onTestToast: () => void;
  locale: Locale;
}

export const AlertsView: React.FC<AlertsViewProps> = ({
  watches,
  priceAlerts,
  feed,
  onUpdateWatch,
  onRemoveWatch,
  onJumpToCastle,
  onTogglePriceAlert,
  onRemovePriceAlert,
  onClearFeed,
  onTestToast,
  locale,
}) => {
  const t = getDictionary(locale);
  const [, setRelTick] = useState(0);

  // Keep relative timestamps in the notification feed fresh every 30s while populated & visible
  useEffect(() => {
    if (feed.length === 0) return;
    const id = window.setInterval(() => {
      if (!document.hidden) setRelTick((n) => n + 1);
    }, 30_000);
    return () => window.clearInterval(id);
  }, [feed.length]);

  return (
    <div className="flex h-full w-full flex-col gap-3.5 overflow-hidden bg-[#111110] p-4 text-xs text-[#ece9e2]">
      {/* Header */}
      <div className="flex shrink-0 items-center justify-between rounded-lg border border-[rgba(245,240,230,0.085)] bg-[#1a1a18] px-4 py-2.5">
        <div className="flex items-center gap-3">
          <h1 className="font-display text-[14px] font-semibold text-[#ece9e2]">
            {t.alerts.title}
          </h1>
          <span className="hidden text-[11.5px] text-[#938e85] md:inline">{t.alerts.subtitle}</span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onTestToast}
            className="nx-btn-primary flex h-8 items-center gap-1.5 px-3 text-[11.5px]"
          >
            <BellRing className="h-3.5 w-3.5" />
            {t.alerts.testToast}
          </button>
          {feed.length > 0 && (
            <button
              type="button"
              onClick={onClearFeed}
              className="nx-btn h-8 px-3 text-[11.5px] hover:border-[#d85c5c]/50 hover:text-[#f0a5a5]"
            >
              {t.alerts.clearFeed}
            </button>
          )}
        </div>
      </div>

      {/* 3 Columns */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3.5 lg:grid-cols-12">
        {/* Col 1: Watched Strongholds */}
        <section className="flex min-h-0 flex-col overflow-hidden rounded-lg border border-[rgba(245,240,230,0.085)] bg-[#1a1a18] lg:col-span-4">
          <div className="flex h-10 shrink-0 items-center justify-between border-b border-[rgba(245,240,230,0.08)] bg-[#1f1f1c] px-4 text-[12px] font-medium text-[#ece9e2]">
            <span>{t.alerts.watchedStrongholds}</span>
            <span className="rounded-md bg-[rgba(245,240,230,0.06)] px-2 py-0.5 font-mono-num text-[10.5px] text-[#b5b0a6]">
              {watches.length}
            </span>
          </div>
          <div className="min-h-0 flex-1 divide-y divide-[rgba(245,240,230,0.045)] overflow-y-auto">
            {watches.length === 0 ? (
              <div className="p-4 text-[11.5px] text-[#747068]">{t.alerts.emptyWatches}</div>
            ) : (
              watches.map((w) => (
                <div
                  key={w.id}
                  className="space-y-2 px-4 py-3 transition-colors hover:bg-[rgba(245,240,230,0.025)]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate font-medium text-[#ece9e2]">
                        {w.targetType === 'castle'
                          ? `${t.war.citadel} #${w.castleIndex}`
                          : w.account}
                      </div>
                      <div className="font-mono-num text-[10.5px] text-[#747068]">
                        {w.league} ·{' '}
                        {w.targetType === 'castle'
                          ? locale === 'fr'
                            ? 'Citadelle'
                            : 'Citadel'
                          : locale === 'fr'
                            ? 'Compte'
                            : 'Account'}
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      {w.targetType === 'castle' && w.castleIndex !== undefined && (
                        <button
                          type="button"
                          onClick={() => onJumpToCastle(w.league, w.castleIndex!)}
                          className="nx-btn p-1.5 text-[#b5b0a6]"
                          title={t.alerts.jumpToMap}
                          aria-label={t.alerts.jumpToMap}
                        >
                          <Crosshair className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onRemoveWatch(w.id)}
                        className="rounded-md p-1.5 text-[#747068] transition-colors hover:bg-[#d85c5c]/14 hover:text-[#f0a5a5]"
                        title={t.alerts.delete}
                        aria-label={t.alerts.delete}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Per-watch notification rule toggles */}
                  <div className="flex flex-wrap gap-1.5 text-[10.5px]">
                    {(
                      [
                        ['notifyOnCapture', t.alerts.ruleCapture],
                        ['notifyOnAttack', t.alerts.ruleAttack],
                        ['notifyOnBloodMoon', t.alerts.ruleBloodMoon],
                      ] as const
                    ).map(([field, label]) => {
                      const active = Boolean(w[field]);
                      return (
                        <button
                          key={field}
                          type="button"
                          onClick={() => onUpdateWatch({ ...w, [field]: !active })}
                          className={`rounded-md border px-2 py-0.5 transition-colors ${
                            active
                              ? 'border-[#c99c5e]/50 bg-[#c99c5e]/15 text-[#eed49f]'
                              : 'border-[rgba(245,240,230,0.08)] text-[#747068] hover:text-[#ece9e2]'
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        {/* Col 2: Alva Price Alerts */}
        <section className="flex min-h-0 flex-col overflow-hidden rounded-lg border border-[rgba(245,240,230,0.085)] bg-[#1a1a18] lg:col-span-4">
          <div className="flex h-10 shrink-0 items-center justify-between border-b border-[rgba(245,240,230,0.08)] bg-[#1f1f1c] px-4 text-[12px] font-medium text-[#ece9e2]">
            <span>{t.alerts.priceAlerts}</span>
            <span className="rounded-md bg-[rgba(245,240,230,0.06)] px-2 py-0.5 font-mono-num text-[10.5px] text-[#b5b0a6]">
              {priceAlerts.length}
            </span>
          </div>
          <div className="min-h-0 flex-1 divide-y divide-[rgba(245,240,230,0.045)] overflow-y-auto">
            {priceAlerts.length === 0 ? (
              <div className="p-4 text-[11.5px] text-[#747068]">{t.alerts.emptyPriceAlerts}</div>
            ) : (
              priceAlerts.map((a) => {
                const meta = resolveCatalogItem(a.itemId);
                return (
                  <div
                    key={a.id}
                    className="flex items-center justify-between gap-2 px-4 py-3 transition-colors hover:bg-[rgba(245,240,230,0.025)]"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      {meta.icon && (
                        <img src={meta.icon} alt="" className="h-5 w-5 shrink-0 object-contain" />
                      )}
                      <div className="min-w-0">
                        <div className="truncate font-medium text-[#ece9e2]">
                          {getLocalizedItemName(meta, locale)}
                        </div>
                        <div className="font-mono-num text-[10.5px] text-[#938e85]">
                          {a.direction === 'above' ? '≥' : '≤'}{' '}
                          <span className="text-[#eed49f]">
                            {a.threshold} {currencyLabel(a.refCurrency)}
                          </span>{' '}
                          · {a.league}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        aria-pressed={a.enabled}
                        onClick={() => onTogglePriceAlert(a)}
                        className={`flex items-center gap-1 rounded-md border px-2 py-1 text-[10.5px] font-medium transition-colors ${
                          a.enabled
                            ? 'border-[#4eae80]/45 bg-[#4eae80]/14 text-[#7fd1a8]'
                            : 'border-[rgba(245,240,230,0.09)] text-[#747068]'
                        }`}
                      >
                        {a.enabled ? (
                          <Bell className="h-3 w-3" />
                        ) : (
                          <BellOff className="h-3 w-3" />
                        )}
                        {a.enabled ? t.alerts.enabled : t.alerts.disabled}
                      </button>
                      <button
                        type="button"
                        aria-label={
                          locale === 'fr' ? 'Supprimer l’alerte de prix' : 'Delete price alert'
                        }
                        title={locale === 'fr' ? 'Supprimer' : 'Delete'}
                        onClick={() => onRemovePriceAlert(a.id)}
                        className="rounded-md p-1 text-[#747068] transition-colors hover:bg-[#d85c5c]/14 hover:text-[#f0a5a5]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>

        {/* Col 3: Triggered Feed */}
        <section className="flex min-h-0 flex-col overflow-hidden rounded-lg border border-[rgba(245,240,230,0.085)] bg-[#1a1a18] lg:col-span-4">
          <div className="flex h-10 shrink-0 items-center justify-between border-b border-[rgba(245,240,230,0.08)] bg-[#1f1f1c] px-4 text-[12px] font-medium text-[#ece9e2]">
            <span>{t.alerts.recentFeed}</span>
            <span className="rounded-md bg-[rgba(245,240,230,0.06)] px-2 py-0.5 font-mono-num text-[10.5px] text-[#b5b0a6]">
              {feed.length}
            </span>
          </div>
          <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
            {feed.length === 0 ? (
              <div className="p-2 text-[11.5px] text-[#747068]">{t.alerts.emptyFeed}</div>
            ) : (
              feed.map((n) => (
                <div
                  key={n.id}
                  className={`rounded-md border border-[rgba(245,240,230,0.06)] border-l-2 px-3.5 py-2.5 ${
                    n.severity === 'critical'
                      ? 'border-l-[#d85c5c] bg-[#d85c5c]/[0.08]'
                      : n.severity === 'profit'
                        ? 'border-l-[#4eae80] bg-[#4eae80]/[0.08]'
                        : 'border-l-[#c99c5e] bg-[#131311]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 font-medium text-[#ece9e2]">
                      {n.kind === 'blood_moon' && <Flame className="h-3.5 w-3.5 text-[#d85c5c]" />}
                      {n.title}
                    </span>
                    <span className="shrink-0 font-mono-num text-[10px] text-[#747068]">
                      {formatRelativeTime(n.timestamp, locale)}
                    </span>
                  </div>
                  <p className="mt-1 text-[11.5px] text-[#b5b0a6]">{n.message}</p>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
