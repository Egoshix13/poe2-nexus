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
      className="relative flex h-[50px] shrink-0 items-center justify-between gap-3 border-b border-white/[0.06] bg-[#0e1016]/98 px-3.5 select-none"
    >
      {/* Left: Brand Lockup + Clean 4-Pill Primary Navigation */}
      <div className="flex min-w-0 items-center gap-4">
        <div className="flex shrink-0 items-center gap-2.5">
          <NexusCrest className="h-6 w-6 shrink-0" />
          <span className="font-display text-[12.5px] font-bold tracking-[0.12em] text-[#f4e3bd] uppercase whitespace-nowrap">
            {BRAND.displayName}
          </span>
        </div>

        <nav className="flex items-center gap-1 rounded-xl border border-white/[0.06] bg-[#141720] p-1">
          {primaryNav.map((tab) => (
            <button
              key={tab.id}
              type="button"
              aria-current={tab.active ? 'page' : undefined}
              onClick={() => onSelectTab(tab.id)}
              title={tab.hotkey ? `${tab.label} (${tab.hotkey})` : tab.label}
              className={`flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11.5px] font-medium whitespace-nowrap transition-[background-color,color,box-shadow] duration-150 ${
                tab.active
                  ? 'bg-gradient-to-b from-[#c8a258]/28 to-[#c8a258]/14 text-[#f8e9c6] shadow-[inset_0_1px_0_rgba(255,240,200,0.2)] ring-1 ring-[#c8a258]/40'
                  : 'text-stone-400 hover:bg-white/[0.05] hover:text-stone-100'
              }`}
            >
              <span className={tab.active ? 'text-[#e4c580]' : 'opacity-75'}>{tab.icon}</span>
              <span>{tab.label}</span>
            </button>
          ))}
        </nav>
      </div>

      {/* Right: Soft Anchor Pill + Subtle Utility Icons + Frameless Window Controls */}
      <div className="flex shrink-0 items-center gap-1.5">
        {/* Live Anchor Currency Pill (Wide screens) */}
        {alvaOverview && alvaOverview.latestHourTs > 0 && (
          <div
            title={sourceMode === 'worker' ? t.app.workerMode : t.app.directMode}
            className="hidden items-center gap-2 rounded-full border border-white/[0.06] bg-[#141720] px-3 py-1 text-[11px] xl:flex"
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                sourceMode === 'worker' ? 'bg-[#3db885]' : 'bg-[#c8a258]'
              }`}
            />
            <span className="flex items-center gap-1 font-mono-num text-[#e4c580]">
              {DIV_ICON && <img src={DIV_ICON} alt="" className="h-3.5 w-3.5 object-contain" />}
              1
            </span>
            <span className="text-stone-600">=</span>
            <span className="flex items-center gap-1 font-mono-num text-stone-200">
              {EXA_ICON && <img src={EXA_ICON} alt="" className="h-3.5 w-3.5 object-contain" />}
              {alvaOverview.coreRates.exaltedPerDivine.toFixed(0)}
            </span>
          </div>
        )}

        {/* Update Pill (Only visible when a newer release exists) */}
        {releaseInfo?.updateAvailable && (
          <button
            type="button"
            onClick={() => {
              if (onOpenUpdateModal) onOpenUpdateModal();
              else void openPoeUrl(releaseInfo.releaseUrl);
            }}
            title={`${t.settings.updateAvailable}: v${releaseInfo.latestVersion}`}
            className="flex items-center gap-1 rounded-full border border-[#3db885]/45 bg-[#3db885]/15 px-2.5 py-1 font-mono-num text-[10px] font-semibold text-[#8be9c0] transition-colors hover:bg-[#3db885]/25"
          >
            <ArrowUpCircle className="h-3.5 w-3.5" />
            <span>v{releaseInfo.latestVersion}</span>
          </button>
        )}

        {/* Discreet Golden Support Pill (Ko-fi — 100% optional, funds SmartScreen cert & Guild Bot) */}
        <button
          type="button"
          onClick={() => void openPoeUrl(BRAND.kofiUrl)}
          title={
            locale === 'fr'
              ? 'Soutenir PoE2 Nexus sur Ko-fi (Certificat SmartScreen & Bot Guilde 24/7)'
              : 'Support PoE2 Nexus on Ko-fi (SmartScreen Signing & 24/7 Guild Bot)'
          }
          className="flex h-7.5 items-center gap-1.5 rounded-full border border-[#c8a258]/40 bg-[#c8a258]/12 px-2.5 text-[10.5px] font-medium text-[#f2dfb3] transition-colors hover:border-[#e4c580] hover:bg-[#c8a258]/22 hover:text-[#fff6dc]"
        >
          <Heart className="h-3.5 w-3.5 fill-[#e4c580]/30 text-[#e4c580]" />
          <span className="hidden md:inline">{locale === 'fr' ? 'Soutenir' : 'Support'}</span>
        </button>

        {/* Compact Utility Icon Group */}
        <div className="flex items-center gap-0.5 rounded-xl border border-white/[0.06] bg-[#141720] p-1">
          <button
            type="button"
            aria-label={locale === 'fr' ? 'Patch Notes & Annonces PoE2' : 'PoE2 Patch Notes & News'}
            onClick={() => onSelectTab('news')}
            title={locale === 'fr' ? 'Patch Notes & Annonces PoE2' : 'PoE2 Patch Notes & News'}
            className={`relative flex h-7 w-7 items-center justify-center rounded-lg transition-colors ${
              activeTab === 'news'
                ? 'bg-[#c8a258]/20 text-[#f2dfb3]'
                : 'text-stone-400 hover:bg-white/[0.06] hover:text-stone-100'
            }`}
          >
            <Newspaper className="h-3.5 w-3.5" />
            {hasUnreadNews && (
              <span className="absolute top-1 right-1 h-2 w-2 rounded-full bg-[#3db885] ring-2 ring-[#141720]" />
            )}
          </button>

          <button
            type="button"
            aria-label={t.nav.alerts}
            onClick={() => onSelectTab('alerts')}
            title={t.nav.alerts}
            className={`relative flex h-7 w-7 items-center justify-center rounded-lg transition-colors ${
              activeTab === 'alerts'
                ? 'bg-[#c8a258]/20 text-[#f2dfb3]'
                : 'text-stone-400 hover:bg-white/[0.06] hover:text-stone-100'
            }`}
          >
            <Bell className="h-3.5 w-3.5" />
            {alertCount > 0 && (
              <span className="absolute -top-0.5 -right-0.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-[#c8a258] px-1 font-mono-num text-[8.5px] font-bold text-[#0b0c10]">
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
                className="flex h-7 items-center gap-1 rounded-lg px-2 text-[10.5px] font-medium text-stone-400 transition-colors hover:bg-white/[0.06] hover:text-[#e4c580]"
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
                className={`flex h-7 w-7 items-center justify-center rounded-lg transition-colors ${
                  settings.hud.enabled
                    ? 'bg-[#c8a258]/20 text-[#e4c580]'
                    : 'text-stone-400 hover:bg-white/[0.06] hover:text-stone-100'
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
            className={`relative flex h-7 w-7 items-center justify-center rounded-lg transition-colors ${
              activeTab === 'oauth-profile'
                ? 'bg-[#c8a258]/20 text-[#f2dfb3]'
                : 'text-stone-400 hover:bg-white/[0.06] hover:text-stone-100'
            }`}
          >
            <User className="h-3.5 w-3.5" />
            {oauthConnected && (
              <span className="absolute right-1 bottom-1 h-1.5 w-1.5 rounded-full bg-[#3db885]" />
            )}
          </button>

          {onOpenGuide && (
            <button
              type="button"
              aria-label={locale === 'fr' ? 'Guide rapide & Raccourcis' : 'Quick-Start Guide & Hotkeys'}
              onClick={onOpenGuide}
              title={locale === 'fr' ? 'Guide rapide & Raccourcis' : 'Quick-Start Guide & Hotkeys'}
              className="flex h-7 w-7 items-center justify-center rounded-lg text-stone-400 transition-colors hover:bg-white/[0.06] hover:text-[#e4c580]"
            >
              <HelpCircle className="h-3.5 w-3.5" />
            </button>
          )}

          <button
            type="button"
            aria-label={t.nav.settings}
            onClick={() => onSelectTab('settings')}
            title={t.nav.settings}
            className={`flex h-7 w-7 items-center justify-center rounded-lg transition-colors ${
              activeTab === 'settings'
                ? 'bg-[#c8a258]/20 text-[#f2dfb3]'
                : 'text-stone-400 hover:bg-white/[0.06] hover:text-stone-100'
            }`}
          >
            <Settings className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            aria-label={locale === 'fr' ? 'Switch to English' : 'Passer en Français'}
            onClick={onToggleLocale}
            title={locale === 'fr' ? 'Switch to English' : 'Passer en Français'}
            className="flex h-7 items-center rounded-lg px-2 font-mono-num text-[10px] font-semibold text-[#c8a258] transition-colors hover:bg-white/[0.06] hover:text-[#f2dfb3]"
          >
            {locale.toUpperCase()}
          </button>
        </div>

        {/* Frameless Window Controls */}
        {isOverlay ? (
          <button
            type="button"
            onClick={() => void hideOverlay()}
            className="flex h-8 items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-950/50 px-3 font-mono-num text-[10px] font-semibold text-rose-200 transition-colors hover:bg-rose-900/70"
          >
            <span>ESC</span>
            <X className="h-3.5 w-3.5" />
          </button>
        ) : (
          <div className="ml-1 flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => void minimizeCurrentWindow()}
              aria-label="Minimize"
              className="flex h-7 w-8 items-center justify-center rounded-lg text-stone-400 transition-colors hover:bg-white/[0.07] hover:text-stone-100"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => void toggleMaximizeCurrentWindow()}
              aria-label="Maximize"
              className="flex h-7 w-8 items-center justify-center rounded-lg text-stone-400 transition-colors hover:bg-white/[0.07] hover:text-stone-100"
            >
              <Square className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={() => void closeCurrentWindow()}
              aria-label="Close"
              className="flex h-7 w-8 items-center justify-center rounded-lg text-stone-400 transition-colors hover:bg-[#c83232] hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>
    </header>
  );
});
