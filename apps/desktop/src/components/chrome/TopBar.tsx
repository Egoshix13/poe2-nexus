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
  Bell,
  Coins,
  Compass,
  Crosshair,
  Eye,
  Heart,
  HelpCircle,
  LayoutGrid,
  Minus,
  Newspaper,
  Search,
  SearchCheck,
  Settings,
  Square,
  User,
  Wrench,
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
  activeTab: PrimaryTab;
  onSelectTab: (tab: PrimaryTab) => void;
  alertCount: number;
  alvaOverview: AlvaOverviewPayload | null;
  sourceMode: 'worker' | 'direct' | 'cache' | undefined;
  oauthConnected: boolean;
  settings: AppSettings;
  locale: Locale;
  isOverlay: boolean;
  onToggleLocale: () => void;
  onOpenOverlay: () => void;
  onToggleHud: () => void;
  onOpenGuide?: () => void;
  onOpenCommandPalette?: () => void;
  sniperUnreadCount?: number;
  onOpenSniperAudit?: () => void;
  releaseInfo?: ReleaseCheckResult | null;
  onOpenUpdateModal?: () => void;
  hasUnreadNews?: boolean;
}

const DIV_ICON = resolveCatalogItem(CORE_CURRENCY_IDS.divine).icon;
const EXA_ICON = resolveCatalogItem(CORE_CURRENCY_IDS.exalted).icon;

export const TopBar: React.FC<TopBarProps> = React.memo(({
  activeTab,
  onSelectTab,
  alertCount,
  alvaOverview,
  sourceMode,
  oauthConnected,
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
  hasUnreadNews,
}) => {
  const t = getDictionary(locale);

  const isToolsGroup =
    activeTab === 'session' ||
    activeTab === 'tools' ||
    activeTab === 'build-planner' ||
    activeTab === 'loot-filters';

  const primaryNav: {
    id: PrimaryTab;
    label: string;
    icon: React.ReactNode;
    active: boolean;
    hotkey?: string;
  }[] = [
    {
      id: 'war-map',
      label: t.nav.warMap,
      icon: <Compass className="h-3.5 w-3.5" />,
      active: activeTab === 'war-map',
      hotkey: settings.hotkeys.openWarMap,
    },
    {
      id: 'alva',
      label: t.nav.alva,
      icon: <Coins className="h-3.5 w-3.5" />,
      active: activeTab === 'alva',
      hotkey: settings.hotkeys.openAlva,
    },
    {
      id: 'price-check',
      label: t.nav.priceCheck,
      icon: <SearchCheck className="h-3.5 w-3.5" />,
      active: activeTab === 'price-check',
      hotkey: settings.hotkeys.priceCheck,
    },
    {
      id: 'session',
      label: locale === 'fr' ? 'Outils' : 'Tools',
      icon: <Wrench className="h-3.5 w-3.5" />,
      active: isToolsGroup,
    },
  ];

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
      className="relative flex h-[48px] shrink-0 items-center justify-between gap-3 border-b border-[var(--nx-border)] bg-[#161614] px-4 select-none"
    >
      {/* Left: Quiet Wordmark + Primary Navigation */}
      <div className="flex h-full min-w-0 flex-1 items-center gap-5 overflow-hidden">
        <div className="flex shrink-0 items-center gap-2.5">
          <NexusCrest className="h-6 w-6 shrink-0" />
          <span className="font-display text-[13.5px] font-semibold tracking-[-0.015em] text-[#ece9e2] whitespace-nowrap">
            {BRAND.displayName}
          </span>
        </div>

        <nav
          className="nx-no-scrollbar flex h-full min-w-0 items-stretch gap-1 overflow-x-auto"
          aria-label="Primary"
        >
          {primaryNav.map((tab) => (
            <button
              key={tab.id}
              type="button"
              aria-current={tab.active ? 'page' : undefined}
              onClick={() => onSelectTab(tab.id)}
              title={tab.hotkey ? `${tab.label} (${tab.hotkey})` : tab.label}
              className={`relative flex shrink-0 items-center gap-1.5 px-3 text-[12px] font-medium whitespace-nowrap transition-colors duration-150 ${
                tab.active
                  ? 'text-[#ece9e2]'
                  : 'text-[#938e85] hover:text-[#ece9e2]'
              }`}
            >
              <span className={tab.active ? 'text-[#c99c5e]' : 'opacity-70'}>{tab.icon}</span>
              <span>{tab.label}</span>
              {tab.active && (
                <span className="absolute right-2 bottom-0 left-2 h-[2px] rounded-t-full bg-[#c99c5e]" />
              )}
            </button>
          ))}
        </nav>
      </div>

      {/* Right: Anchor Currency Readout + Restrained Utility Controls */}
      <div className="flex shrink-0 items-center gap-1.5">
        {onOpenCommandPalette && (
          <button
            type="button"
            onClick={onOpenCommandPalette}
            title={locale === 'fr' ? 'Palette de commandes (Ctrl+K)' : 'Command Palette (Ctrl+K)'}
            aria-label={locale === 'fr' ? 'Palette de commandes' : 'Command Palette'}
            className="flex h-7 items-center gap-1.5 rounded-md border border-[var(--nx-border)] bg-[#131311] px-2 text-[11px] text-[#938e85] transition-colors hover:border-[#c99c5e]/40 hover:text-[#ece9e2]"
          >
            <Search className="h-3 w-3 text-[#c99c5e]" />
            <kbd className="hidden font-mono-num text-[10px] text-[#938e85] lg:inline">Ctrl+K</kbd>
          </button>
        )}

        {sniperUnreadCount > 0 && onOpenSniperAudit && (
          <button
            type="button"
            onClick={onOpenSniperAudit}
            title={
              locale === 'fr'
                ? `${sniperUnreadCount} nouvelle(s) upgrade(s) Upgrade Sniper détectée(s)`
                : `${sniperUnreadCount} new Upgrade Sniper upgrade(s) found`
            }
            className="flex h-7 items-center gap-1.5 rounded-md border border-[#4eae80]/45 bg-[#4eae80]/16 px-2 font-mono-num text-[11px] font-semibold text-[#8ed0b1] transition-colors hover:bg-[#4eae80]/26"
          >
            <Crosshair className="h-3.5 w-3.5" />
            <span>+{sniperUnreadCount > 9 ? '9+' : sniperUnreadCount}</span>
          </button>
        )}

        {alvaOverview && alvaOverview.latestHourTs > 0 && (
          <div
            title={sourceMode === 'worker' ? t.app.workerMode : t.app.directMode}
            className="hidden items-center gap-2 rounded-md border border-[var(--nx-border)] bg-[#131311] px-2.5 py-1 font-mono-num text-[11px] xl:flex"
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                sourceMode === 'worker' ? 'bg-[#4eae80]' : 'bg-[#c99c5e]'
              }`}
            />
            <span className="flex items-center gap-1 text-[#ece9e2]">
              {DIV_ICON && <img src={DIV_ICON} alt="" className="h-3.5 w-3.5 object-contain" />}
              1
            </span>
            <span className="text-[#747068]">=</span>
            <span className="flex items-center gap-1 text-[#ece9e2]">
              {EXA_ICON && <img src={EXA_ICON} alt="" className="h-3.5 w-3.5 object-contain" />}
              {alvaOverview.coreRates.exaltedPerDivine.toFixed(0)}
            </span>
          </div>
        )}

        {releaseInfo?.updateAvailable && (
          <button
            type="button"
            onClick={() => {
              if (onOpenUpdateModal) onOpenUpdateModal();
              else void openPoeUrl(releaseInfo.releaseUrl).catch(() => {});
            }}
            title={`${t.settings.updateAvailable}: v${releaseInfo.latestVersion}`}
            className="flex h-7 items-center gap-1.5 rounded-md border border-[#4eae80]/40 bg-[#4eae80]/14 px-2.5 font-mono-num text-[11px] font-semibold text-[#8ed0b1] transition-colors hover:bg-[#4eae80]/22"
          >
            <ArrowUpCircle className="h-3.5 w-3.5" />
            <span>v{releaseInfo.latestVersion}</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => void openPoeUrl(BRAND.kofiUrl).catch(() => {})}
          title={
            locale === 'fr'
              ? 'Soutenir PoE2 Nexus sur Ko-fi (Certificat SmartScreen & Bot Guilde 24/7)'
              : 'Support PoE2 Nexus on Ko-fi (SmartScreen Signing & 24/7 Guild Bot)'
          }
          className="flex h-7 items-center gap-1.5 rounded-md border border-[var(--nx-border)] bg-transparent px-2.5 text-[11.5px] font-medium text-[#b5b0a6] transition-colors hover:border-[#c99c5e]/40 hover:bg-[#c99c5e]/10 hover:text-[#ece9e2]"
        >
          <Heart className="h-3 w-3 text-[#c99c5e]" />
          <span className="hidden lg:inline">{locale === 'fr' ? 'Soutenir' : 'Support'}</span>
        </button>

        <span className="mx-0.5 h-4 w-px bg-[var(--nx-border)]" aria-hidden="true" />

        <div className="flex items-center gap-0.5">
          <button
            type="button"
            aria-label={locale === 'fr' ? 'Patch Notes & Annonces PoE2' : 'PoE2 Patch Notes & News'}
            onClick={() => onSelectTab('news')}
            title={locale === 'fr' ? 'Patch Notes & Annonces PoE2' : 'PoE2 Patch Notes & News'}
            className={`relative flex h-7 w-7 items-center justify-center rounded-md transition-colors ${
              activeTab === 'news'
                ? 'bg-[#c99c5e]/16 text-[#ece9e2]'
                : 'text-[#938e85] hover:bg-[#232320] hover:text-[#ece9e2]'
            }`}
          >
            <Newspaper className="h-3.5 w-3.5" />
            {hasUnreadNews && (
              <span className="absolute top-1.5 right-1.5 h-1.5 w-1.5 rounded-full bg-[#4eae80]" />
            )}
          </button>

          <button
            type="button"
            aria-label={t.nav.alerts}
            onClick={() => onSelectTab('alerts')}
            title={t.nav.alerts}
            className={`relative flex h-7 w-7 items-center justify-center rounded-md transition-colors ${
              activeTab === 'alerts'
                ? 'bg-[#c99c5e]/16 text-[#ece9e2]'
                : 'text-[#938e85] hover:bg-[#232320] hover:text-[#ece9e2]'
            }`}
          >
            <Bell className="h-3.5 w-3.5" />
            {alertCount > 0 && (
              <span className="absolute -top-0.5 -right-0.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-[#c99c5e] px-1 font-mono-num text-[9px] font-semibold text-[#151310]">
                {alertCount > 99 ? '99+' : alertCount}
              </span>
            )}
          </button>

          {!isOverlay && (
            <>
              <button
                type="button"
                onClick={onOpenOverlay}
                title={`${t.app.overlayHint} (${settings.hotkeys.toggleOverlay})`}
                className="flex h-7 items-center gap-1.5 rounded-md px-2 text-[11.5px] font-medium text-[#938e85] transition-colors hover:bg-[#232320] hover:text-[#ece9e2]"
              >
                <Eye className="h-3.5 w-3.5" />
                <span className="hidden lg:inline">{t.app.overlayHint}</span>
              </button>

              <button
                type="button"
                aria-label={`${t.app.hudToggle} (${settings.hotkeys.toggleHud})`}
                aria-pressed={settings.hud.enabled}
                onClick={onToggleHud}
                title={`${t.app.hudToggle} (${settings.hotkeys.toggleHud})`}
                className={`flex h-7 w-7 items-center justify-center rounded-md transition-colors ${
                  settings.hud.enabled
                    ? 'bg-[#c99c5e]/16 text-[#c99c5e]'
                    : 'text-[#938e85] hover:bg-[#232320] hover:text-[#ece9e2]'
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
              </button>
            </>
          )}

          <button
            type="button"
            aria-label={t.nav.account}
            onClick={() => onSelectTab('oauth-profile')}
            title={t.nav.account}
            className={`relative flex h-7 w-7 items-center justify-center rounded-md transition-colors ${
              activeTab === 'oauth-profile'
                ? 'bg-[#c99c5e]/16 text-[#ece9e2]'
                : 'text-[#938e85] hover:bg-[#232320] hover:text-[#ece9e2]'
            }`}
          >
            <User className="h-3.5 w-3.5" />
            {oauthConnected && (
              <span className="absolute right-1.5 bottom-1.5 h-1.5 w-1.5 rounded-full bg-[#4eae80]" />
            )}
          </button>

          {onOpenGuide && (
            <button
              type="button"
              aria-label={locale === 'fr' ? 'Guide rapide & Raccourcis' : 'Quick-Start Guide & Hotkeys'}
              onClick={onOpenGuide}
              title={locale === 'fr' ? 'Guide rapide & Raccourcis' : 'Quick-Start Guide & Hotkeys'}
              className="hidden h-7 w-7 items-center justify-center rounded-md text-[#938e85] transition-colors hover:bg-[#232320] hover:text-[#ece9e2] sm:flex"
            >
              <HelpCircle className="h-3.5 w-3.5" />
            </button>
          )}

          <button
            type="button"
            aria-label={t.nav.settings}
            onClick={() => onSelectTab('settings')}
            title={t.nav.settings}
            className={`flex h-7 w-7 items-center justify-center rounded-md transition-colors ${
              activeTab === 'settings'
                ? 'bg-[#c99c5e]/16 text-[#ece9e2]'
                : 'text-[#938e85] hover:bg-[#232320] hover:text-[#ece9e2]'
            }`}
          >
            <Settings className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            aria-label={locale === 'fr' ? 'Switch to English' : 'Passer en Français'}
            onClick={onToggleLocale}
            title={locale === 'fr' ? 'Switch to English' : 'Passer en Français'}
            className="flex h-7 items-center rounded-md px-2 font-mono-num text-[10.5px] font-medium text-[#938e85] transition-colors hover:bg-[#232320] hover:text-[#ece9e2]"
          >
            {locale.toUpperCase()}
          </button>
        </div>

        {/* Frameless Window Controls */}
        {isOverlay ? (
          <button
            type="button"
            onClick={() => void hideOverlay()}
            className="ml-1 flex h-7 items-center gap-1.5 rounded-md border border-[#d85c5c]/35 bg-[#d85c5c]/12 px-2.5 font-mono-num text-[10.5px] font-medium text-[#f0b4b4] transition-colors hover:bg-[#d85c5c]/22"
          >
            <span>ESC</span>
            <X className="h-3.5 w-3.5" />
          </button>
        ) : (
          <div className="ml-1 flex items-center gap-0.5 border-l border-[var(--nx-border)] pl-1.5">
            <button
              type="button"
              onClick={() => void minimizeCurrentWindow()}
              aria-label="Minimize"
              className="flex h-7 w-7 items-center justify-center rounded-md text-[#938e85] transition-colors hover:bg-[#232320] hover:text-[#ece9e2]"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => void toggleMaximizeCurrentWindow()}
              aria-label="Maximize"
              className="flex h-7 w-7 items-center justify-center rounded-md text-[#938e85] transition-colors hover:bg-[#232320] hover:text-[#ece9e2]"
            >
              <Square className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={() => void closeCurrentWindow()}
              aria-label="Close"
              className="flex h-7 w-7 items-center justify-center rounded-md text-[#938e85] transition-colors hover:bg-[#c54747] hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>
    </header>
  );
});
