import React from 'react';
import {
  BRAND,
  CORE_CURRENCY_IDS,
  getDictionary,
  resolveCatalogItem,
  type AlvaOverviewPayload,
  type AppSettings,
  type Locale,
} from '@poe2-nexus/shared';
import {
  ArrowUpCircle,
  Crosshair,
  Eye,
  Heart,
  HelpCircle,
  LayoutGrid,
  Minus,
  Search,
  Square,
  X,
} from 'lucide-react';
import {
  closeCurrentWindow,
  hideOverlay,
  minimizeCurrentWindow,
  openPoeUrl,
  startDraggingCurrentWindow,
  toggleMaximizeCurrentWindow,
  type ReleaseCheckResult,
} from '../../lib/bridge';
import { NexusCrest } from './Sigils';

export type PrimaryTab =
  | 'war-map'
  | 'alva'
  | 'price-check'
  | 'session'
  | 'news'
  | 'tools'
  | 'build-planner'
  | 'loot-filters'
  | 'alerts'
  | 'oauth-profile'
  | 'settings';

interface TopBarProps {
  alvaOverview: AlvaOverviewPayload | null;
  sourceMode: 'worker' | 'direct' | 'cache' | undefined;
  settings: AppSettings;
  locale: Locale;
  isOverlay: boolean;
  onToggleLocale: () => void;
  onOpenOverlay: () => void;
  onToggleHud: () => void;
  onOpenGuide?: () => void;
  onOpenCommandPalette: () => void;
  sniperUnreadCount?: number;
  onOpenSniperAudit?: () => void;
  releaseInfo?: ReleaseCheckResult | null;
  onOpenUpdateModal?: () => void;
}

const DIV_ICON = resolveCatalogItem(CORE_CURRENCY_IDS.divine).icon;
const EXA_ICON = resolveCatalogItem(CORE_CURRENCY_IDS.exalted).icon;

const ICON_BTN =
  'flex h-7 w-7 items-center justify-center rounded-md text-ink-3 transition-colors hover:bg-raised hover:text-ink';

export const TopBar: React.FC<TopBarProps> = React.memo(({
  alvaOverview,
  sourceMode,
  settings,
  locale,
  isOverlay,
  onToggleLocale,
  onOpenOverlay,
  onToggleHud,
  onOpenGuide,
  onOpenCommandPalette,
  sniperUnreadCount = 0,
  onOpenSniperAudit,
  releaseInfo,
  onOpenUpdateModal,
}) => {
  const t = getDictionary(locale);
  const isFr = locale === 'fr';

  const handleDragMouseDown = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('button, select, input, a')) return;
    if (e.buttons === 1) {
      if (e.detail === 2 && !isOverlay) {
        void toggleMaximizeCurrentWindow();
      } else {
        void startDraggingCurrentWindow();
      }
    }
  };

  return (
    <header
      onMouseDown={handleDragMouseDown}
      className="flex h-11 shrink-0 items-center gap-3 bg-inset pr-2 pl-3 select-none"
    >
      <div className="flex shrink-0 items-center gap-2">
        <NexusCrest className="h-6 w-6 shrink-0" />
        <span className="font-display text-heading leading-none whitespace-nowrap text-ink">
          {BRAND.displayName}
        </span>
      </div>

      <button
        type="button"
        onClick={onOpenCommandPalette}
        className="ml-3 flex h-7 w-full max-w-[420px] min-w-0 items-center gap-2 rounded-md bg-surface px-2.5 text-body text-ink-3 transition-colors hover:bg-raised hover:text-ink-2"
      >
        <Search className="h-3.5 w-3.5 shrink-0" />
        <span className="truncate">
          {isFr ? 'Chercher un objet, une citadelle, une action' : 'Search an item, a citadel, an action'}
        </span>
        <kbd className="nx-kbd ml-auto shrink-0">Ctrl+K</kbd>
      </button>

      <div className="ml-auto flex shrink-0 items-center gap-1">
        {sniperUnreadCount > 0 && onOpenSniperAudit && (
          <button
            type="button"
            onClick={onOpenSniperAudit}
            title={
              isFr
                ? `${sniperUnreadCount} nouvelle(s) upgrade(s) Upgrade Sniper détectée(s)`
                : `${sniperUnreadCount} new Upgrade Sniper upgrade(s) found`
            }
            className="font-mono-num flex h-7 items-center gap-1.5 rounded-md bg-gain/18 px-2 text-body font-semibold text-gain-hi transition-colors hover:bg-gain/28"
          >
            <Crosshair className="h-3.5 w-3.5" />
            <span>+{sniperUnreadCount > 9 ? '9+' : sniperUnreadCount}</span>
          </button>
        )}

        {releaseInfo?.updateAvailable && (
          <button
            type="button"
            onClick={() => {
              if (onOpenUpdateModal) onOpenUpdateModal();
              else void openPoeUrl(releaseInfo.releaseUrl).catch(() => {});
            }}
            title={`${t.settings.updateAvailable}: v${releaseInfo.latestVersion}`}
            className="font-mono-num flex h-7 items-center gap-1.5 rounded-md bg-gain/18 px-2.5 text-body font-semibold text-gain-hi transition-colors hover:bg-gain/28"
          >
            <ArrowUpCircle className="h-3.5 w-3.5" />
            <span>v{releaseInfo.latestVersion}</span>
          </button>
        )}

        {alvaOverview && alvaOverview.latestHourTs > 0 && (
          <div
            title={sourceMode === 'worker' ? t.app.workerMode : t.app.directMode}
            className="font-mono-num mr-2 hidden items-center gap-1.5 text-lead font-medium text-ink lg:flex"
          >
            {DIV_ICON && <img src={DIV_ICON} alt="Divine" className="h-[18px] w-[18px] object-contain" />}
            <span>1</span>
            <span className="text-ink-3">=</span>
            {EXA_ICON && <img src={EXA_ICON} alt="Exalted" className="h-[18px] w-[18px] object-contain" />}
            <span>{alvaOverview.coreRates.exaltedPerDivine.toFixed(0)}</span>
          </div>
        )}

        <button
          type="button"
          onClick={() => void openPoeUrl(BRAND.kofiUrl).catch(() => {})}
          title={
            isFr
              ? 'Soutenir PoE2 Nexus sur Ko-fi (Certificat SmartScreen & Bot Guilde 24/7)'
              : 'Support PoE2 Nexus on Ko-fi (SmartScreen Signing & 24/7 Guild Bot)'
          }
          className="flex h-7 items-center gap-1.5 rounded-md px-2 text-body font-medium text-ink-2 transition-colors hover:bg-raised hover:text-ink"
        >
          <Heart className="h-3.5 w-3.5" />
          <span className="hidden xl:inline">{isFr ? 'Soutenir' : 'Support'}</span>
        </button>

        {!isOverlay && (
          <>
            <button
              type="button"
              onClick={onOpenOverlay}
              title={`${t.app.overlayHint} (${settings.hotkeys.toggleOverlay})`}
              className="flex h-7 items-center gap-1.5 rounded-md px-2 text-body font-medium text-ink-2 transition-colors hover:bg-raised hover:text-ink"
            >
              <Eye className="h-3.5 w-3.5" />
              <span className="hidden xl:inline">{t.app.overlayHint}</span>
            </button>
            <button
              type="button"
              aria-label={`${t.app.hudToggle} (${settings.hotkeys.toggleHud})`}
              aria-pressed={settings.hud.enabled}
              onClick={onToggleHud}
              title={`${t.app.hudToggle} (${settings.hotkeys.toggleHud})`}
              className={`flex h-7 items-center gap-1.5 rounded-md px-2 text-body font-medium transition-colors ${
                settings.hud.enabled
                  ? 'bg-accent/18 text-accent-hi'
                  : 'text-ink-2 hover:bg-raised hover:text-ink'
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              <span className="hidden xl:inline">HUD</span>
            </button>
          </>
        )}

        {onOpenGuide && (
          <button
            type="button"
            aria-label={isFr ? 'Guide rapide & Raccourcis' : 'Quick-Start Guide & Hotkeys'}
            onClick={onOpenGuide}
            title={isFr ? 'Guide rapide & Raccourcis' : 'Quick-Start Guide & Hotkeys'}
            className={ICON_BTN}
          >
            <HelpCircle className="h-4 w-4" />
          </button>
        )}

        <button
          type="button"
          aria-label={isFr ? 'Switch to English' : 'Passer en Français'}
          onClick={onToggleLocale}
          title={isFr ? 'Switch to English' : 'Passer en Français'}
          className="flex h-7 items-center rounded-md px-2 text-body font-medium text-ink-3 transition-colors hover:bg-raised hover:text-ink"
        >
          {locale.toUpperCase()}
        </button>

        {isOverlay ? (
          <button
            type="button"
            onClick={() => void hideOverlay()}
            className="ml-1 flex h-7 items-center gap-1.5 rounded-md bg-loss/16 px-2.5 text-body font-medium text-loss-hi transition-colors hover:bg-loss/26"
          >
            <span>{isFr ? 'Fermer (Échap)' : 'Close (Esc)'}</span>
            <X className="h-3.5 w-3.5" />
          </button>
        ) : (
          <div className="ml-2 flex items-center">
            <button type="button" onClick={() => void minimizeCurrentWindow()} aria-label="Minimize" className={ICON_BTN}>
              <Minus className="h-4 w-4" />
            </button>
            <button type="button" onClick={() => void toggleMaximizeCurrentWindow()} aria-label="Maximize" className={ICON_BTN}>
              <Square className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={() => void closeCurrentWindow()}
              aria-label="Close"
              className="flex h-7 w-7 items-center justify-center rounded-md text-ink-3 transition-colors hover:bg-loss hover:text-accent-ink"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>
    </header>
  );
});
