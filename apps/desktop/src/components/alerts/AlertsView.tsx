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
import { useWindowVisible } from '../../hooks/useWindowVisible';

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
  const windowVisible = useWindowVisible();
  const [, setRelTick] = useState(0);

  // Keep relative timestamps in the notification feed fresh every 30s while populated & visible
  useEffect(() => {
    if (feed.length === 0 || !windowVisible) return;
    setRelTick((n) => n + 1);
    const id = window.setInterval(() => {
      setRelTick((n) => n + 1);
    }, 30_000);
    return () => window.clearInterval(id);
  }, [feed.length, windowVisible]);

  return (
    <div className="flex h-full w-full flex-col gap-3.5 overflow-hidden bg-ground p-4 text-body text-ink">
      {/* Header */}
      <div className="flex shrink-0 items-center justify-between rounded-lg border border-line bg-surface px-4 py-2.5">
        <div className="flex items-center gap-3">
          <h1 className="font-display text-title font-semibold text-ink">
            {t.alerts.title}
          </h1>
          <span className="hidden text-body text-ink-3 md:inline">{t.alerts.subtitle}</span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onTestToast}
            className="nx-btn-primary flex h-8 items-center gap-1.5 px-3 text-body"
          >
            <BellRing className="h-3.5 w-3.5" />
            {t.alerts.testToast}
          </button>
          {feed.length > 0 && (
            <button
              type="button"
              onClick={onClearFeed}
              className="nx-btn h-8 px-3 text-body hover:border-loss/50 hover:text-loss-hi"
            >
              {t.alerts.clearFeed}
            </button>
          )}
        </div>
      </div>

      {/* 3 Columns */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3.5 lg:grid-cols-12">
        {/* Col 1: Watched Strongholds */}
        <section className="flex min-h-0 flex-col overflow-hidden rounded-lg border border-line bg-surface lg:col-span-4">
          <div className="flex h-10 shrink-0 items-center justify-between border-b border-line bg-raised px-4 text-lead font-medium text-ink">
            <span>{t.alerts.watchedStrongholds}</span>
            <span className="rounded-md bg-veil-strong px-2 py-0.5 font-mono-num text-small text-ink-2">
              {watches.length}
            </span>
          </div>
          <div className="min-h-0 flex-1 divide-y divide-line overflow-y-auto">
            {watches.length === 0 ? (
              <div className="p-4 text-body text-ink-3">{t.alerts.emptyWatches}</div>
            ) : (
              watches.map((w) => (
                <div
                  key={w.id}
                  className="space-y-2 px-4 py-3 transition-colors hover:bg-veil"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate font-medium text-ink">
                        {w.targetType === 'castle'
                          ? `${t.war.citadel} #${w.castleIndex}`
                          : w.account}
                      </div>
                      <div className="font-mono-num text-small text-ink-3">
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
                          className="nx-btn p-1.5 text-ink-2"
                          title={t.alerts.jumpToMap}
                          aria-label={t.alerts.jumpToMap}
                        >
                          <Crosshair className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onRemoveWatch(w.id)}
                        className="rounded-md p-1.5 text-ink-3 transition-colors hover:bg-loss/14 hover:text-loss-hi"
                        title={t.alerts.delete}
                        aria-label={t.alerts.delete}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Per-watch notification rule toggles */}
                  <div className="flex flex-wrap gap-1.5 text-small">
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
                          aria-pressed={active}
                          onClick={() => onUpdateWatch({ ...w, [field]: !active })}
                          className={`rounded-md border px-2 py-0.5 transition-colors ${
                            active
                              ? 'border-accent/50 bg-accent/15 text-accent-hi'
                              : 'border-line text-ink-3 hover:text-ink'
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
        <section className="flex min-h-0 flex-col overflow-hidden rounded-lg border border-line bg-surface lg:col-span-4">
          <div className="flex h-10 shrink-0 items-center justify-between border-b border-line bg-raised px-4 text-lead font-medium text-ink">
            <span>{t.alerts.priceAlerts}</span>
            <span className="rounded-md bg-veil-strong px-2 py-0.5 font-mono-num text-small text-ink-2">
              {priceAlerts.length}
            </span>
          </div>
          <div className="min-h-0 flex-1 divide-y divide-line overflow-y-auto">
            {priceAlerts.length === 0 ? (
              <div className="p-4 text-body text-ink-3">{t.alerts.emptyPriceAlerts}</div>
            ) : (
              priceAlerts.map((a) => {
                const meta = resolveCatalogItem(a.itemId);
                return (
                  <div
                    key={a.id}
                    className="flex items-center justify-between gap-2 px-4 py-3 transition-colors hover:bg-veil"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      {meta.icon && (
                        <img src={meta.icon} alt="" className="h-5 w-5 shrink-0 object-contain" />
                      )}
                      <div className="min-w-0">
                        <div className="truncate font-medium text-ink">
                          {getLocalizedItemName(meta, locale)}
                        </div>
                        <div className="font-mono-num text-small text-ink-3">
                          {a.direction === 'above' ? '≥' : '≤'}{' '}
                          <span className="text-accent-hi">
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
                        className={`flex items-center gap-1 rounded-md border px-2 py-1 text-small font-medium transition-colors ${
                          a.enabled
                            ? 'border-gain/45 bg-gain/14 text-gain-hi'
                            : 'border-line text-ink-3'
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
                        className="rounded-md p-1 text-ink-3 transition-colors hover:bg-loss/14 hover:text-loss-hi"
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
        <section className="flex min-h-0 flex-col overflow-hidden rounded-lg border border-line bg-surface lg:col-span-4">
          <div className="flex h-10 shrink-0 items-center justify-between border-b border-line bg-raised px-4 text-lead font-medium text-ink">
            <span>{t.alerts.recentFeed}</span>
            <span className="rounded-md bg-veil-strong px-2 py-0.5 font-mono-num text-small text-ink-2">
              {feed.length}
            </span>
          </div>
          <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
            {feed.length === 0 ? (
              <div className="p-2 text-body text-ink-3">{t.alerts.emptyFeed}</div>
            ) : (
              feed.map((n) => (
                <div
                  key={n.id}
                  className={`rounded-md border border-line border-l-2 px-3.5 py-2.5 ${
                    n.severity === 'critical'
                      ? 'border-l-loss bg-loss/[0.08]'
                      : n.severity === 'profit'
                        ? 'border-l-gain bg-gain/[0.08]'
                        : 'border-l-accent bg-inset'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 font-medium text-ink">
                      {n.kind === 'blood_moon' && <Flame className="h-3.5 w-3.5 text-loss" />}
                      {n.title}
                    </span>
                    <span className="shrink-0 font-mono-num text-small text-ink-3">
                      {formatRelativeTime(n.timestamp, locale)}
                    </span>
                  </div>
                  <p className="mt-1 text-body text-ink-2">{n.message}</p>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
