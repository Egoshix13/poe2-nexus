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
  Eye,
  HelpCircle,
  LayoutGrid,
  Minus,
  Settings,
  Square,
  User,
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
}

const DIV_ICON = resolveCatalogItem(CORE_CURRENCY_IDS.divine).icon;
const EXA_ICON = resolveCatalogItem(CORE_CURRENCY_IDS.exalted).icon;
const CHA_ICON = resolveCatalogItem(CORE_CURRENCY_IDS.chaos).icon;

export const TopBar: React.FC<TopBarProps> = ({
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
}) => {
  const t = getDictionary(locale);

  const tabs: { id: PrimaryTab; label: string; hotkey?: string; badge?: number }[] = [
    { id: 'war-map', label: t.nav.warMap, hotkey: settings.hotkeys.openWarMap },
    { id: 'alva', label: t.nav.alva, hotkey: settings.hotkeys.openAlva },
    { id: 'price-check', label: t.nav.priceCheck, hotkey: settings.hotkeys.priceCheck },
    { id: 'tools', label: t.nav.tools },
    { id: 'build-planner', label: t.nav.builds },
    { id: 'loot-filters', label: t.nav.filters },
    { id: 'alerts', label: t.nav.alerts, badge: alertCount },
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
      className="relative flex h-[42px] shrink-0 items-stretch justify-between border-b border-[#c8a258]/30 bg-gradient-to-b from-[#0d0c10] to-[#08080a] select-none"
    >
      <div className="pointer-events-none absolute top-0 right-0 left-0 h-[1px] bg-gradient-to-r from-transparent via-[#c8a258]/40 to-transparent" />
      {/* Left: Brand Seal + Sharp Game-Client Tabs */}
      <div className="flex min-w-0 items-stretch">
        <div className="flex shrink-0 items-center gap-2 border-r border-white/[0.08] px-2.5 xl:px-3">
          <NexusCrest className="h-5 w-5 shrink-0" />
          <div className="flex items-baseline gap-1.5">
            <span className="font-display text-[11.5px] font-bold tracking-[0.13em] text-[#f2dfb3] uppercase whitespace-nowrap">
              {BRAND.displayName}
            </span>
            <span className="hidden font-mono-num text-[9px] text-[#c8a258] xl:inline">
              v{BRAND.version}
            </span>
          </div>
        </div>

        <nav className="flex min-w-0 items-stretch overflow-x-auto">
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onSelectTab(tab.id)}
                className={`relative flex shrink-0 items-center gap-1.5 border-r border-white/[0.06] px-2.5 text-[10px] font-semibold tracking-[0.06em] uppercase whitespace-nowrap transition-colors xl:px-3 xl:text-[10.5px] ${
                  active
                    ? 'bg-gradient-to-b from-[#171410] to-[#100f0d] text-[#f6e6be]'
                    : 'text-stone-400 hover:bg-white/[0.03] hover:text-stone-100'
                }`}
              >
                <span>{tab.label}</span>
                {tab.badge !== undefined && tab.badge > 0 && (
                  <span className="font-mono-num bg-[#c8a258]/20 px-1 py-0.5 text-[9px] text-[#e4c580] ring-1 ring-[#c8a258]/40">
                    {tab.badge}
                  </span>
                )}
                {tab.hotkey && !active && (
                  <span className="hidden font-mono-num text-[9px] text-stone-600 2xl:inline">
                    {tab.hotkey}
                  </span>
                )}
                {active && (
                  <span className="absolute right-0 bottom-0 left-0 h-[2px] bg-[#e4c580] shadow-[0_0_10px_rgba(228,197,128,0.75)]" />
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Right: Live Market Anchor Ticker + Quick Controls + Native Window Controls */}
      <div className="flex shrink-0 items-stretch">
        {/* Live Anchor Currency Ticker */}
        {alvaOverview && alvaOverview.latestHourTs > 0 && (
          <div className="hidden items-center gap-2 border-l border-white/[0.08] bg-[#070708]/70 px-2.5 text-[10.5px] 2xl:flex">
            <span className="flex items-center gap-1 font-mono-num text-[#e4c580]">
              {DIV_ICON && <img src={DIV_ICON} alt="" className="h-3.5 w-3.5 object-contain" />}
              1
            </span>
            <span className="text-stone-600">=</span>
            <span className="flex items-center gap-1 font-mono-num text-stone-200">
              {EXA_ICON && <img src={EXA_ICON} alt="" className="h-3.5 w-3.5 object-contain" />}
              {alvaOverview.coreRates.exaltedPerDivine.toFixed(1)}
            </span>
            <span className="text-stone-700">|</span>
            <span className="flex items-center gap-1 font-mono-num text-[#7cc4e8]">
              {CHA_ICON && <img src={CHA_ICON} alt="" className="h-3.5 w-3.5 object-contain" />}
              {alvaOverview.coreRates.chaosPerDivine.toFixed(1)}
            </span>
          </div>
        )}

        {/* Live Data Source Indicator */}
        <div
          title={sourceMode === 'worker' ? t.app.workerMode : t.app.directMode}
          className="hidden items-center gap-1.5 border-l border-white/[0.08] px-2 font-mono-num text-[9.5px] tracking-wider whitespace-nowrap text-stone-400 uppercase 2xl:flex"
        >
          <span
            className={`h-1.5 w-1.5 shrink-0 ${
              sourceMode === 'worker' ? 'bg-[#3db885]' : 'bg-[#c8a258]'
            }`}
          />
          {sourceMode === 'worker' ? t.app.workerMode : t.app.directMode}
        </div>

        {/* Help Guide, Account & Settings Utility Buttons */}
        <div className="flex items-stretch border-l border-white/[0.08]">
          {releaseInfo?.updateAvailable && (
            <button
              type="button"
              onClick={() => void openPoeUrl(releaseInfo.releaseUrl)}
              title={`${t.settings.updateAvailable}: v${releaseInfo.latestVersion}`}
              className="flex items-center gap-1 border-r border-white/[0.06] bg-[#c8a258]/15 px-2 font-mono-num text-[9.5px] font-semibold tracking-wider text-[#f2dfb3] transition-colors hover:bg-[#c8a258]/25"
            >
              <ArrowUpCircle className="h-3.5 w-3.5 text-[#3db885]" />
              <span>v{releaseInfo.latestVersion}</span>
            </button>
          )}
          {onOpenGuide && (
            <button
              type="button"
              onClick={onOpenGuide}
              title={locale === 'fr' ? 'Guide de démarrage & Raccourcis (?)' : 'Quick-Start Guide & Hotkeys (?)'}
              className="flex items-center border-r border-white/[0.06] px-2.5 text-stone-400 transition-colors hover:bg-white/[0.04] hover:text-[#e4c580]"
            >
              <HelpCircle className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => onSelectTab('oauth-profile')}
            title={t.nav.account}
            className={`relative flex items-center gap-1.5 px-2.5 text-[10px] font-semibold tracking-wider uppercase transition-colors ${
              activeTab === 'oauth-profile'
                ? 'bg-[#121110] text-[#f2dfb3]'
                : 'text-stone-400 hover:bg-white/[0.04] hover:text-[#e4c580]'
            }`}
          >
            <User className="h-3.5 w-3.5" />
            {oauthConnected && <span className="h-1.5 w-1.5 bg-[#3db885]" />}
            {activeTab === 'oauth-profile' && (
              <span className="absolute right-0 bottom-0 left-0 h-[2px] bg-[#c8a258]" />
            )}
          </button>
          <button
            type="button"
            onClick={() => onSelectTab('settings')}
            title={t.nav.settings}
            className={`relative flex items-center px-2.5 border-l border-white/[0.06] transition-colors ${
              activeTab === 'settings'
                ? 'bg-[#121110] text-[#f2dfb3]'
                : 'text-stone-400 hover:bg-white/[0.04] hover:text-[#e4c580]'
            }`}
          >
            <Settings className="h-3.5 w-3.5" />
            {activeTab === 'settings' && (
              <span className="absolute right-0 bottom-0 left-0 h-[2px] bg-[#c8a258]" />
            )}
          </button>
        </div>

        {/* Overlay & HUD Controls */}
        {!isOverlay && (
          <div className="flex items-stretch border-l border-white/[0.08]">
            <button
              type="button"
              onClick={onOpenOverlay}
              title={`${t.app.overlayHint} (${settings.hotkeys.toggleOverlay})`}
              className="flex items-center gap-1.5 px-2.5 text-[10px] font-medium tracking-wider text-stone-400 uppercase transition-colors hover:bg-white/[0.04] hover:text-[#e4c580]"
            >
              <Eye className="h-3.5 w-3.5" />
              <span className="hidden xl:inline">{t.app.overlayHint}</span>
            </button>
            <button
              type="button"
              onClick={onToggleHud}
              title={`${t.app.hudToggle} (${settings.hotkeys.toggleHud})`}
              className={`flex items-center gap-1.5 border-l border-white/[0.06] px-2.5 text-[10px] font-medium tracking-wider uppercase transition-colors ${
                settings.hud.enabled
                  ? 'bg-[#c8a258]/15 text-[#e4c580]'
                  : 'text-stone-400 hover:bg-white/[0.04] hover:text-[#e4c580]'
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              <span className="hidden xl:inline">HUD</span>
            </button>
          </div>
        )}

        {/* Language Toggle */}
        <button
          type="button"
          onClick={onToggleLocale}
          className="border-l border-white/[0.08] px-2.5 font-mono-num text-[10px] font-semibold tracking-widest text-[#c8a258] hover:bg-white/[0.04] hover:text-[#f2dfb3]"
        >
          {locale.toUpperCase()}
        </button>

        {/* Frameless Window Controls */}
        {isOverlay ? (
          <button
            type="button"
            onClick={() => void hideOverlay()}
            className="flex items-center gap-1.5 border-l border-[#c8a258]/25 bg-[#1a1012] px-3.5 font-mono-num text-[10px] font-semibold tracking-wider text-rose-200 uppercase hover:bg-rose-900/50"
          >
            <span>ESC</span>
            <X className="h-3.5 w-3.5" />
          </button>
        ) : (
          <div className="flex items-stretch border-l border-white/[0.08]">
            <button
              type="button"
              onClick={() => void minimizeCurrentWindow()}
              aria-label="Minimize"
              className="flex w-10 items-center justify-center text-stone-400 hover:bg-white/[0.06] hover:text-stone-100"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => void toggleMaximizeCurrentWindow()}
              aria-label="Maximize"
              className="flex w-10 items-center justify-center text-stone-400 hover:bg-white/[0.06] hover:text-stone-100"
            >
              <Square className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={() => void closeCurrentWindow()}
              aria-label="Close"
              className="flex w-10 items-center justify-center text-stone-400 hover:bg-[#b91c1c] hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>
    </header>
  );
};
