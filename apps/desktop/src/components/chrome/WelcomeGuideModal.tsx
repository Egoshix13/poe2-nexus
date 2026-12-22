import React, { useRef, useState } from 'react';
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
import { useDialogFocus } from '../../hooks/useDialogFocus';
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
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useDialogFocus(open, dialogRef);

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
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={isFr ? 'Bienvenue sur PoE2 Nexus' : 'Welcome to PoE2 Nexus'}
        className="nx-card relative flex max-h-[90vh] w-full max-w-[780px] flex-col overflow-hidden bg-bar outline-none"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-line bg-surface px-5 py-4">
          <div className="flex items-center gap-3">
            <NexusCrest className="h-7 w-7 shrink-0" />
            <div>
              <div className="flex items-center gap-2">
                <h2 className="font-display text-heading font-semibold text-ink">
                  {isFr ? 'Bienvenue sur PoE2 Nexus' : 'Welcome to PoE2 Nexus'}
                </h2>
                <span className="rounded-md border border-accent/30 bg-accent/12 px-1.5 py-0.5 font-mono-num text-small font-medium text-accent-hi">
                  v{BRAND.version}
                </span>
              </div>
              <p className="mt-0.5 text-lead text-ink-3">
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
            className="flex h-7 w-7 items-center justify-center rounded-md text-ink-3 transition-colors hover:bg-raised hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5 text-body">
          {/* Quick Setup */}
          <div className="rounded-lg border border-line bg-surface p-4">
            <div className="mb-3 flex items-center gap-2 text-lead font-semibold text-ink">
              <SlidersHorizontal className="h-3.5 w-3.5 text-accent" />
              {isFr ? 'Configuration rapide' : 'Quick setup'}
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <span className="text-body font-medium text-ink-3">
                  {isFr ? 'Langue' : 'Language'}
                </span>
                <div className="grid grid-cols-2 gap-1.5">
                  {(['fr', 'en'] as const).map((loc) => (
                    <button
                      key={loc}
                      type="button"
                      onClick={() => handleLocale(loc)}
                      className={`h-8 rounded-md border text-body font-medium transition-colors ${
                        settings.locale === loc
                          ? 'border-accent/50 bg-accent/15 text-ink'
                          : 'border-line bg-inset text-ink-3 hover:text-ink'
                      }`}
                    >
                      {loc === 'fr' ? 'Français' : 'English'}
                    </button>
                  ))}
                </div>
              </div>

              <label className="space-y-1.5">
                <span className="text-body font-medium text-ink-3">
                  {isFr ? 'Ligue PoE2' : 'PoE2 League'}
                </span>
                <select
                  value={settings.defaultAlvaLeague}
                  onChange={(e) => handleLeague(e.target.value as AlvaLeague)}
                  className="nx-select h-8 w-full px-2.5 text-lead"
                >
                  {ALVA_LEAGUES.map((l) => (
                    <option key={l} value={l}>
                      {l}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1.5">
                <span className="text-body font-medium text-ink-3">
                  {isFr ? 'Défense du build' : 'Build defense'}
                </span>
                <select
                  value={wsProfile.archetype}
                  onChange={(e) => handleArchetype(e.target.value as BuildArchetypeId)}
                  className="nx-select h-8 w-full px-2.5 text-lead"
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
            <div className="flex flex-col justify-between rounded-lg border border-line bg-surface p-4 transition-colors hover:border-line-strong">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 text-lead font-semibold text-ink">
                    <Zap className="h-3.5 w-3.5 text-accent" />
                    {isFr ? 'Estimer un objet en jeu' : 'Instant in-game price check'}
                  </span>
                  <kbd className="nx-kbd">{settings.hotkeys.priceCheck}</kbd>
                </div>
                <p className="mt-2 text-lead leading-relaxed text-ink-3">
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
                className="mt-3 flex items-center gap-1.5 text-body font-medium text-accent-hi transition-colors hover:text-ink"
              >
                {isFr ? 'Essayer un exemple' : 'Try a live demo item'}
                <ArrowRight className="h-3 w-3" />
              </button>
            </div>

            <div className="flex flex-col justify-between rounded-lg border border-line bg-surface p-4 transition-colors hover:border-line-strong">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 text-lead font-semibold text-ink">
                    <Coins className="h-3.5 w-3.5 text-gain" />
                    {isFr ? 'Économie Alva & 24h' : 'Alva prices & 24h movers'}
                  </span>
                  <kbd className="nx-kbd">{settings.hotkeys.openAlva}</kbd>
                </div>
                <p className="mt-2 text-lead leading-relaxed text-ink-3">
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
                className="mt-3 flex items-center gap-1.5 text-body font-medium text-gain-hi transition-colors hover:text-ink"
              >
                {isFr ? 'Ouvrir Économie Alva' : 'Open Alva Economy'}
                <ArrowRight className="h-3 w-3" />
              </button>
            </div>

            <div className="flex flex-col justify-between rounded-lg border border-line bg-surface p-4 transition-colors hover:border-line-strong">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 text-lead font-semibold text-ink">
                    <Filter className="h-3.5 w-3.5 text-info" />
                    {isFr ? 'Regex & Antisèches' : 'Waystone regex & guides'}
                  </span>
                  <kbd className="nx-kbd">Ctrl+F</kbd>
                </div>
                <p className="mt-2 text-lead leading-relaxed text-ink-3">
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
                className="mt-3 flex items-center gap-1.5 text-body font-medium text-info-hi transition-colors hover:text-ink"
              >
                {isFr ? 'Ouvrir Regex & Outils' : 'Open Regex & Tools'}
                <ArrowRight className="h-3 w-3" />
              </button>
            </div>

            <div className="flex flex-col justify-between rounded-lg border border-line bg-surface p-4 transition-colors hover:border-line-strong">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 text-lead font-semibold text-ink">
                    <MapIcon className="h-3.5 w-3.5 text-loss" />
                    {isFr ? 'War Map, Overlay & Builds' : 'War Map, overlay & builds'}
                  </span>
                  <kbd className="nx-kbd">{settings.hotkeys.toggleOverlay}</kbd>
                </div>
                <p className="mt-2 text-lead leading-relaxed text-ink-3">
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
                className="mt-3 flex items-center gap-1.5 text-body font-medium text-loss-hi transition-colors hover:text-ink"
              >
                {isFr ? 'Explorer la War Map' : 'Explore War Map'}
                <ArrowRight className="h-3 w-3" />
              </button>
            </div>
          </div>

          {/* Hotkey Cheat Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-inset px-3.5 py-2.5 text-body text-ink-3">
            <span className="flex items-center gap-1.5 text-gain-hi">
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
        <div className="flex items-center justify-between border-t border-line bg-surface px-5 py-3">
          <button
            type="button"
            onClick={() => void openPoeUrl(BRAND.discordUrl).catch(() => {})}
            className="nx-btn flex h-8 items-center gap-1.5 px-3 text-body"
          >
            <span>{isFr ? 'Rejoindre le Discord' : 'Join Discord'}</span>
            <ExternalLink className="h-3 w-3 opacity-70" />
          </button>

          <button
            type="button"
            onClick={handleDismiss}
            className="nx-btn-primary flex h-8 items-center gap-1.5 px-4 text-lead"
          >
            {isFr ? 'Commencer' : 'Get started'}
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
