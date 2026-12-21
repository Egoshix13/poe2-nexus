import React, { useState } from 'react';
import {
  ALVA_LEAGUES,
  BRAND,
  BUILD_ARCHETYPES,
  getDefaultFatalIdsForArchetype,
  type AlvaLeague,
  type AppSettings,
  type BuildArchetypeId,
  type CoWLeague,
  type Locale,
} from '@poe2-nexus/shared';
import {
  ArrowRight,
  Coins,
  ExternalLink,
  Filter,
  Map as MapIcon,
  ShieldCheck,
  SlidersHorizontal,
  X,
  Zap,
} from 'lucide-react';
import { openPoeUrl } from '../../lib/bridge';
import {
  LS_WAYSTONE_PROFILE,
  loadWaystoneProfile,
  saveWaystoneProfile,
  type SavedWaystoneProfile,
} from '../../lib/waystoneProfile';
import { ONBOARDING_STORAGE_KEY } from '../../lib/constants';
import { NexusCrest } from './Sigils';

interface WelcomeGuideModalProps {
  open: boolean;
  settings: AppSettings;
  onClose: () => void;
  onUpdateSettings: (next: AppSettings) => Promise<void>;
  onJumpToTab: (tab: 'war-map' | 'alva' | 'price-check' | 'tools') => void;
  onTryDemoPriceCheck: () => void;
}

export const WelcomeGuideModal: React.FC<WelcomeGuideModalProps> = ({
  open,
  settings,
  onClose,
  onUpdateSettings,
  onJumpToTab,
  onTryDemoPriceCheck,
}) => {
  const [wsProfile, setWsProfile] = useState<SavedWaystoneProfile>(() => loadWaystoneProfile());

  React.useEffect(() => {
    if (!open) return;
    setWsProfile(loadWaystoneProfile());
    const syncCustom = () => setWsProfile(loadWaystoneProfile());
    const syncStorage = (e: StorageEvent) => {
      if (!e.key || e.key === LS_WAYSTONE_PROFILE) setWsProfile(loadWaystoneProfile());
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        try {
          localStorage.setItem(ONBOARDING_STORAGE_KEY, '1');
        } catch {
          // ignore
        }
        onClose();
      }
    };
    window.addEventListener('storage', syncStorage);
    window.addEventListener('nexus:waystone-profile-changed', syncCustom);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('storage', syncStorage);
      window.removeEventListener('nexus:waystone-profile-changed', syncCustom);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  const isFr = settings.locale === 'fr';

  const handleDismiss = () => {
    try {
      localStorage.setItem(ONBOARDING_STORAGE_KEY, '1');
    } catch {
      // ignore
    }
    onClose();
  };

  const handleLocale = (loc: Locale) => {
    void onUpdateSettings({ ...settings, locale: loc });
  };

  const handleLeague = (league: AlvaLeague) => {
    const warLeague: CoWLeague =
      league === 'HC Conquerors of Wraeclast'
        ? 'HC Conquerors of Wraeclast'
        : 'Conquerors of Wraeclast';
    void onUpdateSettings({
      ...settings,
      defaultAlvaLeague: league,
      defaultWarLeague: warLeague,
    });
  };

  const handleArchetype = (arch: BuildArchetypeId) => {
    const next: SavedWaystoneProfile = {
      archetype: arch,
      fatalModIds: getDefaultFatalIdsForArchetype(arch),
    };
    setWsProfile(next);
    saveWaystoneProfile(next, 'welcome-guide');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/74 p-4 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) handleDismiss();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={isFr ? 'Bienvenue sur PoE2 Nexus' : 'Welcome to PoE2 Nexus'}
        className="nx-card relative flex max-h-[90vh] w-full max-w-[780px] flex-col overflow-hidden bg-[#161614]"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--nx-border)] bg-[#1a1a18] px-5 py-4">
          <div className="flex items-center gap-3">
            <NexusCrest className="h-7 w-7 shrink-0" />
            <div>
              <div className="flex items-center gap-2">
                <h2 className="font-display text-[15px] font-semibold text-[#ece9e2]">
                  {isFr ? 'Bienvenue sur PoE2 Nexus' : 'Welcome to PoE2 Nexus'}
                </h2>
                <span className="rounded-md border border-[#c99c5e]/30 bg-[#c99c5e]/12 px-1.5 py-0.5 font-mono-num text-[10px] font-medium text-[#d8ae73]">
                  v{BRAND.version}
                </span>
              </div>
              <p className="mt-0.5 text-[12px] text-[#938e85]">
                {isFr
                  ? 'Votre compagnon natif Path of Exile 2 (1.0) sans Alt+Tab — rapide, clair et en lecture seule.'
                  : 'Your native Path of Exile 2 (1.0) companion without Alt+Tab — fast, clear, and read-only.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Close guide"
            className="flex h-7 w-7 items-center justify-center rounded-md text-[#938e85] transition-colors hover:bg-[#232320] hover:text-[#ece9e2]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5 text-xs">
          {/* Quick Setup */}
          <div className="rounded-lg border border-[var(--nx-border)] bg-[#1a1a18] p-4">
            <div className="mb-3 flex items-center gap-2 text-[12px] font-semibold text-[#ece9e2]">
              <SlidersHorizontal className="h-3.5 w-3.5 text-[#c99c5e]" />
              {isFr ? 'Configuration rapide' : 'Quick setup'}
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <span className="text-[11px] font-medium text-[#938e85]">
                  {isFr ? 'Langue' : 'Language'}
                </span>
                <div className="grid grid-cols-2 gap-1.5">
                  {(['fr', 'en'] as const).map((loc) => (
                    <button
                      key={loc}
                      type="button"
                      onClick={() => handleLocale(loc)}
                      className={`h-8 rounded-md border text-[11.5px] font-medium transition-colors ${
                        settings.locale === loc
                          ? 'border-[#c99c5e]/50 bg-[#c99c5e]/15 text-[#ece9e2]'
                          : 'border-[var(--nx-border)] bg-[#131311] text-[#938e85] hover:text-[#ece9e2]'
                      }`}
                    >
                      {loc === 'fr' ? 'Français' : 'English'}
                    </button>
                  ))}
                </div>
              </div>

              <label className="space-y-1.5">
                <span className="text-[11px] font-medium text-[#938e85]">
                  {isFr ? 'Ligue PoE2' : 'PoE2 League'}
                </span>
                <select
                  value={settings.defaultAlvaLeague}
                  onChange={(e) => handleLeague(e.target.value as AlvaLeague)}
                  className="nx-select h-8 w-full px-2.5 text-[12px]"
                >
                  {ALVA_LEAGUES.map((l) => (
                    <option key={l} value={l}>
                      {l}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1.5">
                <span className="text-[11px] font-medium text-[#938e85]">
                  {isFr ? 'Défense du build' : 'Build defense'}
                </span>
                <select
                  value={wsProfile.archetype}
                  onChange={(e) => handleArchetype(e.target.value as BuildArchetypeId)}
                  className="nx-select h-8 w-full px-2.5 text-[12px]"
                >
                  {BUILD_ARCHETYPES.map((a) => (
                    <option key={a.id} value={a.id}>
                      {isFr ? a.labelFr : a.labelEn}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>

          {/* 4 Core Features */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col justify-between rounded-lg border border-[var(--nx-border)] bg-[#1a1a18] p-4 transition-colors hover:border-[var(--nx-border-strong)]">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 text-[12.5px] font-semibold text-[#ece9e2]">
                    <Zap className="h-3.5 w-3.5 text-[#c99c5e]" />
                    {isFr ? 'Estimer un objet en jeu' : 'Instant in-game price check'}
                  </span>
                  <kbd className="nx-kbd">{settings.hotkeys.priceCheck}</kbd>
                </div>
                <p className="mt-2 text-[12px] leading-relaxed text-[#938e85]">
                  {isFr
                    ? `Survolez un objet, une devise ou une Waystone dans PoE2 et appuyez sur ${settings.hotkeys.priceCheck} pour voir le prix réel, les paliers T1/T2 et les mods dangereux.`
                    : `Hover any item, currency, or Waystone in PoE2 and press ${settings.hotkeys.priceCheck} to see live prices, T1/T2 tiers, open affixes, and map hazards.`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  handleDismiss();
                  onTryDemoPriceCheck();
                }}
                className="mt-3 flex items-center gap-1.5 text-[11.5px] font-medium text-[#d8ae73] transition-colors hover:text-[#ece9e2]"
              >
                {isFr ? 'Essayer un exemple' : 'Try a live demo item'}
                <ArrowRight className="h-3 w-3" />
              </button>
            </div>

            <div className="flex flex-col justify-between rounded-lg border border-[var(--nx-border)] bg-[#1a1a18] p-4 transition-colors hover:border-[var(--nx-border-strong)]">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 text-[12.5px] font-semibold text-[#ece9e2]">
                    <Coins className="h-3.5 w-3.5 text-[#4eae80]" />
                    {isFr ? 'Économie Alva & 24h' : 'Alva prices & 24h movers'}
                  </span>
                  <kbd className="nx-kbd">{settings.hotkeys.openAlva}</kbd>
                </div>
                <p className="mt-2 text-[12px] leading-relaxed text-[#938e85]">
                  {isFr
                    ? 'Suivez les taux Divine / Exalted / Chaos, les plus fortes hausses 24h, les spreads et les boucles d’arbitrage sur 3 300+ marchés officiels.'
                    : 'Track live Divine / Exalted / Chaos rates, 24h movers, clean trading spreads, and triangular arbitrage across 3,300+ official markets.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  handleDismiss();
                  onJumpToTab('alva');
                }}
                className="mt-3 flex items-center gap-1.5 text-[11.5px] font-medium text-[#7fd1a8] transition-colors hover:text-[#ece9e2]"
              >
                {isFr ? 'Ouvrir Économie Alva' : 'Open Alva Economy'}
                <ArrowRight className="h-3 w-3" />
              </button>
            </div>

            <div className="flex flex-col justify-between rounded-lg border border-[var(--nx-border)] bg-[#1a1a18] p-4 transition-colors hover:border-[var(--nx-border-strong)]">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 text-[12.5px] font-semibold text-[#ece9e2]">
                    <Filter className="h-3.5 w-3.5 text-[#6b9bc3]" />
                    {isFr ? 'Regex & Antisèches' : 'Waystone regex & guides'}
                  </span>
                  <kbd className="nx-kbd">Ctrl+F</kbd>
                </div>
                <p className="mt-2 text-[12px] leading-relaxed text-[#938e85]">
                  {isFr
                    ? 'Générez votre regex anti-mort en 2 clics pour le coffre et les marchands PoE2, plus nos antisèches Sekhemas, Chaos et paliers iLvl.'
                    : 'Build safe Waystone & vendor regex filters in 2 clicks to paste into PoE2, plus built-in Sekhemas, Chaos Trials, and crafting cheat sheets.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  handleDismiss();
                  onJumpToTab('tools');
                }}
                className="mt-3 flex items-center gap-1.5 text-[11.5px] font-medium text-[#8db9dd] transition-colors hover:text-[#ece9e2]"
              >
                {isFr ? 'Ouvrir Regex & Outils' : 'Open Regex & Tools'}
                <ArrowRight className="h-3 w-3" />
              </button>
            </div>

            <div className="flex flex-col justify-between rounded-lg border border-[var(--nx-border)] bg-[#1a1a18] p-4 transition-colors hover:border-[var(--nx-border-strong)]">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 text-[12.5px] font-semibold text-[#ece9e2]">
                    <MapIcon className="h-3.5 w-3.5 text-[#d85c5c]" />
                    {isFr ? 'War Map, Overlay & Builds' : 'War Map, overlay & builds'}
                  </span>
                  <kbd className="nx-kbd">{settings.hotkeys.toggleOverlay}</kbd>
                </div>
                <p className="mt-2 text-[12px] leading-relaxed text-[#938e85]">
                  {isFr
                    ? `Ouvrez l’overlay au-dessus de PoE2 (${settings.hotkeys.toggleOverlay}, Échap pour fermer), suivez les Lunes de Sang, vos builds PoB2 et vos filtres.`
                    : `Pop open the overlay over PoE2 (${settings.hotkeys.toggleOverlay}, ESC to hide), track Blood Moons, inspect PoB2 builds, and audit loot filters.`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  handleDismiss();
                  onJumpToTab('war-map');
                }}
                className="mt-3 flex items-center gap-1.5 text-[11.5px] font-medium text-[#e69494] transition-colors hover:text-[#ece9e2]"
              >
                {isFr ? 'Explorer la War Map' : 'Explore War Map'}
                <ArrowRight className="h-3 w-3" />
              </button>
            </div>
          </div>

          {/* Hotkey Cheat Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--nx-border)] bg-[#131311] px-3.5 py-2.5 text-[11px] text-[#938e85]">
            <span className="flex items-center gap-1.5 text-[#7fd1a8]">
              <ShieldCheck className="h-3.5 w-3.5" />
              {isFr
                ? '100 % gratuit · Zéro Overwolf · Non affilié à Grinding Gear Games'
                : '100% Free · Zero Overwolf · Not affiliated with Grinding Gear Games'}
            </span>
            <div className="flex flex-wrap items-center gap-3">
              <span>
                <kbd className="nx-kbd">{settings.hotkeys.priceCheck}</kbd> {isFr ? 'Prix' : 'Price'}
              </span>
              <span>
                <kbd className="nx-kbd">{settings.hotkeys.toggleOverlay}</kbd> Overlay
              </span>
              <span>
                <kbd className="nx-kbd">{settings.hotkeys.toggleHud}</kbd> HUD
              </span>
              <span>
                <kbd className="nx-kbd">ESC</kbd> {isFr ? 'Fermer' : 'Hide'}
              </span>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-[var(--nx-border)] bg-[#1a1a18] px-5 py-3">
          <button
            type="button"
            onClick={() => void openPoeUrl(BRAND.discordUrl).catch(() => {})}
            className="nx-btn flex h-8 items-center gap-1.5 px-3 text-[11.5px]"
          >
            <span>{isFr ? 'Rejoindre le Discord' : 'Join Discord'}</span>
            <ExternalLink className="h-3 w-3 opacity-70" />
          </button>

          <button
            type="button"
            onClick={handleDismiss}
            className="nx-btn-gold flex h-8 items-center gap-1.5 px-4 text-[12px]"
          >
            {isFr ? 'Commencer' : 'Get started'}
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
