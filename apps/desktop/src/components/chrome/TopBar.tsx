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
  Eye,
  Heart,
  HelpCircle,
  LayoutGrid,
  Minus,
  Newspaper,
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
      className="relative flex h-[46px] shrink-0 items-center justify-between gap-3 border-b border-[#2a2f35] bg-[#16191c] px-4 select-none"
    >
      {/* Left: Architectural Wordmark + Flat Underline Primary Navigation */}
      <div className="flex h-full min-w-0 items-center gap-6">
        <div className="flex shrink-0 items-center gap-2.5">
          <NexusCrest className="h-6 w-6 shrink-0" />
          <span className="font-display text-[12.5px] font-bold tracking-[0.06em] text-[#e6e8ea] uppercase whitespace-nowrap">
            {BRAND.displayName}
          </span>
        </div>

        <nav className="flex h-full items-stretch gap-1" aria-label="Primary">
          {primaryNav.map((tab) => (
            <button
              key={tab.id}
              type="button"
              aria-current={tab.active ? 'page' : undefined}
              onClick={() => onSelectTab(tab.id)}
              title={tab.hotkey ? `${tab.label} (${tab.hotkey})` : tab.label}
              className={`relative flex shrink-0 items-center gap-1.5 px-3 text-[11.5px] font-medium whitespace-nowrap transition-colors duration-150 ${
                tab.active
                  ? 'text-[#eceef0]'
                  : 'text-[#9aa1a9] hover:text-[#e6e8ea]'
              }`}
            >
              <span className={tab.active ? 'text-[#e06451]' : 'opacity-70'}>{tab.icon}</span>
              <span>{tab.label}</span>
              {tab.active && (
                <span className="absolute right-1.5 bottom-0 left-1.5 h-[2px] bg-[#c94a38]" />
              )}
            </button>
          ))}
        </nav>
      </div>

      {/* Right: Quiet Rate Readout + Hairline-Separated Utility Controls */}
      <div className="flex shrink-0 items-center gap-2">
        {/* Live Anchor Currency Readout (Wide screens) */}
        {alvaOverview && alvaOverview.latestHourTs > 0 && (
          <div
            title={sourceMode === 'worker' ? t.app.workerMode : t.app.directMode}
            className="hidden items-center gap-2 pr-2 font-mono-num text-[11px] xl:flex"
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                sourceMode === 'worker' ? 'bg-[#4ea87b]' : 'bg-[#c94a38]'
              }`}
            />
            <span className="flex items-center gap-1 text-[#e6e8ea]">
              {DIV_ICON && <img src={DIV_ICON} alt="" className="h-3.5 w-3.5 object-contain" />}
              1
            </span>
            <span className="text-[#6c737c]">=</span>
            <span className="flex items-center gap-1 text-[#e6e8ea]">
              {EXA_ICON && <img src={EXA_ICON} alt="" className="h-3.5 w-3.5 object-contain" />}
              {alvaOverview.coreRates.exaltedPerDivine.toFixed(0)}
            </span>
          </div>
        )}

        {/* Update Badge (Only visible when a newer release exists) */}
        {releaseInfo?.updateAvailable && (
          <button
            type="button"
            onClick={() => {
              if (onOpenUpdateModal) onOpenUpdateModal();
              else void openPoeUrl(releaseInfo.releaseUrl);
            }}
            title={`${t.settings.updateAvailable}: v${releaseInfo.latestVersion}`}
            className="flex items-center gap-1 rounded-[2px] border border-[#4ea87b]/45 bg-[#4ea87b]/12 px-2 py-0.5 font-mono-num text-[10px] font-semibold text-[#8ed0b1] transition-colors hover:bg-[#4ea87b]/22"
          >
            <ArrowUpCircle className="h-3 w-3" />
            <span>v{releaseInfo.latestVersion}</span>
          </button>
        )}

        {/* Quiet Optional Support Trigger */}
        <button
          type="button"
          onClick={() => void openPoeUrl(BRAND.kofiUrl)}
          title={
            locale === 'fr'
              ? 'Soutenir PoE2 Nexus sur Ko-fi (Certificat SmartScreen & Bot Guilde 24/7)'
              : 'Support PoE2 Nexus on Ko-fi (SmartScreen Signing & 24/7 Guild Bot)'
          }
          className="flex h-7 items-center gap-1.5 rounded-[2px] border border-[#4a3531] px-2.5 text-[10.5px] font-medium text-[#e6e8ea] transition-colors hover:border-[#c94a38] hover:bg-[rgba(201,74,56,0.12)]"
        >
          <Heart className="h-3 w-3 text-[#c94a38]" />
          <span className="hidden md:inline">{locale === 'fr' ? 'Soutenir' : 'Support'}</span>
        </button>

        <span className="mx-0.5 h-4 w-px bg-[#2d333a]" aria-hidden="true" />

        {/* Flat Utility Icon Row */}
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            aria-label={locale === 'fr' ? 'Patch Notes & Annonces PoE2' : 'PoE2 Patch Notes & News'}
            onClick={() => onSelectTab('news')}
            title={locale === 'fr' ? 'Patch Notes & Annonces PoE2' : 'PoE2 Patch Notes & News'}
            className={`relative flex h-7 w-7 items-center justify-center rounded-[2px] transition-colors ${
              activeTab === 'news'
                ? 'bg-[rgba(201,74,56,0.16)] text-[#eceef0]'
                : 'text-[#9aa1a9] hover:bg-[#262b31] hover:text-[#e6e8ea]'
            }`}
          >
            <Newspaper className="h-3.5 w-3.5" />
            {hasUnreadNews && (
              <span className="absolute top-1 right-1 h-1.5 w-1.5 rounded-full bg-[#4ea87b]" />
            )}
          </button>

          <button
            type="button"
            aria-label={t.nav.alerts}
            onClick={() => onSelectTab('alerts')}
            title={t.nav.alerts}
            className={`relative flex h-7 w-7 items-center justify-center rounded-[2px] transition-colors ${
              activeTab === 'alerts'
                ? 'bg-[rgba(201,74,56,0.16)] text-[#eceef0]'
                : 'text-[#9aa1a9] hover:bg-[#262b31] hover:text-[#e6e8ea]'
            }`}
          >
            <Bell className="h-3.5 w-3.5" />
            {alertCount > 0 && (
              <span className="absolute -top-0.5 -right-0.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-[2px] bg-[#c94a38] px-1 font-mono-num text-[8.5px] font-bold text-[#111315]">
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
                className="flex h-7 items-center gap-1 rounded-[2px] px-2 text-[10.5px] font-medium text-[#9aa1a9] transition-colors hover:bg-[#262b31] hover:text-[#e6e8ea]"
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
                className={`flex h-7 w-7 items-center justify-center rounded-[2px] transition-colors ${
                  settings.hud.enabled
                    ? 'bg-[rgba(201,74,56,0.16)] text-[#e6e8ea]'
                    : 'text-[#9aa1a9] hover:bg-[#262b31] hover:text-[#e6e8ea]'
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
            className={`relative flex h-7 w-7 items-center justify-center rounded-[2px] transition-colors ${
              activeTab === 'oauth-profile'
                ? 'bg-[rgba(201,74,56,0.16)] text-[#eceef0]'
                : 'text-[#9aa1a9] hover:bg-[#262b31] hover:text-[#e6e8ea]'
            }`}
          >
            <User className="h-3.5 w-3.5" />
            {oauthConnected && (
              <span className="absolute right-1 bottom-1 h-1.5 w-1.5 rounded-full bg-[#4ea87b]" />
            )}
          </button>

          {onOpenGuide && (
            <button
              type="button"
              aria-label={locale === 'fr' ? 'Guide rapide & Raccourcis' : 'Quick-Start Guide & Hotkeys'}
              onClick={onOpenGuide}
              title={locale === 'fr' ? 'Guide rapide & Raccourcis' : 'Quick-Start Guide & Hotkeys'}
              className="flex h-7 w-7 items-center justify-center rounded-[2px] text-[#9aa1a9] transition-colors hover:bg-[#262b31] hover:text-[#e6e8ea]"
            >
              <HelpCircle className="h-3.5 w-3.5" />
            </button>
          )}

          <button
            type="button"
            aria-label={t.nav.settings}
            onClick={() => onSelectTab('settings')}
            title={t.nav.settings}
            className={`flex h-7 w-7 items-center justify-center rounded-[2px] transition-colors ${
              activeTab === 'settings'
                ? 'bg-[rgba(201,74,56,0.16)] text-[#eceef0]'
                : 'text-[#9aa1a9] hover:bg-[#262b31] hover:text-[#e6e8ea]'
            }`}
          >
            <Settings className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            aria-label={locale === 'fr' ? 'Switch to English' : 'Passer en Français'}
            onClick={onToggleLocale}
            title={locale === 'fr' ? 'Switch to English' : 'Passer en Français'}
            className="flex h-7 items-center rounded-[2px] px-2 font-mono-num text-[10px] font-semibold text-[#9aa1a9] transition-colors hover:bg-[#262b31] hover:text-[#eceef0]"
          >
            {locale.toUpperCase()}
          </button>
        </div>

        {/* Frameless Window Controls */}
        {isOverlay ? (
          <button
            type="button"
            onClick={() => void hideOverlay()}
            className="ml-1 flex h-7 items-center gap-1.5 rounded-[2px] border border-[#d94c3d]/40 bg-[#d94c3d]/12 px-2.5 font-mono-num text-[10px] font-semibold text-[#e6aba8] transition-colors hover:bg-[#d94c3d]/25"
          >
            <span>ESC</span>
            <X className="h-3.5 w-3.5" />
          </button>
        ) : (
          <div className="ml-1 flex items-center border-l border-[#2d333a] pl-1.5">
            <button
              type="button"
              onClick={() => void minimizeCurrentWindow()}
              aria-label="Minimize"
              className="flex h-7 w-7 items-center justify-center rounded-[2px] text-[#9aa1a9] transition-colors hover:bg-[#252a30] hover:text-[#e6e8ea]"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => void toggleMaximizeCurrentWindow()}
              aria-label="Maximize"
              className="flex h-7 w-7 items-center justify-center rounded-[2px] text-[#9aa1a9] transition-colors hover:bg-[#252a30] hover:text-[#e6e8ea]"
            >
              <Square className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={() => void closeCurrentWindow()}
              aria-label="Close"
              className="flex h-7 w-7 items-center justify-center rounded-[2px] text-[#9aa1a9] transition-colors hover:bg-[#b53732] hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>
    </header>
  );
});
