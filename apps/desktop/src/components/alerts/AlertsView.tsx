import React from 'react';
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
import { Bell, BellOff, Crosshair, Flame, Sparkles, Trash2 } from 'lucide-react';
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

  return (
    <div className="flex h-full w-full flex-col gap-3.5 overflow-hidden bg-[#0b0c10] p-4 text-xs">
      {/* Clean Floating Header */}
      <div className="flex shrink-0 items-center justify-between rounded-2xl border border-white/[0.06] bg-[#11131a] px-4 py-2.5">
        <div className="flex items-center gap-3">
          <h1 className="font-display text-xs font-bold tracking-[0.12em] text-[#f2dfb3] uppercase">
            {t.alerts.title}
          </h1>
          <span className="hidden text-[11px] text-stone-400 md:inline">{t.alerts.subtitle}</span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onTestToast}
            className="nx-btn-gold flex h-7.5 items-center gap-1.5 px-3 text-[10.5px] font-semibold tracking-wider uppercase"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {t.alerts.testToast}
          </button>
          {feed.length > 0 && (
            <button
              type="button"
              onClick={onClearFeed}
              className="nx-btn h-7.5 px-3 text-[10.5px] font-semibold tracking-wider uppercase hover:border-rose-500/60 hover:text-rose-200"
            >
              {t.alerts.clearFeed}
            </button>
          )}
        </div>
      </div>

      {/* 3 Floating Rounded Columns */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3.5 lg:grid-cols-12">
        {/* Col 1: Watched Strongholds */}
        <section className="flex min-h-0 flex-col overflow-hidden rounded-2xl border border-white/[0.06] bg-[#11131a] lg:col-span-4">
          <div className="flex h-10 shrink-0 items-center justify-between border-b border-white/[0.06] bg-[#141720] px-4 font-mono-num text-[10.5px] font-semibold tracking-wider text-[#c8a258] uppercase">
            <span>{t.alerts.watchedStrongholds}</span>
            <span className="rounded-full bg-white/[0.06] px-2 py-0.5 text-stone-300">{watches.length}</span>
          </div>
          <div className="min-h-0 flex-1 divide-y divide-white/[0.04] overflow-y-auto">
            {watches.length === 0 ? (
              <div className="p-4 text-[11px] text-stone-500">{t.alerts.emptyWatches}</div>
            ) : (
              watches.map((w) => (
                <div
                  key={w.id}
                  className="space-y-2 px-3.5 py-2.5 hover:bg-white/[0.025]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-stone-100">
                        {w.targetType === 'castle'
                          ? `${t.war.citadel.toUpperCase()} #${w.castleIndex}`
                          : w.account}
                      </div>
                      <div className="font-mono-num text-[10px] text-stone-500 uppercase">
                        {w.league} · {w.targetType}
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      {w.targetType === 'castle' && w.castleIndex !== undefined && (
                        <button
                          type="button"
                          onClick={() => onJumpToCastle(w.league, w.castleIndex!)}
                          className="nx-btn p-1.5 text-stone-400 hover:text-[#e4c580]"
                          title={t.alerts.jumpToMap}
                        >
                          <Crosshair className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onRemoveWatch(w.id)}
                        className="p-1.5 text-stone-500 hover:text-[#d94848]"
                        title={t.alerts.delete}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Per-watch notification rule toggles */}
                  <div className="flex flex-wrap gap-1 font-mono-num text-[9px] uppercase">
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
                          className={`border px-1.5 py-0.5 transition-colors ${
                            active
                              ? 'border-[#c8a258]/50 bg-[#c8a258]/15 text-[#e4c580]'
                              : 'border-white/10 text-stone-600 hover:text-stone-300'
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
        <section className="flex min-h-0 flex-col overflow-hidden rounded-2xl border border-white/[0.06] bg-[#11131a] lg:col-span-4">
          <div className="flex h-10 shrink-0 items-center justify-between border-b border-white/[0.06] bg-[#141720] px-4 font-mono-num text-[10.5px] font-semibold tracking-wider text-[#c8a258] uppercase">
            <span>{t.alerts.priceAlerts}</span>
            <span className="rounded-full bg-white/[0.06] px-2 py-0.5 text-stone-300">{priceAlerts.length}</span>
          </div>
          <div className="min-h-0 flex-1 divide-y divide-white/[0.04] overflow-y-auto">
            {priceAlerts.length === 0 ? (
              <div className="p-4 text-[11px] text-stone-500">{t.alerts.emptyPriceAlerts}</div>
            ) : (
              priceAlerts.map((a) => {
                const meta = resolveCatalogItem(a.itemId);
                return (
                  <div
                    key={a.id}
                    className="flex items-center justify-between gap-2 px-3.5 py-2.5 hover:bg-white/[0.025]"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      {meta.icon && (
                        <img src={meta.icon} alt="" className="h-5 w-5 shrink-0 object-contain" />
                      )}
                      <div className="min-w-0">
                        <div className="truncate font-semibold text-stone-100">
                          {getLocalizedItemName(meta, locale)}
                        </div>
                        <div className="font-mono-num text-[10px] text-stone-400">
                          {a.direction === 'above' ? '≥' : '≤'}{' '}
                          <span className="text-[#e4c580]">
                            {a.threshold} {currencyLabel(a.refCurrency)}
                          </span>{' '}
                          · {a.league}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        aria-pressed={a.enabled}
                        onClick={() => onTogglePriceAlert(a)}
                        className={`flex items-center gap-1 border px-2 py-0.5 font-mono-num text-[9px] font-semibold uppercase ${
                          a.enabled
                            ? 'border-[#3db885]/50 bg-[#3db885]/15 text-[#3db885]'
                            : 'border-white/10 text-stone-500'
                        }`}
                      >
                        {a.enabled ? (
                          <Bell className="h-2.5 w-2.5" />
                        ) : (
                          <BellOff className="h-2.5 w-2.5" />
                        )}
                        {a.enabled ? t.alerts.enabled : t.alerts.disabled}
                      </button>
                      <button
                        type="button"
                        aria-label={locale === 'fr' ? 'Supprimer l’alerte de prix' : 'Delete price alert'}
                        title={locale === 'fr' ? 'Supprimer' : 'Delete'}
                        onClick={() => onRemovePriceAlert(a.id)}
                        className="p-1 text-stone-500 hover:text-[#d94848]"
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
        <section className="flex min-h-0 flex-col overflow-hidden rounded-2xl border border-white/[0.06] bg-[#11131a] lg:col-span-4">
          <div className="flex h-10 shrink-0 items-center justify-between border-b border-white/[0.06] bg-[#141720] px-4 font-mono-num text-[10.5px] font-semibold tracking-wider text-[#c8a258] uppercase">
            <span>{t.alerts.recentFeed}</span>
            <span className="rounded-full bg-white/[0.06] px-2 py-0.5 text-stone-300">{feed.length}</span>
          </div>
          <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-2.5">
            {feed.length === 0 ? (
              <div className="p-4 text-[11px] text-stone-500">{t.alerts.emptyFeed}</div>
            ) : (
              feed.map((n) => (
                <div
                  key={n.id}
                  className={`border-l-2 px-3.5 py-2.5 ${
                    n.severity === 'critical'
                      ? 'border-l-[#d94848] bg-[#d94848]/[0.07]'
                      : n.severity === 'profit'
                        ? 'border-l-[#3db885] bg-[#3db885]/[0.06]'
                        : 'border-l-[#c8a258] bg-[#c8a258]/[0.05]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 font-semibold text-stone-100">
                      {n.kind === 'blood_moon' && <Flame className="h-3.5 w-3.5 text-[#d94848]" />}
                      {n.title}
                    </span>
                    <span className="font-mono-num text-[10px] text-stone-500">
                      {formatRelativeTime(n.timestamp, locale)}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-stone-300">{n.message}</p>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
