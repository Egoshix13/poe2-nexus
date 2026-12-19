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
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import { openPoeUrl } from '../../lib/bridge';
import {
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
    const sync = () => setWsProfile(loadWaystoneProfile());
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
    window.addEventListener('storage', sync);
    window.addEventListener('nexus:waystone-profile-changed', sync);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('storage', sync);
      window.removeEventListener('nexus:waystone-profile-changed', sync);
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
    saveWaystoneProfile(next);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/78 p-4 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) handleDismiss();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={isFr ? 'Bienvenue sur PoE2 Nexus' : 'Welcome to PoE2 Nexus'}
        className="nx-card relative flex max-h-[90vh] w-full max-w-[780px] flex-col overflow-hidden rounded-2xl border border-[#c8a258]/35 bg-[#0e1017] shadow-[0_24px_80px_rgba(0,0,0,0.85)]"
      >
        {/* Top Gilded Accent Hairline */}
        <div className="h-[2px] w-full bg-gradient-to-r from-transparent via-[#e4c580] to-transparent" />

        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/[0.06] bg-[#121520] px-5 py-3.5">
          <div className="flex items-center gap-3">
            <NexusCrest className="h-7 w-7 shrink-0" />
            <div>
              <div className="flex items-center gap-2">
                <h2 className="font-display text-sm font-bold tracking-[0.14em] text-[#f2dfb3] uppercase">
                  {isFr ? 'Bienvenue sur PoE2 Nexus' : 'Welcome to PoE2 Nexus'}
                </h2>
                <span className="border border-[#c8a258]/40 bg-[#c8a258]/15 px-1.5 py-0.5 font-mono-num text-[9.5px] font-semibold text-[#e4c580]">
                  v{BRAND.version}
                </span>
              </div>
              <p className="text-[11.5px] text-stone-400">
                {isFr
                  ? 'Tout ce qu’il te faut pour Path of Exile 2 (1.0) sans Alt+Tab — simple, rapide et 100 % conforme GGG.'
                  : 'Everything you need for Path of Exile 2 (1.0) without Alt+Tab — fast, beginner-friendly, and 100% GGG ToS safe.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Close guide"
            className="flex h-7 w-7 items-center justify-center border border-white/10 text-stone-400 hover:border-white/25 hover:text-stone-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5 text-xs">
          {/* Step 1: 10-Second Personal Setup */}
          <div className="rounded-xl border border-[#c8a258]/25 bg-[#121520] p-4">
            <div className="mb-2.5 flex items-center gap-2 font-mono-num text-[10px] font-semibold tracking-wider text-[#e4c580] uppercase">
              <Sparkles className="h-3.5 w-3.5" />
              {isFr ? 'Configuration rapide (10 secondes)' : 'Quick Setup (10 Seconds)'}
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {/* Language */}
              <div className="space-y-1">
                <span className="font-mono-num text-[9.5px] text-stone-400 uppercase">
                  {isFr ? 'Langue' : 'Language'}
                </span>
                <div className="grid grid-cols-2 gap-1">
                  {(['fr', 'en'] as const).map((loc) => (
                    <button
                      key={loc}
                      type="button"
                      onClick={() => handleLocale(loc)}
                      className={`h-7 border font-mono-num text-[10.5px] font-semibold uppercase transition-colors ${
                        settings.locale === loc
                          ? 'border-[#c8a258] bg-[#c8a258]/25 text-[#fff2d1]'
                          : 'border-white/10 bg-[#070709] text-stone-400 hover:text-stone-200'
                      }`}
                    >
                      {loc === 'fr' ? 'Français' : 'English'}
                    </button>
                  ))}
                </div>
              </div>

              {/* League */}
              <label className="space-y-1">
                <span className="font-mono-num text-[9.5px] text-stone-400 uppercase">
                  {isFr ? 'Ta Ligue PoE2' : 'Your PoE2 League'}
                </span>
                <select
                  value={settings.defaultAlvaLeague}
                  onChange={(e) => handleLeague(e.target.value as AlvaLeague)}
                  className="nx-select h-7 w-full px-2 text-[11px]"
                >
                  {ALVA_LEAGUES.map((l) => (
                    <option key={l} value={l}>
                      {l}
                    </option>
                  ))}
                </select>
              </label>

              {/* Build Defense Profile for Waystone Radar */}
              <label className="space-y-1">
                <span className="font-mono-num text-[9.5px] text-stone-400 uppercase">
                  {isFr ? 'Défense de ton Build' : 'Your Build Defense'}
                </span>
                <select
                  value={wsProfile.archetype}
                  onChange={(e) => handleArchetype(e.target.value as BuildArchetypeId)}
                  className="nx-select h-7 w-full px-2 text-[11px]"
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

          {/* Step 2: 4 Core Features Explained Simply */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {/* Card 1: Ctrl+E Price Check */}
            <div className="flex flex-col justify-between rounded-xl border border-white/[0.08] bg-[#11131a] p-4 transition-colors hover:border-[#c8a258]/40">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 font-display text-[11px] font-bold text-[#f2dfb3] uppercase">
                    <Zap className="h-3.5 w-3.5 text-[#e4c580]" />
                    {isFr ? '1. Estimer un objet en jeu' : '1. Instant In-Game Price Check'}
                  </span>
                  <kbd className="nx-kbd">{settings.hotkeys.priceCheck}</kbd>
                </div>
                <p className="mt-2 text-[11.5px] leading-relaxed text-stone-400">
                  {isFr
                    ? `Passe ta souris sur n’importe quel objet, devise ou Waystone dans PoE2 et appuie sur ${settings.hotkeys.priceCheck}. Tu vois instantanément le vrai prix, les Tiers (T1/T2), les affixes libres pour crafter et si ta map est dangereuse !`
                    : `Hover any item, currency, or Waystone inside PoE2 and press ${settings.hotkeys.priceCheck}. Instantly see real prices, T1/T2 affix tiers, open craft slots, or whether a Waystone has deadly mods!`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  handleDismiss();
                  onTryDemoPriceCheck();
                }}
                className="mt-3 flex items-center gap-1 font-mono-num text-[10px] font-semibold text-[#e4c580] uppercase hover:text-[#fff2d1]"
              >
                {isFr ? 'Essayer un exemple maintenant' : 'Try live demo item now'}
                <ArrowRight className="h-3 w-3" />
              </button>
            </div>

            {/* Card 2: Alva Economy */}
            <div className="flex flex-col justify-between rounded-xl border border-white/[0.08] bg-[#11131a] p-4 transition-colors hover:border-[#c8a258]/40">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 font-display text-[11px] font-bold text-[#f2dfb3] uppercase">
                    <Coins className="h-3.5 w-3.5 text-[#3db885]" />
                    {isFr ? '2. Prix Alva & Tendances 24h' : '2. Alva Prices & 24h Movers'}
                  </span>
                  <kbd className="nx-kbd">{settings.hotkeys.openAlva}</kbd>
                </div>
                <p className="mt-2 text-[11.5px] leading-relaxed text-stone-400">
                  {isFr
                    ? 'Suis le vrai taux Divine / Exalted / Chaos, repère les objets qui montent en flèche (+24h), les spreads rentables et les boucles d’arbitrage sur 3 300+ marchés officiels.'
                    : 'Track live Divine / Exalted / Chaos rates, spot 24h top gainers, clean trading spreads, and triangular arbitrage loops across 3,300+ official markets.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  handleDismiss();
                  onJumpToTab('alva');
                }}
                className="mt-3 flex items-center gap-1 font-mono-num text-[10px] font-semibold text-[#3db885] uppercase hover:text-emerald-200"
              >
                {isFr ? 'Ouvrir Économie Alva' : 'Open Alva Economy'}
                <ArrowRight className="h-3 w-3" />
              </button>
            </div>

            {/* Card 3: Regex Studio & Cheat Sheets */}
            <div className="flex flex-col justify-between rounded-xl border border-white/[0.08] bg-[#11131a] p-4 transition-colors hover:border-[#c8a258]/40">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 font-display text-[11px] font-bold text-[#f2dfb3] uppercase">
                    <Filter className="h-3.5 w-3.5 text-sky-400" />
                    {isFr ? '3. Regex Maps & Antisèches' : '3. Waystone Regex & Cheat Sheets'}
                  </span>
                  <kbd className="nx-kbd">Ctrl+F</kbd>
                </div>
                <p className="mt-2 text-[11.5px] leading-relaxed text-stone-400">
                  {isFr
                    ? 'Génère ton regex anti-mort en 2 clics pour filtrer ton coffre/marchands dans PoE2 (sans quitter le jeu), et consulte nos antisèches Sekhemas, Chaos & paliers iLvl.'
                    : 'Generate safe Waystone & Vendor regex strings in 2 clicks to paste into PoE2’s search bar, plus built-in Sekhemas, Chaos Trials & crafting cheat sheets.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  handleDismiss();
                  onJumpToTab('tools');
                }}
                className="mt-3 flex items-center gap-1 font-mono-num text-[10px] font-semibold text-sky-300 uppercase hover:text-sky-200"
              >
                {isFr ? 'Ouvrir Regex & Outils' : 'Open Regex & Tools'}
                <ArrowRight className="h-3 w-3" />
              </button>
            </div>

            {/* Card 4: War Map & Overlay */}
            <div className="flex flex-col justify-between rounded-xl border border-white/[0.08] bg-[#11131a] p-4 transition-colors hover:border-[#c8a258]/40">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 font-display text-[11px] font-bold text-[#f2dfb3] uppercase">
                    <MapIcon className="h-3.5 w-3.5 text-rose-400" />
                    {isFr ? '4. War Map, Overlay & Builds' : '4. War Map, Overlay & Builds'}
                  </span>
                  <kbd className="nx-kbd">{settings.hotkeys.toggleOverlay}</kbd>
                </div>
                <p className="mt-2 text-[11.5px] leading-relaxed text-stone-400">
                  {isFr
                    ? `Ouvre l’overlay transparent par-dessus PoE2 (${settings.hotkeys.toggleOverlay}, Échap pour fermer), suis les Lunes de Sang, installe des builds .build et vérifie tes filtres .filter.`
                    : `Pop open the transparent overlay right over PoE2 (${settings.hotkeys.toggleOverlay}, ESC to hide), track Blood Moons, manage .build files, and audit .filter loot filters.`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  handleDismiss();
                  onJumpToTab('war-map');
                }}
                className="mt-3 flex items-center gap-1 font-mono-num text-[10px] font-semibold text-rose-300 uppercase hover:text-rose-200"
              >
                {isFr ? 'Explorer la War Map' : 'Explore War Map'}
                <ArrowRight className="h-3 w-3" />
              </button>
            </div>
          </div>

          {/* Hotkey Cheat Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-[#0b0d13] px-3.5 py-2.5 font-mono-num text-[10px] text-stone-400">
            <span className="flex items-center gap-1.5 text-[#3db885]">
              <ShieldCheck className="h-3.5 w-3.5" />
              {isFr
                ? '100 % gratuit · Zéro Overwolf · Conforme politique GGG'
                : '100% Free · Zero Overwolf · GGG ToS Compliant'}
            </span>
            <div className="flex flex-wrap items-center gap-2.5">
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
        <div className="flex items-center justify-between border-t border-white/[0.08] bg-[#0b0b0e] px-5 py-3">
          <button
            type="button"
            onClick={() => void openPoeUrl(BRAND.discordUrl)}
            className="flex items-center gap-1.5 border border-white/12 bg-white/[0.03] px-3 py-1.5 font-mono-num text-[10px] text-stone-300 uppercase transition-colors hover:border-[#5865F2]/60 hover:bg-[#5865F2]/15 hover:text-indigo-200"
          >
            <span>{isFr ? 'Rejoindre le Discord' : 'Join Discord'}</span>
            <ExternalLink className="h-3 w-3 opacity-70" />
          </button>

          <button
            type="button"
            onClick={handleDismiss}
            className="nx-btn-gold flex h-8 items-center gap-1.5 px-4 font-mono-num text-[10.5px] font-semibold tracking-wider uppercase"
          >
            {isFr ? 'C’est parti !' : 'Start Using PoE2 Nexus'}
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
